# M1.4.3 migration checkpoint reconciliation

**PASS for checkpoint integrity. Migration remains paused.** The approved manifest was verified against its pinned SHA-256. All approved local files were reread for exact size and SHA-256 at their recorded D-drive locations, including the previously verified copies referenced by the manifest. All existing checkpoint names were derived independently and compared with provider live and version listings.

| Measure | Verified result |
| --- | ---: |
| Approved local source | 29,000 files, 1,397,110,326 bytes |
| Main journal | 11,663 durable records |
| First reconciled read-back set, already included in main | 143 files |
| Second reconciled read-back set, appended in detached journal | 92 files |
| Unique verified historical payloads | 11,755 files, 332,439,408 bytes |
| Existing uploaded files awaiting verification | 0 |
| Remaining files | 17,245 files, 1,064,670,918 bytes |
| Missing pins or SHA-256 mismatches | 0 |
| Live provider inventory, including separately tracked proof | 11,756 objects, 332,439,461 bytes |
| Noncurrent and soft-deleted versions | 0 and 0 |
| New files uploaded | 0 |

The main and detached journals matched their saved hashes and byte prefixes. The 143 and 92 sets were disjoint, and all **235** received fresh generation-pinned full-content read-back, totaling **2,055,269 bytes** of evidence. Every remaining checkpoint matched the original exact generation, size, SHA-256 metadata and CRC32C. The separate 53-byte proof object passed its own read-back. No journal was rewritten or reset.

The excluded manifest entries did not intersect the upload set. The restricted database access-control artifact remains excluded. The primary final PostgreSQL dump is among the pending uploads. A complete remote recovery inventory and independent GCS-only restore remain pending. [Current migration status](M1_4_3_HISTORICAL_GCS_MIGRATION_REPORT.md) · [D-drive preservation](M1_4_3_D_DRIVE_TRANSFER_REPORT.md)
