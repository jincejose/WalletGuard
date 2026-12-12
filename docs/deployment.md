# Deployment and scaling design — not deployed

The executable demo is Compose. This document specifies a possible production
deployment; no Kubernetes cluster, autoscaling load test, failover, RPO or RTO was measured.

```mermaid
flowchart TB
  Client[Web / Capacitor client] --> Edge[Global DNS / WAF / TLS ingress]
  Edge --> CDN[CDN: immutable versioned shell + MFE assets]
  Edge --> Ingress[Primary-region Kubernetes ingress]
  Ingress --> BFF[BFF pods: CPU / request-latency HPA]
  Ingress --> Stream[SSE fan-out pods: connection-aware scaling]
  BFF --> Cache[(Redis HA / short TTL)]
  BFF --> Writer[(MySQL primary)]
  BFF --> Readers[(MySQL read replicas)]
  Writer --> CDC[Debezium: binlog position persisted]
  CDC --> Bus[(Kafka / Redpanda partitions, RF=3)]
  RPC[RPC provider pools] --> Indexers[Indexer pods: chain/address leases]
  Indexers --> Bus
  Indexers --> Mongo[(Mongo replica set)]
  Bus --> Consumers[Alert workers: KEDA consumer-lag scaling]
  Consumers --> Writer
  Writer --> Stream
  Writer -. async replication + backups .-> Recovery[Warm secondary region]
  Mongo -. replication / snapshots .-> Recovery
  Bus -. cross-region topic replication .-> Recovery
  Edge -. fenced failover .-> Recovery
```

## Assets, API and data placement

- Publish each remote under an immutable version/build prefix on the CDN. A small
  version manifest points the shell to compatible contracts; cache immutable chunks
  long term and entry manifests briefly. Retain the previous version for rollback.
- TLS terminates at the edge/ingress. The frontend calls only the authenticated BFF
  for application data. Provider/database credentials remain server-side. Configure
  a bounded allowlist for native origins; do not add credentialed wildcard CORS.
- JWT signing keys move to a secret manager with rotation and a compatible refresh
  strategy. Wallet signing still occurs only in the user's wallet.
- MySQL writer owns users, wallet/token watchlists, trades, rules, export/outbox rows,
  notification inbox and processed-event IDs. Use replicas for stale-tolerant reads,
  but owner authorization, ledger writes and CDC read the writer/consistent state.
- MongoDB stores decoded events, metadata and indexer checkpoints. Redis is disposable
  cache, not the source of financial truth. Missing/stale provider data stays explicit.

## Scaling and peak load

- BFF HPA uses CPU (initial target 60–70%) and request/queue latency; set minimum
  replicas, PodDisruptionBudgets, readiness probes and graceful drain on rollout.
- Separate long-lived SSE fan-out from ordinary REST before high concurrency. Use
  notification IDs/resume cursors and bounded history. On JWT expiry, renew auth and
  reconnect; do not place bearer tokens in URLs. A shared stream broker/inbox avoids
  requiring sticky sessions for correctness.
- KEDA watches consumer group lag, with a cooldown and replica ceiling no greater
  than useful partition parallelism. Key events by chain/address where ordering is
  required. Alert processing remains idempotent across redelivery/rebalances.
- Partition indexer responsibilities using leases/checkpoints, not multiple pods
  blindly rescanning the same chain. Use confirmations, bounded overlapping windows,
  block-hash lineage and explicit compensating/retraction policy for deeper reorgs.
- Coalesce concurrent identical RPC/cache misses, jitter TTL expiry, batch within
  provider limits, enforce per-user quotas and apply exponential backoff/circuit
  breakers. Multiple provider pools improve resilience but must agree on chain ID
  and sampled block; provider disagreement is a data-quality state, not zero balance.
- Queue noninteractive indexing/tax work, cap request sizes and paginate growing
  ledgers/inboxes. Protect MySQL connection pools; scale reads before saturating
  the writer. Account-level ledger locks preserve oversell invariants.

## Availability and regional failover

Use three availability zones for MySQL failover/read replicas, a MongoDB replica
set, Redis HA and Kafka replication factor three with appropriate acknowledgments.
Monitor ISR, connector/consumer health, provider uptime, lag, cache ratio and API p95.

Warm-secondary design targets (not guarantees): RPO under five minutes for replicated
state and RTO under thirty minutes after a declared regional incident. Financial
export acceptance may require stricter synchronous durability and higher latency.
Measure replication lag and choose targets based on business needs and budget.

Failover procedure: fence the old writer/indexer leases, select a consistent recovery
point, promote the database, restore secrets/provider configuration, verify Kafka
topic/consumer offsets and CDC binlog continuity, replay idempotently, reconcile
notification/export counts, then shift a small traffic percentage before full cutover.
Never run two unfenced writers and assume asynchronous replication prevents duplicates.
If binlog continuity is lost, use a controlled snapshot/reconciliation plan; do not
silently skip missing events. Test backup restore and regional exercises regularly.

The free local demo intentionally uses single-node services and is not this topology.
