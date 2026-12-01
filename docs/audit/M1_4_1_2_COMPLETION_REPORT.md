# Phase DataHub M1.4.1 combined completion decision

**REVIEW REQUIRED.** Durable evidence capture and an independent reliability monitor are implemented. The Linux lab verified replay, checkpoint fencing, byte preservation, monitor restart and disk exhaustion. A physical reboot of a disposable VPS is still a required acceptance gate. The current VPS contains the sealed M1.3 historical evidence and is outside the failure matrix.

| Gate | Evidence |
| --- | --- |
| Shared design and capture | Published the contract before code. The Linux collector requires a durable spool, stable attempt UUIDs and a PostgreSQL evidence ledger. [Architecture](../architecture/M1_4_1_DURABLE_CAPTURE_AND_MONITORING.md) · [Durable capture](M1_4_1_DURABLE_CAPTURE_REPORT.md) |
| Independent monitoring | Separate live RPC probes, read-only PostgreSQL checks, spool and heartbeat status, supervised watchdog, local phase-specific alerts and recovery. [Monitoring](M1_4_2_MONITORING_REPORT.md) |
| Automated tests | Full isolated Linux suite **68 passed, 0 failed, 0 skipped**. |
| Historical compatibility | PostgreSQL 17.12 exact M1.3 dump clone migrated to 003. Legacy table fingerprints, indexes, constraints, sequence values and historical API reads matched. |
| Failure handling and performance | Real isolated PostgreSQL stop, process kills, forced WSL guest restart and ENOSPC plus test-controlled faults. [Failure matrix and measured workload](M1_4_1_2_INTEGRATED_FAILURE_TEST_REPORT.md) |
| Operations | Local status CLI and isolated recovery commands documented. [Recovery runbook](../operations/M1_4_1_2_RECOVERY_RUNBOOK.md) |

Retention keeps all receipts, including committed evidence, until an approved verified off-host policy exists. This can stop new admissions on a constrained disk. Local evidence remains exposed to loss of the whole spool volume. Independent RPC probes measure one source and bounded samples. The collector and monitor were exercised in a disposable lab, with a single source writer per spool and separate role credentials.

The next decision is to finish the physical VPS recovery gate on a disposable environment. Afterwards M1.4.3 can design and validate remote evidence retention and restore without changing the historical archive.
