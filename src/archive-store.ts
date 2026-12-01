import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { open, rename, unlink } from "node:fs/promises";
import { dirname } from "node:path";
import { Readable } from "node:stream";

export const SHA256 = /^[0-9a-f]{64}$/;
export const GENERATION = /^[1-9][0-9]{0,19}$/;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const sha256 = (value: Buffer | string) => createHash("sha256").update(value).digest("hex");
export const jsonBytes = (value: unknown) => Buffer.from(JSON.stringify(value) + "\n");

export interface ObjectPin {
  name: string;
  generation: string;
  size: number;
  sha256: string;
  crc32c: string;
}

export interface Payload {
  size: number;
  sha256: string;
  stream(): Readable;
}

export interface ArchiveStore {
  inspect(name: string): Promise<ObjectPin | null>;
  create(name: string, payload: Payload): Promise<void>;
  read(pin: ObjectPin): Readable;
  list(prefix: string): AsyncIterable<ObjectPin>;
}

export class ArchiveFailure extends Error {
  constructor(readonly kind: "authentication" | "unavailable" | "upload" | "missing" | "generation" | "hash" |
    "manifest" | "local" | "budget", message: string) {
    super(message);
    this.name = "ArchiveFailure";
  }
}

export function archiveError(error: unknown) {
  if (error instanceof ArchiveFailure) return error.kind;
  const code = String((error as { code?: unknown })?.code ?? "");
  if (code === "401" || code === "403") return "authentication";
  if (code === "404") return "missing";
  if (code === "CONTENT_DOWNLOAD_MISMATCH" || code === "FILE_NO_UPLOAD_DELETE") return "hash";
  if (/^5[0-9]{2}$/.test(code) || ["429", "ETIMEDOUT", "ECONNRESET", "EAI_AGAIN", "ENOTFOUND"].includes(code)) {
    return "unavailable";
  }
  return "upload";
}

export function bytesPayload(bytes: Buffer): Payload {
  return { size: bytes.length, sha256: sha256(bytes), stream: () => Readable.from([bytes]) };
}

export function validPin(value: unknown): value is ObjectPin {
  const pin = value as Partial<ObjectPin> | null;
  return !!pin && typeof pin.name === "string" && typeof pin.generation === "string" && GENERATION.test(pin.generation) &&
    Number.isSafeInteger(pin.size) && pin.size! >= 0 && typeof pin.sha256 === "string" && SHA256.test(pin.sha256) &&
    typeof pin.crc32c === "string" && /^[A-Za-z0-9+/]{6}==$/.test(pin.crc32c);
}

export async function checkedDownload(store: ArchiveStore, pin: ObjectPin, sink?: (chunk: Buffer) => Promise<void>) {
  if (!validPin(pin)) throw new ArchiveFailure("manifest", "Invalid object reference");
  const current = await store.inspect(pin.name);
  if (!current) throw new ArchiveFailure("missing", "Referenced object is absent");
  if (current.generation !== pin.generation) throw new ArchiveFailure("generation", "Current object generation changed");
  if (current.size !== pin.size || current.sha256 !== pin.sha256 || current.crc32c !== pin.crc32c) {
    throw new ArchiveFailure("hash", "Object metadata differs from the pinned reference");
  }
  const digest = createHash("sha256");
  let size = 0;
  const remote = store.read(pin);
  for await (const chunk of remote) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    size += bytes.length;
    if (size > pin.size) throw new ArchiveFailure("hash", "Remote content exceeded the expected size");
    digest.update(bytes);
    if (sink) await sink(bytes);
  }
  if (size !== pin.size || digest.digest("hex") !== pin.sha256) {
    throw new ArchiveFailure("hash", "Remote content did not match the expected digest and size");
  }
  const after = await store.inspect(pin.name);
  if (!after) throw new ArchiveFailure("missing", "Referenced object disappeared during verification");
  if (after.generation !== pin.generation) throw new ArchiveFailure("generation", "Object changed during verification");
  if (after.size !== pin.size || after.sha256 !== pin.sha256 || after.crc32c !== pin.crc32c) {
    throw new ArchiveFailure("hash", "Object metadata changed during verification");
  }
}

export async function readRemoteJson(store: ArchiveStore, pin: ObjectPin, limit: number): Promise<unknown> {
  if (pin.size > limit) throw new ArchiveFailure("manifest", "Manifest exceeded the configured bound");
  const parts: Buffer[] = [];
  await checkedDownload(store, pin, async bytes => { parts.push(bytes); });
  try {
    return JSON.parse(Buffer.concat(parts).toString("utf8")) as unknown;
  } catch {
    throw new ArchiveFailure("manifest", "Remote manifest is not valid JSON");
  }
}

export async function createVerified(store: ArchiveStore, name: string, payload: Payload, previous?: ObjectPin,
  timing?: { uploadMs: number | null; readbackMs: number | null }) {
  let pin = await store.inspect(name);
  if (!pin && !previous) {
    try {
      const start = performance.now();
      await store.create(name, payload);
      if (timing) timing.uploadMs = performance.now() - start;
    } catch (error) {
      if (String((error as { code?: unknown }).code) !== "412") throw error;
    }
    pin = await store.inspect(name);
  }
  if (!pin) throw new ArchiveFailure("missing", "Object unavailable after creation or prior verification");
  if (previous && previous.generation !== pin.generation) {
    throw new ArchiveFailure("generation", "Object generation changed since it was first verified");
  }
  if (!validPin(pin) || pin.name !== name || pin.size !== payload.size || pin.sha256 !== payload.sha256 ||
    (previous && previous.crc32c !== pin.crc32c)) {
    throw new ArchiveFailure("hash", "Existing object differs from the local source");
  }
  const start = performance.now();
  await checkedDownload(store, pin);
  if (timing) timing.readbackMs = performance.now() - start;
  return pin;
}

export async function readFileBounded(path: string, limit: number) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const before = await file.stat();
    if (!before.isFile() || before.size > limit) throw new ArchiveFailure("local", "Unexpected local evidence file size or type");
    const bytes = Buffer.alloc(before.size);
    for (let offset = 0; offset < bytes.length;) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) throw new ArchiveFailure("local", "Evidence truncated during the local read");
      offset += bytesRead;
    }
    const after = await file.stat();
    if (bytes.length !== before.size || after.size !== before.size || before.mtimeMs !== after.mtimeMs) {
      throw new ArchiveFailure("local", "Evidence changed during the local read");
    }
    return { bytes, mtime: before.mtime.toISOString() };
  } finally {
    await file.close();
  }
}

export async function syncArchiveDirectory(path: string) {
  const file = await open(path, constants.O_RDONLY | constants.O_DIRECTORY);
  try {
    await file.sync();
  } finally {
    await file.close();
  }
}

export async function saveState(path: string, value: unknown, mode = 0o600) {
  const pending = path + ".tmp";
  const file = await open(pending, constants.O_WRONLY | constants.O_TRUNC | constants.O_CREAT | constants.O_NOFOLLOW, mode);
  try {
    await file.writeFile(jsonBytes(value));
    await file.sync();
  } finally {
    await file.close();
  }
  await rename(pending, path);
  await syncArchiveDirectory(dirname(path));
}

export async function removeTemporary(path: string) {
  await unlink(path).catch(error => {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  });
}
