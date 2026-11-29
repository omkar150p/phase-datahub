# M1.3 full pilot dump restore verification

**PASS.** The VPS's actual final 12-hour pilot dump restored into a fresh Windows PostgreSQL 17.12 cluster. PostgreSQL integrity, byte-for-byte archives, occurrence and gap records, checkpoint state, and application queries all matched the sealed evidence.

## Source and backup protection

| Check | Verified result |
| --- | --- |
| Collector and verification commits | VPS pilot checkout `1947a1e9f3328a235295a57fcad86cf92b1193d7`. Windows application verification built from `68dd689f6a8273beaa126f214a9a0ed5a21d3d93` on `main`. |
| Source database | `phase_datahub_soak_m13`, VPS loopback `55473`, system ID `7713285729830637525`. A read-only check on 29 Nov at `17:31:26 UTC / 23:01:26 IST` matched the sealed checkpoint and archive totals. The collector unit had exited successfully. |
| Backup | `final.dump`, **103,505,386 bytes**, custom format, gzip compression, format 1.16-0, 66 catalogue entries. Server and dump utility both PostgreSQL 17.12 (Ubuntu build). |
| SHA-256 | `7389198818f8e0e3e50da5f78438c532ce4e5eb3528da069e9a1c0d6ae1d5c19`. Matched the VPS file, sealed dump manifest and D: copy. The source hash matched after the restore. |
| Evidence bundle | **145,854,222 bytes**, matching VPS and Windows SHA-256 `678cbec37f32dcb6bf7cbe87a8d0c1c43dcb5de48f782621994cf8dae3acc33f`. |
| VPS backup permissions | Verified `0700` on pilot artifact and backup directories and `0600` on dump, manifest and sealed transfer bundle. The private staging directory is `0700`. The intended service and transfer accounts own their respective files. |
| Windows NTFS | Protected run roots allow the intended current account, SYSTEM and local Administrators only. Verified effective ACL entries on the original dump, backup directories and new restore root. Ordinary users have no allow entry. Checked Git ignore and tracked-file status. |
| Restore tooling | Windows `initdb`, `postgres`, `pg_ctl`, `pg_restore`, `pg_dump`, `psql` and `pg_controldata` report 17.12. The only installed extension in the restored database is standard `plpgsql 1.0`. The migration ledger was checked with the normalized SQL checksums from the repository. |

## Restore and validation

- New target `phase_datahub_restore_pilot_final`, `127.0.0.1:45477`, system ID `7713647767174715860`. Verified server, data directory and listener before creating or connecting to the target database. The earlier fixture restore on `45474` and the historical archive on `55432` are separate.
- The import ran from **29 Nov 17:32:59.201 to 17:33:48.075 UTC / 23:02:59.201 to 23:03:48.075 IST**, taking **48.874 s**. `pg_restore` exited 0 using a single transaction. The Windows restore password lived in a private initialization file only for `initdb`. It was then removed. The scratch credential is stored in an ACL-protected DPAPI file.
- Application integrity finished **29 Nov 17:37:23.858 UTC / 23:07:23.858 IST** after **102.841 s** of validation. The first validation attempt stopped before querying because the DPAPI reader retained the file's trailing newline. Trimming the newline fixed the credential decode. The restored database and dump remained unchanged. The scratch postmaster was stopped after validation and port 45477 stopped listening.

| Integrity check | Observed result |
| --- | --- |
| Schema | **10 application tables, 18 valid and ready indexes and 58 validated constraints**. Catalogue object identities matched. Migration 001 `5894440339ea6e12348d4c5ea9e23363ccf5cca2b756c7b950a1cb6a4fd7c818` and 002 `0a8ed89d3c152f7669f62d74cee99c347f9c3a8f410286cf8760f6b35acdbe4c` matched dump and repo. |
| Original evidence | **9,777** raw IDs and request/response hashes matched, including source, RPC method, size and stored timestamp values. Raw bodies totaled **274,115,892 bytes**. |
| Observations | Re-decoded all **7,009** archived view responses. All **709,374** stored occurrences matched normalized data, original response and index. Verified **37,489** repeats inside individual responses and **566,281** repeated occurrences across responses above the first occurrence per ID. |
| Projections and checkpoint | **143,093** distinct IDs and projections, zero bad current provenance references. Revision **6959**, high view **8967877**, chain **1015**, expected genesis and retention/receipt timestamps matched. |
| Gaps | **29** active candidate, **298** active unavailable-from-source, **298** superseded and **0** collector observation gaps matched the sealed inventory. Zero active gaps contained an archived occurrence. |
| Historical API | Main-branch list, paginated list and detail returned HTTP **200** via Fastify injection with real database queries. View **8824470** preserved its unresolved signer discrepancy. Sample views **8956924** and **8825196** returned HTTP **404** with their respective candidate/unrecoverable classifications and evidence IDs. |

## Reproduction and evidence

Use a verified fresh loopback cluster. The restore used `initdb --auth=scram-sha-256`, `createdb -T template0`, `pg_restore --list` and `pg_restore --no-owner --no-privileges --single-transaction --exit-on-error -h 127.0.0.1 -p 45477 -d phase_datahub_restore_pilot_final final.dump`. `npm run build` passed locally. `verify-restored-db.mjs` reads one repeatable-read snapshot, checks archive hashes and replays the RPC bodies. The API checks made no public listener.

Private evidence root `D:\PhaseDataHub\.local\m13-soak\restore-24h-20261129`. The run's `windows-pilot` directory contains the catalogue, cluster identity, restore log and `application-integrity.json`. The source manifests and original dump stay in the protected 12-hour pilot folder. This closes the full-restore requirement for the **12-hour** pilot backup. A final dump from the later 24-hour run requires its own restore. [Original 12-hour pilot result](M1_3_12H_PILOT_COMPLETION_REPORT.md)
