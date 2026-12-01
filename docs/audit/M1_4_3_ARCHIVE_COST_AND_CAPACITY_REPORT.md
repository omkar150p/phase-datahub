
# M1.4.3 archive cost and capacity

Public rates were checked 1 December 2026. Mumbai Regional Standard is **USD 0.020/GiB-month**. Flat namespace operations are **$0.005 per 1,000 Class A** and **$0.0004 per 1,000 Class B**. Standard retrieval has no class surcharge. Same-region GCS-to-Compute reads have no transfer charge. A small GCS restore to an India internet destination is priced at **$0.12/GiB** before optional free usage, taxes and discounts. No free-tier allowance was assumed. [GCS evaluation](M1_4_3_GCP_STORAGE_EVALUATION.md) · [Official prices](https://cloud.google.com/storage/pricing)

| Planning input or result | Estimate |
| --- | ---: |
| Historical raw capture volume | 537,513,738 bytes in 19,130 distinct wire bodies |
| Reference custom-format DB snapshot | 303,858,712 bytes |
| Estimated exact segments and manifests | 1 GiB/day, 30 GiB/30 days, 365 GiB/year |
| End-of-period storage expense at those retained capacities | $0.60 and $7.30 per month respectively |
| 30 retained reference-size snapshots | 8.49 GiB, about $0.17 per month |
| 20,000 segments/day, two creates per segment | $6.00 per 30 days |
| Eight successful Class B reads per successful new segment and manifest | $1.92 per 30 days |
| 30 GiB disaster recovery to an India internet destination | $3.60 GCS transfer, plus reads |
| 365 GiB disaster recovery to an India internet destination | $43.80 GCS transfer, plus reads |

Actual requests are affected by repeated metadata checks, verification rechecks, inventories, duplicate detection and reader listing. Snapshot volumes and retention will grow with database evidence. The 1 GiB/day is a working allowance informed by the historical bodies, framing and manifest overhead. It is not an observed production spool rate. Preserve all evidence under separately approved retention. At 20,000 segments/day, the default collector spool file cap and its 4 GiB budget impose review before a sustained deployment. [M1.3 reconciliation](M1_3_FINAL_DATA_RECONCILIATION_REPORT.md) · [Spool baseline](M1_4_3_ARCHIVE_CURRENT_STATE_REPORT.md)

The cloud drill had a USD 5 approval, a 12 GB disposable boot disk, a two-hour VM stop guard and a fixture-only private bucket. The evidence worker recorded 12,610,987 bytes for eight artifacts plus their segment manifests before the inventory and database dump were published. Metered usage and exact invoice charges are separate. Record actual backup, reread and transfer growth during the first approved production interval. A proposed budget warning is $12/month, with a separate allowance for full recovery. [Budget behavior](https://cloud.google.com/billing/docs/how-to/budgets)

The independent outside-Cloud read-back verified about 12.06 MiB of archived data, manifests and snapshot in 126.283 seconds, roughly 0.095 MiB/s effective for this individual drill. At this observed aggregate rate, 30 GiB would take roughly 90 hours before PostgreSQL restore time. Use a larger representative same-region rehearsal to set a production recovery target. [Disaster recovery](M1_4_3_DISASTER_RECOVERY_REPORT.md)
