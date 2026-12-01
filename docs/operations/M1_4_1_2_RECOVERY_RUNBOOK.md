# M1.4.1 local recovery runbook

These procedures were used in the isolated Linux lab with the supplied systemd units. Use the normal service names only on the intended writer and reader services. Verify the database and spool identity before operating. The historical M1.3 units and databases are a separate archive.

## Status and evidence

- Check supervised state with `systemctl show phase-datahub-collector.service phase-datahub-monitor.service -p Id -p ActiveState -p SubState`.
- Read the private monitor snapshot with the monitor already configured. Set `MONITOR_STATE_FILE` to the private status file and run `node dist/src/monitor-main.js --status`. An unhealthy or stale snapshot returns a nonzero status.
- Read the relevant structured incidents with `journalctl -u phase-datahub-monitor.service --no-pager -o cat`. Compare the named incident ID, severity, first/last timestamps and recovery event. Keep logs and receipts private.

## RPC outage and stalled data

Check the monitor's independent RPC condition and the affected view/head signals. A transport recovery follows a successful probe. A stale sampled view or head has its own clock. Compare the observed and committed highs. Use the collector journal for capture or write failures. Preserve the existing checkpoint and use the normal retry and replay behavior when dependencies return.

## PostgreSQL outage or collector crash

Record the pending operation name, hash, original checkpoint and service state. The lab verified a retained segment with `sha256sum -c` against a private manifest. Restore the intended PostgreSQL service, then start the existing collector with `systemctl start phase-datahub-collector.service` if it is stopped. Verify that the original operation and receipt IDs appear once in the ledger, pending clears, and the checkpoint progresses only after commit. Check status and recovery in the independent monitor. A database identity mismatch requires a separate reconciliation decision.

In the disposable guest and Compute Engine reset exercises, recovery preserved and replayed the original segment. Before a hard-reset drill, verify the exact disposable instance, installed unit and environment files, enabled service state, identified database and pending segment hash. Flush newly installed test setup and its directories to persistent storage before the drill. After reset, verify the new guest boot ID and independent monitor invocation, then confirm the old checkpoint while the test write gate is still active. The collector validates database bindings and replays retained evidence before new view requests. [Verified reset procedure](../audit/M1_4_1_2_INTEGRATED_FAILURE_TEST_REPORT.md)

## Incomplete writes, corrupt evidence and disk pressure

Preserve the original segment and stop any unhealthy writer. An interrupted append can retain valid prefix frames. An invalid sealed frame or mismatched database link requires operator review. Compare audited hashes and inspect the fault status before attempting a restart. Avoid editing or truncating the only copy, clearing the spool, resetting checkpoints, or manufacturing a missing receipt.

The verdict depends on spool allocation, operating-system free blocks and inode reserves. If admission stops, keep the monitor running, preserve existing receipts, and restore headroom using an approved operational plan. The isolated `ENOSPC` test retained both the previously valid segment and the incomplete operation for inspection.

## Monitor crash and local status recovery

The independent systemd monitor restarts on failure and reports its watchdog state. Use the same service-state and journal commands to verify resumed samples. Its persisted incident IDs help confirm continuity after a restart. If monitor state storage fills, use its local journal to see live samples and check the age of the saved status.

## Backup restore and historical reads

An actual M1.3 dump rehearsal used an independent PostgreSQL 17.12 instance. Verify the original SHA-256 before import. Restore into the identified fresh clone using the verified source procedure, compare table and sequence fingerprints, run versioned migration 003 and recheck historical list, pagination, detail and gap results. Keep the M1.3 dump and original archive outside the migration target. [M1.3 restore command](../audit/M1_3_FINAL_RESTORE_VERIFICATION_REPORT.md) · [M1.4 clone verification](../audit/M1_4_1_2_INTEGRATED_FAILURE_TEST_REPORT.md)
