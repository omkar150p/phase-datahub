
# M1.4.3 independent disaster recovery

**PASS for the pinned synthetic recovery inventory.** A scoped restore reader downloaded the complete fixture package from Google Cloud Storage into a new directory. The disposable uploader VM was verified stopped at **12:47:18 UTC**. The recovery path used neither its disk nor the historical Mumbai VPS. The source database and independently initialized PostgreSQL 17.12 cluster had different system identifiers. [Recovery runbook](../operations/M1_4_3_ARCHIVE_RECOVERY_RUNBOOK.md)

## Executed recovery

1. The operator obtained the trusted inventory pin from the archive worker by a separate IAP transfer. The reader checked the inventory SHA-256 and generation, fetched eight segment manifests, listed the scoped evidence and manifest objects, and checked every expected generation, size and full-content SHA-256.
2. The reader wrote six valid artifacts to the replay spool. It wrote one partial and one quarantined artifact to a separate preserved directory. The quarantined object was 12,582,912 bytes and retained its exact source digest. The database base snapshot was a 43,692-byte PostgreSQL custom dump. Download and verification took **126.283 seconds**, including metadata and listing.
3. The initial lab wrapper was edited while running and exited after the verified download. The continuation used the same checksum-verified files and a new script. The isolated database was empty before its first import. A byte comparison of the generated JSON reports then detected a trailing newline difference, so the repeat compared parsed fingerprint records without rerunning the import.
4. `pg_restore --no-owner --no-privileges --single-transaction --exit-on-error` imported the custom dump. At **12:51:45 UTC**, all **13 table fingerprints** and five historical API checks matched the source base fixture. The existing migration verifier confirmed 001–003 and produced identical base fingerprints afterward.
5. At **12:51:46 UTC**, replay reused the existing ingestion transaction. The checkpoint moved from **revision 1, view 100** to **revision 2, view 104**. The logical fingerprint matched the replayed source fixture for all 13 tables. The ledger held **six archived receipts and one unresolved receipt**. The source had six observation occurrences, with duplicates and original wire offsets preserved. The candidate gap for view 102 stayed distinct.
6. Repeating replay at **12:51:47 UTC** reproduced the same fingerprints and checkpoint with no additional logical receipt or occurrence. Full base comparison omitted only the dynamic API snapshot time. Post-replay comparisons also excluded local ingestion or reconciliation processing clocks that naturally change on replay. Source-reported and receipt timestamps stayed in the comparison.

| Verified API check | HTTP result |
| --- | --- |
| Default historical list, limit 20 | 200 |
| Numeric keyset page before view 104 | 200 |
| View 100 and preserved duplicate observations | 200 |
| View 103 with recovered occurrence evidence | 200 |
| View 102 gap lookup | 404, `candidate_sequence_gap` |

Private D-drive recovery bundle SHA-256: `373b9f58a6c167af42dc0eb692f741a0ee7c1ed7002ad9f139b9f4cc0daf7f55`. It contains the restored snapshot, download and replay proofs, retained artifacts and fingerprints. The fixture package demonstrates recovery relative to its trusted inventory. Historical M1.3 capture-only files still require independent off-host protection outside this authorization. [Failure report](M1_4_3_FAILURE_INJECTION_REPORT.md)
