
# M1.4.3 off-host archive completion decision

**REVIEW REQUIRED for continuing live archive protection.** The off-host worker, monitoring integration, private Cloud Storage drill and independent disaster recovery passed for the verified synthetic scope. Approval covered the temporary test resources and synthetic evidence. There is no approved persistent production archive for the historical capture-only evidence.

| Acceptance area | Verified result |
| --- | --- |
| Private archive and IAM | Mumbai Regional Standard, access prevention, uniform access, versioning and provider-managed encryption verified. Separate keyless writer and restore reader used managed-folder IAM. Denial tests passed. |
| Evidence and integrity | Eight exact artifacts with generation-pinned complete read-back. Four acknowledged, two valid sealed pending including a transport-unresolved operation, one partial and one quarantined. All eight verified after hard reset with zero backlog. |
| Monitoring | Existing monitor tracks independent archive status, critical generation and hash discrepancy, delayed verification, retries, disk and recovery. The integrated tests verified deduplication and stale status behavior. |
| Disaster recovery | A fresh PostgreSQL 17.12 instance restored the verified snapshot with the uploader stopped. Six replayable artifacts were ingested and two were preserved separately. Thirteen database fingerprints and five historical API checks matched. Repeat replay was idempotent. |
| Tests | Local Linux, Node.js 24.22.3 and isolated PostgreSQL 17.12: **77 passed, 0 failed, 0 skipped**. The stage ran `npm ci`, `npm run build` and `npm test`. No new migrations. Migration 003 and historical API compatibility were verified on the fresh clone. |
| Cleanup and costs | After the D-drive recovery bundle rehash matched, the 29 test object generations, bucket, VM, boot disk and temporary IAM identities were retired. Absence of the billable resources was verified at 12:55:25 UTC. Existing billing configuration was unchanged. Actual invoice charges were unavailable. |

## Operating limits

The same-region archive protects the validated workload from a VM or disk loss. Region-wide outages, loss of project access and evidence captured since the last remote verification are separate risks. Keep the trusted inventory pin off-host through a protected channel. Existing archive support covers versioned spool segments and custom dumps. The historical 19,130 capture-only wire files stayed on the Mumbai host and need an authorized historical transfer plan. The verified M1.3 database dump also exists on the D drive.

The worker retains local evidence. Resumable transfers restart with a new session after process loss and converge on an immutable object name. Retention, long-run service throughput and a timed large recovery are open production checks. The selected archive folder was a temporary test with synthetic evidence. Startup-credit balance and exact invoice consumption were unavailable. [Current-state audit](M1_4_3_ARCHIVE_CURRENT_STATE_REPORT.md) · [Cost](M1_4_3_ARCHIVE_COST_AND_CAPACITY_REPORT.md) · [Security](M1_4_3_SECURITY_REVIEW_REPORT.md)

The M1.4.4 expanded cross-component failure work can proceed in isolated infrastructure. Production rollout and M1.4.5 require a separately approved, persistent archive, workload sizing and an agreed recovery window. [Failure matrix](M1_4_3_FAILURE_INJECTION_REPORT.md) · [Disaster recovery](M1_4_3_DISASTER_RECOVERY_REPORT.md)
