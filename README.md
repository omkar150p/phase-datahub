# Phase DataHub

Phase DataHub collects Phase mainnet consensus views, preserves the original RPC responses in PostgreSQL, and serves a historical read API with source provenance and coverage. The archive records what the configured RPC source reports.

See the [M1.4.5.1 milestone status](docs/releases/M1_4_5_1_PUBLIC_STATUS.md) for the Windows archive hardening, offline test evidence, and open migration gates. The historical GCS migration remains paused.

## Run locally

Use Node.js 22.12 or newer and a dedicated local PostgreSQL database. Set `DATABASE_URL` to that database's connection URL in your shell, then run the setup commands.

```sh
npm ci
npm run build
npm run db:migrate
```

The durable collector runs on Linux with an absolute `EVIDENCE_SPOOL_DIR` on a filesystem that supports file and directory sync. Set `EVIDENCE_COLLECTOR_VERSION` to the source revision. Run `npm run collector` and `npm run api` in separate terminals. Use distinct database roles when deploying the services. The independent `npm run monitor` command uses `MONITOR_DATABASE_URL` and a private `MONITOR_STATE_FILE`. [Recovery and status procedures](docs/operations/M1_4_1_2_RECOVERY_RUNBOOK.md)

```sh
curl 'http://127.0.0.1:8787/v1/consensus/views?limit=20'
```

On Windows PowerShell, use `npm.cmd` and `curl.exe` if needed.

## Query views

`GET /v1/consensus/views` returns views in descending ID order. The default limit is 20, with a maximum of 100. Use `beforeViewId` to page through older records and `GET /v1/consensus/views/:viewId` to inspect a single view. IDs, heights, and other uint64 values are decimal strings.

| Field | Contents |
| --- | --- |
| `views` | Consensus records with observation timestamps and references to the original RPC responses. |
| `blockHeads` | The source's separate `latest` and `finalized` blocks. |
| `coverage` | Indexed range, last successful poll, retention boundary and recent gaps. |
| `source` | The RPC endpoint and the chain identity checked at collector startup. |

A sequence gap is recorded as a candidate until the source returns enough data to mark it unrecoverable from that source or fill it. Block finality is reported by the RPC endpoint. See the [collector and database notes](docs/operations.md) and the [captured RPC evidence](docs/rpc-evidence.md).

## Archive evidence off-host

The Linux archiver can verify and copy sealed evidence to a private Google Cloud Storage bucket independently of PostgreSQL. It keeps local evidence and validates remote generations, complete read-back and SHA-256. Run it with a separately scoped keyless identity. See the [archive operations and recovery runbook](docs/operations/M1_4_3_ARCHIVE_RECOVERY_RUNBOOK.md) for the archive, backup and restore commands.

## Run tests

Set `TEST_DATABASE_URL` to a separate PostgreSQL database. The test role needs permission to create schemas there. Run `npm test` for the full suite or `npm run test:unit` for the RPC client tests.
