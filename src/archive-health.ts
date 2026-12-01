import { ArchiveFailure, readFileBounded } from "./archive-store.js";
import type { Condition } from "./monitor-alerts.js";
import type { ArchiveStatus } from "./archive-worker.js";

export interface ArchiveMonitorOptions {
  path: string;
  maxStatusAgeMs: number;
  pendingAgeMs: number;
  maxRemoteBytes: number | null;
}

const alerts = [
  ["authentication", "archive_authentication", "CRITICAL", "Archive credentials were denied", "Verify the dedicated archive identity"],
  ["unavailable", "archive_unavailable", "CRITICAL", "Archive storage is unavailable", "Check provider status and the archive connection"],
  ["upload", "archive_upload_failed", "WARNING", "Archive upload or verification did not finish", "Inspect the worker and retry its archive job"],
  ["missing", "archive_missing", "CRITICAL", "A required archive object is missing", "Review restore references and provider inventory"],
  ["generation", "archive_generation", "CRITICAL", "Archive object generation changed", "Preserve evidence and reconcile the pinned generation"],
  ["hash", "archive_hash", "CRITICAL", "An archive integrity hash differs", "Quarantine the discrepancy and compare the exact object bytes"],
  ["manifest", "archive_manifest", "CRITICAL", "Archive manifest verification failed", "Compare original and remote manifest pins"],
  ["local", "archive_local", "CRITICAL", "Local archive inputs or state could not be verified", "Check spool permissions and the archive state directory"],
  ["budget", "archive_budget", "WARNING", "Archive worker reached a configured resource limit", "Review archive capacity and the configured limits"],
] as const;

const fields = ["eligible", "archived", "remoteVerified", "restoreVerified", "pending", "failed", "quarantined", "partial",
  "acknowledged", "pendingCommit", "activeOrDeferred", "backlogBytes", "remoteBytes", "authenticationFailures", "hashMismatches", "retries"] as const;
const optionalNumbers = ["oldestAgeMs", "growthBytesPerDay", "uploadBytesPerSecond", "readbackMs"] as const;
const times = ["lastSuccessAt", "lastVerifiedAt"] as const;

export async function archiveHealth(settings: ArchiveMonitorOptions, now: number, previousBytes?: number | null) {
  const issues: Condition[] = [];
  const unobserved = new Set<string>();
  const note = (event: string, severity: Condition["severity"], message: string, action: string, metrics: Condition["metrics"] = {}) =>
    issues.push({ event, severity, component: "archive", message, action, metrics });
  let status: ArchiveStatus;
  try {
    const { bytes } = await readFileBounded(settings.path, 16 * 1024);
    const input = JSON.parse(bytes.toString("utf8")) as ArchiveStatus;
    if (input?.version !== 1 || !Number.isFinite(Date.parse(input.at)) || Date.parse(input.at) > now + 10_000 ||
      now - Date.parse(input.at) > settings.maxStatusAgeMs || !input.errors ||
      fields.some(key => !Number.isSafeInteger(input[key]) || input[key] < 0) ||
      optionalNumbers.some(key => input[key] !== null && !Number.isFinite(input[key])) ||
      times.some(key => input[key] !== null && !Number.isFinite(Date.parse(input[key]!)))) {
      throw new ArchiveFailure("local", "Archive worker status could not be trusted");
    }
    const errors = Object.fromEntries(alerts.map(([kind]) => [kind, Number.isSafeInteger(input.errors[kind]) && input.errors[kind]! > 0
      ? input.errors[kind]! : 0]));
    status = { version: 1, at: input.at, errors, available: typeof input.available === "boolean" ? input.available : null,
      ...Object.fromEntries(fields.map(key => [key, input[key]])),
      ...Object.fromEntries(optionalNumbers.map(key => [key, input[key]])),
      ...Object.fromEntries(times.map(key => [key, input[key]])),
    } as ArchiveStatus;
  } catch {
    note("archive_status_unavailable", "CRITICAL", "Independent archive status is missing or stale", "Check the archive worker and local status file");
    for (const [, event] of alerts) unobserved.add(event);
    for (const event of ["archive_backlog_age", "archive_backlog_growing", "archive_capacity", "archive_quarantined"]) unobserved.add(event);
    return { status: null, issues, unobserved };
  }
  for (const [kind, event, severity, message, action] of alerts) {
    const count = status.errors[kind] ?? 0;
    if (count) note(event, severity, message, action, { count });
  }
  if (status.oldestAgeMs !== null && status.oldestAgeMs >= settings.pendingAgeMs) {
    note("archive_backlog_age", "CRITICAL", "Evidence is still unverified beyond the archive delay", "Review backlog, disk and remote errors",
      { oldestAgeMs: status.oldestAgeMs, backlogBytes: status.backlogBytes });
  }
  if (previousBytes != null && status.backlogBytes > previousBytes) {
    note("archive_backlog_growing", "WARNING", "Archive backlog grew since the previous sample", "Compare capture rate and archive throughput",
      { backlogBytes: status.backlogBytes, previousBytes });
  }
  if (settings.maxRemoteBytes !== null && status.remoteBytes >= settings.maxRemoteBytes) {
    note("archive_capacity", "WARNING", "Archive byte warning threshold was reached", "Review projected storage costs and retention policy",
      { remoteBytes: status.remoteBytes, threshold: settings.maxRemoteBytes });
  }
  if (status.quarantined) note("archive_quarantined", "WARNING", "Quarantined evidence requires review", "Use the reconciled inventory and original artifacts",
    { count: status.quarantined });
  return { status, issues, unobserved };
}
