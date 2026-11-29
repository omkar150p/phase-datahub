# M1.3 12-hour reliability pilot completion report

**Verdict — PASS. 12-HOUR RELIABILITY PILOT — COMPLETED**

The pinned collector ran continuously for **12 h 00 min 00.025 s** from the first committed poll to the scheduled shutdown signal. A planned restart recovered from the committed checkpoint and completed a separate **30 min 00.332 s** observation window. The final dump and evidence bundle matched their VPS SHA-256 values on the D: drive. The isolated Windows fixture restore passed. The final pilot dump was read and reconciled offline, and a full restore of that dump remains open.

**THIS IS NOT A COMPLETED 24-HOUR SOAK.**

## Run timeline

| Event | UTC | IST |
| --- | --- | --- |
| Supervisor launched main collector, PID 9881 | 2026-11-28 18:25:06.924 | 2026-11-28 23:55:06.924 |
| Collector logged startup after verifying Phase identity | 2026-11-28 18:25:09.638 | 2026-11-28 23:55:09.638 |
| Main observation started at first commit | 2026-11-28 18:25:10.809 | 2026-11-28 23:55:10.809 |
| Main window ended at planned SIGTERM | 2026-11-29 06:25:10.835 | 2026-11-29 11:55:10.835 |
| Main collector logged shutdown and exited 0 | 2026-11-29 06:25:10.844 / 06:25:11.392 | 2026-11-29 11:55:10.844 / 11:55:11.392 |
| Supervisor launched recovery collector, PID 23525 | 2026-11-29 06:25:14.077 | 2026-11-29 11:55:14.077 |
| Recovery collector logged startup after verifying Phase identity | 2026-11-29 06:25:16.531 | 2026-11-29 11:55:16.531 |
| Recovery window started at first resumed commit | 2026-11-29 06:25:17.279 | 2026-11-29 11:55:17.279 |
| Recovery window ended at planned SIGTERM | 2026-11-29 06:55:17.612 | 2026-11-29 12:25:17.612 |
| Recovery collector logged shutdown and exited 0 | 2026-11-29 06:55:17.621 / 06:55:18.162 | 2026-11-29 12:25:17.621 / 12:25:18.162 |
| Supervisor recorded completion after verification and backup | 2026-11-29 06:57:14.173 | 2026-11-29 12:27:14.173 |
| D: evidence transfer and checksum verification passed | 2026-11-29 14:00:51.111 | 2026-11-29 19:30:51.111 |

The main process lived **12 h 00 min 04.468 s** from launch to exit. Its application startup-to-shutdown logs span **12 h 00 min 01.206 s**. The recovery process lived **30 min 04.085 s**. From main launch to recovery exit, wall time was **12 h 30 min 11.238 s**, including a **2.685 s** gap between processes. Total collector process time across both segments was **12 h 30 min 08.553 s**. From main launch through the sealed outcome, wall time was **12 h 32 min 07.249 s**, including post-run checks and export. The main and recovery acceptance windows use the supervisor's monotonic clock and agree with their logged UTC endpoints to within 1 ms.

Systemd reported `Restart=no`, `NRestarts=0`, `SubState=exited`, `MainPID=0` and exit status 0. Its journal contains one service start for the run. The supervisor recorded two collector launches and their planned exits. The logs show zero crashes, unexpected restarts, manual stops, shutdown timeouts, or fatal collector events.

## Source, infrastructure, and Phase identity

| Item | Verified result |
| --- | --- |
| Collector source | Clean detached checkout `1947a1e9f3328a235295a57fcad86cf92b1193d7`. Package-lock SHA-256 `24cfd241e0936b3f07cc9c12421eac8dce1d6f2bb3f6aefa622ebcbc5549b4e0`. The local `main` checkout was at `feb01338baa9ab0f0dddae4fc40103ec56262347`. The commits differ only in two audit documents. |
| VPS | `phase-datahub-vps`, project `phase-datahub-261127`, instance ID `6313188408716165358`, Mumbai `asia-south1-a`, `e2-medium`, 30 GiB balanced boot disk. Ubuntu 24.04.5 LTS, kernel `7.0.0-1018-gcp`, x86-64, 2 vCPUs and 4,002,052 KiB guest RAM. |
| Runtimes | Node `24.22.3`, npm `11.19.1`, PostgreSQL `17.12` on the VPS, PostgreSQL `17.12` Windows restore tools. Pinned VPS suite before the run recorded 54 tests passed, 0 failed and 0 skipped on isolated port `55475`. |
| Pilot database | `phase_datahub_soak_m13` on VPS `127.0.0.1:55473`, system identifier `7713285729830637525`, data directory `/var/lib/phase-datahub-soak/m13-1947a1e/pgdata`. The independent verification session used read-only transactions. |
| Source identity | Source ID `1`, endpoint `https://rpc-main.phase.xyz`, chain ID `1015`, genesis `0x50b453b2fc402366a4341b111cd63539676277199c34339f07a10e73f964e2f7`. Both collector processes logged the same source. Captured `eth_chainId` and genesis block responses independently matched these values for each process. |
| Migration ledger | `001_init.sql` SHA-256 `5894440339ea6e12348d4c5ea9e23363ccf5cca2b756c7b950a1cb6a4fd7c818` and `002_observation_integrity.sql` SHA-256 `0a8ed89d3c152f7669f62d74cee99c347f9c3a8f410286cf8760f6b35acdbe4c` matched the live, dump and fixture restore manifests. |

[Collector commit](https://github.com/omkar150p/phase-datahub/commit/1947a1e9f3328a235295a57fcad86cf92b1193d7)

## Collection and reliability

| Measure | Main | Recovery | Total |
| --- | ---: | ---: | ---: |
| View poll cycles with recorded outcomes | 6,677 | 282 | 6,959 |
| Committed polls / failed polls | 6,677 / 0 | 282 / 0 | 6,959 / 0 |
| Successful poll intervals measured | 6,676 | 281 | 6,957 |
| Interval min / median / p95 / max, seconds | 1.476 / 6.077 / 7.800 / 14.943 | 5.367 / 6.068 / 7.802 / 11.953 | Excludes the interval between processes |
| HTTP attempts / complete HTTP responses | 9,380 / 9,379 | 398 / 398 | 9,778 / 9,777 |
| Timeouts / actual retries | 1 / 1 | 0 / 0 | 1 / 1 |
| Empty committed view pages | 0 | 0 | 0 |
| Out-of-order committed view pages | 4,837 | 182 | 5,019 |
| Within-page repeated occurrences in committed polls | 10,352 | 392 | 10,744 |

Actual transport attempts included 7,010 `phase_getViewRecords`, 2,766 `eth_getBlockByNumber`, and 2 `eth_chainId`. Each attempt has a recorded end. All 9,777 HTTP responses were 200 with complete bodies. The remaining attempt timed out with zero bytes and no HTTP status at **2026-11-29 01:00:38.318 UTC / 06:30:38.318 IST**. The second attempt for the same request returned a complete HTTP 200 response at **01:00:39.268 UTC / 06:30:39.268 IST**, and the poll succeeded. The collector recorded one typed RPC error, zero HTTP 429s, zero head or retention-probe failures, zero partial-body reads, and zero complete bodies without a matching archive commit.

Attempt latency across all 9,778 attempts, including the timeout, was **111.05 ms min, 1,042.55 ms median, 1,390.02 ms p95, and 5,001.46 ms max**. The p95 uses nearest rank. Successful poll intervals use committed event times within each segment. The collector logs count poll outcomes. HTTP attempt logs count retries and ancillary RPCs separately.

### Database integrity, observations, and gaps

- The database started empty. Final archive totals were **9,777 raw response rows and 274,115,892 response bytes** across 6,959 winning view pages, 50 retention probes, 1,382 latest heads, 1,382 finalized heads and 4 chain identity responses. There were **9,775 distinct body hashes** and **274,114,147 bytes** in the content-addressed capture files.
- The final snapshot held **143,093 distinct projected view IDs** and **709,374 indexed occurrences**. Re-decoding all **7,009** archived view responses matched the stored occurrence counts, source IDs, offsets, view IDs and normalized records. The audit counted **37,489 repeated occurrences within individual responses**, including probes. Across the full archive there were **566,281 occurrences beyond the first one per distinct view ID**, including overlapping polls and retention probes. Repeated and out-of-order observations were kept with their original positions.
- Pending view responses, unsupported responses, invalid projection references, active gaps containing a projected view, and checkpoint revision mismatches each counted **0**. The pinned decoder was used to reconcile the archive. Offline checks separately streamed raw records from the dump and rehashed each request and response against the archive and capture manifests.
- Projected views covered `8824456` through `8967877`. There were **329 unobserved numeric IDs in 327 intervals** within that span. All 329 IDs were covered by source gap records: **29 active candidate ranges** and **298 active ranges classified as unrecoverable from this source**. **298 superseded gap rows** were retained. **0 IDs** were outside the active gap coverage within the observed span. The database recorded **0 collector observation gaps**. Source-relative omissions and retention limits describe the configured endpoint's evidence. Protocol-level completeness and independent consensus verification remain outside the pilot evidence.

### Resource and storage measurements

| Measure | Main | Recovery |
| --- | ---: | ---: |
| Resource samples / failed database samples | 718 / 0 | 30 / 0 |
| Peak collector RSS | 257.1 MiB | 253.7 MiB |
| Peak sampled CPU, share of one core | 8.13% | 3.58% |
| Highest sampled cumulative collector CPU time | 308.06 s | 14.83 s |
| Minimum free disk space | 23.82 GiB | 23.77 GiB |
| Minimum free inodes | 3,684,769 | 3,684,370 |
| Minimum guest available memory | 778.8 MiB | 1,719.8 MiB |
| Sampled OOM kill counter range | 0–0 | 0–0 |
| Resource warning or safety-stop events | 0 | 0 |

PostgreSQL size grew from **8,337,075** to **808,294,067 bytes**, an increase of **799,956,992 bytes**. WAL directory size grew from **16,777,216** to **67,108,864 bytes**. The cluster WAL location advanced **1,922,958,520 bytes** from baseline to the immediate post-recovery snapshot (`0/19E6CB0` → `0/743C7168`). This LSN delta measures cluster WAL advancement. Remaining on-disk WAL size is reported separately.

## Controlled restart — PASS

The main collector drained after SIGTERM and exited after **0.557 s**. Revision `6677` with high view `8962585` was the committed boundary. The second process resumed with the expected overlap cursor `8962578` and first committed high view `8962618` **5.887 s** after the first process exited. The recovery segment then ran for **1,800.332 s** before its own graceful shutdown, which took **0.550 s**.

The final checkpoint was revision `6959` at view `8967877`. Source ID, checkpoint range and commit counts agreed between live PostgreSQL, the dump manifest and the supervisor. Ordering checks found no checkpoint regression. All **9,379** pre-restart raw rows survived with their IDs, hashes and timestamps intact. Every archived view occurrence matched the wire evidence and offset after recovery, including repeated observations from overlapping requests.

## Backup and restore

- **Final backup and transfer — PASS.** The VPS created `final.dump` using an exported PostgreSQL snapshot. The 103,505,386-byte dump and 145,854,222-byte evidence bundle matched source SHA-256 values on D:. Windows `pg_restore --list` read the catalogue and `pg_restore --file=NUL` read the full dump. The offline check streamed the dump's raw table, matched **9,777** IDs, request and response hashes, and compared the final snapshot with a read-only VPS query. All **9,775** unique captured files matched their SHA-256 filenames.
- **Isolated Windows fixture restore drill — PASS.** Windows denied the proposed `55474` bind because the port was reserved. The owner approved the replacement `127.0.0.1:45474`. PostgreSQL 17.12 restored the fixture to `phase_datahub_soak_m13_restore`, system identifier `7713286105333437196`. The source and restored manifests are byte-identical. They include 11 raw response IDs and hashes, digests covering 139 observations and 59 projections, six repeated occurrences, both migration checksums, and checkpoint revision `3` at view `8294238`. The restored cluster shut down cleanly. The fixture restore completed on **2026-11-28 18:18:03.059 UTC / 23:48:03.059 IST**.
- **Full restore of the final pilot dump — pending.** The existing restore was the fixture drill. The final pilot dump passed full archive read and offline reconciliation. The historical archive on port `55432` was outside all pilot, test, restore and verification connections.

## Evidence inventory

Protected root `D:\PhaseDataHub\.local\m13-soak\pilot-12h-20261128T180424Z`. Paths below are relative to that root. `captures/pilot-off-vps/pilot` contains the sealed pilot evidence.

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| `backups/pilot-evidence.tar.gz` | 145,854,222 | `678cbec37f32dcb6bf7cbe87a8d0c1c43dcb5de48f782621994cf8dae3acc33f` |
| `captures/pilot-off-vps/pilot/backups/final.dump` | 103,505,386 | `7389198818f8e0e3e50da5f78438c532ce4e5eb3528da069e9a1c0d6ae1d5c19` |
| `captures/pilot-off-vps/pilot/backups/final.dump.json` | 3,271,506 | `ea170a4ec964d1edbc4bd28c3ba790a4e3f046df0397855eb226fd3267fbe37b` |
| `captures/pilot-off-vps/pilot/manifests/outcome.json` | 183,939 | `6fb4a3b50f721c7bea41c33a888f5e62f0a228ec1ccc440225eae9033c788a2f` |
| `captures/pilot-off-vps/pilot/manifests/pre-restart.json` | 3,907,899 | `3682df448f0c3b091e5aa03e528b3bac676201955558bacabb8231d2ff2768be` |
| `captures/pilot-off-vps/pilot/logs/lifecycle.jsonl` | 4,817 | `f508cfc7697d2f07b4838cf1dd5346ca44adf41f8a37d6095707ddbc75f52c6d` |
| `captures/pilot-off-vps/pilot/logs/collector.jsonl` | 2,745,184 | `d1914cf749768f39b4998dd65b8eb9264144a231d0f16e16b123c798fa305ba1` |
| `captures/pilot-off-vps/pilot/logs/metrics.jsonl` | 719,135 | `348ee98b64b4450069bada318bccad3db30a7357a0736d90db0f1eca905a819e` |
| `manifests/vps-verification-readonly.txt` | 2,402 | `6d719180cab9188a8413698d88fd9aeba39fe6d12e7f923a687aeaf8f27b783e` |
| `manifests/independent-pilot-verification.json` | 8,643 | `4c1c0f485326f6f185b4f122760ffabf06d022fdf6bcd265cd63930f938a59c6` |
| `backups/fixture.dump` | 88,194 | `1377d79e56b8f9bfd830b4dea1b76694b41f5a0fac3911f561ac407f59f69896` |
| `captures/fixture-evidence.tar.gz` | 17,480 | `786a23232f1a281d0094398d96f4a84787913510bb21332317b6f4e47007b8fb` |
| `manifests/fixture-db.json` and `restore-verification/restored-fixture-db.json` | 1,603 each | `c41c9d61b1d35dc0b7bee17904e4a46aea2ebb63e3a63326639b35c7f3f67481` |

The independent verification manifest also lists hashes for the baseline dump, both segment manifests, the two RPC attempt ledgers, the transfer marker, and the restore evidence. The final dump manifest lists raw response IDs, request and body hashes, and observed and ingested timestamps. The Windows full archive read result is in `manifests/final-dump-read.json`.

## Open work and next milestone

The pilot has enough evidence for a 12-hour reliability pass. One RPC attempt timed out and recovered. The 29 candidate source gap ranges remain unresolved. The run used one Phase RPC endpoint, so evidence about omitted IDs does not extend beyond that source.

Recommended next milestone is the original **24-hour soak** after review, using a new isolated target and the existing polling strategy. Include a full restore drill of this final pilot dump into a separate verified scratch cluster and reserve storage using the measured **799,956,992-byte** database growth and the separate WAL, capture and backup measurements.

This report records the pilot results. Supporting logs, database dumps and raw captures are stored in the Git-ignored run folder.
