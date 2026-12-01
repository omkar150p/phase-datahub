# Running Phase DataHub

## Storage and recovery

| Table | Contents |
| --- | --- |
| `sources` | Endpoint, Phase chain ID and genesis hash, checked on each collector startup. |
| `rpc_responses` | Append-only records with request text, exact successful response bytes, RPC method, source, receipt time and ingest time. |
| `consensus_views` | Current normalized projection, keyed by source and view ID. Stores separate view timestamp, block height, projected certificate state, first/latest observation times, modification time, first ingestion time and links to raw evidence. |
| `collector_checkpoints` | Last committed high view, last successful poll, revision and most recent non-empty retention-floor evidence. |
| `view_gaps` | Missing-ID interval candidates and intervals below an observed source floor. New evidence can supersede a record and split or close the interval. Superseded records remain available. |
| `collector_observation_gaps` | Intervals between successful collector observations that exceed the configured threshold. |
| `block_head_observations` | Separate source-reported `latest` and `finalized` block observations, with raw response links. |

A poll locks its source checkpoint row. It inserts the raw response, upserts views, reconciles gaps and advances the checkpoint in one PostgreSQL transaction. A concurrent poll that loses the checkpoint race archives its raw response as superseded. A restart re-reads the configured overlap and resumes from the committed high view. A newly observed full certificate updates the same record and both observations remain in raw evidence. Live pages can repeat view IDs out of numeric order. The projection prefers a full certificate, then a tentative certificate, then a record with neither. Within the same state it prefers the newer node timestamp and uses later wire order to break ties within a page. Pagination uses the wire count, including duplicates.

The collector creates a sequence-gap candidate only from an ID discontinuity. View timestamps and block heights are separate observations. It labels a missing interval `unrecoverable_from_source` only for the portion below the minimum returned ID in a successful `[null, 10000]` probe. This covers the public endpoint's documented default window. A custom endpoint that fills the probe limit leaves the lower bound uncertain, so its gaps stay candidates. A probe can repair previously missed IDs through the current checkpoint. That label applies to the answering source at the recorded time. The RPC can omit records, so source gaps stay unconfirmed at the protocol level. An empty probe establishes no retention floor. Coverage starts with the first saved result.

## Observation integrity

Run `npm run db:migrate` before restarting the collector with the new schema. The migration runner records the version and checksum of each applied SQL file. It checks the original tables, constraints and indexes before adopting an existing unversioned database. Take a backup before upgrading a populated installation. A mismatched baseline stops the migration and names the tables to inspect.

New view responses save all occurrences using the response ID and zero-based array index. A projection can keep its current occurrence reference in `current_response_index`. Existing projection references remain readable with a null offset. Backfill reads the saved bodies without changing their bytes, the current views or the collector checkpoint.

```sh
npm run db:backfill-observations -- 25
npm run db:inspect-observations -- 1 8294199
```

Backfill processes up to 100 responses per invocation. Run batches until both indexed and unsupported counts are zero. Empty responses count as indexed with zero occurrences. Unsupported responses remain in the archive with a reason in `observation_index_results`. Inspect takes the internal source ID from `sources.id` and a decimal-string view ID. It reports source-scoped findings and evidence offsets across up to 1,000 archived occurrences. Pending, unsupported and truncated coverage are reported separately. The existing HTTP API continues serving the representative view.

## Configuration

| Variable | Default |
| --- | --- |
| `DATABASE_URL`, `TEST_DATABASE_URL` | Required for the runtime and integration tests respectively |
| `PHASE_RPC_URL` | `https://rpc-main.phase.xyz` |
| `RPC_CONCURRENCY`, `RPC_TIMEOUT_MS`, `RPC_RETRIES` | `1`, `5000`, `3` |
| `RPC_BACKOFF_BASE_MS`, `RPC_BACKOFF_MAX_MS` | `500`, `12000` |
| `COLLECTOR_BATCH_SIZE`, `COLLECTOR_OVERLAP_VIEWS` | `250`, `8` |
| `COLLECTOR_POLL_MS`, `COLLECTOR_CATCHUP_MS` | `5000`, `750` |
| `COLLECTOR_RETENTION_PROBE_MS`, `COLLECTOR_OBSERVATION_GAP_MS` | `900000`, `60000` |
| `COLLECTOR_HEAD_MS` | `30000` |
| `API_HOST`, `API_PORT` | `127.0.0.1`, `8787` |

## Limits

The public Phase RPC is one source of observations. The archive starts within its available window. Normal polling rechecks the configured overlap. Gap-triggered window probes can recover older observations while the source retains them. A late change outside the overlap can be missed between probes. A database outage can prevent otherwise valid responses from being committed. Recovery then depends on what is still available from the upstream. Repeated observations are stored in the raw evidence table, so operating a long-lived archive will require sizing and an evidence retention policy. The isolated 24-hour collection, recovery and independent restore are recorded in the [M1.3 completion report](audit/M1_3_FINAL_COMPLETION_REPORT.md). Public deployment remains separate.
