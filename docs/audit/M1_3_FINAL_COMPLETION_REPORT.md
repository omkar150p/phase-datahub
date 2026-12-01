# Phase DataHub M1.3 completion

**PASS · M1.3 COMPLETE.** The isolated 24-hour Phase mainnet soak, separately timed controlled recovery, final backup transfer, independent restore and full application reconciliation passed. The collector runtime used `1947a1e9f3328a235295a57fcad86cf92b1193d7`, Node.js 24.22.3 and PostgreSQL 17.12. The documentation and local regression baseline was GitHub `main` at `b3fde13ae8c81461d1dce25ed9a0aa4fd045e6c1`.

| Gate | Verified result |
| --- | --- |
| Prior 12-hour pilot | Passed. 6,677 main and 282 recovery commits, zero failed polls. Its final dump passed independent restore and provided the unchanged 24-hour seed. [Pilot completion](M1_3_12H_PILOT_COMPLETION_REPORT.md) · [Pilot restore](M1_3_FULL_RESTORE_VERIFICATION_REPORT.md) |
| 24-hour Phase mainnet collection | 86,400.074 continuous seconds, 13,350 commits, zero failed polls or automatic restarts. Two RPC timeouts recovered by retry. [Soak completion](M1_3_24H_SOAK_COMPLETION_REPORT.md) |
| Separate recovery | 1,800.222 seconds and 281 commits. First recovered commit 10.093 s after the main process exited. Final revision 20590, high view 9358233, and 28,513 raw records unchanged across recovery. [Soak completion](M1_3_24H_SOAK_COMPLETION_REPORT.md) |
| Final backup and transfer | PostgreSQL 17.12 custom dump, 303,858,712 bytes on VPS and Windows, SHA-256 `0d5a2c20c606cc195137b918c03587234f5ccbf71e384dfc2edd3eb91117302a`. Original rehashed after transfer. [Transfer](M1_3_FINAL_BACKUP_TRANSFER_REPORT.md) |
| Independent Windows restore | PostgreSQL 17.12, dedicated loopback cluster, restore exit 0. All ten table fingerprints and four sequence states matched. Restored cluster stopped after verification. [Restore report](M1_3_FINAL_RESTORE_VERIFICATION_REPORT.md) |
| Complete data reconciliation | 28,908 raw response rows, 20,738 decoded view pages, 2,092,744 observation occurrences and 412,739 projections matched. All raw rows matched preserved transport evidence, including the 9,777 pilot rows and 19,131 rows added during this soak. [Data reconciliation](M1_3_FINAL_DATA_RECONCILIATION_REPORT.md) |
| Application and automated tests | Restored API list, pagination and detail passed, with verified head references, archived conflict evidence and both expected gap classifications. Local scratch test run passed all **56** tests with zero failures or skips, including migration adoption, concurrent serialization, checksum protection, rollback and historical API integration. |

## Infrastructure and operating state

At close the VPS collector processes were stopped. The 24-hour retry supervisor completed and remains `active (exited)`, `Result=success`, `MainPID=0`. The isolated PostgreSQL service remains active. The normal collector units were absent, the VPS service inventory showed only isolated milestone units, and the collector process count was zero. Continuous operation has no configured service in this environment. The completed database and checkpoint remain at revision **20590** and high view **9358233**.

The permission remediation was limited to four sequence reads for the isolated backup-monitor role and scoped login access. The restore listener was checked on loopback, and all transferred files were stored under the restricted NTFS ACL. The operational logs, dumps, capture spool, credentials and full private inventory were excluded from publication. [Permission remediation](M1_3_PERMISSION_REMEDIATION_REPORT.md) · [Transfer and ACLs](M1_3_FINAL_BACKUP_TRANSFER_REPORT.md)

## Remaining limits and next milestone

The result covers a single source and the measured windows. The original one collector observation gap preceded the measured run. The archive still has **14** active candidate ranges and **991** unrecoverable-from-this-source ranges. Those classifications describe gaps in this source's captured history and the available retention evidence. The historic source investigation and its unresolved causes remain unchanged. [Gap investigation](M1_3_SOURCE_GAP_INVESTIGATION.md)

The Windows dump protects the archived bytes. The full transport ledger and uncommitted or partial body capture spool remain on the VPS, so their longer retention needs a separate operational plan. The run used isolated supervision and bounded capture. A normal operating configuration, durable receipts across database outages, freshness alerts and production storage retention remain future work.

The next milestone should define durable receipt capture with idempotent replay, independent freshness signals for source contact, high-view progress and head age, and an off-host retention and restore policy. Use outage and crash injection against an isolated deployment to test those designs before enabling continuous production collection. [Technical audit priorities](POST_M1_3_FULL_TECHNICAL_AUDIT.md)
