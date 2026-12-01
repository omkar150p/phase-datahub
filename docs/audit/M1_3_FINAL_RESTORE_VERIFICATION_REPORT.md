# M1.3 independent final restore

**PASS.** The actual final 24-hour archive was restored into a fresh Windows PostgreSQL 17.12 cluster. The dump hash, structure, every archive table and application reads were checked independently. [Backup transfer verification](M1_3_FINAL_BACKUP_TRANSFER_REPORT.md)

## Input and target

| Field | Verified |
| --- | --- |
| Original VPS file | `backups/final.dump` |
| VPS and Windows SHA-256 | `0d5a2c20c606cc195137b918c03587234f5ccbf71e384dfc2edd3eb91117302a` |
| File size | 303,858,712 bytes on both hosts |
| Format | PostgreSQL custom, archive format 1.16-0 |
| Source and target versions | PostgreSQL 17.12. Local `pg_restore`, `pg_dump`, `psql` and `initdb` 17.12 |
| Fresh Windows target | `phase_datahub_restore_soak_final` on `127.0.0.1:45478` |
| Fresh target cluster ID | `7714222825407638484` |
| Restore command exit | 0 |
| Restore start and finish, UTC | 2026-12-01T06:48:24.4099942+00:00 to 2026-12-01T06:51:58.3636154+00:00 |
| Restore time | 213.954 s |

Verified the dump SHA-256 again immediately before restore and after the command returned. The target had one PostgreSQL listener on loopback. Its cluster identity differed from the VPS and all prior Windows pilot and test clusters. The Windows wrapper's first launch stalled after starting the empty postmaster, before database creation. The operator verified the exact loopback cluster and empty target, stopped it, and restarted the same newly initialized cluster with separate process output. The dump was restored once. An initial read-only reconciliation pass repeatedly scanned the new occurrence table. The verifier then used index lookups scoped to its transaction. The cluster was stopped after the audit.

~~~powershell
pg_restore --no-owner --no-privileges --single-transaction --exit-on-error --verbose -h 127.0.0.1 -p 45478 -U phase_full_restore -d phase_datahub_restore_soak_final final.dump
~~~

## Database and application checks

The source and Windows catalogues agreed on the application schema `public`, **10 tables**, **75 columns**, **18 valid and ready indexes**, **58 validated constraints**, four identity sequences and the `plpgsql` 1.0 extension. Constraints include **10 primary keys** and **16 foreign keys**. Migrations **001** and **002** matched the exported ledger and repository SQL checksums. Sequence configuration, table/column ownership links, current values and `is_called` matched. PostgreSQL objects belong to the new isolated Windows restore owner. Source role grants were omitted by the restore command.

| Check | Verified result |
| --- | --- |
| All table contents | Ten matching row counts and ordered fingerprints, including checkpoints, gap reconciliation, raw rows, normalized projections and observations |
| Raw and decoded archive | 28,908 raw records verified against ID and original request/response digest metadata. The verifier decoded 20,738 view responses and matched 2,092,744 occurrences at their original offsets |
| Representatives | 412,739 projections matched across hosts and resolved to their stored representative occurrences |
| Checkpoint and source | Revision 20590, high view 9358233, chain 1015, original source and genesis |
| Historical list and keyset | HTTP 200 with strictly descending numeric IDs and exclusive next cursor |
| Individual view | HTTP 200 for 9358233. The current RPC response and occurrence offset matched. The signer-conflict example 8824470 remains unresolved with evidence |
| Block heads | Latest and finalized returned separate source observations with matching response references, hashes and heights |
| Gap lookups | HTTP 404 with the matching state and archived evidence reference for each sampled candidate and unrecoverable range |

The current application checkout `b3fde13ae8c81461d1dce25ed9a0aa4fd045e6c1` supplied the historical API and normalizer for these read-only tests. The collection runtime remained pinned to `1947a1e9f3328a235295a57fcad86cf92b1193d7`. Historical API injection opened no API listener. The final comparison found zero unexplained differences. [Full reconciliation](M1_3_FINAL_DATA_RECONCILIATION_REPORT.md)
