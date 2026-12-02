# M1.4.3 BigQuery service-agent delegation

**REVIEW REQUIRED. Keep the historical migration paused.** The observed project IAM allow policy grants `iam.serviceAccounts.getAccessToken` to the Google-managed BigQuery Data Transfer service agent. The exact historical writer account is an enabled service account in that project, and IAM lists that permission as testable on its resource. Full provider-evaluated access remains **UNKNOWN**. Policy Troubleshooter returned HTTP 403 `SERVICE_DISABLED` for the exact principal, writer resource and permission. The grant in the observed policy is sufficient to leave the required isolation unproven. [Troubleshooting access](https://docs.cloud.google.com/policy-intelligence/docs/troubleshoot-access) · [BigQuery Data Transfer service account authorization](https://docs.cloud.google.com/bigquery/docs/dts-authentication-authorization)

## Resource-scoped evidence

The tuple used the project policy's exact service agent as the principal and the historical writer's full IAM resource name. The agent has one unconditional project-level service-agent binding. There is no direct grant to it on the writer or reader. The writer's one direct binding authorizes the designated operator to mint writer tokens. The reader's direct policy is empty. Both accounts were positively identified using service-account metadata.

A successful Resource Manager ancestry query returned the project alone. The project deny policy list and its IAM policy-binding list both returned HTTP 200 and zero records. The reviewed policy includes zero conditional project bindings. The BigQuery agent's provider-managed account profile is outside the visible service-account inventory, and its read returned HTTP 403. Provider-side principal controls and the exact live access decision remain unverified. No BigQuery service-agent token was requested.

| Permission tested for applicability on the exact writer resource | Project role | Effective decision |
| --- | --- | --- |
| `iam.serviceAccounts.getAccessToken` | Granted in the observed allow policy | UNKNOWN |
| `iam.serviceAccounts.actAs` | Absent | UNKNOWN |
| `iam.serviceAccounts.signBlob` | Absent | UNKNOWN |
| `iam.serviceAccounts.signJwt` | Absent | UNKNOWN |
| `iam.serviceAccounts.implicitDelegation` | Absent | UNKNOWN |
| `iam.serviceAccountKeys.create` | Absent | UNKNOWN |
| `iam.serviceAccountKeys.get` | Absent | UNKNOWN |
| `iam.serviceAccounts.getOpenIdToken` | Absent | UNKNOWN |
| `iam.serviceAccounts.get` | Absent | UNKNOWN |
| `iam.serviceAccounts.setIamPolicy` | Absent | UNKNOWN |
| `iam.serviceAccountKeys.list` | Absent | UNKNOWN |

All 11 permissions were returned by IAM's resource applicability endpoint. The live service-agent role definition contains one of those permissions and zero direct `storage.objects.*` permissions. The reader has the same project-level token permission exposure in the visible allow policy. The other 10 rows had zero matches in the inspected grants. The provider returned no effective result for them, so their effective state remains UNKNOWN. Exact exports, resource identifiers and API responses are private. [IAM service-account permissions](https://docs.cloud.google.com/iam/docs/service-account-permissions) · [Service-agent role reference](https://docs.cloud.google.com/iam/docs/roles-permissions/bigquerydatatransfer)

## Decision and approval gate

The prior Editor-removal simulation remains a separate incomplete assessment. It returned `UNSUPPORTED_RESOURCE` for 24,034 permissions across 623 namespaces with no usable unchanged-access count. Both existing bindings and the enabled API set were preserved. [Editor removal review](M1_4_3_EDITOR_REMOVAL_DECISION_REPORT.md)

The next read-only access evaluation requires separate approval to enable only `policytroubleshooter.googleapis.com` in the existing project. Activation requires `serviceusage.services.enable` and could initialize provider-managed service state. Record policy and etag before and after activation. Then repeat the exact writer and reader permission queries and review any restrictions the tool cannot evaluate. If access is granted, evaluate a separately approved isolation control that preserves the BigQuery service-agent role and existing workloads. No isolation change was applied.
