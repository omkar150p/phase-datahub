# M1.3 final backup transfer

**PASS.** The Windows copy matched the original VPS final dump byte for byte. The original was hashed on the VPS again after the transfer. The independent restore is documented separately. [Restore verification](M1_3_FINAL_RESTORE_VERIFICATION_REPORT.md)

## Source and artifact inventory

The PostgreSQL 17.12 database `phase_datahub_soak_m13_24h` provided a custom-format dump from an exported repeatable-read snapshot. The file was created on **2026-11-30 19:40:56.511 UTC**, and the dump manifest recorded the snapshot at **19:44:10.712 UTC**. The completed live database, final outcome and dump manifest matched at source checkpoint revision **20590**, high view **9358233** and last raw ID **28908**. The collector checkout was clean at `1947a1e9f3328a235295a57fcad86cf92b1193d7`.

| Artifact | Bytes | SHA-256 | Purpose |
| --- | ---: | --- | --- |
| `backups/final.dump` | 303,858,712 | `0d5a2c20c606cc195137b918c03587234f5ccbf71e384dfc2edd3eb91117302a` | Actual final custom archive |
| `backups/final.dump.json` | 9,691,792 | `1f4d56d19c87525ef9159cd4d27736d0ef0051f3655100ef147bea0d5ffe535e` | Exported snapshot, row identities and raw body hashes |
| `manifests/outcome.json` | 578,784 | `06d4299deee2b2da41738502fb4e2020e3e2c95ea7da28229caaa273eb9c07de` | Original terminal soak and archive evidence on the VPS |
| `manifests/pre-restart.json` | 11,897,762 | `bedf8173fb7479c4c40d5087dcbe46097bff160c1b496e1fc8f0cb70f8d3c4c7` | Checkpoint and archived response inventory at the restart boundary |
| Selected outcome excerpt, `outcome.json` | 404,240 | `8182a918b6d3141760e7eee25187ac7aa55d7622fe870665b0d705df57517cd0` | Allowlisted gap and aggregate assertions for the restore |

The private inventory covers 16 files with original filenames, lengths, timestamps, hashes and related manifests. It includes baseline and final dumps, terminal and segment manifests, lifecycle, polling, resource and API logs, and both capture ledgers. The original raw capture directory contains **19,130** SHA-256-addressed files totaling **537,513,738 bytes**. Those files stayed on the VPS. Reconciliation read and rehashed each one there. [Data reconciliation](M1_3_FINAL_DATA_RECONCILIATION_REPORT.md)

## Destination and verification

The private evidence directory is on the project's Windows D: NTFS volume. The ACL has inheritance disabled and contains only the current Windows account, SYSTEM and local Administrators. Child files were checked against those same principals. Windows had **187,514,310,656 bytes** free before transfer. The budget was **6,550,320,534 bytes** for the dump, a possible partial transfer copy, metadata, restored relations and WAL, and working files. The three files were copied individually, so archive extraction required zero bytes. Windows listed only system-managed SMB shares.

The transfer used the established authenticated IAP SSH/SCP route. A tunnel startup error interrupted the metadata step. The verified dump was retained, and the two remaining files were transferred after retry. Exact lengths and individual SHA-256 hashes matched. At **2026-12-01 06:43:55.499 UTC**, the Windows verifier recorded PASS. Windows PostgreSQL 17.12 `pg_restore --list` exited **0**, with **66 catalogue entries** and four sequence-state entries. The primary dump digest above is identical for the original and the Windows file.

The original database, dump and capture files stayed in place under the original access restrictions. Windows evidence and VPS transfer staging remain private. This report publishes metadata only.
