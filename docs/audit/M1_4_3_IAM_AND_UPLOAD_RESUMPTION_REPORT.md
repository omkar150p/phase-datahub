# M1.4.3 IAM review and upload resumption

**REVIEW REQUIRED.** Dedicated-writer verification passed. The migration resumed within the approved scope, then paused when a new project-level service-agent binding was detected. The Compute default account's Editor binding remains present. The provider's automatic BigQuery Data Transfer role grant is the only verified policy delta. [Dependency inventory](M1_4_3_COMPLETE_DEFAULT_SA_DEPENDENCY_INVENTORY.md) · [Writer proof](M1_4_3_DEDICATED_WRITER_INDEPENDENCE_REPORT.md)

## Checkpoint reconciliation

At entry, the journal contained 2,816 remote SHA-256 checkpoints. The provider listing matched all 2,816 names, generations, sizes, SHA-256 metadata and CRC32C pins. Another 143 objects, totaling 1,191,182 bytes, passed local SHA-256 and generation-pinned remote read-back. All 143 extended the checkpoint without being reuploaded. No missing records or mismatches were found. The resumed writer began with 2,959 verified files and 26,041 remaining.

The writer used deterministic object names and conditional creation with generation-match zero. The upload runner rehashed the authorized local files and read each remote generation back. Small files used bounded multipart creation. Large files used resumable uploads. The Windows journal durably recorded each completed batch.

At the second pause, 11,663 entries were durable in the active journal. A separate read-only listing found 92 further eligible objects. All 92 passed local hash and pinned remote SHA-256, totaling 864,087 bytes, and were verified into a detached reconciled journal. The active journal and all original evidence remain preserved. There are **11,755 verified files**, **zero uploaded files pending verification**, **zero known mismatches** and **17,245 files awaiting upload**. [Migration and costs](M1_4_3_HISTORICAL_GCS_MIGRATION_REPORT.md)

## Authorization decision

The verified uploader uses the scoped named writer and has no Compute default account fallback. The added role gives a Google service agent a separate potential token-generation path. No transfer configuration was listed, and actual delegation through that path has not been established. Upload stays paused pending review of the unexpected binding and agreement on the new IAM baseline. The next authorized run can reconcile and adopt the detached checkpoint before creating any missing objects. The recovery VM and restore-reader runtime checks are still pending separately.
