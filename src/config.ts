export const DEFAULT_ENDPOINT = "https://rpc-main.phase.xyz";

export function requireEnv(key: string): string {
  const value = process.env[key]?.trim();
  if (!value) throw new Error("Set " + key + " before starting Phase DataHub");
  return value;
}

export function intEnv(key: string, fallback: number, min: number, max: number): number {
  const raw = process.env[key];
  if (raw === undefined) return fallback;
  const value = /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(key + " must be an integer between " + min + " and " + max);
  }
  return value;
}

export function collectorConfig() {
  return {
    endpoint: process.env.PHASE_RPC_URL ?? DEFAULT_ENDPOINT,
    rpc: {
      concurrency: intEnv("RPC_CONCURRENCY", 1, 1, 8),
      timeoutMs: intEnv("RPC_TIMEOUT_MS", 5_000, 100, 60_000),
      retries: intEnv("RPC_RETRIES", 3, 0, 8),
      backoffBaseMs: intEnv("RPC_BACKOFF_BASE_MS", 500, 10, 60_000),
      backoffMaxMs: intEnv("RPC_BACKOFF_MAX_MS", 12_000, 100, 180_000),
    },
    collector: {
      batchSize: intEnv("COLLECTOR_BATCH_SIZE", 250, 1, 10_000),
      overlapViews: intEnv("COLLECTOR_OVERLAP_VIEWS", 8, 0, 9_999),
      pollIntervalMs: intEnv("COLLECTOR_POLL_MS", 5_000, 250, 600_000),
      catchupIntervalMs: intEnv("COLLECTOR_CATCHUP_MS", 750, 250, 600_000),
      observationGapMs: intEnv("COLLECTOR_OBSERVATION_GAP_MS", 60_000, 1_000, 86_400_000),
      retentionProbeIntervalMs: intEnv("COLLECTOR_RETENTION_PROBE_MS", 900_000, 1_000, 86_400_000),
      headIntervalMs: intEnv("COLLECTOR_HEAD_MS", 30_000, 1_000, 600_000),
    },
  };
}

export function spoolConfig() {
  const warnPercent = intEnv("EVIDENCE_WARNING_PERCENT", 75, 10, 98);
  const criticalPercent = intEnv("EVIDENCE_CRITICAL_PERCENT", 90, 11, 100);
  if (warnPercent >= criticalPercent) throw new Error("Evidence warning threshold must precede critical threshold");
  const version = requireEnv("EVIDENCE_COLLECTOR_VERSION");
  if (!/^[a-z0-9._-]{1,80}$/i.test(version)) throw new Error("Invalid collector version");
  return {
    path: requireEnv("EVIDENCE_SPOOL_DIR"),
    version,
    replayBatchSize: intEnv("EVIDENCE_REPLAY_BATCH_SIZE", 20, 1, 1000),
    limits: {
      maxBytes: intEnv("EVIDENCE_MAX_MIB", 4096, 64, 1_048_576) * 1024 * 1024,
      minFreeBytes: intEnv("EVIDENCE_MIN_FREE_MIB", 2048, 64, 1_048_576) * 1024 * 1024,
      minFreeInodes: intEnv("EVIDENCE_MIN_FREE_INODES", 10_000, 16, 1_000_000_000),
      maxFiles: intEnv("EVIDENCE_MAX_FILES", 200_000, 100, 10_000_000),
      maxPending: intEnv("EVIDENCE_MAX_PENDING", 200, 1, 100_000),
      warnPercent, criticalPercent,
    },
  };
}
