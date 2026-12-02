# M1.4.3 Compute default service account dependency inventory

**REVIEW REQUIRED for Editor removal.** The project has one unconditional project-level Editor binding for its Compute Engine default service account. The account is enabled. Its direct IAM policy has zero bindings and its user-managed key inventory is empty. The entry policy matched the saved prior policy and etag. The final policy contained one new provider-managed BigQuery Data Transfer binding. The Editor membership and all other inspected bindings were preserved.

## Resources and workload identities

| Scope | Read-only findings | Coverage |
| --- | --- | --- |
| Compute Engine | One running Mumbai VM, zero attached service accounts or OAuth scopes, zero instance templates and groups | Verified for the queried project |
| Cloud Tasks | All 28 listed regions, one queue and one scheduled task with a different identity and a Compute OAuth scope | Verified for returned resources |
| Cloud Storage | One historical archive bucket with separate managed-folder writer and reader identities, zero listed project HMAC keys | Configurations verified. Historical reads remain partly unobservable |
| IAM | Zero configured project Workload Identity pools. No user-managed keys for the default account, writer or reader | Verified for queried project and identities |
| BigQuery | Previous dataset and job listing returned zero. This review found zero transfer configurations and connections across 54 returned regions each | Available inventory only |
| Dataform | 40 listed regions, zero repositories | Queried successfully |
| Dataplex | 43 of 49 listed regions queried successfully, zero lakes | Six regions returned errors |
| Backup and DR | 42 of 45 listed regions queried successfully, zero plan associations or backup vaults | Three regions returned errors |
| GitHub Actions | Tracked test workflow contains no Cloud SDK or Google Cloud authentication configuration | Repository workflow only |
| Disabled APIs | Cloud Asset Inventory, Cloud SQL Admin and Recommender. Cloud Run, Functions, GKE, App Engine Admin, Cloud Build, Batch, Dataflow, Dataproc, Workflows, Cloud Scheduler and Pub/Sub were also absent from the enabled-services list | Resource inventory for these categories remains unverified |

## Provider service-agent activation

Admin Activity records a Google Service Agent Manager grant of project-level `roles/bigquerydatatransfer.serviceAgent` on 2 December 2026 at 23:58:23 IST. The grant appeared during the inventory of the already-enabled Data Transfer API. Google's documented first-use behavior explains this as a likely side effect of the read-only transfer listing. No explicit IAM write or API enablement was submitted. No transfer configurations were listed. The live role contains `iam.serviceAccounts.getAccessToken` and zero direct `storage.objects.*` permissions. Actual delegation to an archive account and any effective restrictions on that path remain unverified. Upload was paused and no rollback was performed. [Google Cloud service-agent behavior](https://docs.cloud.google.com/bigquery/docs/enable-transfer-service) · [Service-agent role definition](https://docs.cloud.google.com/iam/docs/roles-permissions/bigquerydatatransfer)

## Permission paths

The project Owner and the existing Editor binding include default-account attachment and key-management permissions. Compute service-agent role definitions include account attachment, access-token generation and JWT signing. The Cloud Tasks agent role definition includes access-token generation. The managed-instance-group agent role definition includes service-account attachment. No matching `signBlob` permission appeared in the inspected project role definitions or direct default-account policy. These service agents operate through their respective service workflows. These are potential paths identified from policy and role definitions. Cross-project, inherited and unobserved runtime paths remain unresolved.

The writer has one explicit Token Creator principal at service-account scope. The reader has no direct service-account IAM bindings. The private D-drive evidence contains the exact project members, raw service inventory, role definitions evaluated and credential-use queries. [Writer independence](M1_4_3_DEDICATED_WRITER_INDEPENDENCE_REPORT.md) · [Audit visibility](M1_4_3_AUDIT_VISIBILITY_REPORT.md)

## Permission required for the remaining inventory

Separate approval would authorize enabling only `cloudasset.googleapis.com` and `sqladmin.googleapis.com` in the existing project, followed by read-only inventory queries. Activation requires `serviceusage.services.enable`. The asset checks use `cloudasset.assets.searchAllResources` and `cloudasset.assets.listResource`. SQL checks use `cloudsql.instances.list` and `cloudsql.instances.get` to confirm existence and configuration of managed instances. The plan creates no Cloud SQL instance and exports no Cloud Asset data to billable storage. Cloud Asset Inventory queries are free. Service activation can initialize Google-managed service state, so export and compare the policy before and after activation. Both APIs remain disabled. [Cloud Asset Inventory pricing](https://cloud.google.com/asset-inventory/pricing) · [Cloud SQL instance inventory](https://docs.cloud.google.com/sql/docs/postgres/admin-api/rest/v1/instances/list)
