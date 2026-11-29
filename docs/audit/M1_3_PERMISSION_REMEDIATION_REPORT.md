# M1.3 backup-monitor permission remediation

## Failure and target

The first 24-hour supervisor invocation exited before spawning the collector. PostgreSQL logged `permission denied` for `collector_observation_gaps_id_seq` at 17:47:41.677 and 17:47:42.055 UTC on 29 November 2026. These were the baseline and partial-dump attempts. The monitor could read all ten archive tables and the WAL metadata it needs. It was missing `SELECT` on every archive sequence. The previous invocation and its off-host evidence bundle were preserved.

The failing command used the real monitor connection for `phase_soak_monitor` at `127.0.0.1:55476/phase_datahub_soak_m13_24h`, on PostgreSQL 17.12, system ID `7713650195275071324`. The collector uses `phase_soak_writer`. The pilot cluster on 55473 and the Windows archive on 55432 are outside this change.

## Change

Only the four named sequence reads were granted in the isolated soak database.

~~~sql
GRANT SELECT ON SEQUENCE
    public.collector_observation_gaps_id_seq,
    public.rpc_responses_id_seq,
    public.sources_id_seq,
    public.view_gaps_id_seq
TO phase_soak_monitor;
~~~

| Sequence in `public` | Owner | Before monitor SELECT / USAGE / UPDATE | After |
| --- | --- | --- | --- |
| `collector_observation_gaps_id_seq` | `postgres` | false / false / false | true / false / false |
| `rpc_responses_id_seq` | `postgres` | false / false / false | true / false / false |
| `sources_id_seq` | `postgres` | false / false / false | true / false / false |
| `view_gaps_id_seq` | `postgres` | false / false / false | true / false / false |

The isolated PostgreSQL host authentication now permits this monitor's loopback login only to the intended soak database and rejects other databases for the role. An authenticated probe as the real role read `last_value` and `is_called` for all four sequences and successfully read database size and WAL metadata. Separate connection attempts to `postgres`, `template1` and `template0` each returned SQLSTATE `28000`. The role cannot change sequence values or write application tables. It has no database or public-schema creation privilege, no archive object ownership or membership in the owners, and no elevated role attributes. It inherits PostgreSQL's standard ability to create session-local temporary tables. The writer's privileges and the original sequence owners were preserved.

## Backup proof

At 2026-11-29T18:10:23.122Z, the same runtime helper opened a repeatable-read, read-only transaction as `phase_soak_monitor`, exported its snapshot and executed PostgreSQL 17.12 `pg_dump --format=custom --no-owner --no-privileges --snapshot=…`. Dump exit **0**, `pg_restore --list` exit **0** with **four sequence-state entries**, and full archive decode exit **0**. The dump was **103,504,709 bytes**, file mode `0600`, SHA-256 `569f69bfd94797051df52720a69bf1ef834d8f74c89f4920b745b2a07ee09cc9`. An independent hash of the file matched its manifest.

The backup snapshot matched all 9,777 original raw-response IDs, byte hashes and receipt metadata, 709,374 occurrences, 143,093 projections, migration and gap counts, and checkpoint revision 6959 at high view 8967877. This is the baseline verification. The final 24-hour archive still needs a separate, independent restore. See [24-hour readiness](M1_3_24H_SOAK_READINESS_REPORT.md) for the launch gate and [pilot restore verification](M1_3_FULL_RESTORE_VERIFICATION_REPORT.md) for the already completed independent restore.

Run artifacts, configuration diffs, credentials and the earlier error logs remain in private evidence directories. The previous failed invocation remains available for comparison.
