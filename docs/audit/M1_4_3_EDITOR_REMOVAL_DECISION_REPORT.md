# M1.4.3 Editor removal decision

**REVIEW REQUIRED.** The Compute Engine default service account retains its exact unconditional project-level `roles/editor` membership. It remains enabled. No alternative roles were granted.

## Policy Simulator interpretation

The previous operation completed with state `SUCCEEDED`. Its result contained code 12, `UNSUPPORTED_RESOURCE`, and no usable unchanged-access count. The complete response yielded **24,034 unique unsupported permission strings** over **623 service namespaces** and **5,349 collection categories inferred from permission names**. The response did not supply live resource identifiers. Nine inferred categories overlap the published support list by name. Their actual simulator entries remain unsupported.

The largest namespaces were Compute Engine (1,125), Vertex AI (793), Chronicle (645), Discovery Engine (612) and Recommender (601). The exact entries for service-account attachment and key creation appear in the unsupported set. The current Editor definition also includes Cloud Storage HMAC key management. The private D-drive TSV and NDJSON map each unsupported permission to an inferred collection, operation, recorded support status, workload relevance and independent verification route. [Policy Simulator coverage](https://docs.cloud.google.com/policy-intelligence/docs/iam-simulator-overview)

## Provider-managed IAM change

Google Service Agent Manager added one BigQuery Data Transfer service-agent role during the investigation. Its role contains access-token generation permission. This leaves another service-mediated delegation path to review. The Compute Editor membership, other existing bindings and enabled API set were unchanged. No grant reversal was attempted. [Dependency inventory](M1_4_3_COMPLETE_DEFAULT_SA_DEPENDENCY_INVENTORY.md)

## Remaining decision gates

The running VM has zero attached service accounts, the scheduled task uses another identity, and none of the listed workload configurations referenced the default account. Service-agent and project role definitions still expose attachment or impersonation-related paths. Exact usage remains unclear given disabled inventory APIs, incomplete regional results, unavailable IAM Recommender and missing Data Access history. There is insufficient evidence to select a minimum replacement role. [Dependency inventory](M1_4_3_COMPLETE_DEFAULT_SA_DEPENDENCY_INVENTORY.md) · [Audit visibility](M1_4_3_AUDIT_VISIBILITY_REPORT.md)

Reopen the decision after the separately approved read-only Asset Inventory and SQL checks and after explaining the remaining workload gaps relevant to this identity. Require a fresh policy export and compare its etag immediately before any future removal. The rollback rehearsal on saved policy documents passed. For a future live rollback, re-add only the exact membership against a newly fetched etag and preserve concurrent unrelated edits. A future removal would require current evidence and retests of the Mumbai VPS, scheduled task configuration, writer, reader and audit errors. No live rollback was needed. [Writer independence](M1_4_3_DEDICATED_WRITER_INDEPENDENCE_REPORT.md)
