import { spawn } from "node:child_process";
import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { ArchiveFailure, readFileBounded, sha256, SHA256, UUID } from "./archive-store.js";
import { EvidenceError, EvidenceSpool, readSegment, type Binding, type Segment } from "./evidence-spool.js";
import { PHASE_CHAIN_ID, PHASE_GENESIS } from "./phase-rpc.js";

export const ARTIFACT = /^([0-9a-f-]{36})\.(seg|open)$/;
export type EvidenceClass = "valid" | "partial" | "quarantined";

export interface EvidenceSummary {
  filename: string;
  segmentId: string;
  classification: EvidenceClass;
  commitment: "operation_acknowledged" | "pending" | "unknown";
  receiptCount: number | null;
  firstReceiptId: string | null;
  lastReceiptId: string | null;
  unresolvedTransportReceipts: number | null;
  creationAt: string | null;
  fileModifiedAt: string;
  sealedAt: null;
  collectorVersion: string | null;
  receiptFormat: number | null;
  expectedRevision: string | null;
  acknowledgementAt: string | null;
  diagnostic: "invalid_segment" | "invalid_acknowledgement" | "incomplete_segment" | null;
}

export function validArchiveBinding(binding: Binding) {
  if (!binding || !UUID.test(binding.database) || binding.chainId !== PHASE_CHAIN_ID || binding.genesisHash !== PHASE_GENESIS) {
    throw new ArchiveFailure("local", "Invalid Phase spool identity");
  }
  let endpoint: URL;
  try { endpoint = new URL(binding.endpoint); } catch { throw new ArchiveFailure("local", "Invalid source identity"); }
  if (!["http:", "https:"].includes(endpoint.protocol) || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new ArchiveFailure("local", "Spool endpoint contains unsupported metadata");
  }
  return binding;
}

export async function archiveBinding(root: string) {
  const info = await lstat(root);
  if (!isAbsolute(root) || resolve(root) !== root || await realpath(root) !== root || !info.isDirectory() || (info.mode & 0o027)) {
    throw new ArchiveFailure("local", "Unsafe evidence directory");
  }
  return validArchiveBinding(await EvidenceSpool.bindingStatus(root));
}

export function archivePrefix(namespace: string, binding: Binding) {
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(namespace)) throw new Error("Invalid archive namespace");
  validArchiveBinding(binding);
  return [namespace, "v1", "chain-" + binding.chainId, binding.genesisHash.slice(2),
    sha256(binding.endpoint + "\n" + binding.database)].join("/") + "/";
}

export async function tryLock(path: string, writable = false) {
  const file = await open(path, (writable ? constants.O_CREAT | constants.O_RDWR : constants.O_RDONLY) | constants.O_NOFOLLOW, 0o600);
  try {
    if (!(await file.stat()).isFile()) throw new ArchiveFailure("local", "Unsafe lock file");
    const result = await new Promise<number | null>((success, reject) => {
      const lock = spawn("/usr/bin/flock", ["--nonblock", "3"], { stdio: ["ignore", "ignore", "ignore", file.fd] });
      lock.once("error", reject);
      lock.once("exit", success);
    });
    if (result === 0) return file;
    if (result !== 1) throw new ArchiveFailure("local", "Could not check the archive lock");
    await file.close();
    return null;
  } catch (error) {
    await file.close();
    throw error;
  }
}

async function readAck(path: string) {
  try {
    const { bytes } = await readFileBounded(path, 1024);
    const ack: unknown = JSON.parse(bytes.toString("utf8"));
    if (!ack || typeof ack !== "object" || !("sha256" in ack) || typeof ack.sha256 !== "string" || !SHA256.test(ack.sha256) ||
        !("at" in ack) || typeof ack.at !== "string" || !Number.isFinite(Date.parse(ack.at))) return false;
    return { sha256: ack.sha256, at: ack.at };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    if (error instanceof SyntaxError || error instanceof ArchiveFailure) return false;
    throw error;
  }
}

export async function readSpoolArtifact(root: string, filename: string, binding: Binding, limit: number) {
  const match = ARTIFACT.exec(filename);
  if (!match?.[1] || !UUID.test(match[1])) throw new ArchiveFailure("local", "Invalid segment filename");
  const id = match[1];
  const ackPath = join(root, id + ".ack");
  let ack = await readAck(ackPath);
  const lock = match[2] === "open" && !ack ? await tryLock(join(root, "writer.lock")) : undefined;
  if (lock === null) return null;
  try {
    if (match[2] === "open") {
      try {
        await lstat(join(root, id + ".seg"));
        return null;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    }
    const { bytes, mtime } = await readFileBounded(join(root, filename), limit);
    ack = await readAck(ackPath);
    const hash = sha256(bytes);
    let segment: Segment | null = null;
    let diagnostic: EvidenceSummary["diagnostic"] = null;
    try { segment = readSegment(bytes, filename, binding); } catch (error) {
      if (!(error instanceof EvidenceError)) throw error;
      diagnostic = "invalid_segment";
    }
    if (ack === false || (ack && ack.sha256 !== hash)) diagnostic = "invalid_acknowledgement";
    const classification = diagnostic ? "quarantined" : segment?.incomplete ? "partial" : "valid";
    if (classification === "partial") diagnostic = "incomplete_segment";
    const summary: EvidenceSummary = {
      filename, segmentId: id, classification, commitment: classification === "quarantined" ? "unknown" :
        ack ? "operation_acknowledged" : "pending",
      receiptCount: segment?.receipts.length ?? null,
      firstReceiptId: segment?.receipts[0]?.intent.receiptId ?? null,
      lastReceiptId: segment?.receipts.at(-1)?.intent.receiptId ?? null,
      unresolvedTransportReceipts: segment?.receipts.filter(receipt => receipt.outcome.outcome !== "complete").length ?? null,
      creationAt: segment?.header.createdAt ?? null, fileModifiedAt: mtime, sealedAt: null,
      collectorVersion: segment?.header.collectorVersion ?? null, receiptFormat: segment?.header.version ?? null,
      expectedRevision: segment?.header.revision ?? null, acknowledgementAt: ack ? ack.at : null, diagnostic,
    };
    return { bytes, summary };
  } finally {
    await lock?.close();
  }
}
