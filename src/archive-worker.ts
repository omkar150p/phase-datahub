import { isDeepStrictEqual } from "node:util";
import { lstat, mkdir, readdir, realpath } from "node:fs/promises";
import { isAbsolute, join, resolve, sep } from "node:path";
import { ArchiveFailure, archiveError, bytesPayload, checkedDownload, createVerified, jsonBytes, readFileBounded, readRemoteJson,
  saveState, syncArchiveDirectory, validPin, type ArchiveStore, type ObjectPin } from "./archive-store.js";
import { archiveBinding, archivePrefix, ARTIFACT, readSpoolArtifact, tryLock, type EvidenceSummary } from "./archive-spool.js";

export const MANIFEST_LIMIT = 32 * 1024;
export const STATUS_FILE = "archive-status.json";

export interface SegmentManifest {
  version: 1;
  chainId: string;
  genesisHash: string;
  sourceKey: string;
  evidence: EvidenceSummary;
  object: ObjectPin;
  remoteVerifiedAt: string;
  verification: "REMOTE_VERIFIED";
}

interface ArchiveJob {
  filename: string;
  attempts: number;
  failures: number;
  phase: "upload_in_progress" | "remote_verified" | "error" | "deferred";
  triedAt: number;
  nextAt: number;
  lastVerifiedAt?: number;
  lastReadbackMs?: number;
  lastUploadBytesPerSecond?: number;
  kind?: ReturnType<typeof archiveError>;
  pin?: ObjectPin;
  manifest?: ObjectPin;
  evidence?: EvidenceSummary;
}

export interface ArchiveStatus {
  version: 1;
  at: string;
  eligible: number;
  archived: number;
  remoteVerified: number;
  restoreVerified: number;
  pending: number;
  failed: number;
  quarantined: number;
  partial: number;
  acknowledged: number;
  pendingCommit: number;
  activeOrDeferred: number;
  backlogBytes: number;
  oldestAgeMs: number | null;
  remoteBytes: number;
  growthBytesPerDay: number | null;
  uploadBytesPerSecond: number | null;
  readbackMs: number | null;
  lastSuccessAt: string | null;
  lastVerifiedAt: string | null;
  available: boolean | null;
  authenticationFailures: number;
  hashMismatches: number;
  retries: number;
  errors: Record<string, number>;
}

interface WorkerConfig {
  spool: string;
  state: string;
  namespace: string;
  destination: string;
  maxArtifactBytes: number;
  maxJobs: number;
  batch: number;
  recheckMs: number;
}

async function jsonFile(path: string, limit: number) {
  return JSON.parse((await readFileBounded(path, limit)).bytes.toString("utf8")) as unknown;
}

function stableFields(evidence: EvidenceSummary) {
  const { commitment: _commitment, acknowledgementAt: _acknowledgementAt, fileModifiedAt: _fileModifiedAt, ...rest } = evidence;
  return rest;
}

export function segmentKeys(prefix: string, filename: string, hash: string) {
  return { segment: prefix + "evidence/" + filename + "/" + hash,
    manifest: prefix + "manifests/" + filename + "/" + hash + ".json" };
}

export function validateSegmentManifest(value: unknown, prefix: string): SegmentManifest {
  const manifest = value as SegmentManifest;
  const evidence = manifest?.evidence;
  const match = evidence && ARTIFACT.exec(evidence.filename);
  const chain = /^.+\/v1\/chain-([0-9]+)\/([0-9a-f]{64})\/([0-9a-f]{64})\/$/.exec(prefix);
  if (manifest?.version !== 1 || !match || match[1] !== evidence.segmentId ||
    !["valid", "partial", "quarantined"].includes(evidence.classification) ||
    !["operation_acknowledged", "pending", "unknown"].includes(evidence.commitment) ||
    !Number.isFinite(Date.parse(evidence.fileModifiedAt)) ||
    (evidence.creationAt !== null && !Number.isFinite(Date.parse(evidence.creationAt))) ||
    !chain || manifest.chainId !== chain[1] || manifest.genesisHash !== "0x" + chain[2] || manifest.sourceKey !== chain[3] ||
    !validPin(manifest.object) || manifest.object.name !== segmentKeys(prefix, evidence.filename, manifest.object.sha256).segment ||
    manifest.verification !== "REMOTE_VERIFIED" || !Number.isFinite(Date.parse(manifest.remoteVerifiedAt))) {
    throw new ArchiveFailure("manifest", "Unexpected segment manifest schema or storage scope");
  }
  return manifest;
}

async function prepareState(config: WorkerConfig, prefix: string) {
  if (!isAbsolute(config.state) || resolve(config.state) !== config.state ||
    config.state === config.spool || config.state.startsWith(config.spool + sep)) {
    throw new ArchiveFailure("local", "Archive state needs its own absolute directory");
  }
  await mkdir(config.state, { recursive: true, mode: 0o750 });
  const st = await lstat(config.state);
  if (!st.isDirectory() || await realpath(config.state) !== config.state || (st.mode & 0o027)) {
    throw new ArchiveFailure("local", "Unsafe archive state directory");
  }
  const lock = await tryLock(join(config.state, "archive.lock"), true);
  if (!lock) throw new ArchiveFailure("local", "Another archive worker owns this state");
  try {
    const identityPath = join(config.state, "scope.json");
    try {
      if (!isDeepStrictEqual(await jsonFile(identityPath, 4096), { prefix, destination: config.destination })) {
        throw new ArchiveFailure("local", "Archive state belongs to a different storage scope");
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      await saveState(identityPath, { prefix, destination: config.destination });
    }
    const jobs = join(config.state, "jobs");
    await mkdir(jobs, { recursive: true, mode: 0o700 });
    if ((await realpath(jobs)) !== jobs) throw new ArchiveFailure("local", "Unsafe archive jobs directory");
    await syncArchiveDirectory(config.state);
    return lock;
  } catch (error) {
    await lock.close();
    throw error;
  }
}

export class ArchiveWorker {
  #jobs = new Map<string, ArchiveJob>();
  #previous: ArchiveStatus | undefined;
  readonly #jobDir: string;
  readonly #store: ArchiveStore;
  #available: boolean | null = null;
  #restoreVerified = new Map<string, ObjectPin>();

  private constructor(readonly config: WorkerConfig, store: ArchiveStore,
    readonly binding: Awaited<ReturnType<typeof archiveBinding>>, readonly prefix: string,
    readonly lock: NonNullable<Awaited<ReturnType<typeof tryLock>>>) {
    this.#store = store;
    this.#jobDir = join(config.state, "jobs");
  }

  static async open(config: WorkerConfig, store: ArchiveStore) {
    const binding = await archiveBinding(config.spool);
    const prefix = archivePrefix(config.namespace, binding);
    const lock = await prepareState(config, prefix);
    const worker = new ArchiveWorker(config, store, binding, prefix, lock);
    try {
      const items = await readdir(worker.#jobDir);
      if (items.length > config.maxJobs * 2) throw new ArchiveFailure("budget", "Archive state exceeds its configured file limit");
      for (const name of items) {
        if (!name.endsWith(".json")) continue;
        const job = await jsonFile(join(worker.#jobDir, name), MANIFEST_LIMIT) as ArchiveJob;
        if (!job || !ARTIFACT.test(job.filename) || job.filename + ".json" !== name ||
          (job.pin && !validPin(job.pin)) || (job.manifest && !validPin(job.manifest))) {
          throw new ArchiveFailure("local", "Invalid archive job record");
        }
        worker.#jobs.set(job.filename, job);
      }
      try {
        const proof = await jsonFile(join(config.state, "restore-proof.json"), 64 * 1024 * 1024) as { prefix: string; pins: ObjectPin[] };
        if (proof?.prefix !== prefix || !Array.isArray(proof.pins) || proof.pins.length > config.maxJobs || proof.pins.some(pin => !validPin(pin))) {
          throw new ArchiveFailure("manifest", "Invalid restore attestation state");
        }
        worker.#restoreVerified = new Map(proof.pins.map(pin => [pin.name, pin]));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
      return worker;
    } catch (error) {
      await lock.close();
      throw error;
    }
  }

  async close() { await this.lock.close(); }

  async #record(job: ArchiveJob) {
    await saveState(join(this.#jobDir, job.filename + ".json"), job);
    this.#jobs.set(job.filename, job);
  }

  async #process(filename: string, now: number) {
    const previous = this.#jobs.get(filename);
    const job: ArchiveJob = { ...previous, filename, attempts: previous?.attempts ?? 0,
      failures: previous?.failures ?? 0, phase: "upload_in_progress", triedAt: now, nextAt: now };
    try {
      const artifact = await readSpoolArtifact(this.config.spool, filename, this.binding, this.config.maxArtifactBytes);
      if (!artifact) {
        await this.#record({ ...job, phase: "deferred", nextAt: now + 5_000 });
        return;
      }
      job.evidence = artifact.summary;
      job.attempts++;
      await this.#record(job);
      const data = bytesPayload(artifact.bytes);
      const keys = segmentKeys(this.prefix, filename, data.sha256);
      if ((job.pin && job.pin.name !== keys.segment) || (job.manifest && job.manifest.name !== keys.manifest)) {
        throw new ArchiveFailure("hash", "Previously archived local file changed");
      }
      const timing = { uploadMs: null as number | null, readbackMs: null as number | null };
      const pin = await createVerified(this.#store, keys.segment, data, job.pin, timing);
      const verifiedAt = Date.now();
      job.pin = pin;
      job.lastReadbackMs = timing.readbackMs ?? undefined;
      job.lastUploadBytesPerSecond = timing.uploadMs === null ? previous?.lastUploadBytesPerSecond :
        1000 * pin.size / Math.max(1, timing.uploadMs);
      await this.#record(job);

      const existing = await this.#store.inspect(keys.manifest);
      if (job.manifest && !existing) throw new ArchiveFailure("missing", "Verified manifest is absent");
      if (job.manifest && existing && existing.generation !== job.manifest.generation) {
        throw new ArchiveFailure("generation", "Manifest generation changed");
      }
      if (existing) {
        const manifest = validateSegmentManifest(await readRemoteJson(this.#store, existing, MANIFEST_LIMIT), this.prefix);
        if (!isDeepStrictEqual(manifest.object, pin) || !isDeepStrictEqual(stableFields(manifest.evidence), stableFields(artifact.summary))) {
          throw new ArchiveFailure("manifest", "Existing manifest does not describe the same evidence");
        }
        job.manifest = existing;
      } else {
        const manifest: SegmentManifest = { version: 1, chainId: this.binding.chainId, genesisHash: this.binding.genesisHash,
          sourceKey: this.prefix.split("/").at(-2)!, evidence: artifact.summary, object: pin,
          remoteVerifiedAt: new Date(verifiedAt).toISOString(), verification: "REMOTE_VERIFIED" };
        job.manifest = await createVerified(this.#store, keys.manifest, bytesPayload(jsonBytes(manifest)));
      }
      this.#available = true;
      await this.#record({ ...job, phase: "remote_verified", kind: undefined, lastVerifiedAt: Date.now(),
        nextAt: now + this.config.recheckMs });
    } catch (error) {
      let kind = archiveError(error);
      if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
        const present = await lstat(join(this.config.spool, filename)).then(() => true, issue => {
          if ((issue as NodeJS.ErrnoException).code === "ENOENT") return false;
          throw issue;
        });
        if (!present && !job.pin && filename.endsWith(".open")) return;
        kind = "local";
      }
      if (["authentication", "unavailable", "upload"].includes(kind)) this.#available = false;
      const wait = Math.min(300_000, 1000 * 2 ** Math.min(job.failures + 1, 9)) * (0.8 + Math.random() * 0.4);
      await this.#record({ ...job, phase: "error", kind, nextAt: now + Math.floor(wait), failures: job.failures + 1 });
    }
  }

  async sample(signal?: AbortSignal, now = Date.now()) {
    const names = (await readdir(this.config.spool)).filter(name => ARTIFACT.test(name));
    if (names.length > this.config.maxJobs) throw new ArchiveFailure("budget", "Spool exceeds the configured archive job limit");
    const sealed = new Set(names.filter(name => name.endsWith(".seg")).map(name => name.slice(0, 36)));
    const discovered = names.filter(name => name.endsWith(".seg") || !sealed.has(name.slice(0, 36)));
    const ready = discovered.filter(name => (this.#jobs.get(name)?.nextAt ?? 0) <= now);
    ready.sort((a, b) => (this.#jobs.get(a)?.triedAt ?? 0) - (this.#jobs.get(b)?.triedAt ?? 0) || a.localeCompare(b));
    for (const name of ready.slice(0, this.config.batch)) {
      if (signal?.aborted) break;
      await this.#process(name, now);
    }

    const knownNames = new Set(names);
    for (const job of this.#jobs.values()) {
      if (job.pin && !knownNames.has(job.filename) && (job.phase !== "error" || job.kind !== "local")) {
        await this.#record({ ...job, phase: "error", kind: "local", failures: job.failures + 1 });
      }
    }
    const jobs = [...this.#jobs.values()];
    const verified = jobs.filter(job => job.phase === "remote_verified");
    const onRemote = jobs.filter(job => job.pin);
    const errors: Record<string, number> = {};
    for (const job of jobs) if (job.phase === "error" && job.kind) errors[job.kind] = (errors[job.kind] ?? 0) + 1;
    let backlogBytes = 0;
    let oldest = 0;
    let pending = 0;
    let activeOrDeferred = 0;
    for (const name of discovered) {
      if (this.#jobs.get(name)?.phase === "remote_verified") continue;
      try {
        const info = await lstat(join(this.config.spool, name));
        backlogBytes += info.size;
        oldest = Math.max(oldest, now - info.mtimeMs);
        if (this.#jobs.get(name)?.phase === "deferred") activeOrDeferred++;
        else pending++;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    }
    const last = [...jobs].filter(job => job.lastVerifiedAt).sort((a, b) => b.lastVerifiedAt! - a.lastVerifiedAt!).at(0);
    const remoteBytes = onRemote.reduce((sum, job) => sum + job.pin!.size + (job.manifest?.size ?? 0), 0);
    const interval = this.#previous ? now - Date.parse(this.#previous.at) : 0;
    const status: ArchiveStatus = { version: 1, at: new Date(now).toISOString(), eligible: discovered.length - activeOrDeferred,
      archived: onRemote.length, remoteVerified: verified.length,
      restoreVerified: verified.filter(job => job.manifest && isDeepStrictEqual(this.#restoreVerified.get(job.manifest.name), job.manifest)).length,
      pending, failed: jobs.filter(job => job.phase === "error").length,
      partial: jobs.filter(job => job.evidence?.classification === "partial").length,
      quarantined: jobs.filter(job => job.evidence?.classification === "quarantined").length,
      acknowledged: jobs.filter(job => job.evidence?.commitment === "operation_acknowledged").length,
      pendingCommit: jobs.filter(job => job.evidence?.commitment === "pending").length, activeOrDeferred, backlogBytes,
      oldestAgeMs: backlogBytes ? oldest : null, remoteBytes, growthBytesPerDay: interval > 0 && this.#previous ?
        (remoteBytes - this.#previous.remoteBytes) * 86_400_000 / interval : null,
      uploadBytesPerSecond: last?.lastUploadBytesPerSecond ?? null, readbackMs: last?.lastReadbackMs ?? null,
      lastSuccessAt: last ? new Date(last.lastVerifiedAt!).toISOString() : null,
      lastVerifiedAt: last ? new Date(last.lastVerifiedAt!).toISOString() : null,
      available: this.#available, authenticationFailures: errors.authentication ?? 0, hashMismatches: errors.hash ?? 0,
      retries: jobs.reduce((sum, job) => sum + job.failures, 0), errors,
    };
    this.#previous = status;
    await saveState(join(this.config.state, STATUS_FILE), status, 0o640);
    return status;
  }

  async recordRestore(pins: ObjectPin[], inventory: ObjectPin, restoredAt: string, proofSha256: string) {
    if (pins.length > this.config.maxJobs) throw new ArchiveFailure("budget", "Restore inventory exceeds the configured scope");
    const proof = { prefix: this.prefix, pins, inventory, restoredAt, proofSha256 };
    await saveState(join(this.config.state, "restore-proof.json"), proof);
    this.#restoreVerified = new Map(pins.map(pin => [pin.name, pin]));
  }

  async manifestPins() {
    const lock = await tryLock(join(this.config.spool, "writer.lock"));
    if (!lock) throw new ArchiveFailure("local", "Pause the spool writer before sealing a recovery inventory");
    try {
      const names = (await readdir(this.config.spool)).filter(name => ARTIFACT.test(name));
      const sealed = new Set(names.filter(name => name.endsWith(".seg")).map(name => name.slice(0, 36)));
      const discovered = names.filter(name => name.endsWith(".seg") || !sealed.has(name.slice(0, 36)));
      const output: { pin: ObjectPin; evidence: EvidenceSummary }[] = [];
      for (const name of discovered) {
        const job = this.#jobs.get(name);
        if (job?.phase !== "remote_verified" || !job.manifest || !job.pin || !job.evidence) {
          throw new ArchiveFailure("manifest", "Archive inventory has an unverified artifact");
        }
        const { bytes } = await readFileBounded(join(this.config.spool, name), this.config.maxArtifactBytes);
        if (bytesPayload(bytes).sha256 !== job.pin.sha256) throw new ArchiveFailure("hash", "Local inventory changed since verification");
        await checkedDownload(this.#store, job.pin);
        const manifest = validateSegmentManifest(await readRemoteJson(this.#store, job.manifest, MANIFEST_LIMIT), this.prefix);
        if (!isDeepStrictEqual(manifest.object, job.pin)) throw new ArchiveFailure("manifest", "Local and remote inventory differ");
        output.push({ pin: job.manifest, evidence: manifest.evidence });
      }
      return output.sort((a, b) => (a.evidence.creationAt ?? a.evidence.fileModifiedAt)
        .localeCompare(b.evidence.creationAt ?? b.evidence.fileModifiedAt) || a.evidence.filename.localeCompare(b.evidence.filename));
    } finally {
      await lock.close();
    }
  }
}
