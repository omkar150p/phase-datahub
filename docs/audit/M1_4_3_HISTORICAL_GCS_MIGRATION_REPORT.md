# M1.4.3 historical Cloud Storage migration

**REVIEW REQUIRED.** The historical upload resumed using the dedicated writer and paused after a newly observed provider-managed IAM grant. Remote verification covers **11,755 of 29,000 approved files**. Independent GCS-only disaster recovery remains pending. [IAM and upload decision](M1_4_3_IAM_AND_UPLOAD_RESUMPTION_REPORT.md)

## Verified state on 3 December 2026 IST

| Measure | Result |
| --- | ---: |
| Approved D-drive source paths | 29,000 files, 1,397,110,326 bytes |
| Verified remote evidence | 11,755 files, 332,439,408 bytes |
| Original active journal at pause | 11,663 records |
| Additional generation-pinned read-backs at pause | 92 verified, 864,087 bytes |
| Remaining source paths awaiting upload | 17,245 |
| Remote files waiting for verification | 0 |
| Missing verified generations or known SHA-256 mismatches | 0 |
| Provider-live objects and bytes | 11,756 objects including the 53-byte writer probe, 332,439,461 bytes |
| Provider-listed noncurrent and soft-deleted versions | 0 and 0 |
| Recovery VMs created | 0 |

The provider listing matched every pinned generation, size, SHA-256 metadata field and CRC32C pin in the checkpoint. Newly verified records required matching the exact local bytes and full media read-back. The upload stopped with no complete remote inventory or trusted recovery manifest. The 92 verified records are in a separate private reconciled journal whose complete hash was saved. The approved D-drive archive, original VPS evidence and the restricted access-control artifact remain outside the cloud write scope. [D-drive preservation](M1_4_3_D_DRIVE_TRANSFER_REPORT.md)

## Spending and lifecycle

Gross Cloud Storage usage so far is modeled at approximately **USD 0.17 one time** and **USD 0.006 per month** for the currently stored bytes. The model counts write/list requests, metadata/media reads, Windows read-back traffic and current live storage. The counters include conservative reserves for interrupted batches and retry overhead. No noncurrent or soft-deleted data bills are expected from the verified inventory. No new logging configuration, recovery VM, disk or address was used. Actual invoice charges, taxes and credits remain unverified.

The full static archive and single same-region recovery plan remains modeled around **USD 0.74 one time** and **USD 0.03 per month**, before taxes and without credits. Recovery modeling includes four hours of VM, boot disk and any necessary temporary IPv4 charges. Future extra versions cost storage by retained bytes. The existing budget alert is a notification. Request and egress guards bound the upload independently. [Cloud Storage pricing](https://cloud.google.com/storage/pricing)

The original Mumbai VPS was RUNNING when rechecked. Its Compute Engine termination and Cloud Tasks fallback remain **21 December 2026 at 23:00 IST** and **23:05 IST**. VPS deletion is **NOT SAFE TO DELETE** pending complete GCS-only restoration and separate protection of the restricted database access-control artifact.

## Test verification

The pinned application passed its TypeScript build and **77 automated tests with zero failures and zero skips** on Node.js 24.22.3 and an isolated PostgreSQL 17.12 service. The suite includes archive byte preservation, conditional creation, generation drift, restart and isolated recovery tests. The live writer identity and read-back checks are separate evidence. Cloud-only end-to-end restore acceptance remains pending.
