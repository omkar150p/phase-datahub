import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { test, type TestContext } from "node:test";
import { ArchiveWorker, segmentKeys, STATUS_FILE } from "../src/archive-worker.js";
import { archiveHealth } from "../src/archive-health.js";
import { archivePrefix } from "../src/archive-spool.js";
import { bytesPayload, checkedDownload, createVerified, sha256, type ArchiveStore, type ObjectPin, type Payload } from "../src/archive-store.js";
import { publishInventory, recordRestoreVerification, restoreInventory, type RecoveryCut } from "../src/archive-recovery.js";
import { replayDownloaded } from "../src/archive-replay.js";
import { EvidenceSpool } from "../src/evidence-spool.js";
import { PHASE_CHAIN_ID, PHASE_GENESIS } from "../src/phase-rpc.js";
import { updateIncidents } from "../src/monitor-alerts.js";

class MemoryStore implements ArchiveStore {
  readonly objects = new Map<string, { bytes: Buffer; pin: ObjectPin }>();
  creates = 0;
  next = 9_007_199_254_740_991n;
  problem?: number;
  disconnectAfterCreate = false;
  shortRead = false;

  async inspect(name: string) {
    if (this.problem) throw Object.assign(new Error("controlled provider failure"), { code: this.problem });
    return this.objects.get(name)?.pin ?? null;
  }

  async create(name: string, payload: Payload) {
    if (this.objects.has(name)) throw Object.assign(new Error("create-only conflict"), { code: 412 });
    this.creates++;
    const parts: Buffer[] = [];
    for await (const part of payload.stream()) parts.push(Buffer.from(part as Uint8Array));
    const bytes = Buffer.concat(parts);
    assert.equal(sha256(bytes), payload.sha256);
    this.objects.set(name, { bytes, pin: { name, generation: (++this.next).toString(), size: bytes.length,
      sha256: payload.sha256, crc32c: "AAAAAA==" } });
    if (this.disconnectAfterCreate) {
      this.disconnectAfterCreate = false;
      throw Object.assign(new Error("write acknowledgement interrupted"), { code: "ECONNRESET" });
    }
  }

  read(pin: ObjectPin) {
    const stored = this.objects.get(pin.name);
    assert.equal(stored?.pin.generation, pin.generation);
    return Readable.from([this.shortRead ? stored!.bytes.subarray(0, -1) : stored!.bytes]);
  }

  async *list(prefix: string) {
    for (const [name, object] of this.objects) if (name.startsWith(prefix)) yield object.pin;
  }
}

const linux = { skip: process.platform !== "linux" };
const now = Date.now();
const limits = { maxBytes: 128 * 1024 * 1024, maxPending: 40, maxFiles: 200,
  minFreeBytes: 0, minFreeInodes: 16, warnPercent: 75, criticalPercent: 90 };

async function fixture(t: TestContext) {
  const parent = await mkdtemp(join(tmpdir(), "phase-archive-"));
  const spoolPath = join(parent, "spool");
  const binding = { database: randomUUID(), endpoint: "http://127.0.0.1:9951", chainId: PHASE_CHAIN_ID, genesisHash: PHASE_GENESIS };
  const spool = new EvidenceSpool(spoolPath, binding, limits);
  await spool.openWriter();
  t.after(() => spool.close());
  const store = new MemoryStore();
  const state = join(parent, "archiver");
  const config = { spool: spoolPath, state, namespace: "fixture", destination: "memory",
    maxArtifactBytes: limits.maxBytes, maxJobs: 200, batch: 20, recheckMs: 1000 };
  const prefix = archivePrefix(config.namespace, binding);
  const openWorker = () => ArchiveWorker.open(config, store);
  async function evidence(seal = true, acknowledge = false) {
    const op = await spool.begin("identity", null, "test-commit");
    const at = new Date().toISOString();
    await op.capture({ ordinal: 1, requestBody: "{}", method: "eth_chainId", startedAt: at }, async receipt => {
      await receipt.chunk(Buffer.from('{"jsonrpc":"2.0","id":1,"result":"0x3f7"}'));
      await receipt.end({ outcome: "complete", status: 200, observedAt: at });
    });
    const segment = seal ? await op.finish() : await spool.segment(op.name);
    if (acknowledge) await spool.acknowledge(segment);
    await op.close();
    return segment;
  }
  return { parent, store, state, spoolPath, binding, spool, prefix, config, openWorker, evidence };
}

test("archive keeps immutable strings above safe integer and rejects partial or mismatching content", async () => {
  const store = new MemoryStore();
  const payload = bytesPayload(Buffer.from("evidence"));
  const pin = await createVerified(store, "record", payload);
  assert.equal(pin.generation, "9007199254740992");
  assert.deepEqual(await createVerified(store, "record", payload), pin);
  assert.equal(store.creates, 1);
  store.shortRead = true;
  await assert.rejects(checkedDownload(store, pin), { kind: "hash" });
  store.shortRead = false;
  store.objects.get("record")!.bytes = Buffer.from("unproven");
  await assert.rejects(checkedDownload(store, pin), { kind: "hash" });
  await assert.rejects(createVerified(store, "record", bytesPayload(Buffer.from("different"))), { kind: "hash" });
});

test("creation conflict verifies the existing object instead of replacing it", async () => {
  const disk = new MemoryStore();
  const payload = bytesPayload(Buffer.from("same"));
  const realCreate = disk.create.bind(disk);
  disk.create = async (key, bytes) => {
    await realCreate(key, bytes);
    throw Object.assign(new Error("concurrent create"), { code: 412 });
  };
  assert.equal((await createVerified(disk, "record", payload)).sha256, payload.sha256);
  assert.equal(disk.creates, 1);
});

test("archives committed and pending sealed bytes during collector operation, preserves abandoned and corrupt evidence", linux, async t => {
  const lab = await fixture(t);
  const committed = await lab.evidence(true, true);
  const pending = await lab.evidence();
  const partial = await lab.evidence(false);
  const corrupted = await lab.evidence();
  const corruptPath = join(lab.spoolPath, corrupted.name);
  const corrupt = await readFile(corruptPath);
  corrupt[60] = corrupt[60]! ^ 1;
  await writeFile(corruptPath, corrupt);
  const worker = await lab.openWorker();
  t.after(() => worker.close());
  const status = await worker.sample(undefined, now);
  assert.equal(status.remoteVerified, 3);
  assert.equal(status.activeOrDeferred, 1);
  assert.equal(status.acknowledged, 1);
  assert.equal(status.pendingCommit, 1);
  assert.equal(status.quarantined, 1);
  assert.equal(lab.store.objects.get(segmentKeys(lab.prefix, pending.name, pending.sha256).segment)?.pin.sha256, pending.sha256);
  assert.equal(lab.store.objects.get(segmentKeys(lab.prefix, committed.name, committed.sha256).segment)?.pin.sha256, committed.sha256);
  await lab.spool.close();
  const settled = await worker.sample(undefined, now + 6000);
  assert.equal(settled.remoteVerified, 4);
  assert.equal(settled.partial, 1);
  assert.deepEqual(await readFile(corruptPath), corrupt);
  assert.ok((await readFile(join(lab.spoolPath, partial.name))).length > 0);
});

test("restart after interrupted upload converges on the original object and publishes its manifest once", linux, async t => {
  const lab = await fixture(t);
  const record = await lab.evidence();
  const first = await lab.openWorker();
  lab.store.disconnectAfterCreate = true;
  try {
    const failed = await first.sample(undefined, now);
    assert.equal(failed.remoteVerified, 0);
    assert.equal(failed.errors.unavailable, 1);
  } finally { await first.close(); }
  const resumed = await lab.openWorker();
  t.after(() => resumed.close());
  const status = await resumed.sample(undefined, now + 4000);
  assert.equal(status.remoteVerified, 1);
  assert.equal(status.retries, 1);
  assert.equal(lab.store.creates, 2);
  assert.equal((await readFile(join(lab.spoolPath, record.name))).length, status.remoteBytes -
    lab.store.objects.get(segmentKeys(lab.prefix, record.name, record.sha256).manifest)!.pin.size);
});

test("verified generations cannot be silently recreated or replaced and monitor recovery is deduplicated", linux, async t => {
  const lab = await fixture(t);
  const record = await lab.evidence();
  const worker = await lab.openWorker();
  t.after(() => worker.close());
  assert.equal((await worker.sample(undefined, now)).remoteVerified, 1);
  const key = segmentKeys(lab.prefix, record.name, record.sha256).segment;
  const first = lab.store.objects.get(key)!;
  lab.store.objects.delete(key);
  const missing = await worker.sample(undefined, now + 2000);
  assert.equal(missing.errors.missing, 1);
  assert.equal(lab.store.creates, 2);
  const opts = { path: join(lab.state, STATUS_FILE), maxStatusAgeMs: 3000, pendingAgeMs: 1000, maxRemoteBytes: null };
  const alarms = await archiveHealth(opts, now + 2000);
  const alerts = updateIncidents([], alarms.issues, now + 2000, 500, 10_000);
  assert.ok(alerts.notifications.some(item => item.event === "archive_missing"));
  lab.store.objects.set(key, { ...first, pin: { ...first.pin, generation: "9007199254741000" } });
  const replaced = await worker.sample(undefined, now + 6000);
  assert.equal(replaced.errors.generation, 1);
  lab.store.objects.set(key, first);
  const restored = await worker.sample(undefined, now + 12_000);
  assert.equal(restored.remoteVerified, 1);
  const recovered = await archiveHealth(opts, now + 12_000);
  const after = updateIncidents(alerts.active, recovered.issues, now + 12_000, 500, 10_000);
  assert.ok(after.notifications.some(item => item.event === "archive_missing" && item.severity === "RECOVERY"));
  assert.equal(updateIncidents(after.active, recovered.issues, now + 12_200, 500, 10_000).notifications.length, 0);
});

test("permission errors, stale snapshots and overdue backlog remain visible to the existing monitor", linux, async t => {
  const lab = await fixture(t);
  await lab.evidence();
  const worker = await lab.openWorker();
  t.after(() => worker.close());
  lab.store.problem = 503;
  const unreachable = await worker.sample(undefined, now + 50_000);
  assert.equal(unreachable.errors.unavailable, 1);
  assert.equal(unreachable.remoteVerified, 0);
  lab.store.problem = 403;
  await worker.sample(undefined, now + 60_000);
  const opts = { path: join(lab.state, STATUS_FILE), maxStatusAgeMs: 5000, pendingAgeMs: 1000, maxRemoteBytes: null };
  const live = await archiveHealth(opts, now + 60_000);
  assert.ok(live.issues.some(item => item.event === "archive_authentication"));
  assert.ok(live.issues.some(item => item.event === "archive_backlog_age" && item.severity === "CRITICAL"));
  const stale = await archiveHealth(opts, now + 70_000);
  assert.equal(stale.status, null);
  assert.ok(stale.unobserved.has("archive_authentication"));
});

test("trusted recovery inventory downloads a snapshot and pinned evidence independently into a fresh directory", linux, async t => {
  const lab = await fixture(t);
  const good = await lab.evidence();
  const bad = await lab.evidence();
  await writeFile(join(lab.spoolPath, bad.name), "opaque corrupt artifact");
  const worker = await lab.openWorker();
  t.after(() => worker.close());
  await worker.sample();
  await lab.spool.close();
  const cut: RecoveryCut = { version: 1, createdAt: new Date().toISOString(), binding: lab.binding, sourceSystemId: "7714249157351338239", checkpoint: null,
    migrations: [1, 2, 3].map(version => ({ version, name: "00" + version + "_init.sql", sha256: "a".repeat(64) })) };
  const path = join(lab.parent, "fixture.dump");
  await writeFile(path, "PGDMP example bytes");
  const inventory = await publishInventory(worker, lab.store, cut, path);
  const directory = join(lab.parent, "fresh");
  const report = await restoreInventory(lab.store, inventory.pin, directory, limits.maxBytes);
  assert.equal(report.downloadedSegments, 2);
  assert.equal(report.replayableSegments, 1);
  assert.equal(report.preservedSeparately, 1);
  await assert.rejects(replayDownloaded(directory, "unused", cut.sourceSystemId), { kind: "local" });
  const proof = Buffer.from(JSON.stringify({ inventory: inventory.pin, systemId: "7714249157351338240", replayed: 1, at: new Date().toISOString() }));
  const proofPath = join(lab.parent, "verified-replay.json");
  await writeFile(proofPath, proof);
  await assert.rejects(recordRestoreVerification(worker, lab.store, proofPath, "0".repeat(64)), { kind: "hash" });
  await recordRestoreVerification(worker, lab.store, proofPath, sha256(proof));
  assert.equal((await worker.sample()).restoreVerified, 2);
  assert.equal(sha256(await readFile(join(directory, "spool", good.name))), good.sha256);
  assert.equal(await readFile(join(directory, "preserved", bad.name), "utf8"), "opaque corrupt artifact");
  await assert.rejects(restoreInventory(lab.store, inventory.pin, directory, limits.maxBytes), { code: "EEXIST" });
  await lab.store.create(lab.prefix + "evidence/unexpected", bytesPayload(Buffer.from("not listed")));
  await assert.rejects(restoreInventory(lab.store, inventory.pin, join(lab.parent, "bad"), limits.maxBytes), { kind: "manifest" });
});

test("unprocessed evidence prevents an inventory from declaring whole-spool coverage", linux, async t => {
  const lab = await fixture(t);
  await lab.evidence();
  await lab.spool.close();
  const worker = await lab.openWorker();
  t.after(() => worker.close());
  await assert.rejects(worker.manifestPins(), { kind: "manifest" });
});
