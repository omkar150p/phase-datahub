
# M1.4.3 off-host archive design

A separate bounded worker reads the existing spool and archives exact bytes. It has no collector process or PostgreSQL dependency. The worker keeps its own permissions, service supervision and filesystem state. It never deletes local source evidence.

## Eligibility and identity

- Reuse the existing frame parser to validate header/binding, v1/v2 seal, receipt body digests and whole-file SHA-256. Read immutable bytes from a verified regular file without following links. An extant acknowledgement must match the exact file digest. Acknowledgement is operation-level evidence; the actual individual PostgreSQL disposition stays unknown without a database reconciliation.
- Archive a valid sealed file with or without an acknowledgement. Invalid sealed bytes are archived as quarantined with a bounded diagnostic. For an unsealed file, require an exclusive nonblocking probe of the same spool writer lock before snapshotting abandoned bytes. An active writer keeps the artifact deferred. A redundant hardlink alias uses the sealed identity. A verified acknowledged open file can be read as a terminal artifact.
- Object names include archive format version, pinned chain/genesis, an opaque source and database binding, artifact class, stable segment ID and SHA-256. A manifest records exact byte length and generation. It preserves the original receipt order and first/last receipt IDs. The creation timestamp comes from the header. The existing seal has no timestamp, so observed file mtime is labeled separately and `sealedAt` is absent or null.
- Archive originals exactly, with no transparent content transformation. PostgreSQL custom dumps retain the established format and compression. Optional packaging/compression must preserve independently verifiable original hashes.

## Remote verification and manifests

Create objects with generation-match-zero. A duplicate creation conflict triggers a full independent read path. Verify current object's metadata, size, provider CRC32C and SHA-256 metadata, then retrieve the explicitly pinned generation and rehash the full original bytes. After use, verify the current generation still matches. A mismatch or missing verified object is a critical incident. Never replace or silently recreate a previously verified generation.

Publish each verified segment manifest with create-only semantics and read it back as a separately verified object. Record the successful verification timestamp and evidence state observed at capture. Archive and restore status are separate from the existing ingestion states. Use bounded inventories of ordered manifest references with SHA-256/GCS generation pins and an operator-held trusted inventory reference. A scoped inventory must report unresolved/quarantined artifacts and distinct coverage cut. A provider listing alone cannot prove completeness against a lost source.

Persist state transition, retry count, remote pins and last verification timestamps in separate private storage using sync and atomic publication. Startup reconstructs progress from those records and remote proofs. Interrupted resumable transfers converge on the same destination and can be restarted without a second logical object. Use bounded reads, backoff with jitter and a separate recheck schedule. Preserve the original file and send status to the existing monitor through a read-only local snapshot.

## IAM and retention

The bucket uses Standard storage, flat namespace, access prevention enforced, uniform bucket-level access, versioning and Google-managed encryption. The writer gets a managed-folder-scoped custom role with `storage.objects.create` and `storage.objects.get` for upload and verification. It gets neither list nor mutation of existing generations. The separate restore reader gets `roles/storage.objectViewer` at the same managed folder. Verify the administrative operator separately. Do not reuse the existing VM cleanup or default account. Use service identities with Application Default Credentials, an attached dedicated account or short-lived impersonation in the lab. No downloadable key is required. [Storage roles](https://cloud.google.com/storage/docs/access-control/iam-roles) · [Generation preconditions](https://cloud.google.com/storage/docs/request-preconditions)

No locked retention and no automatic object or spool deletion. Use versioning and an explicitly recorded soft-delete policy in the accepted configuration. Long-term evidence retention is an operator policy, with cost alerts and review. The disposable test can use a separate soft-delete policy so that approved cleanup removes only its test fixtures.

## Recovery boundary

A database custom dump, migration/checksum list, exact source/database identity, PostgreSQL source system identifier and recorded checkpoint cut are required for full history. Capture the dump and cut together with a stopped writer or verified database export transaction. With an isolated new cluster, verify the trusted inventory and download every referenced generation before import. Reuse the PostgreSQL 17.12 restore flow and existing receipt ingestion. Preserve unresolved artifacts separately. Reconcile archived database identity, checkpoint history, raw body hashes, occurrences, projections, gaps and historical API results. No historical M1.3 system is a migration, restore or failure-injection target. [Verified prior restore](../audit/M1_3_FINAL_RESTORE_VERIFICATION_REPORT.md)
