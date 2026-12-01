import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { chmod, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { test } from "node:test";
import { EvidenceSpool, type Binding, type SpoolLimits } from "../src/evidence-spool.js";
import { updateIncidents, type Condition } from "../src/monitor-alerts.js";
import { progress } from "../src/reliability-monitor.js";
import { PHASE_CHAIN_ID, PHASE_GENESIS } from "../src/phase-rpc.js";

export const testLimits: SpoolLimits = { maxBytes: 128 * 1024 * 1024, maxPending: 40, maxFiles: 200,
  minFreeBytes: 0, minFreeInodes: 16, warnPercent: 75, criticalPercent: 90 };
const linux = { skip: process.platform !== "linux" };
const binding: Binding = { database: "scratch", endpoint: "http://127.0.0.1:9099", chainId: PHASE_CHAIN_ID, genesisHash: PHASE_GENESIS };
const requestBody = "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"eth_chainId\",\"params\":[]}";
const startedAt = "2026-11-29T19:06:51.889Z";
const exact = Buffer.from("{ \"jsonrpc\": \"2.0\", \"id\": 1, \"result\": \"0x3f7\" }\n");
const sha = createHash("sha256").update(exact).digest("hex");

async function scratch() {
  const root = await mkdtemp(join(tmpdir(), "phase-spool-test-"));
  await chmod(root, 0o750);
  return root;
}

test("stable receipt IDs keep distinct equal bodies and verify exact original bytes", linux, async () => {
  const root = await scratch();
  const spool = new EvidenceSpool(root, binding, testLimits);
  await spool.openWriter();
  try {
    const duplicate = new EvidenceSpool(root, binding, testLimits);
    await assert.rejects(duplicate.openWriter(), /already active/);
    const receipts = [];
    for (let i = 0; i < 2; i++) {
      const op = await spool.begin("identity", null, "fixture");
      await op.capture({ method: "eth_chainId", requestBody, ordinal: 1, startedAt }, async attempt => {
        await attempt.chunk(exact.subarray(0, 5));
        await attempt.chunk(exact.subarray(5));
        await attempt.end({ status: 200, observedAt: startedAt, outcome: "complete" });
      });
      const sealed = await op.finish();
      assert.ok(sealed.sealed);
      assert.equal(sealed.incomplete, false);
      assert.equal(sealed.receipts[0]!.outcome.sha256, sha);
      assert.deepEqual(sealed.receipts[0]!.bytes, exact);
      receipts.push(sealed.receipts[0]!.intent.receiptId);
    }
    assert.notEqual(receipts[0], receipts[1]);
    assert.equal((await spool.inventory()).pending.length, 2);
  } finally {
    await spool.close();
  }
});

test("real process kill during an append preserves complete prefix and incomplete attempt", linux, async () => {
  const root = await scratch();
  const file = new URL("../src/evidence-spool.js", import.meta.url).href;
  const code = `import { EvidenceSpool } from ${JSON.stringify(file)};
const spool=new EvidenceSpool(${JSON.stringify(root)},${JSON.stringify(binding)},${JSON.stringify(testLimits)});
await spool.openWriter();
const op=await spool.begin("identity",null,"fixture");
await op.capture({method:"eth_chainId",requestBody:${JSON.stringify(requestBody)},ordinal:1,startedAt:${JSON.stringify(startedAt)}},async a=>{
 await a.chunk(Buffer.from(${JSON.stringify(exact.toString())})); await a.end({status:200,observedAt:${JSON.stringify(startedAt)},outcome:"complete"});
});
await op.capture({method:"eth_getBlockByNumber",requestBody:"{}",ordinal:1,startedAt:${JSON.stringify(startedAt)}},async a=>{
 await a.chunk(Buffer.from("unfinished-body-prefix")); console.log("crash-marker");
 await new Promise(()=>{setInterval(()=>{},1000)});
});`;
  const child = spawn(process.execPath, ["--input-type=module", "-e", code], { stdio: ["ignore", "pipe", "pipe"] });
  const done = once(child, "exit");
  const marker = new Promise<void>((success, reject) => {
    child.stdout.on("data", chunk => { if (String(chunk).includes("crash-marker")) success(); });
    child.stderr.on("data", chunk => reject(new Error(String(chunk))));
    child.once("exit", () => reject(new Error("Child exited before the crash marker")));
  });
  try {
    await marker;
  } finally {
    child.kill("SIGKILL");
    await done;
  }
  const spool = new EvidenceSpool(root, binding, testLimits);
  await spool.openWriter();
  try {
    const name = spool.pending()[0]!;
    const interrupted = await spool.segment(name);
    assert.equal(interrupted.incomplete, true);
    assert.deepEqual(interrupted.receipts[0]!.bytes, exact);
    assert.equal(interrupted.receipts[1]!.outcome.outcome, "cancelled");
    assert.equal(interrupted.receipts[1]!.bytes.toString(), "unfinished-body-prefix");

    const original = await readFile(join(root, name));
    await writeFile(join(root, name), Buffer.concat([original, Buffer.from([0, 1, 2])]));
    const torn = await spool.segment(name);
    assert.equal(torn.incomplete, true);
    assert.equal(torn.receipts.length, 2);
    assert.deepEqual((await readFile(join(root, name))).subarray(0, original.length), original);
  } finally {
    await spool.close();
  }
});

test("sealed corruption blocks acceptance and capacity reserves leave existing files intact", linux, async () => {
  const root = await scratch();
  const spool = new EvidenceSpool(root, binding, testLimits);
  await spool.openWriter();
  try {
    const op = await spool.begin("identity", null, "fixture");
    await op.capture({ method: "eth_chainId", requestBody, ordinal: 1, startedAt }, async attempt => {
      await attempt.chunk(exact);
      await attempt.end({ status: 200, observedAt: startedAt, outcome: "complete" });
    });
    const sealed = await op.finish();
    const full = new EvidenceSpool(root, binding, { ...testLimits, minFreeBytes: Number.MAX_SAFE_INTEGER });
    await spool.close();
    await full.openWriter();
    try {
      await assert.rejects(full.begin("identity", null, "fixture"), /reserve exhausted/);
      assert.equal((await full.inventory()).pending.length, 1);
      const file = join(root, sealed.name);
      const old = await readFile(file);
      let last = 0;
      for (let offset = 0; offset < old.length; offset += 36 + old.readUInt32BE(offset)) last = offset;
      const missingAttempt = Buffer.concat([old.subarray(0, 36 + old.readUInt32BE(0)), old.subarray(last)]);
      await writeFile(file, missingAttempt);
      await assert.rejects(full.segment(sealed.name), /segment digest or receipt count mismatch/);
      old[old.length - 2] = old[old.length - 2]! ^ 2;
      await writeFile(file, old);
      await assert.rejects(full.segment(sealed.name), /digest mismatch/);
      assert.deepEqual(await readFile(file), old);
    } finally {
      await full.close();
    }
  } finally {
    await spool.close();
  }
});

test("alerts persist one incident, respect cooldown, and emit a single observed recovery", () => {
  const bad: Condition = { event: "postgres_unavailable", component: "postgresql", severity: "CRITICAL",
    message: "Unavailable", action: "Inspect service", metrics: {} };
  const first = updateIncidents([], [bad], 1000, 10, 20);
  assert.equal(first.notifications[0]!.severity, "CRITICAL");
  const clone = JSON.parse(JSON.stringify(first.active)) as typeof first.active;
  const repeated = updateIncidents(clone, [bad], 1005, 10, 20);
  assert.equal(repeated.notifications.length, 0);
  const unknown = updateIncidents(repeated.active, [], 1008, 10, 20, new Set([bad.event]));
  assert.equal(unknown.notifications.length, 0);
  const healthy = updateIncidents(unknown.active, [], 1020, 10, 20);
  assert.equal(healthy.notifications[0]!.severity, "RECOVERY");
  assert.equal(healthy.notifications[0]!.incidentId, first.notifications[0]!.incidentId);
  assert.equal(updateIncidents(healthy.active, [], 1030, 10, 20).notifications.length, 0);
  const firstView = progress({ high: null, previousHigh: null, advancedAt: null }, "9007199254740995", 5);
  assert.deepEqual(progress(firstView, "9007199254740994", 15), firstView);
  assert.deepEqual(progress(firstView, "9007199254740996", 20), { high: "9007199254740996", previousHigh: firstView.high, advancedAt: 20 });
});
