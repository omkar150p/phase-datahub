import { setInterval, clearInterval } from "node:timers";
import { Collector } from "./collector.js";
import { collectorConfig, requireEnv, spoolConfig } from "./config.js";
import { ArchiveDatabase, createPool } from "./database.js";
import { archiveIdentity, DurableCollector } from "./durable-collector.js";
import { EvidenceSpool, EvidenceError } from "./evidence-spool.js";
import { logJson } from "./log.js";
import { PhaseRpc, PHASE_CHAIN_ID, PHASE_GENESIS } from "./phase-rpc.js";

async function main() {
  const stop = new AbortController();
  const finish = () => stop.abort();
  process.once("SIGINT", finish);
  process.once("SIGTERM", finish);

  if (process.platform !== "linux") throw new EvidenceError("binding", "Durable writer requires Linux filesystem semantics");
  const settings = collectorConfig();
  const spoolSettings = spoolConfig();
  const pool = createPool(requireEnv("DATABASE_URL"));
  pool.on("error", () => logJson("error", "postgres_idle_connection_error"));
  let spool: EvidenceSpool | undefined;
  let durable: DurableCollector | undefined;
  let heartbeat: NodeJS.Timeout | undefined;
  try {
    const db = new ArchiveDatabase(pool);
    const rpc = new PhaseRpc(settings.endpoint, settings.rpc, logJson);
    spool = new EvidenceSpool(spoolSettings.path,
      { database: await archiveIdentity(db), endpoint: rpc.endpoint, chainId: PHASE_CHAIN_ID, genesisHash: PHASE_GENESIS },
      spoolSettings.limits);
    await spool.openWriter();
    durable = new DurableCollector(spool, db, settings.collector.observationGapMs, spoolSettings.replayBatchSize, spoolSettings.version);
    await durable.heartbeat();
    const worker = durable;
    heartbeat = setInterval(() => {
      void worker.heartbeat().catch(() => {
        logJson("error", "durable_status_write_failed");
        stop.abort();
        process.exitCode = 1;
      });
    }, 5_000);
    heartbeat.unref();
    await durable.verifyBoundLedger();
    await durable.replay(stop.signal);
    const identity = await durable.perform("identity", null, capture => rpc.getIdentity(stop.signal, capture), stop.signal);
    const sourceId = identity.result.sourceId;
    if (sourceId === null) throw new EvidenceError("binding", "No verified Phase source");
    const collector = new Collector(sourceId, rpc, db, settings.collector, logJson, durable);
    logJson("info", "collector_started", { sourceId, chainId: identity.acquired.chainId });
    await collector.run(stop.signal);
  } catch (error) {
    if (error instanceof EvidenceError && durable) await durable.captureFailed(error);
    if (!stop.signal.aborted) throw error;
  } finally {
    if (heartbeat) clearInterval(heartbeat);
    if (durable) await durable.stop().catch(() => { process.exitCode = 1; });
    try {
      await spool?.close();
    } finally {
      await pool.end();
    }
    logJson("info", "collector_stopped");
  }
}

main().catch((error: unknown) => {
  logJson("error", "collector_fatal", error instanceof EvidenceError ? { kind: error.kind, message: error.message } :
    { code: (error as NodeJS.ErrnoException)?.code ?? "startup_failed" });
  process.exitCode = 1;
});
