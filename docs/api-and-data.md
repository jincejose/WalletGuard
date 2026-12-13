# API and data reference

Swagger/OpenAPI are served locally at `/docs` and `/openapi.json`. Unless noted,
routes below require an access JWT in `Authorization: Bearer ...`. App tokens are
kept in memory. Signing material is not part of any request/schema.

| Method     | `/api/v1` path                                   | Purpose                                                                                      |
| ---------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| POST       | `/auth/register`, `/auth/login`                  | Public app authentication with validated email/password                                      |
| POST       | `/auth/refresh`                                  | Refresh-JWT authenticated session renewal                                                    |
| GET        | `/auth/me`                                       | Current app user                                                                             |
| GET        | `/runtime`                                       | Public demo availability, milestone and public WalletConnect project ID                      |
| GET/POST   | `/wallets`                                       | Owner-scoped public-address watchlist                                                        |
| DELETE     | `/wallets/{id}`                                  | Remove owned address                                                                         |
| GET        | `/portfolio?source=live\|demo`                   | Aggregate supported balances, quotes, reconciliation-aware P/L and coverage                  |
| GET        | `/chains`                                        | Supported networks/explorers/configuration status                                            |
| GET/POST   | `/tokens`                                        | Catalog + custom watchlist; add token using RPC-verified metadata                            |
| DELETE     | `/tokens/{chain_id}/{address}`                   | Remove owned custom token; built-in catalog remains                                          |
| GET        | `/gas?source=live\|demo`                         | Cached actual gas quotes or labelled fixtures                                                |
| POST       | `/approvals/discover`                            | Owned wallet, chain, optional start block and source; bounded event scan + live confirmation |
| POST       | `/approvals/check`                               | Exact owned owner/token/spender allowance and risk; Sepolia-only revoke transaction          |
| GET/POST   | `/accounting`                                    | FIFO ledger report / exact decimal manual trade                                              |
| DELETE     | `/accounting/{id}`                               | Remove owned trade only if remaining chronological ledger stays valid                        |
| GET        | `/accounting/export.csv`                         | Authenticated complete FIFO ledger CSV                                                       |
| GET/POST   | `/tax-exports`                                   | Saved export list / generate immutable report for a UTC disposal year                        |
| GET        | `/tax-exports/{id}/csv`, `/tax-exports/{id}/erp` | Owner-scoped year-end CSV or ERP JSON                                                        |
| GET/POST   | `/alert-rules`                                   | List/create owned rules                                                                      |
| PUT/DELETE | `/alert-rules/{id}`                              | Replace/edit/pause/enable or delete an owned rule                                            |
| GET        | `/notifications`                                 | Latest 100 owned durable notifications                                                       |
| PATCH      | `/notifications/{id}`                            | Set owned notification read/unread state                                                     |
| GET        | `/assistant/summary`                             | WalletGuard live snapshot, watchlist, alerts, trades and registry context                    |
| GET        | `/assistant/activity?wallet_id=…&chain_id=…`     | Bounded Etherscan V2 normal transaction + ERC-20 transfer history                            |
| POST       | `/assistant/chat`                                | Read-only guided reply grounded in caller-owned context; uses OpenAI when configured         |
| GET        | `/notifications/stream`                          | Authenticated SSE; resume with `Last-Event-ID` header                                        |
| POST       | `/demo/simulations/{kind}`                       | Demo-only outbox enqueue: gas-drop, transfer, risky-approval, price-target, failure          |
| POST       | `/demo/monitoring-alert`                         | Demo-only operational gauge enable/clear                                                     |
| GET        | `/dead-letters`                                  | Broker-backed, user-filtered recent failed-event metadata                                    |
| GET        | `/indexing/status`                               | Explicit confirmed-block indexing checkpoints/coverage                                       |

## Custom contract API

These endpoints also require the app access JWT:

| Method | `/api/v1/registry` path          | Purpose                                                                                  |
| ------ | -------------------------------- | ---------------------------------------------------------------------------------------- |
| GET    | (root)                           | Local and public Sepolia deployment status with runtime checks                           |
| POST   | `/deployment-transaction`        | Prepare creation bytecode for a wallet-signed Sepolia deployment                         |
| POST   | `/deployments`                   | Confirm a mined creation transaction, verify sender/bytecode and save the public address |
| GET    | `/spender?owner=...&spender=...` | Read a wallet's on-chain Sepolia preference                                              |
| POST   | `/preference-transaction`        | Prepare a caller-owned block/unblock transaction on Sepolia                              |
| GET    | `/receipts/{transaction_hash}`   | Pending/confirmed/reverted state for a Sepolia transaction                               |

The local registry API is read-only. Automatic deployment is restricted to chain
31337 using a node-managed development account. Public Sepolia deployment and
updates require the connected wallet's signature. Registry deployment metadata is
stored in MongoDB per app user; runtime bytecode must match the compiled artifact.
See [contract source/deployment guide](../contracts/README.md).

Operational public-local routes: `/health/live`, `/health/ready`, `/metrics`.
Errors include a trusted correlation ID in JSON/headers. Validation failures use
422; authentication failures 401; owner-inaccessible records 404; duplicate/invalid
dependent deletions 409; unavailable providers/brokers 503. Incomplete portfolio
reads return explicit coverage/partial status instead of fabricated zero values.

## MySQL

- `users`: ID, normalized unique email, password hash and created time.
- `wallets`: user FK, public address, label; unique owner/address.
- `watched_tokens`: user FK, chain, contract, RPC-derived symbol/decimals; unique owner/chain/address.
- `trades`: user FK, chain/asset, buy/sell, exact quantity/gross/fee strings and UTC time.
- `tax_exports`: user FK, year, immutable JSON payload/idempotency key and created time.
- `alert_rules`: user FK, kind/network/asset, exact threshold, enabled/last-matched state.
- `notifications`: user FK, rule/event IDs, JSON details, read state/time; unique rule/event.
- `outbox_events`: immutable event ID, canonical topic, JSON payload/time.
- `processed_events`: durable event-ID deduplication record.

Migrations `0001`–`0004` build the schema. Ledger mutations lock the user's MySQL
row before validating the complete time-ordered ledger. Tax export/outbox insertions
commit atomically. SQLite tests do not substitute for actual MySQL lock/persistence evidence.

## MongoDB / Redis

Mongo collections contain labelled balance fixtures, contract verification metadata,
decoded/raw chain events, CDC history, native-balance samples, confirmed indexing
checkpoints and demo-seeding markers. Event IDs incorporate chain/block/transaction/log
identity; bounded overlapping scans and consumer IDs handle ordinary redelivery.

Redis cache-aside keys separate demo/live balances and provider identities. TTLs:
balance 20 seconds, price 60 seconds, gas 15 seconds. Cache failures fall back to the
loader; dependency readiness still reports degraded state. Logs/metrics expose lookup
hit/miss/unavailable and latency, without exposing provider URL credentials.

## Event envelope

Canonical events carry `id`, `schema_version`, `kind`, chain/asset or export identity,
source data, `simulated`, and optional `user_id` for explicitly scoped simulations.
Outbox events carry creation time. On-chain IDs preserve source identity. A simulation
is never treated as permission to submit a real transaction. Domain/CDC topic names
and diagrams are listed in README; actual relay/evaluation is implemented in the worker.
