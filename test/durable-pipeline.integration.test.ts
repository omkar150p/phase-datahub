import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp } from "node:fs/promises";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { saveState } from "../src/archive-store.js";
import { buildApi } from "../src/api.js";
import { Collector } from "../src/collector.js";
import { ArchiveDatabase, createPool, migrate } from "../src/database.js";
import { archiveIdentity, DurableCollector, ingestSegment } from "../src/durable-collector.js";
import { EvidenceSpool, type Binding } from "../src/evidence-spool.js";
import { PHASE_CHAIN_ID, PHASE_GENESIS } from "../src/phase-rpc.js";
import { emptyMonitorMemory, readLocalJson, ReliabilityMonitor } from "../src/reliability-monitor.js";
import { fixtureResult, mockServer, quiet, reply, rpcOptions, wireView } from "./support.js";

const url = process.env.TEST_DATABASE_URL;
const linux = { skip: process.platform !== "linux" || !url, timeout: 90_000 };
const limits = { maxBytes: 128 * 1024 * 1024, maxPending: 25, maxFiles: 200, minFreeBytes: 0,
  minFreeInodes: 16, warnPercent: 75, criticalPercent: 90 };
const tuning = { heartbeatMs: 1000, identityIntervalMs: 5000, viewStaleMs: 750, latestStaleMs: 750,
  finalizedStaleMs: 750, pendingStaleMs: 750, rpcSlowMs: 500, cooldownMs: 1000, repeatMs: 10_000, probeLimit: 20 };
const cadence = { batchSize: 8, overlapViews: 0, pollIntervalMs: 20, catchupIntervalMs: 10,
  observationGapMs: 60_000, retentionProbeIntervalMs: 5000, headIntervalMs: 1000 };

async function setup() {
  const target = new URL(url!);
  assert.ok(["localhost", "127.0.0.1", "::1", "[::1]"].includes(target.hostname));
  const schema = "m141_" + randomUUID().replaceAll("-", "");
  const admin = createPool(url!);
  await admin.query("CREATE SCHEMA " + schema);
  const pool = createPool(url!, "-c search_path=" + schema);
  await migrate(pool);
  const db = new ArchiveDatabase(pool);
  const root = await mkdtemp(join(tmpdir(), "phase-durable-integration-"));
  const path = join(root, "spool");
  const f = { views: [wireView(100)], unavailable: false, invalid: false, chain: "0x3f7", noHead: false };
  const server = await mockServer(({ method, params, id }, res) => {
    if (f.unavailable) { res.destroy(); return; }
    if (f.invalid) { res.end("{invalid"); return; }
    if (method === "eth_chainId") { reply(res, id, f.chain); return; }
    if (method === "phase_getViewRecords") {
      const min = params[0] === null ? 0 : Number(params[0]);
      reply(res, id, f.views.filter(v => v.view >= min).slice(0, Number(params[1])));
      return;
    }
    if (method === "eth_getBlockByNumber") {
      if (f.noHead && params[0] !== "0x0") { reply(res, id, null); return; }
      reply(res, id, fixtureResult(params[0] === "0x0" ? "genesis-block" : String(params[0]) + "-block"));
      return;
    }
    throw new Error("Unexpected mock request");
  });
  const binding: Binding = { database: await archiveIdentity(db), endpoint: server.endpoint,
    chainId: PHASE_CHAIN_ID, genesisHash: PHASE_GENESIS };
  const spool = new EvidenceSpool(path, binding, limits);
  await spool.openWriter();
  const worker = new DurableCollector(spool, db, 60_000, 4, "fixture");
  const rpc = server.rpc();
  const identity = await worker.perform("identity", null, capture => rpc.getIdentity(undefined, capture));
  const sourceId = identity.result.sourceId!;
  const collector = new Collector(sourceId, rpc, db, cadence, quiet, worker);
  const monitor = new ReliabilityMonitor(server.endpoint, path, limits, pool, tuning, 150, 0);
  return { target, schema, root, path, spool, server, rpc, binding, db, pool, worker, monitor, f, collector, sourceId,
    async close() {
      await spool.close();
      await server.close();
      await pool.end();
      await admin.query("DROP SCHEMA " + schema + " CASCADE");
      await admin.end();
    } };
}

test("database write outage leaves accepted receipt pending, alerts independently, and replays exact evidence", linux, async t => {
  const lab = await setup();
  try {
    const prior = await lab.db.checkpoint(lab.sourceId);
    const wall = performance.now();
    const cpu = process.cpuUsage();
    await lab.pool.query("ALTER TABLE consensus_view_observations ADD CONSTRAINT controlled_failure CHECK (view_id<>100)");
    await assert.rejects(lab.collector.pollOnce(), /controlled_failure/);
    assert.deepEqual(await lab.db.checkpoint(lab.sourceId), prior);
    const pending = lab.spool.pending()[0]!;
    const exact = await lab.spool.segment(pending);
    const id = exact.receipts[0]!.intent.receiptId;
    assert.equal(exact.receipts[0]!.bytes.toString().includes('"view":100'), true);
    const counts = await lab.pool.query("SELECT count(*)::int AS n FROM rpc_responses WHERE method='phase_getViewRecords'");
    assert.equal(counts.rows[0]?.n, 0);
    const initial = await lab.monitor.sample(emptyMonitorMemory());
    assert.equal(initial.status.spool.pendingOperations, 1);
    assert.ok(initial.notifications.some(x => x.event === "postgres_write_failure" && x.severity === "CRITICAL"));
    const downPool = createPool(url!, "-c search_path=" + lab.schema);
    await downPool.end();
    const detachedMonitor = new ReliabilityMonitor(lab.server.endpoint, lab.path, limits, downPool, tuning, 150, 0);
    const offline = await detachedMonitor.sample(initial.memory);
    assert.equal(offline.status.database.available, false);
    assert.equal(offline.status.spool.pendingOperations, 1);
    assert.ok(offline.notifications.some(x => x.event === "postgres_unavailable"));
    await lab.pool.query("ALTER TABLE consensus_view_observations DROP CONSTRAINT controlled_failure");
    await lab.worker.replay();
    await lab.worker.heartbeat();
    assert.equal((await lab.db.checkpoint(lab.sourceId)).highViewId, "100");
    const restored = await lab.pool.query(
      "SELECT e.receipt_id,r.response_body FROM evidence_receipts e JOIN rpc_responses r ON r.id=e.raw_response_id WHERE e.receipt_id=$1", [id],
    );
    assert.deepEqual(restored.rows[0]?.response_body, exact.receipts[0]!.bytes);
    assert.equal(lab.spool.pending().length, 0);
    const recovered = await lab.monitor.sample(offline.memory);
    assert.ok(recovered.notifications.some(x => x.event === "postgres_unavailable" && x.severity === "RECOVERY"));
    const again = await lab.monitor.sample(recovered.memory);
    assert.ok(!again.notifications.some(x => x.event === "postgres_unavailable"));
    t.diagnostic("fixture recovery " + JSON.stringify({ elapsedMs: performance.now() - wall,
      cpuMicroseconds: process.cpuUsage(cpu), rssBytes: process.memoryUsage().rss, spoolBytes: again.status.spool.bytes,
      confirmedReceipts: again.status.database.archive?.archivedReceipts }));
  } finally {
    await lab.close();
  }
});

test("ambiguous acknowledgment is idempotent, out-of-order occurrences survive, and equal bytes keep separate receipts", linux, async () => {
  const lab = await setup();
  try {
    lab.f.views = [wireView(103), wireView(101), wireView(103, { signer_count: 1 })];
    const operation = await lab.spool.begin("poll", "0", "fixture");
    const page = await lab.rpc.getViews(null, 8, undefined, operation.capture);
    assert.equal(page.duplicateCount, 1);
    assert.equal(page.outOfOrder, true);
    const segment = await operation.finish();
    const first = await ingestSegment(lab.db, segment, 60_000);
    // The transaction has completed. Simulate loss of the application acknowledgement before writing it locally.
    assert.equal(lab.spool.pending().length, 1);
    await lab.worker.replay();
    assert.deepEqual(await ingestSegment(lab.db, segment, 60_000), first);
    assert.equal((await lab.db.checkpoint(lab.sourceId)).revision, "1");
    const occurrences = await lab.pool.query("SELECT view_id::text,response_index FROM consensus_view_observations ORDER BY response_index");
    assert.deepEqual(occurrences.rows.map(row => row.view_id), ["103", "101", "103"]);
    const another = await lab.spool.begin("poll", "0", "fixture");
    const original = segment.receipts[0]!;
    await another.capture(original.intent, async attempt => {
      await attempt.chunk(original.bytes);
      await attempt.end({ status: 200, outcome: "complete", observedAt: original.outcome.observedAt });
    });
    const distinct = await another.finish();
    assert.notEqual(distinct.receipts[0]!.intent.receiptId, original.intent.receiptId);
    assert.equal(distinct.receipts[0]!.outcome.sha256, original.outcome.sha256);
    await lab.worker.replay();
    assert.equal((await lab.db.checkpoint(lab.sourceId)).revision, "1");
    const stored = await lab.pool.query("SELECT count(*)::int AS n FROM evidence_receipts WHERE response_sha256=$1 AND status='archived'", [original.outcome.sha256]);
    assert.equal(stored.rows[0]?.n, 2);
    await lab.worker.verifyBoundLedger();
    const api = buildApi(lab.pool, lab.server.endpoint, quiet);
    try {
      const list = await api.inject("/v1/consensus/views?limit=1");
      assert.equal(list.statusCode, 200);
      const anotherPage = await api.inject("/v1/consensus/views?limit=1&beforeViewId=" + list.json().page.nextBeforeViewId);
      assert.equal(anotherPage.statusCode, 200);
      const detail = await api.inject("/v1/consensus/views/103");
      assert.equal(detail.statusCode, 200);
      assert.equal(detail.json().view.record.viewId, "103");
    } finally {
      await api.close();
    }
  } finally {
    await lab.close();
  }
});

test("independent monitor separates RPC failure, stagnant views, unavailable heads and recovery", linux, async () => {
  const lab = await setup();
  try {
    await lab.collector.pollOnce();
    const now = Date.now();
    const first = await lab.monitor.sample(emptyMonitorMemory(), now);
    assert.equal(first.status.view.high, "100");
    const flat = await lab.monitor.sample(first.memory, now + 900);
    assert.equal(flat.status.rpc.problem, null);
    assert.ok(flat.notifications.some(x => x.event === "view_stagnation"));
    assert.ok(flat.notifications.some(x => x.event === "finalized_stale"));
    lab.f.unavailable = true;
    const failed = await lab.monitor.sample(flat.memory, now + 1700);
    assert.equal(failed.status.rpc.problem, "network");
    assert.ok(failed.notifications.some(x => x.event === "rpc_unavailable"));
    assert.ok(!failed.notifications.some(x => x.event === "view_stagnation" && x.severity === "RECOVERY"));
    lab.f.unavailable = false;
    lab.f.noHead = true;
    lab.f.views = [wireView(105)];
    const restored = await lab.monitor.sample(failed.memory, now + 2500);
    assert.equal(restored.status.view.high, "105");
    assert.equal(restored.status.latest.problem, "protocol");
    assert.ok(restored.notifications.some(x => x.event === "rpc_unavailable" && x.severity === "RECOVERY"));
    assert.ok(restored.notifications.some(x => x.event === "view_stagnation" && x.severity === "RECOVERY"));
    lab.f.chain = "0x1";
    const wrong = await lab.monitor.sample(restored.memory, now + 7000);
    assert.equal(wrong.status.rpc.problem, "wrong_chain");
    assert.ok(wrong.notifications.some(x => x.event === "wrong_chain_identity"));
  } finally {
    await lab.close();
  }
});

test("monitor CLI reconstructs incident state after a separate process exits", linux, async () => {
  const lab = await setup();
  try {
    const statusFolder = join(lab.root, "monitor");
    await mkdir(statusFolder, { mode: 0o700 });
    const statePath = join(statusFolder, "status.json");
    const script = new URL("../src/monitor-main.js", import.meta.url);
    const env = { ...process.env, MONITOR_STATE_FILE: statePath, MONITOR_DATABASE_URL: lab.pool.options.connectionString,
      EVIDENCE_SPOOL_DIR: lab.path, EVIDENCE_COLLECTOR_VERSION: "fixture", PHASE_RPC_URL: lab.server.endpoint,
      MONITOR_RPC_RETRIES: "0", MONITOR_ALERT_REPEAT_MS: "50000", NOTIFY_SOCKET: "" };
    await lab.worker.stop();
    async function run() {
      const child = spawn(process.execPath, [script.pathname, "--once"], { env, stdio: ["ignore", "pipe", "pipe"] });
      let logs = "";
      child.stderr.on("data", chunk => logs += String(chunk));
      child.stdout.on("data", chunk => logs += String(chunk));
      const [code] = await once(child, "close");
      assert.equal(code, 0, logs);
      return logs;
    }
    assert.match(await run(), /"event":"collector_stopped"/);
    const first = await readLocalJson<{ memory: { incidents: { incidentId: string }[] } }>(statePath);
    const second = await run();
    assert.doesNotMatch(second, /"event":"reliability_alert"/);
    const end = await readLocalJson<typeof first>(statePath);
    assert.deepEqual(end.memory.incidents.map(r => r.incidentId), first.memory.incidents.map(r => r.incidentId));
  } finally {
    await lab.close();
  }
});

test("collector killed after a fully synced receipt replays exactly once and is independently detected", linux, async () => {
  const lab = await setup();
  try {
    await lab.spool.close();
    const spoolModule = new URL("../src/evidence-spool.js", import.meta.url).href;
    const rpcModule = new URL("../src/phase-rpc.js", import.meta.url).href;
    const childCode = `import { EvidenceSpool } from ${JSON.stringify(spoolModule)};
import { PhaseRpc } from ${JSON.stringify(rpcModule)};
const spool=new EvidenceSpool(${JSON.stringify(lab.path)},${JSON.stringify(lab.binding)},${JSON.stringify(limits)});
await spool.openWriter();
const rpc=new PhaseRpc(${JSON.stringify(lab.server.endpoint)},${JSON.stringify(rpcOptions)},()=>{});
const op=await spool.begin("poll","0","fault-fixture");
await rpc.getViews(null,8,undefined,op.capture);
const segment=await op.finish();
await spool.report({at:new Date().toISOString(),pid:process.pid,state:"collecting",lastCommitAt:null,databaseFailures:0,databaseLatencyMs:null,replayed:0});
console.log(segment.sha256);
setInterval(()=>{},1000);`;
    const child = spawn(process.execPath, ["--input-type=module", "-e", childCode], { stdio: ["ignore", "pipe", "pipe"] });
    const exit = once(child, "exit");
    let recordedHash: string;
    try {
      recordedHash = await new Promise<string>((success, reject) => {
        child.stdout.on("data", data => {
          const value = String(data).trim();
          if (/^[a-f0-9]{64}$/.test(value)) success(value);
        });
        child.stderr.on("data", data => reject(new Error(String(data))));
        child.once("exit", () => reject(new Error("Child exited before durable receipt marker")));
      });
      assert.equal((await lab.db.checkpoint(lab.sourceId)).revision, "0");
      const visible = await lab.monitor.sample(emptyMonitorMemory());
      assert.equal(visible.status.collector.alive, true);
      assert.equal(visible.status.spool.pendingOperations, 1);
    } finally {
      child.kill("SIGKILL");
      await exit;
    }
    const lost = await lab.monitor.sample(emptyMonitorMemory());
    assert.ok(lost.notifications.some(event => event.event === "collector_stopped"));
    await lab.spool.openWriter();
    const segment = await lab.spool.segment(lab.spool.pending()[0]!);
    assert.equal(segment.sha256, recordedHash);
    await lab.worker.replay();
    await lab.worker.replay();
    assert.equal((await lab.db.checkpoint(lab.sourceId)).revision, "1");
    const receipt = segment.receipts[0]!;
    const saved = await lab.pool.query("SELECT r.response_body FROM evidence_receipts e JOIN rpc_responses r ON r.id=e.raw_response_id WHERE e.receipt_id=$1",
      [receipt.intent.receiptId]);
    assert.equal(saved.rowCount, 1);
    assert.deepEqual(saved.rows[0]?.response_body, receipt.bytes);
    const live = await lab.monitor.sample(lost.memory);
    assert.ok(live.notifications.some(event => event.event === "collector_stopped" && event.severity === "RECOVERY"));
  } finally {
    await lab.close();
  }
});

test("slow PostgreSQL replay keeps pending receipt stable until successful commit", linux, async t => {
  const lab = await setup();
  try {
    const op = await lab.spool.begin("poll", "0", "fixture");
    await lab.rpc.getViews(null, 8, undefined, op.capture);
    const segment = await op.finish();
    await lab.pool.query(`CREATE FUNCTION lab_slow() RETURNS trigger LANGUAGE plpgsql AS $inner$
      BEGIN PERFORM pg_sleep(0.7); RETURN NEW; END $inner$`);
    await lab.pool.query("CREATE TRIGGER lab_slow BEFORE INSERT ON consensus_view_observations FOR EACH ROW EXECUTE FUNCTION lab_slow()");
    const before = performance.now();
    const replayed = lab.worker.replay();
    let waiting = false;
    for (let i = 0; i < 30; i++) {
      const result = await lab.pool.query("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE wait_event='PgSleep' AND query LIKE '%consensus_view_observations%') AS waiting");
      if (result.rows[0]?.waiting) { waiting = true; break; }
      await new Promise(resolve => setTimeout(resolve, 15));
    }
    assert.ok(waiting);
    assert.equal((await lab.db.checkpoint(lab.sourceId)).revision, "0");
    assert.equal((await lab.spool.segment(lab.spool.pending()[0]!)).sha256, segment.sha256);
    const status = await lab.monitor.sample(emptyMonitorMemory());
    assert.equal(status.status.database.available, true);
    assert.equal(status.status.spool.pendingOperations, 1);
    await replayed;
    t.diagnostic("slow replay fixture " + JSON.stringify({ elapsedMs: performance.now() - before }));
    assert.equal(lab.spool.pending().length, 0);
    assert.equal((await lab.db.checkpoint(lab.sourceId)).revision, "1");
  } finally {
    await lab.close();
  }
});

test("measures comparable direct and durable fixture polls plus replay and independent monitoring", linux, async t => {
  const lab = await setup();
  try {
    const runs = 12;
    const summarize = (values: number[]) => {
      const sorted = [...values].sort((a, b) => a - b);
      return { medianMs: sorted[Math.floor(sorted.length / 2)], p95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1] };
    };
    const direct = new Collector(lab.sourceId, lab.rpc, lab.db, cadence, quiet);
    const baseline: number[] = [], durable: number[] = [], append: number[] = [], sync: number[] = [];
    const baselineCpu = process.cpuUsage();
    for (let i = 0; i < runs; i++) {
      lab.f.views = [wireView(100 + i)];
      const started = performance.now();
      await direct.pollOnce();
      baseline.push(performance.now() - started);
    }
    const baselineCost = process.cpuUsage(baselineCpu);
    const startBytes = (await lab.spool.inventory()).bytes;
    const durableCpu = process.cpuUsage();
    let captureElapsed = 0;
    for (let i = 0; i < runs; i++) {
      lab.f.views = [wireView(112 + i)];
      const started = performance.now();
      await lab.collector.pollOnce();
      durable.push(performance.now() - started);
      const timing = lab.worker.lastCapture!;
      assert.ok(timing.fileSyncs >= 3 && timing.segmentBytes > 0);
      append.push(timing.appendMs);
      sync.push(timing.fileSyncMs);
      captureElapsed += timing.elapsedMs;
    }
    const cost = process.cpuUsage(durableCpu);
    const durableSpoolBytes = (await lab.spool.inventory()).bytes - startBytes;
    const at = await lab.db.checkpoint(lab.sourceId);
    for (let i = 0; i < runs; i++) {
      lab.f.views = [wireView(124 + i)];
      const op = await lab.spool.begin("poll", (BigInt(at.revision) + BigInt(i)).toString(), "benchmark");
      await lab.rpc.getViews(BigInt(124 + i), 8, undefined, op.capture);
      await op.finish();
    }
    assert.equal(lab.spool.pending().length, runs);
    const replayStarted = performance.now();
    await lab.worker.replay();
    const replayMs = performance.now() - replayStarted;
    assert.equal(lab.spool.pending().length, 0);
    const monitorStarted = performance.now();
    const monitor = await lab.monitor.sample(emptyMonitorMemory());
    const monitorMs = performance.now() - monitorStarted;
    assert.equal(monitor.status.database.archive?.view, "135");
    t.diagnostic("durability performance " + JSON.stringify({ runs, direct: summarize(baseline),
      durable: summarize(durable), append: summarize(append), fileSync: summarize(sync),
      meanCaptureCycleMs: captureElapsed / runs,
      replayMs, replayReceiptsPerSecond: runs * 1000 / replayMs, monitorMs,
      baselineCpuMicroseconds: baselineCost, durableCpuMicroseconds: cost,
      rssBytes: process.memoryUsage().rss, durableSpoolBytes, finalPending: lab.spool.pending().length }));
  } finally {
    await lab.close();
  }
});

test("independent disk alerts escalate and admission preserves the checkpoint and retained evidence", linux, async () => {
  const lab = await setup();
  let guarded: EvidenceSpool | undefined;
  try {
    const inventory = await lab.spool.inventory();
    const before = await lab.db.checkpoint(lab.sourceId);
    const warning = new ReliabilityMonitor(lab.server.endpoint, lab.path,
      { ...limits, maxBytes: Math.ceil(inventory.bytes / 0.8) }, lab.pool, tuning, 150, 0);
    const warn = await warning.sample(emptyMonitorMemory());
    assert.ok(warn.notifications.some(alert => alert.event === "disk_pressure" && alert.severity === "WARNING"));
    const criticalLimits = { ...limits, minFreeBytes: Number.MAX_SAFE_INTEGER };
    const critical = new ReliabilityMonitor(lab.server.endpoint, lab.path, criticalLimits, lab.pool, tuning, 150, 0);
    const result = await critical.sample(warn.memory, Date.now() + 2000);
    assert.ok(result.notifications.some(alert => alert.event === "disk_pressure" && alert.severity === "CRITICAL"));
    const original = await lab.spool.segment(inventory.segments[0]!);
    await lab.spool.close();
    guarded = new EvidenceSpool(lab.path, lab.binding, criticalLimits);
    await guarded.openWriter();
    const collector = new Collector(lab.sourceId, lab.rpc, lab.db, cadence, quiet,
      new DurableCollector(guarded, lab.db, 60_000, 4, "pressure-test"));
    await assert.rejects(collector.pollOnce(), /reserve exhausted/);
    assert.deepEqual(await lab.db.checkpoint(lab.sourceId), before);
    assert.equal((await guarded.segment(original.name)).sha256, original.sha256);
    const healthy = await lab.monitor.sample(result.memory, Date.now() + 3000);
    assert.ok(healthy.notifications.some(alert => alert.event === "disk_pressure" && alert.severity === "RECOVERY"));
  } finally {
    await guarded?.close();
    await lab.close();
  }
});

test("the existing monitor preserves archive incidents across a stale worker snapshot and sends one recovery", linux, async () => {
  const lab = await setup();
  try {
    const path = join(lab.root, "archive-status.json");
    const start = Date.now();
    const state = {
      version: 1, at: new Date(start).toISOString(), eligible: 1, archived: 0, remoteVerified: 0, restoreVerified: 0,
      pending: 1, failed: 1, quarantined: 0, partial: 0, acknowledged: 0, pendingCommit: 1, activeOrDeferred: 0,
      backlogBytes: 256, oldestAgeMs: 5000, remoteBytes: 0, growthBytesPerDay: null, uploadBytesPerSecond: null,
      readbackMs: null, lastSuccessAt: null, lastVerifiedAt: null, available: false,
      authenticationFailures: 0, hashMismatches: 0, retries: 1, errors: { unavailable: 1 },
    };
    const monitor = new ReliabilityMonitor(lab.server.endpoint, lab.path, limits, lab.pool, { ...tuning,
      archive: { path, maxStatusAgeMs: 1000, pendingAgeMs: 1000, maxRemoteBytes: null } }, 150, 0);
    await saveState(path, state);
    const outage = await monitor.sample(emptyMonitorMemory(), start);
    assert.equal(outage.status.healthy, false);
    assert.equal(outage.status.archive?.pending, 1);
    assert.ok(outage.notifications.some(x => x.event === "archive_unavailable" && x.severity === "CRITICAL"));
    const stale = await monitor.sample(outage.memory, start + 2000);
    assert.equal(stale.status.archive, null);
    assert.ok(stale.memory.incidents.some(x => x.event === "archive_unavailable"));
    assert.ok(!stale.notifications.some(x => x.event === "archive_unavailable" && x.severity === "RECOVERY"));
    await saveState(path, { ...state, at: new Date(start + 2100).toISOString(), archived: 1, remoteVerified: 1,
      pending: 0, failed: 0, backlogBytes: 0, oldestAgeMs: null, available: true, errors: {} });
    const recovery = await monitor.sample(stale.memory, start + 2100);
    assert.equal(recovery.status.archive?.remoteVerified, 1);
    assert.ok(recovery.notifications.some(x => x.event === "archive_unavailable" && x.severity === "RECOVERY"));
    const repeat = await monitor.sample(recovery.memory, start + 2200);
    assert.ok(!repeat.notifications.some(x => x.event === "archive_unavailable"));
  } finally {
    await lab.close();
  }
});
