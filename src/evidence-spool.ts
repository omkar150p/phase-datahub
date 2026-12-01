import { createHash, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { constants, type Stats } from "node:fs";
import { link, lstat, mkdir, open, readdir, realpath, statfs, unlink } from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import type { AttemptCapture, AttemptOutcome, RpcAttempt, RpcCapture } from "./phase-rpc.js";

export const BODY_LIMIT = 32 * 1024 * 1024;
const CHUNK = 64 * 1024;
const RESERVE = 46 * 1024 * 1024;
const FRAME_LIMIT = 128 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HEX = /^[a-f0-9]{64}$/;
const SEGMENT = /^([a-f0-9-]{36})\.(open|seg)$/;
const REVISION = /^(0|[1-9][0-9]{0,18})$/;
const EMPTY_SHA = createHash("sha256").update("").digest("hex");
const digest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

export class EvidenceError extends Error {
  constructor(readonly kind: "disk_warning" | "disk_critical" | "capture_failed" | "corrupt" | "binding", message: string) {
    super(message);
    this.name = "EvidenceError";
  }
}

export async function spoolWrite<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (error instanceof EvidenceError) throw error;
    const code = (error as NodeJS.ErrnoException)?.code;
    throw new EvidenceError(code === "ENOSPC" || code === "EDQUOT" ? "disk_critical" : "capture_failed",
      code ?? "spool_io_failure");
  }
}

export type OperationKind = "identity" | "poll" | "latest" | "finalized";
export interface SpoolLimits {
  maxBytes: number;
  maxPending: number;
  maxFiles: number;
  minFreeBytes: number;
  minFreeInodes: number;
  warnPercent: number;
  criticalPercent: number;
}
export interface Binding {
  database: string;
  endpoint: string;
  chainId: string;
  genesisHash: string;
}
interface Header {
  type: "operation";
  version: 1 | 2;
  id: string;
  kind: OperationKind;
  createdAt: string;
  collectorVersion: string;
  revision: string | null;
  binding: Binding;
}
interface Begin extends RpcAttempt {
  type: "attempt";
  receiptId: string;
}
interface Body {
  type: "body";
  data: string;
}
interface Footer extends AttemptOutcome {
  type: "end";
  length: number;
  sha256: string;
}
type Frame = Header | Begin | Body | Footer | { type: "seal"; sha256?: string; count?: number };

export interface Receipt {
  intent: Begin;
  outcome: Footer;
  bytes: Buffer;
}
export interface Segment {
  header: Header;
  name: string;
  sha256: string;
  receipts: Receipt[];
  incomplete: boolean;
  sealed: boolean;
}

function fail(message: string): never {
  throw new EvidenceError("corrupt", message);
}

function datetime(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) &&
    Number.isFinite(Date.parse(value));
}

function readHeader(frame: Frame, binding: Binding, id: string): Header {
  if (frame.type !== "operation" || (frame.version !== 1 && frame.version !== 2) || frame.id !== id ||
      !["identity", "poll", "latest", "finalized"].includes(frame.kind) || !datetime(frame.createdAt) ||
      typeof frame.collectorVersion !== "string" || !/^[a-z0-9._-]{1,80}$/i.test(frame.collectorVersion) ||
      (frame.kind === "poll" ? !REVISION.test(frame.revision ?? "") : frame.revision !== null)) fail("Invalid operation header");
  if (!frame.binding || !Object.entries(binding).every(([key, value]) => frame.binding[key as keyof Binding] === value)) {
    throw new EvidenceError("binding", "Segment belongs to a different archive or RPC source");
  }
  return frame;
}

function decodeFrame(bytes: Buffer): Frame {
  try {
    const parsed: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!parsed || typeof parsed !== "object" || !("type" in parsed)) fail("Invalid frame");
    return parsed as Frame;
  } catch {
    return fail("Unreadable spool frame");
  }
}

function encoded(frame: Frame) {
  const payload = Buffer.from(JSON.stringify(frame));
  if (payload.length > FRAME_LIMIT) fail("Frame exceeds size limit");
  const prefix = Buffer.alloc(36);
  prefix.writeUInt32BE(payload.length);
  createHash("sha256").update(payload).digest().copy(prefix, 4);
  return Buffer.concat([prefix, payload]);
}

async function append(file: FileHandle, frame: Frame) {
  const bytes = encoded(frame);
  let offset = 0;
  while (offset < bytes.length) {
    const { bytesWritten } = await file.write(bytes, offset, bytes.length - offset, null);
    if (bytesWritten === 0) throw new EvidenceError("capture_failed", "Spool write made no progress");
    offset += bytesWritten;
  }
  return bytes;
}

async function safeRead(path: string, byteLimit: number) {
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0);
  const file = await open(path, flags);
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > byteLimit) fail("Unexpected spool file type or size");
    const bytes = Buffer.alloc(info.size);
    let size = 0;
    while (size < bytes.length) {
      const read = await file.read(bytes, size, bytes.length - size, size);
      if (!read.bytesRead) fail("Spool file changed during scan");
      size += read.bytesRead;
    }
    return bytes;
  } finally {
    await file.close();
  }
}

export function readSegment(bytes: Buffer, name: string, binding: Binding): Segment {
  const match = SEGMENT.exec(name);
  if (!match || !UUID.test(match[1]!)) fail("Invalid segment name");
  let pos = 0;
  let header: Header | undefined;
  let current: Begin | undefined;
  let chunks: Buffer[] = [];
  let length = 0;
  let sealed = false;
  const receipts: Receipt[] = [];
  const identifiers = new Set<string>();

  while (pos + 36 <= bytes.length) {
    const frameStart = pos;
    const size = bytes.readUInt32BE(pos);
    if (size === 0 || size > FRAME_LIMIT) fail("Invalid frame length");
    if (size > bytes.length - pos - 36) break;
    const payload = bytes.subarray(pos + 36, pos + 36 + size);
    if (digest(payload) !== bytes.subarray(pos + 4, pos + 36).toString("hex")) fail("Spool frame digest mismatch");
    pos += 36 + size;
    const frame = decodeFrame(payload);
    if (sealed) fail("Data after segment seal");
    if (!header) {
      header = readHeader(frame, binding, match[1]!);
    } else if (frame.type === "attempt" && !current) {
      if (!UUID.test(frame.receiptId) || identifiers.has(frame.receiptId) ||
          !Number.isSafeInteger(frame.ordinal) || frame.ordinal < 1 || frame.ordinal > 9 ||
          typeof frame.requestBody !== "string" || frame.requestBody.length > 16_384 ||
          !["eth_chainId", "eth_getBlockByNumber", "phase_getViewRecords"].includes(frame.method) ||
          !datetime(frame.startedAt)) fail("Invalid or duplicate attempt intent");
      identifiers.add(frame.receiptId);
      current = frame;
    } else if (frame.type === "body" && current) {
      if (typeof frame.data !== "string") fail("Invalid body chunk");
      const data = Buffer.from(frame.data, "base64");
      if (!data.length || data.length > CHUNK || data.toString("base64") !== frame.data) fail("Invalid body encoding");
      length += data.length;
      if (length > BODY_LIMIT) fail("Body exceeds receipt limit");
      chunks.push(data);
    } else if (frame.type === "end" && current) {
      const body = Buffer.concat(chunks, length);
      if (frame.length !== length || frame.sha256 !== digest(body) || !datetime(frame.observedAt) ||
          (frame.status !== null && (!Number.isInteger(frame.status) || frame.status < 100 || frame.status > 599)) ||
          !["complete", "http", "timeout", "network", "cancelled", "oversized"].includes(frame.outcome)) fail("Invalid body footer");
      receipts.push({ intent: current, outcome: frame, bytes: body });
      current = undefined;
      chunks = [];
      length = 0;
    } else if (frame.type === "seal" && !current) {
      if (header.version === 2 && (frame.count !== receipts.length || frame.sha256 !== digest(bytes.subarray(0, frameStart)))) {
        fail("Sealed segment digest or receipt count mismatch");
      }
      sealed = true;
    } else {
      fail("Unexpected spool frame order");
    }
  }

  if (!header) fail("Operation intent is incomplete");
  const incomplete = !sealed || pos !== bytes.length;
  if (match[2] === "seg" && incomplete) fail("Sealed segment is incomplete");
  if (current) {
    const body = Buffer.concat(chunks, length);
    receipts.push({ intent: current, outcome: { type: "end", outcome: "cancelled", status: null,
      observedAt: current.startedAt, length, sha256: length ? digest(body) : EMPTY_SHA }, bytes: body });
  }
  return { header, name, sha256: digest(bytes), receipts, incomplete, sealed };
}

async function syncDirectory(path: string) {
  const dir = await open(path, constants.O_RDONLY | (constants.O_DIRECTORY ?? 0));
  try {
    await dir.sync();
  } finally {
    await dir.close();
  }
}

async function fileExists(path: string) {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

function strictRoot(path: string) {
  if (!isAbsolute(path) || resolve(path) !== path) throw new EvidenceError("binding", "Use an absolute, canonical spool path");
}

export class EvidenceSpool {
  #lock: FileHandle | undefined;
  #admission: Promise<void> = Promise.resolve();
  #used = 0;
  #files = 0;
  #pending = new Map<string, number>();
  #reserved = 0;

  constructor(readonly path: string, readonly binding: Binding, readonly limits: SpoolLimits) {
    strictRoot(path);
  }

  async openWriter() {
    try {
      await mkdir(this.path, { mode: 0o750 });
      await syncDirectory(dirname(this.path));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    await this.#checkDirectory(false);
    await this.#checkDirectory(true);
    const file = await open(join(this.path, "writer.lock"), constants.O_RDWR | constants.O_CREAT | constants.O_NOFOLLOW, 0o640);
    try {
      await new Promise<void>((success, reject) => {
        const command = spawn("/usr/bin/flock", ["--nonblock", "3"], { stdio: ["ignore", "ignore", "ignore", file.fd] });
        command.once("error", reject);
        command.once("exit", code => code === 0 ? success() : reject(new EvidenceError("binding", "Spool writer is already active")));
      });
      const stored = join(this.path, "binding.json");
      if (!(await fileExists(stored))) await this.#publish(stored, this.binding);
      const identity: unknown = JSON.parse((await safeRead(stored, 8_192)).toString("utf8"));
      if (JSON.stringify(identity) !== JSON.stringify(this.binding)) throw new EvidenceError("binding", "Spool binding does not match this database and source");
      const scan = await this.inventory();
      this.#used = scan.bytes;
      this.#files = scan.files;
      this.#pending.clear();
      for (const name of scan.pending) this.#pending.set(name, (await this.segment(name)).receipts.length);
      this.#lock = file;
    } catch (error) {
      await file.close();
      throw error;
    }
  }

  async close() {
    await this.#lock?.close();
    this.#lock = undefined;
  }

  async #checkDirectory(writer: boolean) {
    const info = await lstat(this.path);
    if (!info.isDirectory() || info.isSymbolicLink() || await realpath(this.path) !== this.path || (info.mode & 0o027) !== 0 ||
        (writer && process.getuid && info.uid !== process.getuid())) {
      throw new EvidenceError("binding", "Unsafe spool directory permissions");
    }
  }

  async #publish(path: string, value: object) {
    const pending = join(this.path, randomUUID() + ".tmp");
    const content = Buffer.from(JSON.stringify(value) + "\n");
    const file = await open(pending, "wx", 0o640);
    try {
      await file.writeFile(content);
      await file.sync();
    } finally {
      await file.close();
    }
    await link(pending, path);
    await syncDirectory(this.path);
    await unlink(pending);
    await syncDirectory(this.path);
  }

  async reserve<T>(action: () => Promise<T>): Promise<T> {
    if (!this.#lock) throw new EvidenceError("binding", "An open spool writer is required");
    const prior = this.#admission;
    let release!: () => void;
    this.#admission = new Promise<void>(done => { release = done; });
    await prior;
    try {
      const disk = await statfs(this.path);
      if (this.#used + this.#reserved + RESERVE > this.limits.maxBytes * this.limits.criticalPercent / 100 ||
          this.#files + 4 >= this.limits.maxFiles || Array.from(this.#pending.values()).reduce((total, count) => total + count, 0) >= this.limits.maxPending ||
          disk.bavail * disk.bsize - this.#reserved - RESERVE < this.limits.minFreeBytes ||
          (disk.files > 0 && disk.ffree < this.limits.minFreeInodes + 4)) {
        throw new EvidenceError("disk_critical", "Spool admission reserve exhausted");
      }
      this.#reserved += RESERVE;
    } finally {
      release();
    }
    try {
      return await action();
    } finally {
      this.#reserved -= RESERVE;
    }
  }

  async begin(kind: OperationKind, revision: string | null, collectorVersion: string) {
    return this.reserve(async () => {
      const header: Header = { type: "operation", version: 2, id: randomUUID(), kind, revision,
        createdAt: new Date().toISOString(), collectorVersion, binding: this.binding };
      const name = header.id + ".open";
      const file = await open(join(this.path, name), "wx", 0o640);
      try {
        const headerBytes = await append(file, header);
        await file.sync();
        await syncDirectory(this.path);
        const info = await file.stat();
        this.#used += info.size;
        this.#files++;
        this.#pending.set(name, 0);
        return new SpoolOperation(this, file, name, info.size, headerBytes);
      } catch (error) {
        await file.close();
        throw error;
      }
    });
  }

  pending() {
    return [...this.#pending.keys()];
  }

  addAttempt(name: string) {
    this.#pending.set(name, (this.#pending.get(name) ?? 0) + 1);
  }

  addBytes(bytes: number) {
    this.#used += bytes;
  }

  async seal(name: string) {
    const sealed = name.replace(/\.open$/, ".seg");
    await link(join(this.path, name), join(this.path, sealed));
    await syncDirectory(this.path);
    await unlink(join(this.path, name));
    await syncDirectory(this.path);
    const count = this.#pending.get(name) ?? 0;
    this.#pending.delete(name);
    this.#pending.set(sealed, count);
    return this.segment(sealed);
  }

  async segment(name: string) {
    if (!SEGMENT.test(name)) fail("Unsafe segment name");
    const bytes = await safeRead(join(this.path, name), this.limits.maxBytes);
    return readSegment(bytes, name, this.binding);
  }

  async acknowledge(segment: Segment) {
    const path = join(this.path, segment.header.id + ".ack");
    if (await fileExists(path)) {
      const previous = await this.#readAck(segment.header.id);
      if (previous !== segment.sha256) fail("Conflicting acknowledgement digest");
      return;
    }
    await this.#publish(path, { sha256: segment.sha256, at: new Date().toISOString() });
    this.#pending.delete(segment.name);
    this.#files++;
    this.#used += (await lstat(path)).size;
  }

  async #readAck(id: string): Promise<string> {
    try {
      const record = JSON.parse((await safeRead(join(this.path, id + ".ack"), 1024)).toString("utf8"));
      if (!record || !HEX.test(record.sha256) || !datetime(record.at)) fail("Invalid acknowledgement");
      return record.sha256;
    } catch {
      return fail("Unreadable acknowledgement");
    }
  }

  async inventory() {
    await this.#checkDirectory(false);
    const listing = await readdir(this.path, { withFileTypes: true });
    const files = new Map<string, Stats>();
    for (const entry of listing) {
      if (!entry.isFile()) fail("Unexpected entry in spool directory");
      try {
        const info = await lstat(join(this.path, entry.name));
        if (!info.isFile()) fail("Unsafe spool entry type");
        files.set(entry.name, info);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    }
    const names = [...files.keys()];
    for (const name of names) {
      const match = SEGMENT.exec(name);
      if (!match) continue;
      if (!UUID.test(match[1]!)) fail("Invalid segment identifier");
      if (match[2] === "open") {
        const sealed = files.get(match[1]! + ".seg");
        const opened = files.get(name)!;
        if (sealed && (sealed.ino !== opened.ino || sealed.dev !== opened.dev)) fail("Conflicting open and sealed segment");
      }
    }
    const pending = names.filter(name => SEGMENT.test(name) && !files.has(name.slice(0, 36) + ".ack") &&
      (!name.endsWith(".open") || !files.has(name.slice(0, 36) + ".seg")));
    pending.sort((a, b) => files.get(a)!.birthtimeMs - files.get(b)!.birthtimeMs || a.localeCompare(b));
    const orphans = names.filter(name => name.endsWith(".ack") &&
      !files.has(name.slice(0, 36) + ".seg") && !files.has(name.slice(0, 36) + ".open"));
    const segments = names.filter(name => SEGMENT.test(name) && (!name.endsWith(".open") || !files.has(name.slice(0, 36) + ".seg")));
    return { segments, bytes: [...files.values()].reduce((sum, stat) => sum + stat.size, 0), files: files.size,
      pending, oldestPendingMs: pending.length ? files.get(pending[0]!)!.birthtimeMs : null,
      acknowledged: names.filter(name => name.endsWith(".ack")).length,
      orphans: orphans.length, interrupted: names.filter(name => name.endsWith(".tmp") && name !== "collector-status.tmp").length };
  }

  async verifyAcknowledgements(databaseProof?: ReadonlyMap<string, string>) {
    for (const name of await readdir(this.path)) {
      if (!name.endsWith(".ack")) continue;
      const id = name.slice(0, 36);
      if (!UUID.test(id)) fail("Malformed acknowledgement name");
      const target = (await fileExists(join(this.path, id + ".seg"))) ? id + ".seg" : id + ".open";
      if (!(await fileExists(join(this.path, target)))) fail("Acknowledged segment missing");
      const seen = await this.#readAck(id);
      const archived = await this.segment(target);
      if (seen !== archived.sha256 || (databaseProof && databaseProof.get(id) !== seen)) fail("Acknowledgement does not match the segment and bound database");
    }
  }

  async report(state: object) {
    const path = join(this.path, "collector-status.json");
    const temporary = join(this.path, "collector-status.tmp");
    try {
      const file = await open(temporary, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW, 0o640);
      try {
        await file.writeFile(JSON.stringify(state));
        await file.sync();
      } finally {
        await file.close();
      }
      const { rename } = await import("node:fs/promises");
      await rename(temporary, path);
      await syncDirectory(this.path);
    } catch (error) {
      throw new EvidenceError("capture_failed", (error as NodeJS.ErrnoException).code ?? "status_persistence_failed");
    }
  }

  static async bindingStatus(root: string): Promise<Binding> {
    strictRoot(root); return JSON.parse((await safeRead(join(root, "binding.json"), 8192)).toString("utf8")) as Binding;
  }
}

class SpoolOperation {
  #closed = false;
  #appendMs = 0;
  #syncMs = 0;
  #syncCount = 0;
  #receiptCount = 0;
  readonly #segmentHash = createHash("sha256");
  #size: number;

  constructor(readonly spool: EvidenceSpool, private readonly file: FileHandle, readonly name: string, size: number, header: Buffer) {
    this.#size = size;
    this.#segmentHash.update(header);
  }

  readonly capture: RpcCapture = async <T>(meta: RpcAttempt, use: (recorder: AttemptCapture) => Promise<T>) => {
    return this.spool.reserve(async () => {
      try {
        const receiptId = randomUUID();
        this.spool.addAttempt(this.name);
        this.#receiptCount++;
        const sum = createHash("sha256");
        let length = 0;
        let finished = false;
        await this.#append({ type: "attempt", receiptId, method: meta.method, requestBody: meta.requestBody, ordinal: meta.ordinal, startedAt: meta.startedAt });
        await this.#sync();
        const recorder: AttemptCapture = {
          chunk: async bytes => {
            if (finished || length + bytes.byteLength > BODY_LIMIT) fail("Invalid spool attempt size");
            for (let offset = 0; offset < bytes.length; offset += CHUNK) {
              const chunk = bytes.subarray(offset, offset + CHUNK);
              await this.#append({ type: "body", data: Buffer.from(chunk).toString("base64") });
            }
            length += bytes.length;
            sum.update(bytes);
          },
          end: async outcome => {
            if (finished) fail("Attempt already finished");
            await this.#append({ type: "end", ...outcome, length, sha256: sum.digest("hex") });
            await this.#sync();
            finished = true;
          },
        };
        return await use(recorder);
      } finally {
        const size = (await spoolWrite(() => this.file.stat())).size;
        this.spool.addBytes(size - this.#size);
        this.#size = size;
      }
    });
  };

  timings() {
    return { appendMs: this.#appendMs, fileSyncMs: this.#syncMs, fileSyncs: this.#syncCount, segmentBytes: this.#size };
  }

  async #append(frame: Frame) {
    const begin = performance.now();
    this.#segmentHash.update(await spoolWrite(() => append(this.file, frame)));
    this.#appendMs += performance.now() - begin;
  }

  async #sync() {
    const begin = performance.now();
    await spoolWrite(() => this.file.sync());
    this.#syncMs += performance.now() - begin;
    this.#syncCount++;
  }

  async finish() {
    if (this.#closed) throw new Error("Operation is closed");
    const proof = this.#segmentHash.digest("hex");
    await spoolWrite(() => append(this.file, { type: "seal", sha256: proof, count: this.#receiptCount }));
    await this.#sync();
    const size = (await spoolWrite(() => this.file.stat())).size;
    this.spool.addBytes(size - this.#size);
    this.#size = size;
    await this.close();
    return this.spool.seal(this.name);
  }

  async close() {
    if (!this.#closed) {
      this.#closed = true;
      await this.file.close();
    }
  }
}
