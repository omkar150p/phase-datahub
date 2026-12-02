# M1.4.3 audit visibility

**PARTIAL.** The project IAM policy contains zero explicit audit configurations for `DATA_READ`, `DATA_WRITE` or `ADMIN_READ`. Cloud Storage Data Read remains unconfigured at project scope. Services can have automatic logging or inherit policies that a project policy export does not enumerate. The checked Global log buckets showed 30 days of retention for the default bucket and 400 days for the required bucket. [Google Cloud Data Access configuration](https://docs.cloud.google.com/logging/docs/audit/configure-data-access)

## Existing evidence

- The 90-day Cloud Logging query for the default account matched zero returned records across direct principal email, principal subject and service-account delegation fields.
- Both Cloud Monitoring queries for service-account and key authentication completed over 42 days with zero returned time series.
- The query applies to accessible records within their retention windows. It cannot reconstruct unlogged historical object reads, deleted or expired records, or all authentication mechanisms. Service-account usage metrics have separate coverage limitations. An empty result leaves historical use unresolved.
- Administrative changes and system events have separate audit streams. Admin Activity captured the provider's BigQuery Data Transfer service-agent grant after the entry snapshot. Policy comparison verified that grant as the only binding delta. There is no corresponding assurance about historical token issuance or GCS Data Access. [Policy decision](M1_4_3_EDITOR_REMOVAL_DECISION_REPORT.md)

## Proposed forward visibility

A separate change could enable only `DATA_READ` for `storage.googleapis.com` on this project. The audit setting is scoped to the Cloud Storage service for the project and can affect every bucket there. It would record eligible future operations. It would leave archived historical coverage unchanged. Principal and object information in those logs should remain in protected logging storage.

At an illustrative 5 KiB per record, 60,000 records would add about 0.286 GiB. At 150,000 records the estimate is about 0.715 GiB. At USD 0.50/GiB, the modeled one-time ingestion is about USD 0.14 or USD 0.36 if the project's monthly free allotment has already been used. Google lists the first 50 GiB per project per month free and includes up to 30 days' retention at this rate. These scenarios are compatible with the overall migration ceiling when viewed alongside the modeled archive costs. Actual project log volume, long-term activity and recurring billing are unverified, and the storage approval does not cover ongoing logging outside this proposal. [Google Cloud Observability pricing](https://cloud.google.com/products/observability/pricing)

Separate approval would authorize this one project's Cloud Storage Data Read configuration only, after confirming current log intake and the default retention setting. No logging configuration changed during this review.
