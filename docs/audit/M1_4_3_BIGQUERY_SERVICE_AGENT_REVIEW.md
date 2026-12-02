# M1.4.3 BigQuery Data Transfer service-agent review

**Verified provider grant. No policy drift during this review.** The principal was discovered in the live project policy and matches the Google-managed BigQuery Data Transfer service agent for the verified project number. Its one unconditional `roles/bigquerydatatransfer.serviceAgent` binding is directly on the project. The project has no folder or organization parent. No additional service-agent member or condition was found. The service-agent account profile returned HTTP 403. Its enabled or disabled account flag is unverified. The BigQuery Data Transfer API was already enabled. [Service agents](https://docs.cloud.google.com/iam/docs/service-agents)

## Grant history and current use

Admin Activity confirmed Google Service Agent Manager added the binding on **2 December 2026 at 23:58:23 IST**. The preceding local investigation issued the read-only transfer configuration listing against the already-enabled service. Google documents automatic role assignment on first use. The timing and retained command evidence identify the listing as the likely trigger. The available service audit stream contained zero Data Transfer operations for the window, so it could not independently identify the specific triggering request. [Automatic service-agent provisioning](https://docs.cloud.google.com/bigquery/docs/enable-transfer-service)

The current inventory successfully checked all **54 returned Data Transfer regions** and found zero transfer configurations and zero references to either archive identity in workloads. The reviewed principal and archive-token log queries also returned zero matches. The returned inventory establishes present listed configurations. Missing logs leave historical use unresolved.

The enabled service uses its predefined service-agent role to authorize transfers on behalf of a configured owner. The project grant has a token-generation permission applicable to both archive service-account resources. The verified Windows uploader instead obtains short-lived credentials from the operator's explicit impersonation of the dedicated writer. Exact provider-side access for the BigQuery agent remains unknown. [Delegation decision](M1_4_3_BIGQUERY_AGENT_DELEGATION_REPORT.md)

The project policy, its same-method etag, and the set of 33 enabled APIs matched the prior post-grant baseline at the closing check. The service-agent role stays in place. The inventory supports considering whether the service is needed as a separate lifecycle review.
