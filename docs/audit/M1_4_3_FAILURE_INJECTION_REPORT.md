
# M1.4.3 isolated failure-injection evidence

**18 scoped scenarios passed.** Procedures used the in-memory store where controlling provider state was appropriate and a private Mumbai Regional Standard bucket for actual provider, process and recovery checks. The approved cloud target contained synthetic fixtures. The original M1.3 host, databases and evidence were outside the drill.

| Scenario | Setup and expected behavior | Actual result and recovery |
| --- | --- | --- |
| 1. GCS temporarily unavailable | Inject HTTP 503 at the archive store boundary. Pending evidence should survive and status should show unavailability. | **PASS, controlled.** Worker retained the pending file and emitted the unavailable condition. The live transfer interruption also exercised the unavailable path. |
| 2. Interrupted upload | Interrupt the actual resumable upload after the client emitted 4,194,304 bytes of progress. | **PASS.** Seven jobs were verified and the interrupted job stayed pending with a retry error. Resuming converged on the deterministic destination. |
| 3. Process killed during transfer | SIGKILL the isolated service after the first 4 MiB upload progress signal. | **PASS.** At 12:39:39 UTC, systemd recorded signal 9. The next invocation resumed the same job and later verified the exact object. |
| 4. Duplicate retry | Repeat completed object creation/verification through the real writer. | **PASS.** Duplicate checks returned the same generation and digest. Local interrupted acknowledgement tests also verified convergence. |
| 5. Existing object matches | Read an already-created synthetic GCS object with its original SHA-256. | **PASS.** Existing metadata, complete bytes and generation matched. |
| 6. Existing object differs | Request a different SHA-256 for the same sacrificial live key. | **PASS.** Integrity check rejected the mismatch. The worker never overwrote the object. |
| 7. Invalid authentication | Send an intentionally invalid bearer token to GCS. | **PASS.** Provider rejected it. The worker's tested authentication state raises a critical incident. |
| 8. Remote deletion | Admin deleted the current version of a sacrificial object inside the test bucket. | **PASS.** The prior reference reported missing. The writer refused to recreate it automatically. |
| 9. Generation mismatch | Admin created a new version with the same bytes on the sacrificial key. | **PASS.** The older generation pin was rejected even with a matching SHA-256. |
| 10. Manifest interruption | Pause between verified data upload and the manifest create call. | **PASS.** Data generation and verified bytes survived with a durable in-progress job. Restart published the verified manifest for the same object. |
| 11. VPS reboot during archival | Hard-reset the separate disposable Compute Engine VM at 12:40:45 UTC while the manifest was pending. | **PASS.** Boot and systemd invocation IDs changed. By 12:41:55 UTC all eight artifacts were verified and pending was zero. |
| 12. PostgreSQL unavailable | Stop the identified isolated PostgreSQL service and verify its loopback listener is unavailable before and after archiving. | **PASS.** From 12:48:26 to 12:48:32 UTC, a separate synthetic pending segment reached live GCS with full verification while PostgreSQL remained stopped. The lab service was restored afterward. |
| 13. Pending receipts | Include two sealed pending artifacts in the pinned cloud inventory. | **PASS.** Both were archived before PostgreSQL replay. One committed the new view batch on restore and one retained an unresolved ledger receipt. |
| 14. Quarantined evidence | Use an invalid 12 MiB sealed artifact and a separate torn open file. | **PASS.** Exact bytes and distinct diagnostics were preserved in GCS and downloaded separately from replayable evidence. |
| 15. Reader outside scope | Read and list allowed files with the reader, then request a synthetic object outside its managed folder. | **PASS.** Scoped access succeeded and outside metadata access returned HTTP 403. |
| 16. Writer prohibited administration | Attempt synthetic object delete and bucket metadata access with the writer, then check anonymous reads. | **PASS.** Writer both returned HTTP 403. Anonymous object read and anonymous listing returned HTTP 401. |
| 17. Restore without original spool | Stop the disposable uploader VM, then use a separate reader and trusted inventory pin. | **PASS.** All eight artifacts and the snapshot matched pinned generations and SHA-256. |
| 18. Fresh PostgreSQL restore and replay | Import the GCS custom dump in a different PostgreSQL 17.12 cluster and repeat replay. | **PASS.** 13 database fingerprints and five API checks matched, including the gap lookup. Revision progressed 1→2 once and stayed at 2 on repeat. |

The first custom IAM binding attempt hit propagation and was retried after confirming the role existed. The initial upload harness paused before a chunk reached the transfer path. The repeat waited for the actual transport progress signal before injecting the fault. The standalone scoped-client harness was corrected to pass the detected project ID and avoid forcing refresh of a short-lived test token. These were test setup issues. The final evidence used the actual scoped identities and API requests.

Private evidence stays under the ignored D-drive `.local/m143-archive` path. The bundle contains the systemd proof, pinned inventory and independent restore evidence. Some observations are intentionally limited to a controlled source or checked scope. [Disaster recovery](M1_4_3_DISASTER_RECOVERY_REPORT.md) · [Security checks](M1_4_3_SECURITY_REVIEW_REPORT.md)
