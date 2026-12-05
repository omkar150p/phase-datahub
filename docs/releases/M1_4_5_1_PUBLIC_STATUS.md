# Phase DataHub M1.4.5.1 status

Phase DataHub collects and preserves Phase consensus-view observations, makes historical data queryable, and checks the integrity of archived bytes. The repository contains a collector, a PostgreSQL archive and a read API. Coverage and gap classifications describe the evidence available to the collector. Finality comes from the configured Phase RPC source.

## Collector, archive and query API

- The collector preserves original response body bytes for archived RPC responses and indexes each accepted view occurrence with its response offset. Repeated and out-of-order IDs remain visible in the evidence. A representative view is maintained separately by source and view ID.
- PostgreSQL transactions keep poll archives, derived records and committed checkpoint updates together. The API supports descending cursor pagination, individual-view lookup, and source-scoped provenance, coverage and observation integrity.
- The Linux collector syncs evidence to a local spool before database acknowledgement. Recovery uses the receipt ledger to replay pending work. The off-host archiver preserves local evidence, reads back pinned object generations, checks size and SHA-256, and compares stored checksum metadata. Recovery uses a verified inventory.

## Historical Windows uploader

M1.4.5.1 corrected the resume gate and connected the Windows runner to the durable journal append path. The runner requires the independently approved complete checkpoint at the beginning of the active journal. The approved prefix can be followed by later verified entries. A missing or incomplete checkpoint stops the run.

The writer uses conditional object creation. A separate reader fetches the exact object generation and checks its name, generation, size, SHA-256 and CRC32C. Verified records are appended and the journal is flushed before verified progress advances. The Windows runner and its operator configuration remain private. Its production rollout is pending.

## Local validation

The Windows uploader source and its targeted test harness remain private. A private offline run passed **30 targeted tests** using synthetic data and mocked storage and credential requests. It covered checkpoint validation, credential separation, conditional uploads, verified readback and journal durability. The count covers only those targeted tests. The Windows implementation claims and test results cannot be independently reproduced from the public repository alone.

M1.4.5.1 validation did not run a live GCP or GCS pilot, access the production journal, run the production uploader, or adopt a production checkpoint.

## Migration decision

**PAUSED / NO-GO.** Live validation of the writer and reader identities remains pending. An isolated pilot must verify the exact IAM permissions, managed-folder scope and custom writer role. The BigQuery service agent's potential token-minting path remains unresolved. Production checkpoint adoption and cutover require separate approval.

### Historical archive readiness on 5 December 2026

The approved local historical archive passed a full size and SHA-256 verification against its saved manifest, including the final PostgreSQL backup. Retiring the source environment still requires a complete independent restore from GCS and a separate retention decision for the restricted database access-control artifact excluded from the general archive.

For the collector and API setup, see [Run locally](../../README.md#run-locally).
