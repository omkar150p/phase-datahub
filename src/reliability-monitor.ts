import { archiveHealth, type ArchiveMonitorOptions } from "./archive-health.js";
import { constants } from "node:fs";
import { open, statfs } from "node:fs/promises";
import { join } from "node:path";
import type { Pool } from "pg";
import { transaction } from "./database.js";
import { EvidenceSpool, EvidenceError, type Binding, type SpoolLimits } from "./evidence-spool.js";
import { type ActiveIncidents, type Condition, type Severity, updateIncidents } from "./monitor-alerts.js";
import { PhaseRpc, PHASE_CHAIN_ID, PHASE_GENESIS, RpcError, type Head, type ViewPage } from "./phase-rpc.js";

interface Progress {
  high: string | null;
  previousHigh: string | null;
  advancedAt: number | null;
}

interface HeadState extends Progress {
  result: Head | null;
  lastSuccessAt: number | null;
  problem: string | null;
}

interface Contact {
  lastSuccessAt: number | null;
  lastFailureAt: number | null;
  consecutiveFailures: number;
  timeouts: number;
  retries: number;
  validationFailures: number;
  latencyMs: number | null;
  problem: string | null;
  identityCheckedAt: number | null;
}

export interface MonitorMemory {
  previousArchiveBytes?: number | null;
  rpc: Contact;
  view: Progress;
  latest: HeadState;
  finalized: HeadState;
  committedView: Progress;
  incidents: ActiveIncidents;
  previousPending: number | null;
  previousAcknowledged: number | null;
  previousSampleAt: number | null;
  previousReplayed: number | null;
  auditOffset: number;
  pendingIds?: string[];
  missingIds?: string[];
}

const empty = (): Progress => ({ high: null, previousHigh: null, advancedAt: null });
const emptyHead = (): HeadState => ({ ...empty(), result: null, lastSuccessAt: null, problem: null });

export function emptyMonitorMemory(): MonitorMemory {
  return { rpc: { lastSuccessAt: null, lastFailureAt: null, consecutiveFailures: 0, timeouts: 0,
    retries: 0, validationFailures: 0, latencyMs: null, problem: null, identityCheckedAt: null },
    view: empty(), latest: emptyHead(), finalized: emptyHead(), committedView: empty(), incidents: [],
    previousPending: null, previousAcknowledged: null, previousSampleAt: null, previousReplayed: null, auditOffset: 0, pendingIds: [], missingIds: [] };
}

export interface MonitorThresholds {
  archive?: ArchiveMonitorOptions;
  heartbeatMs: number;
  identityIntervalMs: number;
  viewStaleMs: number;
  latestStaleMs: number;
  finalizedStaleMs: number;
  pendingStaleMs: number;
  rpcSlowMs: number;
  cooldownMs: number;
  repeatMs: number;
  probeLimit: number;
  alertLevels?: Record<string, Exclude<Severity, "RECOVERY">>;
}

export interface CollectorStatus {
  at: string;
  pid: number;
  state: string;
  lastCommitAt: string | null;
  databaseFailures: number;
  captureFailure?: string | null;
  captureTiming?: { appendMs: number; fileSyncMs: number; fileSyncs: number; segmentBytes: number; elapsedMs: number } | null;
  databaseLatencyMs: number | null;
  replayed: number;
}

interface DatabaseState {
  archiveId: string;
  revision: string | null;
  view: string | null;
  lastSuccessfulViewIngestion: string | null;
  candidateGaps: number;
  archivedReceipts: number;
  unresolvedReceipts: number;
  operations: number;
  lastOperationAt: string | null;
}

function sanitizedError(error: unknown) {
  if (error instanceof RpcError) return error.message.startsWith("RPC does not match")
    ? "wrong_chain" : error.kind;
  if (error instanceof EvidenceError) return error.kind;
  const code = (error as NodeJS.ErrnoException)?.code;
  return typeof code === "string" && /^[A-Z0-9_]{1,25}$/.test(code) ? code : "unavailable";
}

export function progress(previous: Progress, value: string | null, now: number): Progress {
  if (value === null || (previous.high !== null && BigInt(value) <= BigInt(previous.high))) return previous;
  return { previousHigh: previous.high, high: value, advancedAt: now };
}

export async function readLocalJson<T>(path: string): Promise<T> {
  const safe = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const stat = await safe.stat();
    if (!stat.isFile() || stat.size > 2 * 1024 * 1024) throw new Error("Unsafe local state file");
    return JSON.parse(await safe.readFile("utf8")) as T;
  } finally {
    await safe.close();
  }
}

function isCollectorAlive(status: CollectorStatus | null, now: number, timeout: number) {
  if (!status || status.state === "stopped" || !Number.isSafeInteger(status.pid) || status.pid <= 0 ||
      !Number.isFinite(Date.parse(status.at)) || now - Date.parse(status.at) > timeout) return false;
  try {
    process.kill(status.pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

async function readDatabase(pool: Pool, endpoint: string): Promise<DatabaseState> {
  return transaction(pool, async client => {
    await client.query("SET LOCAL statement_timeout='2500ms'");
    const result = await client.query(
      `WITH src AS (SELECT id FROM sources WHERE endpoint=$1 AND chain_id=$2 AND genesis_hash=$3),
         operations AS (SELECT operation_id,recorded_at FROM evidence_operations WHERE endpoint=$1)
       SELECT (SELECT archive_id FROM evidence_archive_identity) AS "archiveId",
         c.revision,c.high_view_id::text AS view,c.last_success_at AS "lastSuccessfulViewIngestion",
         (SELECT count(*)::int FROM view_gaps WHERE source_id=src.id AND superseded_at IS NULL
          AND state='candidate_sequence_gap') AS "candidateGaps",
         (SELECT count(*)::int FROM evidence_receipts e JOIN operations o USING(operation_id) WHERE e.status='archived') AS "archivedReceipts",
         (SELECT count(*)::int FROM evidence_receipts e JOIN operations o USING(operation_id) WHERE e.status='unresolved') AS "unresolvedReceipts",
         (SELECT count(*)::int FROM operations) AS operations,
         (SELECT max(recorded_at) FROM operations) AS "lastOperationAt"
       FROM (VALUES(1)) anchor(id) LEFT JOIN src ON true LEFT JOIN collector_checkpoints c ON c.source_id=src.id`,
      [endpoint, PHASE_CHAIN_ID, PHASE_GENESIS],
    );
    if (result.rowCount !== 1 || !result.rows[0]?.archiveId) throw new Error("Missing archive identity");
    return result.rows[0] as DatabaseState;
  }, "read");
}

export class ReliabilityMonitor {
  readonly #rpc: PhaseRpc;
  #retryDelta = 0;
  #timeoutDelta = 0;

  constructor(readonly endpoint: string, readonly spoolPath: string, readonly limits: SpoolLimits,
    readonly database: Pool, readonly thresholds: MonitorThresholds, timeoutMs: number, retries: number) {
    this.#rpc = new PhaseRpc(endpoint, { concurrency: 1, timeoutMs, retries, backoffBaseMs: 500, backoffMaxMs: 5_000 },
      (_level, event, fields) => {
        if (event !== "rpc_error") return;
        if (fields?.willRetry) this.#retryDelta++;
        if (fields?.kind === "timeout") this.#timeoutDelta++;
      });
  }

  async sample(previous: MonitorMemory, now = Date.now()) {
    const memory: MonitorMemory = structuredClone(previous);
    const issues: Condition[] = [];
    const note = (event: string, severity: Condition["severity"], component: string, message: string, action: string,
      metrics: Condition["metrics"] = {}) => issues.push({ event, severity: this.thresholds.alertLevels?.[event] ?? severity,
      component, message, action, metrics });
    let db: DatabaseState | null = null;
    let dbProblem: string | null = null;
    let binding: Binding | null = null;
    let collector: CollectorStatus | null = null;
    try {
      db = await readDatabase(this.database, this.endpoint);
      memory.committedView = progress(memory.committedView, db.view, now);
    } catch (error) {
      dbProblem = sanitizedError(error);
      note("postgres_unavailable", "CRITICAL", "postgresql", "Database health query failed", "Check private PostgreSQL service and monitor reader privileges", { reason: dbProblem });
    }
    try {
      collector = await readLocalJson<CollectorStatus>(join(this.spoolPath, "collector-status.json"));
    } catch {}
    const alive = isCollectorAlive(collector, now, this.thresholds.heartbeatMs);
    if (!alive) note("collector_stopped", "CRITICAL", "collector", "Collector heartbeat or process is unavailable", "Inspect collector service and capture errors");
    else if (collector?.state === "database_error") {
      note("postgres_write_failure", "CRITICAL", "collector", "Collector reported a database write failure", "Check database logs and wait for bounded replay",
        { failures: collector.databaseFailures });
    }
    if (collector?.state === "capture_error" || collector?.captureFailure) {
      note("durable_capture_failed", "CRITICAL", "collector", "Collector stopped accepting unsafe evidence", "Preserve the spool and inspect the capture error before restart");
    }

    let spool: Awaited<ReturnType<EvidenceSpool["inventory"]>> | null = null;
    let freeBytes: number | null = null;
    let freeInodes: number | null = null;
    let corrupt = 0;
    let incomplete = 0;
    let pendingReceipts = 0;
    let sampledSegments = 0;
    try {
      const disk = await statfs(this.spoolPath);
      freeBytes = disk.bavail * disk.bsize;
      freeInodes = disk.files > 0 ? disk.ffree : null;
      binding = await EvidenceSpool.bindingStatus(this.spoolPath);
      if (binding.endpoint !== this.endpoint || binding.chainId !== PHASE_CHAIN_ID || binding.genesisHash !== PHASE_GENESIS ||
          (db && db.archiveId !== binding.database)) {
        throw new EvidenceError("binding", "Monitor archive and spool identity differ");
      }
      const reader = new EvidenceSpool(this.spoolPath, binding, this.limits);
      spool = await reader.inventory();
      const inspectPending = spool.pending.slice(0, Math.min(this.limits.maxPending, 256));
      const names = new Set(spool.segments.map(name => name.slice(0, 36)));
      const ids = new Set([...(memory.pendingIds ?? []), ...(memory.missingIds ?? [])]);
      memory.missingIds = [...ids].filter(id => !names.has(id)).slice(0, 256);
      memory.pendingIds = inspectPending.map(name => name.slice(0, 36));
      if (memory.missingIds.length) note("unexpected_receipt_deletion", "CRITICAL", "spool",
        "A previously observed pending segment is missing", "Stop new ingestion and preserve the spool inventory",
        { missing: memory.missingIds.length });
      const inspection = new Set(inspectPending);
      const bounded = Math.min(spool.segments.length, 12);
      for (let i = 0; i < bounded; i++) inspection.add(spool.segments[(memory.auditOffset + i) % spool.segments.length]!);
      memory.auditOffset = spool.segments.length ? (memory.auditOffset + bounded) % spool.segments.length : 0;

      const pendingSet = new Set(inspectPending);
      for (const name of inspection) {
        try {
          const segment = await reader.segment(name);
          sampledSegments++;
          if (pendingSet.has(name)) pendingReceipts += segment.receipts.length;
          if (segment.incomplete && (!alive || now - Date.parse(segment.header.createdAt) > this.thresholds.heartbeatMs)) incomplete++;
        } catch (error) {
          if (sanitizedError(error) !== "ENOENT") corrupt++;
        }
      }
      if (corrupt || spool.orphans || (memory.previousAcknowledged !== null && spool.acknowledged < memory.previousAcknowledged)) {
        note("spool_integrity", "CRITICAL", "spool", "Evidence failed integrity or presence checks", "Hold collection, preserve all spool files and compare DB receipt links",
          { corrupt, orphans: spool.orphans, acknowledged: spool.acknowledged });
      }
      if (incomplete || spool.interrupted) {
        note("spool_incomplete", "WARNING", "spool", "Interrupted spool artifacts remain", "Investigate retained open segments and replay dispositions", { incomplete, temporary: spool.interrupted });
      }
      if (db && (spool.acknowledged > db.operations || db.operations > spool.acknowledged + spool.pending.length)) {
        note("spool_database_mismatch", "CRITICAL", "spool", "Local acknowledgement and database ledger counts disagree", "Compare receipt IDs on the bound database",
          { acknowledged: spool.acknowledged, operations: db.operations });
      }
    } catch (error) {
      const reason = sanitizedError(error);
      note("spool_unavailable", "CRITICAL", "spool", "Independent spool inspection failed", "Verify path, permissions, filesystem and archive identity", { reason });
    }

    const pressure = spool ? 100 * Math.max(spool.bytes / this.limits.maxBytes, spool.files / this.limits.maxFiles) : null;
    if (freeBytes !== null && (freeBytes <= this.limits.minFreeBytes || (freeInodes !== null && freeInodes <= this.limits.minFreeInodes) ||
        (pressure !== null && pressure >= this.limits.criticalPercent))) {
      note("disk_pressure", "CRITICAL", "spool", "Disk or spool headroom is critical", "Pause new collection and preserve pending receipts", { freeBytes, freeInodes, pressure });
    } else if (pressure !== null && pressure >= this.limits.warnPercent) {
      note("disk_pressure", "WARNING", "spool", "Spool has reached warning threshold", "Arrange approved capacity or retention", { freeBytes, pressure });
    }
    if (spool?.pending.length) {
      const old = spool.oldestPendingMs === null ? 0 : Math.max(0, now - spool.oldestPendingMs);
      if (old >= this.thresholds.pendingStaleMs) note("replay_stalled", "CRITICAL", "spool", "Pending evidence has exceeded the replay age threshold",
        "Check archive connection and replay diagnostics", { oldestPendingAgeMs: old, pending: spool.pending.length });
      if (spool.pending.length > (memory.previousPending ?? Infinity) || pendingReceipts >= this.limits.maxPending) {
        note("receipt_backlog", "WARNING", "spool", "Uncommitted evidence is accumulating", "Check replay throughput and disk headroom",
          { pending: spool.pending.length, pendingReceipts });
      }
    }

    const start = performance.now();
    let viewPage: ViewPage | null = null;
    let rpcProblem: string | null = null;
    const heads = ["latest", "finalized"] as const;
    this.#retryDelta = 0;
    this.#timeoutDelta = 0;
    try {
      if (memory.rpc.identityCheckedAt === null || now - memory.rpc.identityCheckedAt >= this.thresholds.identityIntervalMs ||
          memory.rpc.problem === "wrong_chain") {
        await this.#rpc.getIdentity();
        memory.rpc.identityCheckedAt = now;
      }
      const candidates = [memory.view.high, db?.view].filter((v): v is string => v !== undefined && v !== null);
      const cursor = candidates.reduce((v, high) => BigInt(high) > v ? BigInt(high) : v, 0n);
      viewPage = await this.#rpc.getViews(candidates.length ? cursor > 8n ? cursor - 8n : 0n : null, this.thresholds.probeLimit);
      memory.view = progress(memory.view, viewPage.result.at(-1)?.viewId ?? null, now);
      memory.rpc.lastSuccessAt = now;
      memory.rpc.consecutiveFailures = 0;
      for (const tag of heads) {
        try {
          const { result } = await this.#rpc.getHead(tag);
          memory[tag] = { ...progress(memory[tag], result.height, now), result, lastSuccessAt: now, problem: null };
        } catch (error) {
          const reason = sanitizedError(error);
          memory[tag].problem = reason;
          if (reason === "protocol") memory.rpc.validationFailures++;
          note(tag + "_unavailable", "WARNING", "rpc", "Source head query failed", "Check the endpoint and reevaluate head freshness", { reason });
        }
      }
    } catch (error) {
      rpcProblem = sanitizedError(error);
      memory.rpc.lastFailureAt = now;
      memory.rpc.consecutiveFailures++;
      if (rpcProblem === "protocol" || rpcProblem === "wrong_chain") memory.rpc.validationFailures++;
      if (rpcProblem === "wrong_chain") memory.rpc.identityCheckedAt = null;
      note(rpcProblem === "wrong_chain" ? "wrong_chain_identity" : "rpc_unavailable", "CRITICAL", "rpc",
        "Independent source probe failed", "Verify network, configured Phase source and identity", { reason: rpcProblem });
    }
    memory.rpc.problem = rpcProblem;
    memory.rpc.latencyMs = performance.now() - start;
    memory.rpc.retries += this.#retryDelta;
    memory.rpc.timeouts += this.#timeoutDelta;
    if (!rpcProblem && memory.rpc.latencyMs >= this.thresholds.rpcSlowMs) note("rpc_slow", "WARNING", "rpc", "Independent probe cycle is slow",
      "Review source latency and configured probe interval", { latencyMs: memory.rpc.latencyMs });
    if (!rpcProblem && memory.view.advancedAt !== null && now - memory.view.advancedAt >= this.thresholds.viewStaleMs) {
      note("view_stagnation", "WARNING", "views", "Sampled view high has not advanced", "Compare RPC view progression with committed freshness");
    }
    for (const tag of heads) {
      const state = memory[tag];
      const limit = tag === "latest" ? this.thresholds.latestStaleMs : this.thresholds.finalizedStaleMs;
      if (!rpcProblem && !state.problem && state.advancedAt !== null && now - state.advancedAt >= limit) {
        note(tag + "_stale", "WARNING", "heads", "Source head height has not advanced", "Compare head timestamps with other source observations");
      }
    }
    if (db && memory.committedView.advancedAt !== null && now - memory.committedView.advancedAt >= this.thresholds.viewStaleMs &&
        memory.view.high && db.view && BigInt(memory.view.high) > BigInt(db.view)) {
      note("ingestion_stale", "CRITICAL", "collector", "Sampled view high is advancing beyond the database", "Check replay and PostgreSQL transaction status");
    }

    const elapsed = memory.previousSampleAt === null ? 0 : Math.max(0, now - memory.previousSampleAt);
    const replayRate = collector && elapsed && memory.previousReplayed !== null && collector.replayed >= memory.previousReplayed
      ? (collector.replayed - memory.previousReplayed) * 1_000 / elapsed : null;
    memory.previousPending = spool?.pending.length ?? memory.previousPending;
    memory.previousAcknowledged = spool?.acknowledged ?? memory.previousAcknowledged;
    memory.previousSampleAt = now;
    memory.previousReplayed = collector?.replayed ?? memory.previousReplayed;
    const unobserved = new Set<string>();
    if (rpcProblem) for (const key of ["rpc_slow", "view_stagnation", "latest_unavailable", "finalized_unavailable", "latest_stale", "finalized_stale"]) unobserved.add(key);
    for (const tag of heads) if (memory[tag].problem) unobserved.add(tag + "_stale");
    if (!db || rpcProblem) unobserved.add("ingestion_stale");
    if (!spool) for (const key of ["spool_integrity", "spool_incomplete", "spool_database_mismatch", "receipt_backlog", "replay_stalled", "unexpected_receipt_deletion"]) unobserved.add(key);
    if (freeBytes === null) unobserved.add("disk_pressure");
    const archive = this.thresholds.archive ? await archiveHealth(this.thresholds.archive, now, memory.previousArchiveBytes) : null;
    if (archive) {
      for (const condition of archive.issues) note(condition.event, condition.severity, condition.component, condition.message, condition.action, condition.metrics);
      for (const event of archive.unobserved) unobserved.add(event);
      if (archive.status) memory.previousArchiveBytes = archive.status.backlogBytes;
    }
    const events = updateIncidents(memory.incidents, issues, now, this.thresholds.cooldownMs, this.thresholds.repeatMs, unobserved);
    memory.incidents = events.active;
    return { memory, notifications: events.notifications, status: {
      at: new Date(now).toISOString(), healthy: !issues.some(condition => condition.severity === "CRITICAL"),
      collector: { alive, state: collector?.state ?? null, lastCommitAt: collector?.lastCommitAt ?? null,
        captureTiming: collector?.captureTiming ?? null, databaseLatencyMs: collector?.databaseLatencyMs ?? null, databaseFailures: collector?.databaseFailures ?? null, replayRate },
      rpc: memory.rpc, view: { ...memory.view, committed: memory.committedView,
        latestObserved: viewPage?.occurrences.at(-1)?.record.viewId ?? null, wireCount: viewPage?.wireCount ?? null,
        duplicateCount: viewPage?.duplicateCount ?? null, outOfOrder: viewPage?.outOfOrder ?? null,
        sampleLimitReached: viewPage?.wireCount === this.thresholds.probeLimit },
      latest: memory.latest, finalized: memory.finalized, database: { available: db !== null, problem: dbProblem, archive: db },
      spool: { available: spool !== null, bytes: spool?.bytes ?? null, files: spool?.files ?? null,
        pendingOperations: spool?.pending.length ?? null, sampledPendingReceipts: spool ? pendingReceipts : null,
        sampledSegments, oldestPendingAtMs: spool?.oldestPendingMs ?? null, localAcknowledgements: spool?.acknowledged ?? null,
        freeBytes, freeInodes, corrupt, incomplete, pressure },
      ...(archive ? { archive: archive.status } : {}),
      incidents: events.active,
    } };
  }
}
