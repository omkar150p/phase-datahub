# M1.4.3 archive writer independence revalidation

**PASS for the current uploader credential path. REVIEW REQUIRED for exclusive isolation.** The Windows historical migration runner uses an explicit Google Cloud CLI impersonation target and supplies an OAuth client directly to the GCS transport. The current check used the same CLI impersonation path with explicit scopes. Google UserInfo confirmed the dedicated writer and verified its email. The same credential performed the pinned GCS read and the managed folder permission check. [Delegation review](M1_4_3_BIGQUERY_AGENT_DELEGATION_REPORT.md)

| Live check | Result |
| --- | --- |
| Writer proof object generation, exact size and SHA-256 | PASS |
| Effective managed-folder permissions under writer token | `storage.objects.create` and `storage.objects.get` |
| Writer bucket listing | HTTP 403 |
| Anonymous object metadata | HTTP 401 |
| Duplicate create using a mismatching nonzero generation | HTTP 412, original pin unchanged |
| Bucket and managed-folder bindings | Unchanged |

The inactive Windows runner supplies an explicit authentication client and has no ADC, Compute metadata or BigQuery credential fallback for uploads. The inspected Windows session had no default ADC file or ADC/impersonation environment override. The distinct Linux archiver entry point runs under systemd with an environment file and uses ADC by default. The versioned unit was reviewed. A live Linux archiver environment was outside this Windows runner check. The only running VM had zero attached service accounts.

The restore reader remains a separate identity with scoped managed-folder viewer access. Its fresh-VM runtime check remains pending. The visible project policy includes a possible token-generation path to both identities for the Google service agent. Cloud Storage Data Read audit logging was unconfigured. This review directly attributes the current probe and read-backs to the named writer. Historical read principals remain unverified where the provider did not retain logs. [Service-agent findings](M1_4_3_BIGQUERY_SERVICE_AGENT_REVIEW.md)
