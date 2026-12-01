# M1.4.3 historical evidence inventory

**Preflight complete. Original VPS deletion is unsafe with the currently verified copies.** The completed M1.3 database dump is already verified on the D drive. Most original transport files from the 24-hour soak, its transport ledgers and several reconciliation artifacts still lack a byte-identical copy in the checked off-host folders. The production Cloud Storage archive and its independent restore remain pending.

## VPS lifecycle

| Check | Read-only finding on 1 December 2026 |
| --- | --- |
| VPS and disk | Running Compute Engine VM, `e2-medium` in `asia-south1-a`. The 30 GB boot disk has auto-delete enabled. VM deletion protection is disabled. |
| Earliest configured deletion | Compute Engine runtime limit action `DELETE` at **21 December 2026, 23:00 IST** (`2026-12-21T17:30:00Z`). At inventory completion, approximately **20 days and 1 hour** remained. |
| Separate deletion task | An active Cloud Tasks queue contains a `DELETE` request for the same VM at **21 December 2026, 23:05 IST** (`2026-12-21T17:35:00Z`). The earlier Compute Engine deadline governs transfer planning. A schedule change would require reviewing both mechanisms. |
| Alternate recovery | The project listing showed no Compute snapshots or machine images. Backup and DR showed no regional backup plan association in the checked region. There was no Cloud Storage bucket in the inspected project. |
| Capacity | VPS root filesystem had **21,343,285,248 bytes** and **3,663,697 inodes** free at the capacity check. D drive had over **174 GB** free. Transfer throughput and complete off-host recovery time still need measurement. |

The guest showed stopped or exited historical collector units and an active historical PostgreSQL service. The known M1.4 spool and archive state directories were absent. The inspection ran through IAP and left the VM, deletion mechanisms, services, and databases unchanged. [Compute Engine time limits](https://cloud.google.com/compute/docs/instances/limit-vm-runtime)

## Scope and integrity

Read-only enumeration and hashing ran from `2026-12-01T16:17:37.605531Z` through `2026-12-01T16:18:13.137554Z`. It covered the pilot, interrupted first 24-hour attempt and successful retry artifact trees, scripts, gate material, two PostgreSQL log directories, and the known M1.4 spool and archive state locations. It excluded live PostgreSQL data directories and other host areas outside the known evidence roots. The scanner did not follow symbolic links or read files identified by sensitive names. A content review is still required before any upload, especially for logs, configuration, diagnostics, and unknown files.

Every inventoried regular path had a creation timestamp, size, modification timestamp and SHA-256. File identity and size were checked during each read, followed by a second path and stat scan. The scan reported **zero unstable paths, zero hashing errors and zero raw-body digest filename mismatches**. Only inventory metadata crossed from the VPS during this phase. The off-host comparison used actual size and SHA-256 in three existing D-drive evidence trees. A match establishes byte equivalence in those folders. A missing match establishes the limit of that search.

| Source set | Files | Bytes |
| --- | ---: | ---: |
| 12-hour pilot and support artifacts | 9,872 | 397,188,808 |
| Interrupted first 24-hour attempt | 15 | 6,585,970 |
| Final 24-hour soak and recovery | 19,214 | 1,103,667,455 |
| **Total** | **29,101** | **1,507,442,233** |

| Classification | Files | Bytes |
| --- | ---: | ---: |
| Original RPC transport bodies | 28,905 | 811,627,885 |
| PostgreSQL custom dumps | 4 | 510,900,320 |
| Snapshot metadata | 6 | 16,235,446 |
| Transport ledgers | 4 | 24,596,103 |
| Reliability logs | 16 | 10,308,306 |
| Manifests and reconciliation artifacts | 13 | 16,575,901 |
| Operational material for review | 20 | 6,683,658 |
| PostgreSQL service logs for review | 54 | 182,955 |
| Unclassified | 3 | 5,251 |
| Synthetic fixtures and preflight diagnostics | 76 | 110,326,408 |
| M1.4 spool, receipts, and archive state in checked locations | 0 | 0 |

The private inventory holds each original path, name, timestamps, size, SHA-256, run, milestone, source association, database relationship, classification, and copy status. For the completed mainnet runs, the source association follows the previously verified collector pin `1947a1e9f3328a235295a57fcad86cf92b1193d7` on Phase chain `1015`. The reported genesis is `0x50b453b2fc402366a4341b111cd63539676277199c34339f07a10e73f964e2f7`. Source associations describe collection provenance from the M1.3 verification. Operational files and incomplete attempts cannot independently establish a chain identity. [Collector pin](https://github.com/omkar150p/phase-datahub/commit/1947a1e9f3328a235295a57fcad86cf92b1193d7) · [M1.3 source reconciliation](M1_3_FINAL_DATA_RECONCILIATION_REPORT.md) · [Phase source constants](../../src/phase-rpc.ts)

| Checksum scope | SHA-256 |
| --- | --- |
| Source metadata inventory, compressed | `bbd01a38bf41193dc59647598fb5bf6991ff670aed1102b3484b83da6fade24f` |
| Inventory with D-drive copy status, compressed | `65f35a066682549dcea204fe011992fb85cb42bf2b46d6f7c0eca3290375f17d` |
| Published pilot snapshot, 103,505,386 bytes, exact D copy | `7389198818f8e0e3e50da5f78438c532ce4e5eb3528da069e9a1c0d6ae1d5c19` |
| Final PostgreSQL snapshot, 303,858,712 bytes, exact D copy | `0d5a2c20c606cc195137b918c03587234f5ccbf71e384dfc2edd3eb91117302a` |

Detailed file metadata is stored in the access-restricted and Git-ignored preflight folder under `.local`. The 28,908 database rows and 28,905 captured body paths are different units. The previous database restore verified archived rows and finished at revision `20590`, high view `9358233`. This preflight verified original files separately. [M1.3 transfer](M1_3_FINAL_BACKUP_TRANSFER_REPORT.md) · [M1.3 restore](M1_3_FINAL_RESTORE_VERIFICATION_REPORT.md)

## Outstanding transfers and review

| Required candidate | Inventoried | Exact D copy | No exact copy in checked folders |
| --- | ---: | ---: | ---: |
| Pilot wire bodies | 9,775 | 9,775 | 0 |
| Final soak wire bodies | 19,130 | 2 | **19,128** |
| All required candidates | 28,948 paths, 1,390,243,961 bytes | 9,805 paths, 710,348,055 bytes | **19,143 paths, 679,895,906 bytes** |

The 15 remaining non-body candidates include the final soak baseline dump and metadata, both final-soak ledgers, four reliability logs, six final-soak integrity or reconciliation artifacts, and one pilot monitor preflight manifest. Exact paths and hashes are in the private inventory. Of the 77 items awaiting scope or confidentiality review, 37 (214,177 bytes) also lack an exact copy in the checked folders. Three of the 77 have an unresolved format or purpose. Preserve these until they can be classified. Fixtures and diagnostics are recorded separately from live evidence.

## Implementation scope and recovery gate

Local `main` and GitHub `main` matched `b75216b63321f5d50aec55e0d0c90bf2749a39df`. Its CI run succeeded. Commit `5e491b8` is the earlier receipt and monitoring implementation. The current GCS path validates M1.4 spool segments against a database binding and requires a recovery cut with migration 003 present. Historical M1.3 body files and PostgreSQL backups need a separate legacy inventory. Keep original bytes intact and avoid fabricating M1.4 receipts or rewriting the M1.3 backup. [Current commit](https://github.com/omkar150p/phase-datahub/commit/b75216b63321f5d50aec55e0d0c90bf2749a39df) · [CI run](https://github.com/omkar150p/phase-datahub/actions/runs/46651114107) · [Spool binding](../../src/archive-spool.ts) · [Recovery checks](../../src/archive-recovery.ts)

After authorization, stage the endangered originals off-host first and recheck each source hash. Use immutable, bounded archive batches with a per-file index, source digests, and an independently retained manifest hash. Verify object names, generations, lengths and SHA-256 by downloading with an independent reader. Extract into an isolated environment from GCS alone, verify each file, restore the final PostgreSQL 17 custom dump and rerun the prior M1.3 database, transport and API checks. Record missing, conflicting or excluded items explicitly. A fresh timed restore is the outstanding recovery proof. The existing worker is relevant to a future active spool and is unnecessary for this static transfer. [Recovery baseline](M1_3_FINAL_DATA_RECONCILIATION_REPORT.md) · [Production budget gate](M1_4_3_PRODUCTION_GCP_BUDGET_REPORT.md)

**NO GO for deleting the source or declaring historical disaster recovery complete.** Phase 1 and the read-only fiscal and authorization checks are complete. No original evidence was transferred and no cloud resources were created in this phase.
