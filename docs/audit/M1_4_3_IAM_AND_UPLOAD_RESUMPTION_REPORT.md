# M1.4.3 IAM review and upload resumption

**REVIEW REQUIRED. Keep upload paused.** The dedicated writer passed live revalidation. Project IAM gives the BigQuery Data Transfer service agent a token-generation allow path applicable to the exact writer resource. Policy Troubleshooter returned HTTP 403 `SERVICE_DISABLED`, leaving the complete effective decision UNKNOWN. No IAM grant, enabled API, or lifecycle schedule changed in the follow-up review. [Exact delegation review](M1_4_3_BIGQUERY_AGENT_DELEGATION_REPORT.md) · [Writer revalidation](M1_4_3_WRITER_INDEPENDENCE_REVALIDATION_REPORT.md)

## Checkpoint reconciliation

At entry, the journal contained 2,816 remote SHA-256 checkpoints. The provider listing matched all 2,816 names, generations, sizes, SHA-256 metadata and CRC32C pins. Another 143 objects, totaling 1,191,182 bytes, passed local SHA-256 and generation-pinned remote read-back. All 143 extended the checkpoint without being reuploaded. No missing records or mismatches were found. The resumed writer began with 2,959 verified files and 26,041 remaining.

The writer used deterministic object names and conditional creation with generation-match zero. The upload runner rehashed the authorized local files and read each remote generation back. Small files used bounded multipart creation. Large files used resumable uploads. The Windows journal durably recorded each completed batch.

At the second pause, 11,663 entries were durable in the active journal. A separate read-only listing found 92 further eligible objects. All 92 passed local hash and pinned remote SHA-256, totaling 864,087 bytes, and were verified into a detached reconciled journal. The active journal and all original evidence remain preserved. There are **11,755 verified files**, **zero uploaded files pending verification**, **zero known mismatches** and **17,245 files awaiting upload**. [Migration and costs](M1_4_3_HISTORICAL_GCS_MIGRATION_REPORT.md)

## Authorization decision

The review again verified the named writer, scoped folder permissions and the absence of a Compute default account fallback. All 54 returned Data Transfer regions had zero configurations. That inventory leaves the IAM delegation path in place. Upload can proceed only after conclusive denial on the exact writer or independent approval and verification of an isolation control. Separate approval is required to enable Policy Troubleshooter. The reconciled 11,755-file checkpoint is preserved for any future GO. The recovery VM and restore-reader runtime checks remain pending. [Service-agent review](M1_4_3_BIGQUERY_SERVICE_AGENT_REVIEW.md) · [Reconciled checkpoint](M1_4_3_MIGRATION_CHECKPOINT_RECONCILIATION_REPORT.md)
