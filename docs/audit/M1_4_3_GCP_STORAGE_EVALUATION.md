
# M1.4.3 Google Cloud Storage evaluation

**Recommended location: regional Standard storage in Mumbai `asia-south1`.** The existing source VM is in `asia-south1-a`. Regional storage separates the archive from the VM and its disk. A region-wide outage and project-level access loss remain different recovery risks. Delhi offers geographic separation with a higher measured storage price and a cross-region read-back path. The Indian dual-region adds replication and a different billing model. Choose the location before creation. [Available locations](https://cloud.google.com/storage/docs/locations)

## Verified configuration and prices

The project is billing-enabled. The private operator account has the project Owner role. Two active service accounts were listed. The existing custom account is for VM deadline cleanup, and the other is the Compute default. Neither has an archive identity assignment. Bucket listing was empty and Cloud Storage, IAM and IAM Credentials APIs were active. Startup credits were unavailable through the read-only CLI. A separate `testIamPermissions` request hit HTTP 429. Runtime create/get/list permissions require testing on an authorized disposable target. No service account or IAM binding was changed during evaluation.

| USD list price, checked 1 December 2026 | Mumbai | Delhi |
| --- | ---: | ---: |
| Regional Standard, GiB-month | $0.020 | $0.023 |
| Standard flat namespace Class A, per 1,000 | $0.005 | $0.005 |
| Standard flat namespace Class B, per 1,000 | $0.0004 | $0.0004 |
| Standard retrieval surcharge | $0 | $0 |
| GCS to Compute in the same region | $0/GiB | $0/GiB |
| Typical small restore to an India internet destination | $0.12/GiB | $0.12/GiB |

The selected-region monthly pricing table supplied the storage rates. Google lists $0.08/GiB Asia-to-Asia transfer between applicable Google Cloud locations and free inbound transfer. Read-backs inside the candidate region avoid the listed outbound fee. Pricing is before taxes, discounts and other compute/network charges. [Official GCS prices](https://cloud.google.com/storage/pricing)

## Capacity and authorization

The historical workload saved approximately 0.50 GiB in 19,130 distinct wire bodies over the completed run. Size planning uses 1 GiB/day for segments and manifests, 20,000 segments/day, and a 0.283 GiB reference database snapshot. These numbers are planning inputs. The isolated archived fixture is 1,687 bytes and the captured lab workload does not measure current live segment rates. [Archive baseline](M1_4_3_ARCHIVE_CURRENT_STATE_REPORT.md) · [Historical measurements](M1_3_24H_SOAK_COMPLETION_REPORT.md)

Thirty days at 1 GiB/day end at 30 GiB, or $0.60/month at that steady capacity. One year of preserving evidence reaches 365 GiB, or $7.30/month at that capacity. At two object inserts and eight successful Class B requests per segment, the assumed workload costs about $7.92 per 30 days for those requests. Inventory, recheck and retry requests add to that subtotal. Thirty reference snapshots add about 8.49 GiB, or $0.17/month at stored capacity. Restoring 30 GiB to an India internet destination adds about $3.60 in network transfer and may cost about $1.44 in direct object metadata/content reads at 3.6 million Class B requests.

The proposed disposable test uses one private Standard bucket, keyless test writer and reader, fewer than 10,000 planned successful operations, up to 1 GiB retained test data, up to 5 GiB of downloaded fixtures and, only if needed, a small VM scheduled to stop within two hours. GCS storage, requests and internet transfer at these bounds budget below $1 before compute. A USD 5 approval would cover the isolated test total with margin. Approval is separate from production retention or the historical archive upload. Use a prospective production budget warning at $12/month and review once measured growth or restore volume changes. Budget notifications do not block spend. [Billing budgets](https://cloud.google.com/billing/docs/how-to/budgets)
