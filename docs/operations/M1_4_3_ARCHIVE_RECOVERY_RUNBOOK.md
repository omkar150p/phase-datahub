
# M1.4.3 archive operations and recovery

## Scope and install

Use Node.js 24.22.3 and PostgreSQL 17.12. Identify the spool, dedicated private bucket scope, archive filesystem state and independently provisioned target before using these commands. Source and restore PostgreSQL system identifiers must differ. Configure the service identity `phase-archiver` with read access to the evidence group and private write access to its own state directory. Grant the monitor group read access to the status file via an appropriate service drop-in. The repository unit expects `/opt/phase-datahub`, `/var/lib/phase-datahub/evidence` and `/etc/phase-datahub/archive.env`.

The worker uses keyless Application Default Credentials and `ARCHIVE_BUCKET`, `ARCHIVE_NAMESPACE`, `EVIDENCE_SPOOL_DIR`, `ARCHIVE_STATE_DIR`. Use the verified managed folder namespace as `ARCHIVE_NAMESPACE`. Tune `ARCHIVE_BATCH`, `ARCHIVE_INTERVAL_MS`, `ARCHIVE_RECHECK_MS`, `ARCHIVE_MAX_JOBS`, `ARCHIVE_MAX_ARTIFACT_MIB` and `ARCHIVE_TRANSFER_TIMEOUT_MS` within supported bounds. A worker lock prevents simultaneous writes to one state directory. To report archive health, set `ARCHIVE_MONITOR_STATUS_FILE` to the absolute status snapshot path.

```sh
npm ci
npm run build
systemd-analyze verify deploy/systemd/phase-datahub-archiver.service
npm run archive -- once
```

## Seal a recovery package

Use a verified PostgreSQL backup operator and freeze collector writes for the cutoff, custom dump and final inventory. Confirm the source checkpoint and preserve the database UUID and PostgreSQL system identifier. If older required files are unavailable, stop and reconcile. Credentials come from your existing protected configuration.

```sh
npm run --silent archive -- cut
pg_dump --format=custom --no-owner --no-acl --file="$ARCHIVE_SNAPSHOT_FILE" "$ARCHIVE_CUT_DATABASE_URL"
npm run archive -- once
npm run --silent archive -- inventory > "$TRUSTED_PIN_FILE"
sha256sum "$TRUSTED_PIN_FILE"
```

The cutoff command uses `ARCHIVE_CUT_DATABASE_URL`, `ARCHIVE_CUT_FILE` and the bound spool. The inventory command rechecks all discovered files, scoped manifests, exact object hashes and generations before printing the inventory pin. Move the trusted pin via a separately protected channel. Preserve the base dump, checksum and proof outside the original VPS. Inventory creation rejects unprocessed spool files. If the archive worker runs as a service, stop it while this one-shot command owns the archive state lock.

## Restore and verify

Use a fresh private PostgreSQL 17.12 cluster and a separate restore identity. Set `ARCHIVE_TRUSTED_INVENTORY_FILE` to the operator-verified pin, `ARCHIVE_RESTORE_DIR` to a new canonical path, `ARCHIVE_RESTORE_DATABASE_URL` to the identified new database, and `ARCHIVE_RESTORE_SYSTEM_ID` to its independently verified system identifier. The original spool is not an input.

```sh
npm run archive -- download
pg_restore --no-owner --no-privileges --single-transaction --exit-on-error \
  --dbname="$ARCHIVE_RESTORE_DATABASE_URL" "$ARCHIVE_RESTORE_DIR/snapshot.dump"
DATABASE_URL="$ARCHIVE_RESTORE_DATABASE_URL" npm run db:migrate
npm run archive -- replay
npm run archive -- replay
```

Replay verifies the bound identity and migration checksum list and only ingests the evidence declared replayable by the verified inventory. A repeated replay checks committed operation membership. Compare database and historical API fingerprints against the source cutoff and logical replay references. Check the preserved separate directory for partial and quarantined files. Confirm the checkpoint, list/detail/lookup results, occurrences, provenance, raw hashes, receipt counts and gaps. After independent operator verification, transfer the recovery proof and expected SHA-256 to the archiver and set `ARCHIVE_RESTORE_PROOF_FILE` and `ARCHIVE_RESTORE_PROOF_SHA256` before running `npm run archive -- record-restore`.

A missing generation, unexpected scoped object, unverifiable manifest, mismatch or failed fingerprint blocks certification. Preserve all original files. Use a new staging destination if an earlier restore stopped before the complete download marker. Keep local cleanup disabled until a separate retention decision is approved. [Disaster recovery evidence](../audit/M1_4_3_DISASTER_RECOVERY_REPORT.md)
