# M1.3 final data reconciliation

**PASS.** All ten restored tables matched the isolated VPS source in row count and in ordered SHA-256 fingerprints. The final dump snapshot, archive manifests, VPS read-only inspection and Windows restore all agreed at revision **20590** and high view **9358233**.

## VPS compared with Windows

Both ends used read-only repeatable-read snapshots with the same UTC serialization. Each table was ordered by its primary key. The audit hashed canonical row representations, grouped row hashes in ordered blocks of 4,096, and hashed the ordered block hashes. The raw response projection used SHA-256 of the original request and response bytes, plus all row identifiers, methods, purposes and timestamps. The Windows application verifier also compared every raw manifest row individually. Both checks preserved numeric view identifiers as exact values.

| Table | VPS rows | Windows rows | Ordered digest |
| --- | ---: | ---: | --- |
| `sources` | 1 | 1 | matched |
| `rpc_responses` | 28,908 | 28,908 | matched |
| `consensus_view_observations` | 2,092,744 | 2,092,744 | matched |
| `consensus_views` | 412,739 | 412,739 | matched |
| `observation_index_results` | 20,738 | 20,738 | matched |
| `block_head_observations` | 8,162 | 8,162 | matched, 4,081 latest and 4,081 finalized |
| `collector_checkpoints` | 1 | 1 | matched |
| `view_gaps` | 1,995 | 1,995 | matched |
| `collector_observation_gaps` | 1 | 1 | matched |
| `schema_migrations` | 2 | 2 | matched |

Each of **20,738** archived view responses decoded with the existing application normalizer. Each decoded occurrence matched the stored source, response ID, response array offset, view ID and normalized record. The individual response comparisons preserved **125,320** repeated occurrences of a view within a response. Each of the **412,739** representative projections resolved to its stored occurrence with the same normalized record. The VPS audit and restore found zero invalid projections, zero active gaps overlapping stored views, zero pending or unsupported view responses and zero checkpoint revision mismatches.

## Capture and chronology

The final archive contains **9,777** raw rows inherited from the pilot, **18,736** added in the main window and **395** added in recovery. The VPS archive and capture ledger matched by method, request digest and response digest, with multiplicity. The verifier independently read all **19,130** SHA-256-named body files and paired **19,134** transport starts and outcomes. A separate pass over both preserved pilot ledgers rehashed **9,775** distinct pilot body files and matched all **9,777** inherited raw rows. This accounts for all **28,908** final raw rows. All **28,513** rows present before restart kept their original IDs, hashes and receipt/ingestion timestamps. Raw receipt timestamps were monotonic in archive ID order. Raw ingestion and occurrence materialization timestamps were at or after receipt.

The collector identified **10,274** main and **213** recovery wire pages whose view ordering differed from numeric order. The archive retained the original occurrence offsets. The committed high-view sequence was monotonic in both windows. **406,855** projections have a last-observed timestamp later than their representative-change timestamp. The projection upsert advances the receipt timestamp when the same representative is seen again, while its modification timestamp changes only when the normalized representative changes. The same count appeared before and after restore. [Projection upsert](../../src/database.ts#L137)

## Gaps and scoped limits

The restore matched the recorded **14** active candidate source ranges, **991** active unrecoverable-from-source ranges and **990** superseded source-gap rows. Every active unrecoverable range was supported by the archived full-window source retention floor. The single collector observation gap documents the interval between the pilot and the first measured poll. The count remained one during both measured windows. The existing investigation of 29 candidate ranges and 298 earlier unrecoverable ranges remains applicable to its historical sample. [Source-gap investigation](M1_3_SOURCE_GAP_INVESTIGATION.md)

The source and restore matched every compared field. The four sequences also matched values, called flags, configuration and identity-column links. The Windows restore used its own local owner and ACLs because dump restore suppressed source ownership and grants. [Restore verification](M1_3_FINAL_RESTORE_VERIFICATION_REPORT.md)
