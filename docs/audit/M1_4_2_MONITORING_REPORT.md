# M1.4.1 independent monitoring

The monitor is a separate Node.js entry point with its own systemd unit, identity and private persisted state. It probes the Phase RPC directly, reads the spool and collector heartbeat, and queries PostgreSQL in read-only transactions with a separate credential. It binds database and spool identity before reporting cross-component counts. The CLI reads the saved snapshot locally. [Monitor process](../../src/monitor-main.ts) · [Probe and status fields](../../src/reliability-monitor.ts) · [Service unit](../../deploy/systemd/phase-datahub-monitor.service)

## Signals

| Group | Recorded signals and distinctions |
| --- | --- |
| RPC | Independent probe contact success and failure, consecutive failures, timeout/retry totals, measured latency, validation errors and pinned chain/genesis. A failed or unverified source does not stand in for fresh views. |
| Views | Latest observed arrival, previous and highest sampled view, time when sampled high advanced, repeated and out-of-order occurrences in the sample, committed high and last successful ingestion, candidate gaps. A bounded oldest-first sample is reported with saturation when it fills the probe limit. |
| Heads | Separate latest/finalized heights, hashes, node timestamps, last successful receipt, advancing time, and per-tag unavailability or staleness. Heads reflect source observations. |
| Evidence and database | Acknowledgements, distinct PostgreSQL archived and unresolved counts, spool size, pending operations, bounded sampled receipt counts, oldest pending time, replay rate, integrity failures, free space and inodes, independent PostgreSQL health, confirmed ledger timing and collector write failures. Quarantined or unresolved evidence remains visible. |

Defaults are a 120-second probe interval, 32 view entries per probe and a 15-minute identity recheck. Age thresholds are configurable in milliseconds. View and latest thresholds default to ten minutes, and finalized to thirty minutes. These are conservative operational review thresholds. Observe and calibrate before alerting in production. Shutdown and spool stalls remain observable with the collector down.

In one read-only Phase Mainnet check at **2026-12-01 08:07:50.658 UTC**, the pinned identity matched chain **1015** and the genesis hash. A view probe returned three records. Latest and finalized heights were separately **9476482** and **9476480**. Integrated fault tests used a controlled local simulator. [Saved source evidence](../rpc-evidence.md)

## Alerts and supervision

Structured local notifications include stable event type, incident ID, component, severity, first/last time, selected metrics and an operator action. Event levels are configurable. Active incidents persist across restart, repeat after the configured interval, and emit one observed recovery. A period with missing observations does not clear an unobserved incident. If state persistence fails for lack of space, the monitor continues sampling and reports the failure over its local log stream. On an exhausted state volume, the last saved status can become stale. Retain state and logs on storage with independent headroom.

The systemd unit uses watchdog messages, failure restart, an independent service identity, private status storage and a read-only spool mount. A real SIGKILL of the monitor changed its supervised PID while keeping the active incident identity. An RPC network failure and recovery, stale sample, wrong chain, unavailable head, DB outage, replay lag and stopped collector were checked in isolation. The reader role could query only required metadata and could neither read raw response bytes nor write receipt rows. [Integrated failure test report](M1_4_1_2_INTEGRATED_FAILURE_TEST_REPORT.md)
