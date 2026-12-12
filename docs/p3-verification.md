# P3 streaming and alerts verification

Executed December 12, 2026 on the real Compose stack.

Implemented Redpanda (Kafka API), Debezium MySQL binlog CDC, idempotent connector/topic
bootstrap and CDC privileges, transactional outbox, confirmed-range EVM indexer,
alert-worker, rule CRUD/pause/edit/delete, durable notifications, authenticated SSE
with Last-Event-ID resume, user-scoped simulated events, three-attempt retry and DLQ.
Tax export records enqueue their ERP payload in the same MySQL transaction.

## Executed checks

- 27 backend tests passed, including tenant isolation, deduplication, threshold
  crossing/rearming and SSE authentication/delivery with the mock database fixture.
- Frontend lint, typecheck and production builds passed. Compose build/start passed.
- Connector and task reported **RUNNING** at
  `http://localhost:8083/connectors/walletguard-mysql/status`.
- `python scripts/smoke_p3.py` passed against actual MySQL, Debezium and Redpanda:
  four queued simulation IDs arrived through authenticated Nginx-backed SSE;
  exactly four matching notifications persisted. An intentional failure reached
  `walletguard.dead-letter.v1` after three recorded attempts.
- Existing seven Nginx-backed browser tests passed. The additional P3 browser
  test passed: create four rules, edit/pause/enable, run all four simulations,
  receive SSE notifications, mark read/unread, refresh, inspect a DLQ event and delete rules.
- Public RPC log queries initially failed without a contract-address filter.
  Indexing/discovery now scope log queries to catalog/custom watched contracts,
  with explicit bounded coverage. Subsequent deployed indexer cycles ran without
  those provider-error logs. Custom token quotes are not invented.
- Initial consumer subscription accidentally included Kafka Connect internal
  topics. It now subscribes only to CDC/domain/retry topics. Old local DLQ records
  from that development attempt remain, but user-scoped inspection filters them out.

## Judge demo

1. Open Alerts, show `SSE: Connected`, create Ethereum rules: gas below 20,
   price below 1000, transfer, risky approval score at least 60.
2. Click each labelled simulation button. Show queued IDs, CDC relay logs,
   canonical Kafka topics and the resulting simulated notifications.
3. Pause/edit/enable a rule; mark notifications read/unread and refresh them.
4. Simulate a failed event, wait for retries, then **Refresh failed events**.
5. Show Debezium status, `docker compose logs alert-worker`, indexer checkpoints,
   and (after P5) consumer/RPC/sync-lag dashboards.

Indexer scope: first 100 unique watched addresses and at most 50 catalog/custom
token contracts per chain; confirmed ERC-20 logs in 200-block chunks with six-block
overlap. Native movements are sampled balance deltas (including gas effects),
not decoded native transaction history. Previously unseen history is not implied.
Quote alerts cover native assets and catalog tokens with available quotes.
Retries preserve checkpoints; durable event IDs deduplicate overlapping scans.
Six-block confirmation is a demo policy, not full deep-reorg reconciliation.

SSE uses bearer headers, never tokens in URLs. One process with 16 Gunicorn threads
is a small-demo deployment; production SSE fan-out/scaling belongs in the P6 design.
