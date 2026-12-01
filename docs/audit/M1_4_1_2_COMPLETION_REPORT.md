# Phase DataHub M1.4.1 combined completion decision

**GO — M1.4.1 COMPLETE.** Durable evidence capture and independent monitoring passed the isolated acceptance checks, including a forced Google Compute Engine reset and exact replay. The historical M1.3 VPS and its archive were outside the failure matrix.

| Gate | Evidence |
| --- | --- |
| Shared design and capture | Published the contract before code. The Linux collector requires a durable spool, stable attempt UUIDs and a PostgreSQL evidence ledger. [Architecture](../architecture/M1_4_1_DURABLE_CAPTURE_AND_MONITORING.md) · [Durable capture](M1_4_1_DURABLE_CAPTURE_REPORT.md) |
| Independent monitoring | Separate live RPC probes, read-only PostgreSQL checks, spool and heartbeat status, supervised watchdog, local phase-specific alerts and recovery. [Monitoring](M1_4_2_MONITORING_REPORT.md) |
| Automated tests | Full isolated Linux suite **68 passed, 0 failed, 0 skipped**. |
| Historical compatibility | PostgreSQL 17.12 exact M1.3 dump clone migrated to 003. Legacy table fingerprints, indexes, constraints, sequence values and historical API reads matched. |
| Failure handling and performance | All 12 scenarios passed their isolated procedures, including PostgreSQL interruption, SIGKILL, actual ENOSPC and the Compute Engine reboot repeat. The first reset preserved the spool and exposed unsynced test service files. [Failure matrix and measurements](M1_4_1_2_INTEGRATED_FAILURE_TEST_REPORT.md) |
| GitHub Actions | The implementation commit passed `npm ci` and `npm test`. [Actions](https://github.com/omkar150p/phase-datahub/actions/runs/46637169702) |
| Operations | Local status CLI and isolated recovery commands documented. [Recovery runbook](../operations/M1_4_1_2_RECOVERY_RUNBOOK.md) |

Retention keeps all receipts, including committed evidence, until an approved verified off-host policy exists. This can stop new admissions on a constrained disk. Local evidence remains exposed to loss of the whole spool volume. Independent RPC probes measure one source and bounded samples. The collector and monitor were exercised in a disposable lab, with a single source writer per spool and separate role credentials.

The writer replays pending evidence before issuing new archive polls, while the monitor continues its independent probes during write outages. The replay exercises used a fixture RPC. Sustained live VPS throughput, storage sizing and off-host restore remain follow-up checks. M1.4.3 can now design and validate private, checksum-verified off-host retention and restore.
