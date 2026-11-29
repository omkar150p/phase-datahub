# M1.3 source-gap investigation

**Complete for the 327 active ranges in the sealed pilot checkpoint.** Of 29 archived candidate ranges, 29 are currently unavailable from the checked public Phase source, 0 were recovered and 0 lack evidence for that current source-availability classification. The underlying reason for each original omission remains unresolved. All 298 historical unavailable-from-source classifications passed evidence verification. Original states, rows and checkpoint were preserved.

## Approach and source

The full pilot dump restore reproduced 29 candidates, 298 unavailable-from-source ranges and 298 superseded rows. No active range contained a preserved occurrence. The sealed pilot recorded zero collector observation gaps and no unexpected restart. This does not establish the original cause of absent records or exclude a delay in publication by the follower.

The source `https://rpc-main.phase.xyz` was reachable on **29 Nov 2026 17:38:08.050–17:38:49.515 UTC / 23:08:08.050–23:08:49.515 IST** and verified against chain **1015** and the pinned genesis hash. Node 24.22.3 ran `investigate-gaps.mjs` using the existing typed client, one request at a time and at least one second between view probes. It preserved 32 successful response bodies, including two identity reads, one retention probe and 29 targeted views requests. No RPC retries or errors logged. The full `phase_getViewRecords([null,10000])` response had **10,000** wire records, **9,404** distinct IDs and minimum ID **9072515**. Exact body SHA-256 `849a97bf2c01450d1271fa0369bbe8fe9d56e1a611e65d73dd0da599fd72f529`. The documented default window and the source's sampled minimum bound the finding to this endpoint and time. [Phase RPC reference](https://phase.xyz/docs/rpc/)

## Each of the 29 archived candidate ranges

All targeted calls used the range's first ID and a limit of min(range width, 8). Every requested range ended below the shared floor and every response returned an ID above the range. All are **confirmed unavailable from this source now**. The archive's original classification remains recorded and queryable.

| Gap ID | Earliest view | Latest view | Pilot response ID | First ID returned in targeted probe | Probe receipt UTC |
| ---: | ---: | ---: | ---: | ---: | --- |
| 571 | 8956924 | 8956924 | 8962 | 9072527 | 2026-11-29T17:38:15.388Z |
| 581 | 8960139 | 8960139 | 9196 | 9072530 | 2026-11-29T17:38:16.618Z |
| 582 | 8960183 | 8960183 | 9199 | 9072534 | 2026-11-29T17:38:17.871Z |
| 583 | 8960193 | 8960193 | 9200 | 9072537 | 2026-11-29T17:38:19.078Z |
| 584 | 8960203 | 8960203 | 9203 | 9072538 | 2026-11-29T17:38:20.304Z |
| 585 | 8960426 | 8960426 | 9220 | 9072543 | 2026-11-29T17:38:21.515Z |
| 586 | 8960436 | 8960436 | 9221 | 9072544 | 2026-11-29T17:38:22.731Z |
| 587 | 8960446 | 8960446 | 9224 | 9072548 | 2026-11-29T17:38:23.952Z |
| 588 | 8960456 | 8960456 | 9226 | 9072553 | 2026-11-29T17:38:25.171Z |
| 599 | 8960791 | 8960791 | 9252 | 9072557 | 2026-11-29T17:38:26.384Z |
| 600 | 8961088 | 8961088 | 9274 | 9072561 | 2026-11-29T17:38:27.650Z |
| 601 | 8961652 | 8961652 | 9312 | 9072566 | 2026-11-29T17:38:28.887Z |
| 602 | 8963220 | 8963220 | 9428 | 9072569 | 2026-11-29T17:38:30.115Z |
| 603 | 8963230 | 8963230 | 9430 | 9072572 | 2026-11-29T17:38:31.344Z |
| 607 | 8964153 | 8964154 | 9495 | 9072575 | 2026-11-29T17:38:32.555Z |
| 608 | 8964174 | 8964174 | 9499 | 9072578 | 2026-11-29T17:38:33.782Z |
| 609 | 8965921 | 8965921 | 9631 | 9072582 | 2026-11-29T17:38:35.007Z |
| 614 | 8966380 | 8966380 | 9662 | 9072586 | 2026-11-29T17:38:36.206Z |
| 615 | 8966383 | 8966383 | 9663 | 9072589 | 2026-11-29T17:38:37.419Z |
| 616 | 8966390 | 8966390 | 9666 | 9072593 | 2026-11-29T17:38:38.623Z |
| 617 | 8966393 | 8966393 | 9667 | 9072596 | 2026-11-29T17:38:39.832Z |
| 618 | 8966400 | 8966400 | 9668 | 9072600 | 2026-11-29T17:38:41.044Z |
| 619 | 8966654 | 8966654 | 9684 | 9072604 | 2026-11-29T17:38:42.242Z |
| 620 | 8967183 | 8967183 | 9724 | 9072607 | 2026-11-29T17:38:43.442Z |
| 621 | 8967193 | 8967193 | 9724 | 9072610 | 2026-11-29T17:38:44.654Z |
| 622 | 8967405 | 8967405 | 9739 | 9072614 | 2026-11-29T17:38:45.865Z |
| 623 | 8967444 | 8967444 | 9743 | 9072618 | 2026-11-29T17:38:47.078Z |
| 624 | 8967686 | 8967686 | 9761 | 9072619 | 2026-11-29T17:38:48.299Z |
| 625 | 8967696 | 8967696 | 9764 | 9072624 | 2026-11-29T17:38:49.514Z |

## The 298 archived unavailable ranges

Verified each range against its own linked request and raw body in the restored database. There were **49** distinct linked retention responses. Every request was `phase_getViewRecords([null,10000])` and the range's last missing ID was strictly below the least normalized ID in that response. The raw response hashes and UTC timestamps matched the backup manifest and no active range contained any archived observation. This supports the implementation's source-relative classification at the recorded sample time. The app reasons from a capped window and Phase's documented default. It does not determine protocol-wide absence or exclude other independent archives. The current sample floor is also above all 298 ranges.

The protected `source-gap-probes/outcome.json` contains all 327 range records, linked response IDs, old floors and raw hashes plus each live probe's request, receipt timestamp, outcome and evidence filename. It sits under `D:\PhaseDataHub\.local\m13-soak\restore-24h-20261129`. Reproduce from the original dump, application integrity manifest and original captures. No backfill or archival rewrite was necessary for this investigation.
