# M1.4.3 production Cloud Storage preflight and budget

**Provisioning review required.** Read-only inspection found active billing and visible credits. The project currently has no archive bucket, approved production spend or verified production reader and writer. The earlier USD 5 approval applied to the disposable synthetic drill. It does not authorize permanent storage or uploading historical evidence.

## Verified cloud and billing state

| Check | Finding on 1 December 2026 |
| --- | --- |
| Project and billing | The Mumbai VPS project ID, selected Billing Console project, open billing account, and active CLI project access were verified. Account and project identifiers are kept in the private preflight record. |
| Credits displayed | The Billing Console displayed a remaining USD startup program credit with expiry **30 September 2027** and a separate remaining INR welcome trial credit with expiry **22 December 2026**. Exact balances are retained in the private preflight record. Additional INR developer benefits were listed separately. |
| Eligibility | The console specifies eligible usage. SKU-level credit eligibility for the proposed Storage and recovery charges and the eventual invoice are **unverified**. Cost estimates assume no credits or free allowances. Expiry dates and currencies are shown independently. |
| Storage | The project returned **zero Cloud Storage buckets**. Production object versioning, uniform access, public access prevention, retention and generation pins remain unconfigured. |
| IAM | The current operator can inspect project IAM and resources. The project lists two enabled service accounts, including the default Compute account and an existing deadline automation identity. The original VPS has no attached service account. Neither identity was verified as a dedicated production archive writer or reader. |
| Spend during this phase | No provisioned resources, archive uploads, billing modifications or paid restore workload. No production cost or invoice charge was measured. |

The **21 December 2026, 23:00 IST** Compute Engine deletion deadline applies regardless of the welcome or startup credit expiry. The separate scheduled deletion task is recorded with the historical inventory. [Cloud Billing credits](https://cloud.google.com/billing/docs/how-to/resolve-issues) · [VPS and transfer evidence](M1_4_3_HISTORICAL_EVIDENCE_INVENTORY.md)

## Region and controls

Proposed first location is Mumbai `asia-south1` Regional Standard, published at **USD 0.020 per GiB-month**. Standard upload and retrieval carry no Google Cloud Storage data ingestion or storage-class retrieval charge. Request and applicable network transfer charges still apply. Same-region reads to Google Cloud services are free at published rates. Internet restore from Mumbai is modeled at **USD 0.12 per GiB** before any allowances. The nearby India alternative, Delhi `asia-south2`, costs **USD 0.023 per GiB-month**. Delhi adds regional separation if that becomes an explicit requirement, but it changes cross-region access and transfer costs. Mumbai keeps the workload in India and avoids cross-region traffic for a same-region restore. A Mumbai regional copy protects against loss of the VPS or its disk and leaves region-wide outages or loss of project access as distinct risks. Bulk restore speed remains unmeasured. [Storage pricing](https://cloud.google.com/storage/pricing) · [Bucket locations](https://cloud.google.com/storage/docs/locations)

When authorized, use public access prevention, uniform bucket-level access, Google-managed encryption, pinned object generations, and narrow keyless writer and restore-reader identities. Verify denied access as part of provisioning. Archive immutable batches with creation preconditions. Enable Object Versioning as specified, document retained versions and soft-deleted bytes, and retain original evidence without an automatic deletion policy. Use a private out-of-band manifest hash and generation pin for recovery. A locked retention policy would need an explicit retention term and decision. Keep the original VPS service-account setting unchanged. [Validated synthetic IAM scope](M1_4_3_SECURITY_REVIEW_REPORT.md) · [Synthetic recovery](M1_4_3_DISASTER_RECOVERY_REPORT.md)

## List-price estimates

The historical candidate volume is **1.295 GiB** uncompressed across **28,948 paths**, including original transport evidence and snapshots. The entire reviewed tree is **1.404 GiB** before exclusions or packaging. At least **0.633 GiB** of required candidates lack an exact copy in the checked D-drive folders. Estimates below exclude taxes, local ISP charges, optional recovery compute, and any existing VM charges.

| Item | Estimate |
| --- | --- |
| Historical upload | 1.295 GiB candidate load or 1.404 GiB gross inventory ceiling before an allowance for packaging overhead. Network ingress USD 0. |
| Static storage | USD **0.026–0.028/month**, or **0.31–0.34/year**, for 1.295–1.404 GiB in Mumbai. An intentionally rounded 2 GiB static planning allocation costs USD 0.04/month. |
| Operations | Published flat regional Standard rates are USD 0.005 per 1,000 Class A operations and USD 0.0004 per 1,000 Class B. A one-object-per-path comparison with 28,948 creates and one readback each gives about USD 0.145 Class A and USD 0.012 Class B, before listing, metadata and retries. With bounded batching, an envelope of 1,000 operations in each class costs about USD 0.0054. Actual request count depends on the transfer design. |
| Full restore download | USD **0.16–0.17** for 1.295–1.404 GiB over the modeled Internet route, plus reads. A same-region Google Cloud restore has no GCS network transfer charge under the cited terms. A compute instance or disk can still incur charges. |
| Snapshot contribution | Final dump 0.283 GiB, USD 0.0057/month, included above. All four discovered dumps together are 0.476 GiB, USD 0.0095/month, also included above. Each additional final-dump-sized snapshot would add about USD 0.0057/month while retained. |
| Versioning and retention | Additional retained copies count by stored bytes. Keeping one extra full generation of the candidate set would add about USD 0.026/month. Retaining the single primary static copy for two years costs roughly USD 0.62 at the quoted rate. |
| Observed historical throughput | The completed main window and recovery produced 0.501 GiB of transport bodies over approximately 24.5 hours. A similar workload would be roughly 15 GiB in 30 days of raw captures alone. Future live spool growth is unmeasured. |
| Future live growth scenario, excluded from proposed approval | At 1 GiB/day of new retained material, 30 GiB would accrue in 30 days and 365 GiB in a year. Storage alone would cost approximately USD 0.63/month after day 30 and USD 7.33/month at year-end, including the starting 1.295 GiB. Uniform accumulation implies about USD 44 for the first year, before snapshots, retained versions, operations, and restore charges. |

Operating decision proposed for the static workload is **up to USD 5 total for one-time migration and verification** and **up to USD 1/month for continuing storage**, including permission to incur those charges after applicable credits expire. A temporary cloud restore VM, daily snapshots, live worker, alerts that change billing settings, and broader cross-region protection are outside this estimate. Backup and restore can start with D-drive staging and an isolated environment. Google Cloud budget alerts are notifications and do not enforce a hard cap. [Cloud budgets](https://cloud.google.com/billing/docs/how-to/budgets)

**Next gate** requires explicit authorization for a permanent private Mumbai bucket, the proposed one-time and ongoing amounts, and transfer of the reviewed historical artifacts. No production identities, bucket, outage protection or recovery results are claimed at this stage.
