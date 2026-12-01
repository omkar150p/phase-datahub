import { GoogleAuth } from "google-auth-library";
import { Storage, type FileMetadata } from "@google-cloud/storage";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { ArchiveFailure, type ArchiveStore, type ObjectPin, type Payload, validPin } from "./archive-store.js";

function fromMetadata(metadata: FileMetadata): ObjectPin {
  // GCS JSON API generations are decimal strings and can exceed JS safe integer precision.
  const pin = {
    name: metadata.name,
    generation: metadata.generation,
    size: Number(metadata.size),
    sha256: metadata.metadata?.sha256,
    crc32c: metadata.crc32c,
  };
  if (!validPin(pin) || metadata.contentEncoding) throw new ArchiveFailure("hash", "Unexpected Cloud Storage object metadata");
  return pin;
}

export class GcsArchiveStore implements ArchiveStore {
  readonly bucket;

  constructor(bucket: string, private readonly auth = new GoogleAuth({
    scopes: ["https://www.googleapis.com/auth/devstorage.read_write"],
  }), private readonly transferTimeoutMs = 900_000, storage = new Storage({
    authClient: auth,
    timeout: 20_000,
    retryOptions: { autoRetry: true, maxRetries: 2, totalTimeout: 45, maxRetryDelay: 4 },
  })) {
    if (!/^[a-z0-9][a-z0-9_.-]{1,220}[a-z0-9]$/.test(bucket)) throw new Error("Invalid archive bucket name");
    this.bucket = storage.bucket(bucket);
  }

  async inspect(name: string) {
    try {
      const [metadata] = await this.bucket.file(name).getMetadata();
      return fromMetadata(metadata);
    } catch (error) {
      if (String((error as { code?: number }).code) === "404") return null;
      throw error;
    }
  }

  async create(name: string, payload: Payload) {
    const resumable = payload.size >= 8 * 1024 * 1024;
    const upload = this.bucket.file(name).createWriteStream({
      resumable,
      ...(resumable ? { chunkSize: 4 * 1024 * 1024 } : {}),
      // Preserve discrepant objects for investigation. The SDK upload validator may attempt cleanup.
      // The worker verifies the complete remote SHA-256 and pinned provider checksum metadata.
      validation: false,
      preconditionOpts: { ifGenerationMatch: 0 },
      metadata: { contentType: "application/octet-stream", metadata: { sha256: payload.sha256, archiveFormat: "1" } },
      timeout: 45_000,
    });
    await pipeline(payload.stream(), upload, { signal: AbortSignal.timeout(this.transferTimeoutMs) });
  }

  read(pin: ObjectPin) {
    // The SDK File constructor converts string generations to Number. Send the exact string on the media request.
    const url = "https://storage.googleapis.com/download/storage/v1/b/" + encodeURIComponent(this.bucket.name) +
      "/o/" + encodeURIComponent(pin.name);
    const auth = this.auth;
    const timeout = this.transferTimeoutMs;
    return Readable.from((async function* () {
      const response = await auth.request<Readable>({
        url, params: { alt: "media", generation: pin.generation, ifGenerationMatch: pin.generation },
        responseType: "stream", signal: AbortSignal.timeout(timeout),
      });
      for await (const chunk of response.data) yield chunk;
    })());
  }

  async *list(prefix: string) {
    for await (const file of this.bucket.getFilesStream({ prefix })) yield fromMetadata(file.metadata);
  }
}
