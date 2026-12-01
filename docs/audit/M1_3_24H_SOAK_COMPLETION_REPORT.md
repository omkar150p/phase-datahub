# M1.3 24-hour collector soak

**PASS.** The Phase mainnet collector ran one continuous 24-hour window and completed the separately measured 30-minute recovery. The application was pinned to `1947a1e9f3328a235295a57fcad86cf92b1193d7`, with Node.js 24.22.3 and PostgreSQL 17.12. Source chain ID was `1015`.

## Main window and controlled recovery

| Measurement | Main window | Recovery window |
| --- | ---: | ---: |
| First committed poll, UTC | 2026-11-29 19:06:51.889 | 2026-11-30 19:07:02.119 |
| Scheduled stop requested, UTC | 2026-11-30 19:06:51.963 | 2026-11-30 19:37:02.342 |
| Monotonic duration, s | 86,400.074 | 1,800.222 |
| Committed polls | 13,350 | 281 |
| Failed polls | 0 | 0 |
| RPC attempts | 18,738 | 396 |
| RPC timeouts / retries | 2 / 2 | 0 / 0 |
| Archived responses added | 18,736 | 395 |
| Observation occurrences added | 1,355,243 | 28,127 |
| Monitoring samples / sampler failures | 1,435 / 0 | 30 / 0 |
| Largest monitoring sample interval, s | 65.255 | 62.452 |
| Distinct body hashes in segment | 18,737 | 395 |

The main collector exited gracefully at **2026-11-30 19:06:52.026 UTC**, exit code **0**. The supervisor launched the recovery collector at **19:06:58.931 UTC**. The first recovered commit followed the main exit by **10.093 seconds**. Recovery exited gracefully at **19:37:03.581 UTC**. The latched systemd unit remained `active (exited)` with `Result=success`, `MainPID=0` and **zero automatic restarts**. One in-flight request was cancelled during the planned recovery shutdown.

The checkpoints advanced **6959 → 20309 → 20590** and high views **8967877 → 9352814 → 9358233**. The recovery cursor **9352807** derived from the stored high view with the existing overlap. All **28,513** pre-restart raw records, including the last main commit's evidence, matched after recovery. The single collector observation gap spans the period before the measured main window. Its recorded resume timestamp, **2026-11-29 19:06:43.572 UTC**, preceded the first committed poll. The source gap classifications were retained.

Independent checks paired all **19,134** transport starts and outcomes, rehashed **19,130** distinct saved bodies, and matched every archived response added by both windows. The **9,777** inherited raw records matched the verified pilot seed. All **100** in-process historical API list and detail checks returned HTTP 200. [Data reconciliation](M1_3_FINAL_DATA_RECONCILIATION_REPORT.md)

## Infrastructure

The isolated collector ran on `phase-datahub-vps` in Mumbai `asia-south1-a`, e2-medium, two vCPUs, with a 30 GiB boot disk. Collector peak RSS was **263,216 KiB** in the main window and **257,864 KiB** in recovery. Peak sampled main CPU was **8.74% of one core**. Minimum available RAM recorded during the segments was **655,184 KiB**. The last sealed archive was **2,333,767,347 bytes** at the database level, up **1,559,429,120 bytes** from the restored seed. The subsequent VPS inspection recorded **28%** disk usage, approximately **7.83 GiB used** and **20.17 GiB available**.

The final backup snapshot was recorded at **2026-11-30 19:44:10.712 UTC**, after both collection windows and the VPS archive checks. [Backup transfer](M1_3_FINAL_BACKUP_TRANSFER_REPORT.md) · [Restore verification](M1_3_FINAL_RESTORE_VERIFICATION_REPORT.md)
