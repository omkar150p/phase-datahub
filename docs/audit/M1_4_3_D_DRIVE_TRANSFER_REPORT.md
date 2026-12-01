# M1.4.3 historical evidence D-drive preservation

**PASS for the approved D-drive preservation set. VPS deletion remains REVIEW REQUIRED.** Every approved source path has a D-drive copy verified by exact length and SHA-256. Production Cloud Storage provisioning and an independent GCS-only restore are pending.

## Repository and source lifecycle

The entry checkout and fetched GitHub `main` were both `2fb4e753d3fb8a78a51bc8f89e6a35a91fb0c609`, the published preflight reference. The only tracked change for this milestone is this report. [Preflight commit](https://github.com/omkar150p/phase-datahub/commit/2fb4e753d3fb8a78a51bc8f89e6a35a91fb0c609) · [Historical inventory](M1_4_3_HISTORICAL_EVIDENCE_INVENTORY.md) · [Budget preflight](M1_4_3_PRODUCTION_GCP_BUDGET_REPORT.md)

| Lifecycle check | Verified |
| --- | --- |
| Original Mumbai VPS | `RUNNING`. The attached 30 GB boot disk was `READY` and remains configured for auto-delete. |
| Compute Engine | `DELETE` at **21 December 2026, 23:00 IST** (`2026-12-21T17:30:00Z`). |
| Cloud Tasks | Active queue and separate `DELETE` task for the same VM at **21 December 2026, 23:05 IST** (`2026-12-21T17:35:00Z`). |
| Additional cleanup | No matching guest timer or cron entry was found. The inspected region had one Cloud Tasks queue, Cloud Scheduler was disabled, and the boot disk had no resource policy. |

The work used authenticated, read-only IAP SSH file reads. No database connection, service restart, evidence overwrite or lifecycle change was required on the VPS. The re-scan verified source content hashes, sizes and original modification timestamps. No GCS bucket or other paid resource was provisioned. The existing IAP route was reused without changing billing. Cloud Storage bucket count was zero at the closing check. Invoice attribution for the previously running VM was outside the preservation check. [IAP pricing](https://cloud.google.com/iap/pricing)

## Inventory and confidentiality

The intake scan finished at `2026-12-01T17:58:12.121543Z` with **29,102 paths and 1,507,442,233 bytes**. The final VPS scan finished at `2026-12-01T18:12:43.750468Z` with **29,103 paths and 1,507,442,233 bytes**. One empty PostgreSQL rotation had appeared since the published preflight. One more empty rotation appeared during this transfer and was logged outside the required set. Existing source paths remained stable. No M1.4 spool, receipts or archive state appeared in the checked deployment paths.

All 77 previously pending files underwent individual review, including the three unknown-format entries. Those three were identified as historical supervisor status JSON. One raw response was truncated at capture. Its complete stored bytes and digest matched its transport ledger entry, so those original bytes were preserved. The reviewed archive has **29,000 approved paths**. **1** restricted database access-control artifact stayed on the VPS. **102** synthetic, diagnostic or empty artifacts were recorded outside the approved set. **0** unresolved purposes remained.

## D-drive copy and reconciliation

The timestamped archive is on NTFS. The dedicated directory has protected ACLs for the Windows owner, SYSTEM and Administrators. It had **165,519,990,784 bytes free** after reconciliation. The archive and detailed manifests are Git-ignored. New payloads were staged in the private directory, re-read for SHA-256 and size, and published with a same-directory, no-overwrite move. Original relative paths and modification times were retained, to NTFS timestamp precision. Existing copies stayed at their original locations and are mapped to source paths in the private manifest.

| Verification result | Files | Bytes |
| --- | ---: | ---: |
| Approved historical and operational source paths | 29,000 | 1,397,110,326 |
| Approved, using prior exact D-drive copies | 9,821 | 717,005,742 |
| Approved, newly copied to D | 19,179 | 680,104,584 |
| Approved, exact SHA-256 and length matches | 29,000 | 1,397,110,326 |
| Approved paths still only on the VPS | 0 | 0 |

A further 91 paths with prior equivalent bytes were rehashed during the existing-copy check, bringing the total reverified prior mappings to 9,912. Those extra mappings are outside the approved preservation count. Every approved new relative path appeared exactly once in the final archive scan. Final discrepancies, SHA-256 mismatches, size mismatches, unplanned destination files and active partial files were all zero.

| Newly copied category | Files | Bytes |
| --- | ---: | ---: |
| PostgreSQL service logs | 32 | 182,955 |
| Original RPC transport bodies | 19,128 | 537,511,993 |
| Manifests and reconciliation artifacts | 7 | 12,480,648 |
| Historical gate and supervision material | 3 | 23,224 |
| Historical baseline PostgreSQL dump | 1 | 103,504,709 |
| Historical baseline backup metadata | 1 | 3,271,510 |
| Reliability logs and monitoring samples | 4 | 6,823,719 |
| Raw transport ledgers | 2 | 16,303,327 |
| Previously unclassified supervisor status | 1 | 2,499 |

The first verified new file was recorded at `2026-12-01T18:08:08.302Z` and the last at `2026-12-01T18:12:09.765Z`. An initial local publisher startup failure left one staging file, which was moved to a separate private holding area and excluded from the evidence tree. A later SSH client interruption recovered from already verified destination files. Both events are in the private journal. The final scan found no outstanding incomplete approved transfer. Detailed source and destination paths, byte counts, hashes, timestamps and exclusion reasons are in the private manifest. Its compressed SHA-256 is `8199c517412fca2fa5497a4a82e7153ceccd1f192d659ecd03050c42d145e760`. Existing local copies, transfer journals and billing details remain private.

## PostgreSQL backup

The original final M1.3 custom-format dump and the existing D-drive copy each measured **303,858,712 bytes**.

| Location | SHA-256 |
| --- | --- |
| Mumbai VPS source | `0d5a2c20c606cc195137b918c03587234f5ccbf71e384dfc2edd3eb91117302a` |
| Existing D-drive destination | `0d5a2c20c606cc195137b918c03587234f5ccbf71e384dfc2edd3eb91117302a` |

PostgreSQL `pg_restore` 17.12 read all 66 catalogue entries and identified a custom-format dump from PostgreSQL 17.12. Exact backup metadata matched and recorded checkpoint revision `20590` at high view `9358233`. The existing final dump was reused in place. A separate historical baseline dump was included in the newly copied bytes. Current verification was limited to integrity and catalogue inspection. The independent database restore is reserved for the GCS phase. [Earlier independent local restore](M1_3_FINAL_RESTORE_VERIFICATION_REPORT.md)

## Automated checks

The exact entry revision was tested in a local Linux environment with Node.js 24.22.3 and a fresh, loopback-only PostgreSQL 17.12 test database. Both `npm ci` and `npm test` exited successfully. The TypeScript build passed and all **77 tests passed**, with **0 failed, 0 skipped, and 0 cancelled**. The temporary test server stopped after verification.

**Next gate** is separate approval for permanent private Cloud Storage and its ongoing budget, then a generation-pinned archive and a complete recovery in a fresh environment using GCS alone. The existing VPS deletion schedules remain set.
