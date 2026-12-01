import { isDeepStrictEqual } from "node:util";
import { constants } from "node:fs";
import { link, mkdir, open, realpath } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { ArchiveFailure, bytesPayload, checkedDownload, createVerified, jsonBytes, readFileBounded, readRemoteJson,
  removeTemporary, saveState, sha256, SHA256, syncArchiveDirectory, validPin, type ArchiveStore, type ObjectPin } from "./archive-store.js";
import { archivePrefix, type EvidenceSummary } from "./archive-spool.js";
import { MANIFEST_LIMIT, segmentKeys, validateSegmentManifest, type ArchiveWorker } from "./archive-worker.js";
import { readSegment, type Binding } from "./evidence-spool.js";

export const INVENTORY_LIMIT = 64 * 1024 * 1024;
export const SNAPSHOT_LIMIT = 8 * 1024 * 1024 * 1024;
const DECIMAL = /^(0|[1-9][0-9]{0,19})$/;

export interface RecoveryCut {
  version: 1;
  createdAt: string;
  binding: Binding;
  sourceSystemId: string;
  migrations: { version: number; name: string; sha256: string }[];
  checkpoint: { revision: string; viewId: string | null } | null;
}

interface Inventory {
  version: 1;
  namespace: string;
  prefix: string;
  cut: RecoveryCut;
  snapshot: ObjectPin;
  segments: ObjectPin[];
  coverage: { partial: number; quarantined: number; total: number };
}

interface RecoveryReport {
  version: 1;
  inventory: ObjectPin;
  directory: string;
  downloadedSegments: number;
  replayableSegments: number;
  replayOrder: { filename: string; sha256: string }[];
  preservedSeparately: number;
  downloadedSnapshotBytes: number;
  cut: RecoveryCut;
}

export function parseRecoveryCut(value: unknown): RecoveryCut {
  const row = value as RecoveryCut;
  if (row?.version !== 1 || !Number.isFinite(Date.parse(row.createdAt)) || !row.binding || typeof row.sourceSystemId !== "string" || !/^[1-9][0-9]{15,19}$/.test(row.sourceSystemId) ||
    !Array.isArray(row.migrations) || row.migrations.length < 3 || row.migrations.length > 100 ||
    row.migrations.some((step, idx) => step.version !== idx + 1 || typeof step.name !== "string" ||
      !/^[0-9]{3}_[a-z_]+\.sql$/.test(step.name) || !SHA256.test(step.sha256)) ||
    (row.checkpoint !== null && (!row.checkpoint || !DECIMAL.test(row.checkpoint.revision) ||
      (row.checkpoint.viewId !== null && !DECIMAL.test(row.checkpoint.viewId))))) {
    throw new ArchiveFailure("manifest", "Invalid database recovery cutoff");
  }
  archivePrefix("verify", row.binding);
  return row;
}

export async function readRecoveryCut(path: string) {
  const file = await readFileBounded(path, 64 * 1024);
  return parseRecoveryCut(JSON.parse(file.bytes.toString("utf8")));
}

async function uploadSnapshot(store: ArchiveStore, prefix: string, path: string) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const before = await file.stat();
    if (!before.isFile() || before.size < 5 || before.size > SNAPSHOT_LIMIT) {
      throw new ArchiveFailure("local", "Unsupported PostgreSQL snapshot file");
    }
    const magic = Buffer.alloc(5);
    await file.read(magic, 0, 5, 0);
    if (magic.toString("ascii") !== "PGDMP") throw new ArchiveFailure("local", "Expected a PostgreSQL custom-format dump");
    const digest = createHash("sha256");
    const stream = () => file.createReadStream({ start: 0, autoClose: false });
    let size = 0;
    for await (const chunk of stream()) {
      size += (chunk as Buffer).length;
      digest.update(chunk as Buffer);
    }
    const after = await file.stat();
    if (before.size !== size || after.size !== size || before.mtimeMs !== after.mtimeMs) {
      throw new ArchiveFailure("local", "Snapshot changed during hash calculation");
    }
    const sha256 = digest.digest("hex");
    return await createVerified(store, prefix + "snapshots/" + sha256 + ".dump", { size, sha256, stream });
  } finally {
    await file.close();
  }
}

function summarizeCoverage(evidence: EvidenceSummary[]) {
  return { partial: evidence.filter(item => item.classification === "partial").length,
    quarantined: evidence.filter(item => item.classification === "quarantined").length, total: evidence.length };
}

export async function publishInventory(worker: ArchiveWorker, store: ArchiveStore, cut: RecoveryCut, snapshotPath: string) {
  if (archivePrefix(worker.config.namespace, cut.binding) !== worker.prefix) {
    throw new ArchiveFailure("manifest", "Snapshot is not bound to this spool and source");
  }
  const items = await worker.manifestPins();
  const snapshot = await uploadSnapshot(store, worker.prefix, snapshotPath);
  const inventory: Inventory = { version: 1, namespace: worker.config.namespace, prefix: worker.prefix, cut,
    snapshot, segments: items.map(item => item.pin), coverage: summarizeCoverage(items.map(item => item.evidence)) };
  const payload = bytesPayload(jsonBytes(inventory));
  if (payload.size > INVENTORY_LIMIT) throw new ArchiveFailure("manifest", "Inventory exceeds the manifest size limit");
  return { pin: await createVerified(store, worker.prefix + "inventories/" + payload.sha256 + ".json", payload),
    coverage: inventory.coverage };
}

function parseInventory(value: unknown, pin: ObjectPin) {
  const inventory = value as Inventory;
  if (inventory?.version !== 1 || typeof inventory.namespace !== "string" || !Array.isArray(inventory.segments) ||
    inventory.segments.length > 200_000 || !inventory.coverage || inventory.coverage.total !== inventory.segments.length ||
    !validPin(inventory.snapshot) || inventory.snapshot.size > SNAPSHOT_LIMIT) {
    throw new ArchiveFailure("manifest", "Unsupported archive inventory");
  }
  const cut = parseRecoveryCut(inventory.cut);
  const prefix = archivePrefix(inventory.namespace, cut.binding);
  if (inventory.prefix !== prefix || pin.name !== prefix + "inventories/" + pin.sha256 + ".json" ||
    inventory.snapshot.name !== prefix + "snapshots/" + inventory.snapshot.sha256 + ".dump" ||
    inventory.segments.some(item => !validPin(item) || !item.name.startsWith(prefix + "manifests/")) ||
    new Set(inventory.segments.map(item => item.name)).size !== inventory.segments.length) {
    throw new ArchiveFailure("manifest", "Inventory lists an invalid or repeated reference");
  }
  return inventory;
}

async function downloadFile(store: ArchiveStore, pin: ObjectPin, path: string) {
  const partial = path + ".part";
  const file = await open(partial, "wx", 0o600);
  try {
    try {
      await checkedDownload(store, pin, async bytes => { await file.writeFile(bytes); });
      await file.sync();
    } finally {
      await file.close();
    }
    await link(partial, path);
    await syncArchiveDirectory(dirname(path));
  } finally {
    await removeTemporary(partial);
  }
}

export async function restoreInventory(store: ArchiveStore, pin: ObjectPin, directory: string, maxArtifactBytes: number) {
  if (!isAbsolute(directory) || directory !== resolve(directory) || await realpath(dirname(directory)) !== dirname(directory)) {
    throw new ArchiveFailure("local", "Recovery needs a new absolute directory under a trusted parent");
  }
  const inventory = parseInventory(await readRemoteJson(store, pin, INVENTORY_LIMIT), pin);
  const manifests = [];
  const names = new Set<string>();
  let previous = "";
  for (const manifestPin of inventory.segments) {
    const item = validateSegmentManifest(await readRemoteJson(store, manifestPin, MANIFEST_LIMIT), inventory.prefix);
    const evidence = item.evidence;
    const order = (evidence.creationAt ?? evidence.fileModifiedAt) + "/" + evidence.filename;
    if (order < previous || names.has(evidence.filename) || item.object.size > maxArtifactBytes ||
      manifestPin.name !== segmentKeys(inventory.prefix, evidence.filename, item.object.sha256).manifest) {
      throw new ArchiveFailure("manifest", "Inventory is out of order, contains an oversized artifact, or repeats a filename");
    }
    previous = order;
    names.add(evidence.filename);
    manifests.push(item);
  }
  if (!isDeepStrictEqual(summarizeCoverage(manifests.map(item => item.evidence)), inventory.coverage)) {
    throw new ArchiveFailure("manifest", "Inventory evidence counts do not match its manifests");
  }
  const expected = new Map([...inventory.segments, ...manifests.map(item => item.object)].map(item => [item.name, item]));
  for (const kind of ["evidence/", "manifests/"]) {
    for await (const remote of store.list(inventory.prefix + kind)) {
      const pinned = expected.get(remote.name);
      if (!pinned) throw new ArchiveFailure("manifest", "Storage listing contains an unexpected scoped object");
      if (!isDeepStrictEqual(pinned, remote)) throw new ArchiveFailure("generation", "Listed object differs from the expected reference");
      expected.delete(remote.name);
    }
  }
  if (expected.size) throw new ArchiveFailure("missing", "Storage listing omits an expected archive object");

  await mkdir(directory, { mode: 0o700 });
  const spool = join(directory, "spool");
  const separate = join(directory, "preserved");
  await mkdir(spool, { mode: 0o750 });
  await mkdir(separate, { mode: 0o700 });
  const binding = inventory.cut.binding;
  await saveState(join(spool, "binding.json"), { database: binding.database, endpoint: binding.endpoint,
    chainId: binding.chainId, genesisHash: binding.genesisHash }, 0o640);
  const replayOrder: RecoveryReport["replayOrder"] = [];
  for (const item of manifests) {
    const valid = item.evidence.classification === "valid";
    const target = join(valid ? spool : separate, item.evidence.filename);
    await downloadFile(store, item.object, target);
    if (valid) {
      const { bytes } = await readFileBounded(target, maxArtifactBytes);
      const segment = readSegment(bytes, item.evidence.filename, binding);
      if (!segment.sealed || segment.incomplete || segment.receipts.length !== item.evidence.receiptCount ||
        segment.receipts[0]?.intent.receiptId !== (item.evidence.firstReceiptId ?? undefined) ||
        segment.receipts.at(-1)?.intent.receiptId !== (item.evidence.lastReceiptId ?? undefined)) {
        throw new ArchiveFailure("manifest", "Restored receipt membership differs from the verified manifest");
      }
      replayOrder.push({ filename: item.evidence.filename, sha256: item.object.sha256 });
    }
  }
  await downloadFile(store, inventory.snapshot, join(directory, "snapshot.dump"));
  const report: RecoveryReport = { version: 1, inventory: pin, directory, downloadedSegments: manifests.length,
    replayableSegments: replayOrder.length, replayOrder, preservedSeparately: manifests.length - replayOrder.length, cut: inventory.cut,
    downloadedSnapshotBytes: inventory.snapshot.size };
  await saveState(join(directory, "download-verified.json"), report);
  await syncArchiveDirectory(dirname(directory));
  return report;
}

export async function recordRestoreVerification(worker: ArchiveWorker, store: ArchiveStore, proofPath: string, proofSha256: string) {
  const proofFile = await readFileBounded(proofPath, 8192);
  if (!SHA256.test(proofSha256) || sha256(proofFile.bytes) !== proofSha256) {
    throw new ArchiveFailure("hash", "Recovery proof does not match the operator-verified checksum");
  }
  const proof = JSON.parse(proofFile.bytes.toString("utf8")) as { inventory: ObjectPin; systemId: string; replayed: number; at: string };
  if (!validPin(proof?.inventory) || !Number.isSafeInteger(proof.replayed) || proof.replayed < 0 ||
    typeof proof.systemId !== "string" || !/^[1-9][0-9]{15,19}$/.test(proof.systemId) || !Number.isFinite(Date.parse(proof.at))) {
    throw new ArchiveFailure("manifest", "Invalid isolated replay proof");
  }
  const inventory = parseInventory(await readRemoteJson(store, proof.inventory, INVENTORY_LIMIT), proof.inventory);
  if (inventory.prefix !== worker.prefix || proof.systemId === inventory.cut.sourceSystemId ||
    proof.replayed !== inventory.coverage.total - inventory.coverage.partial - inventory.coverage.quarantined) {
    throw new ArchiveFailure("manifest", "Replay proof does not match the verified recovery scope");
  }
  await worker.recordRestore(inventory.segments, proof.inventory, proof.at, proofSha256);
}
