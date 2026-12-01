
# M1.4.3 security review

## Live disposable configuration

- Mumbai Regional Standard, uniform bucket-level access, public access prevention enforced, versioning enabled and provider-managed encryption at rest. The bucket had no custom KMS key, ACL exposure, locked retention or expiry lifecycle. Soft delete was disabled only on the disposable test bucket to permit explicitly authorized cleanup.
- The attached writer account had a custom role containing only `storage.objects.create` and `storage.objects.get` on the managed test folder. Its direct attempt to delete a synthetic object and its bucket-metadata read both returned HTTP **403**. Scoped operator impersonation was granted on the disposable accounts only. The writer needed no downloadable key.
- A separate restore reader held `roles/storage.objectViewer` on the managed test folder. It listed and read scoped objects. Metadata access outside that folder returned **403**. The administrative operator alone prepared IAM and executed the sacrificial deletion and version change.
- Anonymous object GET and bucket object list both returned **401**. An invalid credential was rejected against the actual provider. Logs retained codes and counts. No credentials, bucket name, project identifier or private configuration are included here. [Managed folder IAM](https://cloud.google.com/storage/docs/managed-folders) · [Public access prevention](https://cloud.google.com/storage/docs/public-access-prevention) · [Encryption](https://cloud.google.com/storage/docs/encryption/default-keys)

## Application boundaries

The writer sees the spool read-only. Paths and scope names are validated and the same spool frame parser supplies the receipt integrity check. GCS object creates require generation zero. The worker checks generation and content after creation and on recheck. The SDK upload validator cleanup path is disabled so mismatching objects remain available for investigation. The application requires independent full SHA-256 read-back and pinned provider checksum metadata. The client transmits read generation as an exact decimal string. The selected SDK file constructor otherwise converts string generations to JavaScript Number. A receipt manifest is verified independently of its data object, and recovery starts with an operator-held inventory pin outside the storage authority. [Generation preconditions](https://cloud.google.com/storage/docs/request-preconditions)

Separate service and recovery identities have no production billing or lifecycle role. Restore requires the expected new PostgreSQL system identifier and refuses the snapshot source identifier. An expiring test token entered the restore process through standard input. It was neither printed nor written to disk. No public API, public signed URL or automatic spool cleanup was introduced.
