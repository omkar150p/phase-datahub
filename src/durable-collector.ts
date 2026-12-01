import { createHash } from "node:crypto";
import { DEFAULT_ENDPOINT } from "./config.js";
import { ArchiveDatabase, transaction, type ArchiveSession } from "./database.js";
import { EvidenceError, spoolWrite, type EvidenceSpool, type OperationKind, type Receipt, type Segment } from "./evidence-spool.js";
import { decodeRecordedResponse, MAX_VIEW_PAGE_SIZE, normalizeHead, recordedCall, recordedViews, RpcError,
  validatePhaseIdentity, type RpcCapture, type RpcEvidence, type RpcResult, type ViewPage } from "./phase-rpc.js";

interface Result {
  sourceId: number | null;
  poll?: { committed: boolean; highViewId: string | null };
}
const hash = (value: string) => createHash("sha256").update(value).digest("hex");

export async function archiveIdentity(database: ArchiveDatabase): Promise<string> {
  const response = await database.pool.query<{ archive_id: string }>("SELECT archive_id FROM evidence_archive_identity");
  if (response.rowCount !== 1) throw new EvidenceError("binding", "Expected one evidence archive identity");
  return response.rows[0]!.archive_id;
}

function toEvidence(receipt: Receipt): RpcEvidence {
  return { method: receipt.intent.method, requestBody: receipt.intent.requestBody, receiptId: receipt.intent.receiptId,
    rawResponse: receipt.bytes, observedAt: new Date(receipt.outcome.observedAt) };
}

function groups(segment: Segment): Receipt[][] {
  const result: Receipt[][] = [];
  let seen = new Set<string>();
  for (const receipt of segment.receipts) {
    const previous = result.at(-1);
    if (previous?.[0]?.intent.requestBody === receipt.intent.requestBody) {
      if (receipt.intent.ordinal !== previous.length + 1) throw new EvidenceError("corrupt", "Invalid attempt sequence");
      previous.push(receipt);
    } else {
      if (receipt.intent.ordinal !== 1 || seen.has(receipt.intent.requestBody)) {
        throw new EvidenceError("corrupt", "Noncontiguous or missing request attempt");
      }
      seen.add(receipt.intent.requestBody);
      result.push([receipt]);
    }
  }
  return result;
}

function decoded(attempts: Receipt[] | undefined, method: string, expected?: (params: unknown[]) => boolean) {
  if (!attempts) return undefined;
  for (const attempt of attempts) {
    const evidence = toEvidence(attempt);
    if (evidence.method !== method || (expected && !expected(recordedCall(evidence).params))) {
      throw new EvidenceError("corrupt", "Receipt does not match operation request");
    }
  }
  const last = attempts.at(-1);
  if (last?.outcome.outcome !== "complete" || last.outcome.status === null ||
      last.outcome.status < 200 || last.outcome.status >= 300) return undefined;
  return typed(() => decodeRecordedResponse(toEvidence(last)));
}

function typed<T>(decode: () => T): T | undefined {
  try {
    return decode();
  } catch (error) {
    if (error instanceof RpcError) return undefined;
    throw error;
  }
}

function decodePoll(group: Receipt[][]) {
  const response = decoded(group[0], "phase_getViewRecords");
  const probeResponse = decoded(group[1], "phase_getViewRecords",
    params => params.length === 2 && params[0] === null && String(params[1]) === String(MAX_VIEW_PAGE_SIZE));
  const page = response && typed(() => recordedViews(response));
  const probe = probeResponse && typed(() => recordedViews(probeResponse));
  return { page, probe };
}

async function apply(database: ArchiveDatabase, session: ArchiveSession, segment: Segment, observationGapMs: number) {
  const grouped = groups(segment);
  const { kind, binding, revision } = segment.header;
  if (grouped.length > (kind === "identity" || kind === "poll" ? 2 : 1)) {
    throw new EvidenceError("corrupt", "Operation has too many requests");
  }
  const found = await session.client.query<{ id: number }>(
    "SELECT id FROM sources WHERE endpoint=$1 AND chain_id=$2 AND genesis_hash=$3",
    [binding.endpoint, binding.chainId, binding.genesisHash],
  );
  const existing = found.rows[0]?.id ?? null;
  if (kind === "identity") {
    const chain = decoded(grouped[0], "eth_chainId", params => !params.length);
    const genesis = decoded(grouped[1], "eth_getBlockByNumber", params => params.length === 2 && params[0] === "0x0" && params[1] === false);
    const identity = chain && genesis && typed(() => validatePhaseIdentity(chain, genesis));
    return { sourceId: identity ? await database.registerSource(binding.endpoint, identity, session) : existing };
  }
  if (!grouped.length) return { sourceId: existing };
  if (existing === null) throw new EvidenceError("binding", "No verified database source for recorded operation");
  if (kind === "poll") {
    const { page, probe } = decodePoll(grouped);
    if (!page) return { sourceId: existing };
    const retention = probe && { page: probe,
      complete: probe.wireCount < MAX_VIEW_PAGE_SIZE || new URL(binding.endpoint).href === DEFAULT_ENDPOINT + "/" };
    return { sourceId: existing,
      poll: await database.commitPoll(existing, revision!, page, retention, observationGapMs, session) };
  }
  const response = decoded(grouped[0], "eth_getBlockByNumber",
    params => params.length === 2 && params[0] === kind && params[1] === false);
  const head = response && typed(() => normalizeHead(response, kind));
  if (head) await database.archiveHead(existing, kind, head, session);
  return { sourceId: existing };
}

interface ProofRow {
  receipt_id: string;
  request_sha256: string;
  response_sha256: string;
  byte_length: number;
  raw_matches: boolean | null;
  status: "archived" | "unresolved";
}

async function verifyMembership(session: ArchiveSession, segment: Segment) {
  const found = await session.client.query<ProofRow>(
    `SELECT e.receipt_id,e.request_sha256,e.response_sha256,e.byte_length,e.status,
      CASE WHEN e.raw_response_id IS NOT NULL THEN (
        r.id IS NOT NULL AND e.method=r.method AND
        e.request_sha256=encode(sha256(convert_to(r.request_body,'UTF8')),'hex') AND
        e.response_sha256=encode(sha256(r.response_body),'hex') AND e.captured_at=r.observed_at
      ) ELSE NULL END AS raw_matches
    FROM evidence_receipts e
    LEFT JOIN rpc_responses r ON (r.source_id,r.id)=(e.source_id,e.raw_response_id)
    WHERE e.operation_id=$1`, [segment.header.id],
  );
  if (found.rows.length !== segment.receipts.length) throw new EvidenceError("corrupt", "Database receipt count does not match segment");
  const rows = new Map(found.rows.map(row => [row.receipt_id, row]));
  for (const { intent, outcome } of segment.receipts) {
    const row = rows.get(intent.receiptId);
    if (!row || row.request_sha256 !== hash(intent.requestBody) || row.response_sha256 !== outcome.sha256 ||
        row.byte_length !== outcome.length || (row.status === "archived" && !row.raw_matches)) {
      throw new EvidenceError("corrupt", "Database receipt proof does not match segment");
    }
  }
}

export async function ingestSegment(database: ArchiveDatabase, segment: Segment, observationGapMs: number): Promise<Result> {
  return transaction(database.pool, async client => {
    await client.query("SET LOCAL synchronous_commit=on");
    const settings = await client.query<{ id: string; fsync: string }>(
      "SELECT archive_id AS id,current_setting('fsync') AS fsync FROM evidence_archive_identity",
    );
    if (settings.rows[0]?.id !== segment.header.binding.database || settings.rows[0]?.fsync !== "on") {
      throw new EvidenceError("binding", "Database identity or synchronous durability requirement failed");
    }
    const session: ArchiveSession = { client, rawLinks: new Map() };
    const header = segment.header;
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [header.id]);
    const previous = await client.query<{ segment_sha256: string; result: Result }>(
      "SELECT segment_sha256,result FROM evidence_operations WHERE operation_id=$1", [header.id],
    );
    if (previous.rowCount) {
      const stored = previous.rows[0]!;
      if (stored.segment_sha256 !== segment.sha256) throw new EvidenceError("corrupt", "Operation ID has conflicting segment content");
      await verifyMembership(session, segment);
      return stored.result;
    }
    const result: Result = await apply(database, session, segment, observationGapMs);
    await client.query(
      `INSERT INTO evidence_operations (operation_id,segment_sha256,endpoint,kind,expected_revision,source_id,captured_at,result)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [header.id, segment.sha256, header.binding.endpoint, header.kind, header.revision, result.sourceId, header.createdAt, result],
    );
    for (const { intent, outcome } of segment.receipts) {
      const raw = session.rawLinks.get(intent.receiptId) ?? null;
      const reason = raw ? null : outcome.outcome === "complete" ? "rejected_or_incomplete_operation" : outcome.outcome;
      await client.query(
        `INSERT INTO evidence_receipts (receipt_id,operation_id,source_id,raw_response_id,method,request_sha256,response_sha256,
          byte_length,captured_at,attempt,status,reason) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [intent.receiptId, header.id, result.sourceId, raw, intent.method, hash(intent.requestBody), outcome.sha256,
          outcome.length, outcome.observedAt, intent.ordinal, raw ? "archived" : "unresolved", reason],
      );
    }
    await verifyMembership(session, segment);
    return result;
  });
}

export class DurableCollector {
  lastCapture: { appendMs: number; fileSyncMs: number; fileSyncs: number; segmentBytes: number; elapsedMs: number } | null = null;
  #captureFailure: string | null = null;
  #lastCommitAt: string | null = null;
  #failures = 0;
  #replayed = 0;
  #heartbeat: Promise<void> = Promise.resolve();
  #latencyMs: number | null = null;
  #state: "started" | "collecting" | "replaying" | "database_error" | "capture_error" | "stopped" = "started";

  constructor(readonly spool: EvidenceSpool, readonly database: ArchiveDatabase, readonly observationGapMs: number,
    readonly replayBatchSize: number, readonly version: string) {}

  heartbeat() {
    const summary = { at: new Date().toISOString(), pid: process.pid, state: this.#state, version: this.version,
      lastCommitAt: this.#lastCommitAt, captureFailure: this.#captureFailure, captureTiming: this.lastCapture, databaseFailures: this.#failures, replayed: this.#replayed, databaseLatencyMs: this.#latencyMs };
    const pending = this.#heartbeat.then(() => this.spool.report(summary));
    this.#heartbeat = pending.catch(() => undefined);
    return pending;
  }

  async verifyBoundLedger() {
    const rows = await this.database.pool.query<{ operation_id: string; segment_sha256: string }>(
      "SELECT operation_id,segment_sha256 FROM evidence_operations WHERE endpoint=$1",
      [this.spool.binding.endpoint],
    );
    await this.spool.verifyAcknowledgements(new Map(rows.rows.map(row => [row.operation_id, row.segment_sha256])));
  }

  async captureFailed(error: EvidenceError) {
    this.#captureFailure = error.kind;
    this.#state = "capture_error";
    await this.heartbeat().catch(() => undefined);
  }

  async stop() {
    this.#state = "stopped";
    await this.heartbeat();
  }

  async #commit(segment: Segment, replay: boolean) {
    const started = performance.now();
    try {
      const result = await ingestSegment(this.database, segment, this.observationGapMs);
      this.#latencyMs = performance.now() - started;
      await spoolWrite(() => this.spool.acknowledge(segment));
      this.#lastCommitAt = new Date().toISOString();
      if (replay) this.#replayed++;
      return result;
    } catch (error) {
      this.#state = error instanceof EvidenceError ? "capture_error" : "database_error";
      if (!(error instanceof EvidenceError)) this.#failures++;
      await this.heartbeat();
      throw error;
    }
  }

  async replay(signal?: AbortSignal) {
    for (;;) {
      const names = this.spool.pending().slice(0, this.replayBatchSize);
      if (!names.length) return;
      this.#state = "replaying";
      await this.heartbeat();
      for (const name of names) {
        signal?.throwIfAborted();
        const segment = await this.spool.segment(name);
        await this.#commit(segment, true);
      }
    }
  }

  async perform<T>(kind: OperationKind, revision: string | null, acquire: (capture: RpcCapture) => Promise<T>, signal?: AbortSignal) {
    this.#state = "collecting";
    await this.heartbeat();
    const started = performance.now();
    const operation = await spoolWrite(() => this.spool.begin(kind, revision, this.version));
    let acquired: T | undefined;
    let error: unknown;
    try {
      try {
        acquired = await acquire(operation.capture);
      } catch (caught) {
        if (caught instanceof EvidenceError) throw caught;
        error = caught;
      }
      const segment = await spoolWrite(() => operation.finish());
      this.lastCapture = { ...operation.timings(), elapsedMs: performance.now() - started };
      signal?.throwIfAborted();
      const result = await this.#commit(segment, false);
      if (error !== undefined) throw error;
      return { acquired: acquired as T, result };
    } finally {
      await operation.close();
    }
  }
}
