import { setTimeout as delay } from "node:timers/promises";
import { intEnv, requireEnv } from "./config.js";
import { GcsArchiveStore } from "./archive-gcs.js";
import { ArchiveWorker } from "./archive-worker.js";
import { archiveError, readFileBounded, sha256, validPin } from "./archive-store.js";
import { publishInventory, readRecoveryCut, recordRestoreVerification, restoreInventory } from "./archive-recovery.js";
import { writeRecoveryCut, replayDownloaded } from "./archive-replay.js";
import { logJson } from "./log.js";

async function main() {
  if (process.platform !== "linux") throw new Error("Archive services require Linux filesystem sync semantics");
  const command = process.argv[2] ?? "run";
  if (command === "cut") {
    await writeRecoveryCut(requireEnv("EVIDENCE_SPOOL_DIR"), requireEnv("ARCHIVE_CUT_DATABASE_URL"), requireEnv("ARCHIVE_CUT_FILE"));
    return;
  }
  if (command === "replay") {
    const result = await replayDownloaded(requireEnv("ARCHIVE_RESTORE_DIR"), requireEnv("ARCHIVE_RESTORE_DATABASE_URL"),
      requireEnv("ARCHIVE_RESTORE_SYSTEM_ID"));
    logJson("info", "archive_replay_verified", result);
    return;
  }
  const bucket = requireEnv("ARCHIVE_BUCKET");
  const transferTimeout = intEnv("ARCHIVE_TRANSFER_TIMEOUT_MS", 900_000, 10_000, 14_400_000);
  const store = new GcsArchiveStore(bucket, undefined, transferTimeout);
  const maxArtifactBytes = intEnv("ARCHIVE_MAX_ARTIFACT_MIB", 128, 8, 1024) * 1024 * 1024;
  if (command === "download") {
    const { bytes } = await readFileBounded(requireEnv("ARCHIVE_TRUSTED_INVENTORY_FILE"), 8192);
    const pin: unknown = JSON.parse(bytes.toString("utf8"));
    if (!validPin(pin)) throw new Error("An operator-trusted pin file is required");
    const report = await restoreInventory(store, pin, requireEnv("ARCHIVE_RESTORE_DIR"), maxArtifactBytes);
    logJson("info", "archive_download_verified", { segments: report.downloadedSegments,
      preservedSeparately: report.preservedSeparately, snapshotBytes: report.downloadedSnapshotBytes });
    return;
  }
  if (!["run", "once", "inventory", "record-restore"].includes(command)) throw new Error("Unknown archive command");
  const config = { spool: requireEnv("EVIDENCE_SPOOL_DIR"), state: requireEnv("ARCHIVE_STATE_DIR"),
    namespace: requireEnv("ARCHIVE_NAMESPACE"), destination: sha256(bucket), maxArtifactBytes,
    maxJobs: intEnv("ARCHIVE_MAX_JOBS", 200_000, 1, 200_000), batch: intEnv("ARCHIVE_BATCH", 30, 1, 1000),
    recheckMs: intEnv("ARCHIVE_RECHECK_MS", 86_400_000, 1000, 30 * 86_400_000) };
  const worker = await ArchiveWorker.open(config, store);
  try {
    if (command === "record-restore") {
      await recordRestoreVerification(worker, store, requireEnv("ARCHIVE_RESTORE_PROOF_FILE"), requireEnv("ARCHIVE_RESTORE_PROOF_SHA256"));
      return;
    }
    if (command === "inventory") {
      const cut = await readRecoveryCut(requireEnv("ARCHIVE_CUT_FILE"));
      const result = await publishInventory(worker, store, cut, requireEnv("ARCHIVE_SNAPSHOT_FILE"));
      process.stdout.write(JSON.stringify(result.pin) + "\n");
      return;
    }
    const stop = new AbortController();
    for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => stop.abort());
    const interval = intEnv("ARCHIVE_INTERVAL_MS", 5_000, 500, 3_600_000);
    while (!stop.signal.aborted) {
      const status = await worker.sample(stop.signal);
      logJson("info", "archive_sample", { pending: status.pending, remoteVerified: status.remoteVerified,
        failed: status.failed, quarantined: status.quarantined, oldestAgeMs: status.oldestAgeMs });
      if (command === "once") {
        if (status.failed) process.exitCode = 1;
        break;
      }
      await delay(interval, undefined, { signal: stop.signal });
    }
  } finally {
    await worker.close();
  }
}

main().catch(error => {
  if ((error as Error)?.name === "AbortError") return;
  logJson("error", "archive_process_failed", { kind: archiveError(error) });
  process.exitCode = 1;
});
