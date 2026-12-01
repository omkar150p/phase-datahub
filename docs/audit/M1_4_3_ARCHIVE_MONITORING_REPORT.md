
# M1.4.3 archive monitoring

The archive worker writes an atomic, fsynced local status snapshot. The existing reliability monitor consumes it when `ARCHIVE_MONITOR_STATUS_FILE` is set. It uses the same incident deduplication, cooldown, repeat and recovery mechanism as RPC and PostgreSQL monitoring. The monitor needs a read-only path to the archive status file. It needs no GCS credential. [Monitor integration](../../src/reliability-monitor.ts) · [Archive health](../../src/archive-health.ts)

| Signal | Meaning |
| --- | --- |
| Coverage | Eligible, active/deferred, pending, failed, remote-object-present, remotely verified, and operator-attested restore coverage. Committed operation markers, pending evidence, partial files and quarantined files are separate. |
| Bytes and freshness | Current evidence and manifest bytes in the job ledger, pending bytes, oldest unverified evidence, age of the archive snapshot, and observed growth from successive samples. Database snapshots and top-level inventories are tracked by their recovery inventories. |
| Remote performance | Upload duration measures the completed upload pipeline. Read-back duration measures the checked download and its generation/metadata checks. Later reads keep the last measured upload rate. |
| Remote health | Upload retries, authentication and availability, missing objects, changed generations, hash mismatches, invalid manifests and local integrity errors. Availability may be unknown when the worker has made no current observation. |
| Restore attestation | The archiver counts verified manifests in a checksum-pinned, operator-transferred proof from a different PostgreSQL instance. This attests the tested scope, including separately preserved evidence. |

Optional environment settings `ARCHIVE_MONITOR_STATUS_MAX_AGE_MS`, `ARCHIVE_MONITOR_PENDING_AGE_MS` and `ARCHIVE_MONITOR_WARNING_MIB` control age and byte thresholds. Overdue evidence and unobservable worker health are critical. A missing snapshot preserves active archive incidents until a new observation resolves them. Local disk alerts continue to come from the existing monitor. GCS billing budgets require separate account configuration.

The integrated suite verified outage, missing status, retained incident identity, recovery and deduplication within the existing monitor. On the real GCS drill, an interrupted upload left one pending artifact and seven verified. After hard reset and manifest recovery, the worker reported **eight verified, zero pending and zero failing jobs**. The timestamp of retirement is in the failure report. [Failure evidence](M1_4_3_FAILURE_INJECTION_REPORT.md)
