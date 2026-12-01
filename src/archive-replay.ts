import { isDeepStrictEqual } from "node:util";
import { join } from "node:path";
import { ArchiveDatabase, createPool } from "./database.js";
import { archiveIdentity, ingestSegment } from "./durable-collector.js";
import { EvidenceSpool } from "./evidence-spool.js";
import { archiveBinding, ARTIFACT } from "./archive-spool.js";
import { ArchiveFailure, readFileBounded, saveState, SHA256, validPin } from "./archive-store.js";
import { parseRecoveryCut, type RecoveryCut } from "./archive-recovery.js";
import type { Pool } from "pg";

async function observedCut(pool: Pool, binding: RecoveryCut["binding"], createdAt: string) {
  const database = new ArchiveDatabase(pool);
  if (await archiveIdentity(database) !== binding.database) {
    throw new ArchiveFailure("local", "Recovery database identity does not match the evidence spool");
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const steps = await client.query<RecoveryCut["migrations"][number]>(
      "SELECT version, name, sha256 FROM schema_migrations ORDER BY version",
    );
    const state = await client.query<NonNullable<RecoveryCut["checkpoint"]>>(
      'SELECT c.revision::text, c.high_view_id::text AS "viewId" FROM collector_checkpoints c JOIN sources s ON s.id=c.source_id WHERE s.endpoint=$1',
      [binding.endpoint],
    );
    const cluster = await client.query<{ id: string }>("SELECT system_identifier::text AS id FROM pg_control_system()");
    const cut = parseRecoveryCut({ version: 1, createdAt, binding, sourceSystemId: cluster.rows[0]?.id,
      migrations: steps.rows, checkpoint: state.rows[0] ?? null });
    await client.query("COMMIT");
    return cut;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export async function writeRecoveryCut(spool: string, url: string, path: string) {
  const binding = await archiveBinding(spool);
  const pool = createPool(url);
  try {
    const cut = await observedCut(pool, binding, new Date().toISOString());
    await saveState(path, cut);
    return cut;
  } finally {
    await pool.end();
  }
}

export async function replayDownloaded(directory: string, url: string, systemId: string) {
  if (!/^[1-9][0-9]{15,19}$/.test(systemId)) throw new ArchiveFailure("local", "Isolated PostgreSQL system ID is required");
  const { bytes } = await readFileBounded(join(directory, "download-verified.json"), 64 * 1024 * 1024);
  const report = JSON.parse(bytes.toString("utf8")) as { cut: unknown; replayOrder: { filename: string; sha256: string }[]; inventory: unknown };
  const cut = parseRecoveryCut(report.cut);
  if (systemId === cut.sourceSystemId) throw new ArchiveFailure("local", "Recovery must target a cluster other than the archive source");
  if (!validPin(report.inventory) || !Array.isArray(report.replayOrder) || report.replayOrder.length > 200_000 ||
    new Set(report.replayOrder.map(item => item?.filename)).size !== report.replayOrder.length ||
    report.replayOrder.some(item => !item || typeof item.filename !== "string" || !ARTIFACT.test(item.filename) || !SHA256.test(item.sha256))) {
    throw new ArchiveFailure("manifest", "Invalid downloaded recovery report");
  }
  const root = join(directory, "spool");
  if (!isDeepStrictEqual(await archiveBinding(root), cut.binding)) throw new ArchiveFailure("manifest", "Recovery spool identity mismatch");
  const pool = createPool(url);
  const database = new ArchiveDatabase(pool);
  const marker = join(directory, "replay-started.json");
  const identity = { systemId, inventory: report.inventory };
  const spool = new EvidenceSpool(root, cut.binding, { maxBytes: 8 * 1064 * 1024 * 1024, maxFiles: 400_000,
    minFreeBytes: 64 * 1024 * 1024, minFreeInodes: 16, maxPending: 200_000, warnPercent: 75, criticalPercent: 90 });
  try {
    const cluster = await pool.query<{ system_identifier: string }>("SELECT system_identifier::text FROM pg_control_system()");
    if (cluster.rows[0]?.system_identifier !== systemId) throw new ArchiveFailure("local", "Unexpected restore cluster");
    const before = await observedCut(pool, cut.binding, cut.createdAt);
    if (!isDeepStrictEqual(before.migrations, cut.migrations)) throw new ArchiveFailure("manifest", "Snapshot migration history mismatch");
    await spool.openWriter();
    try {
      const known = JSON.parse((await readFileBounded(marker, 8192)).bytes.toString("utf8"));
      if (!isDeepStrictEqual(known, identity)) throw new ArchiveFailure("local", "Recovery was started on a different target");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      if (!isDeepStrictEqual(before.checkpoint, cut.checkpoint)) throw new ArchiveFailure("manifest", "Snapshot checkpoint differs from its cutoff");
      await saveState(marker, identity);
    }
    const committed = await pool.query<{ operation_id: string; segment_sha256: string }>(
      "SELECT operation_id, segment_sha256 FROM evidence_operations WHERE endpoint=$1", [cut.binding.endpoint],
    );
    await spool.verifyAcknowledgements(new Map(committed.rows.map(row => [row.operation_id, row.segment_sha256])));
    for (const { filename, sha256 } of report.replayOrder) {
      const segment = await spool.segment(filename);
      if (segment.sha256 !== sha256) throw new ArchiveFailure("hash", "Recovered segment no longer matches the trusted download");
      await ingestSegment(database, segment, 60_000);
      await spool.acknowledge(segment);
    }
    const after = await observedCut(pool, cut.binding, cut.createdAt);
    const result = { replayed: report.replayOrder.length, checkpointBefore: before.checkpoint, checkpointAfter: after.checkpoint };
    await saveState(join(directory, "replay-complete.json"), { ...identity, ...result, at: new Date().toISOString() });
    return result;
  } finally {
    try { await spool.close(); } finally { await pool.end(); }
  }
}
