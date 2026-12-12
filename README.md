# WalletGuard

Multi-wallet portfolio, gas fees, token-approval guard and event-driven alerts for
**Ethereum, Polygon and Sepolia**. React/TypeScript federation frontend, Flask BFF,
MySQL + MongoDB + Redis, Redpanda/Debezium and a provisioned monitoring stack.

**Live data is the default.** Select **Offline demo** explicitly for labelled
fixtures. WalletGuard never requests, transmits or stores wallet signing secrets.
Transactions are approved in the user's own wallet, and app signing is Sepolia-only.

## Start

Install Docker Desktop with Linux containers/WSL2 (Windows), or Docker Engine and
Compose (Linux/macOS). From this repository:

```sh
docker compose up
```

The first startup builds the application images and downloads dependencies/images;
it needs internet. After changing application code use `docker compose up --build`.
Migrations precede idempotent demo seeding. Named volumes retain local state.

| Service | URL / access |
|---|---|
| App | http://localhost:8080 |
| Swagger / OpenAPI | http://localhost:8080/docs · http://localhost:8080/openapi.json |
| Database readiness | http://localhost:8080/health/ready |
| Grafana dashboard | http://localhost:3000/d/walletguard |
| Prometheus | http://localhost:9090 |
| Alertmanager | http://localhost:9093 |
| Loki | http://localhost:3100 |
| Debezium connector | http://localhost:8083/connectors/walletguard-mysql/status |

**App demo login:** `demo@walletguard.local` / `WalletGuard-Demo-2026!`, or click
**Fill demo credentials**. This fills the login form; it does not silently switch
live data to fixtures. **Grafana:** `admin` / `walletguard-local-demo` by default.
These are deliberately published local-demo credentials.

Compose starts backend, gateway, streaming, CDC bootstrap and monitoring together.
Wait for application readiness and the connector's task to report `RUNNING` before
the CDC demonstration. Database ports remain inside the Compose network; operational
ports are bound to host loopback.

## Live versus offline demo

- **Portfolio:** defaults to native ETH/POL and catalog/custom watched ERC-20 balances.
  Add multiple public addresses or use **Watch connected address**. Prices come from
  CoinGecko; network status, sampled blocks and timestamps are visible. Unknown
  tokens/NFTs/DeFi positions are not silently counted. Missing values remain unavailable;
  incomplete totals are labelled priced subtotals. Sepolia assets have $0 value.
- **Offline portfolio:** two seeded addresses aggregate to **$3,840.00**. Synthetic
  acquisition basis/P&L is labelled with the fixtures. Unknown addresses have no
  invented fixture balances. Offline approval and gas selectors work without RPCs.
- **Approval Guard:** discover current approvals from catalog/watched-token Approval
  events in an explicit bounded range, then confirm `allowance()` live. Risk scores
  explain large allowances, missing source verification and the configured blocklist.
  Results distinguish `verified`, `unverified` and `unknown`. No fixture produces
  real revoke calldata. Actual revocation requires the matching connected Sepolia owner.
- **Accounting:** manually record native or catalog/watched-token trades with USD
  totals and fees. Portfolio basis uses moving weighted average and needs quantity
  reconciliation. Tax reporting uses **FIFO**, including prior-year acquisitions
  before selecting disposals in a UTC year. Unknown history stays unavailable.
- **Alerts:** CRUD/pause/edit rules for gas, prices, asset moves and risky approvals.
  Native movement means sampled balance deltas (including possible gas effects);
  ERC-20 movement means decoded indexed logs. Rules are user-scoped, events deduplicated,
  and threshold alerts rearm after the condition clears.
- **Simulations:** gas drop, transfer, risky approval and price-target buttons enqueue
  labelled user-scoped events in MySQL. They traverse actual CDC/Kafka/consumer/SSE.
  A failed-event button demonstrates three attempts and a dead-letter topic.
- **Tax exports:** save a year-end report, then download CSV and an immutable ERP JSON
  payload. Export creation also writes the transactional outbox. ERP delivery itself
  is a documented architecture, not a deployed SOAP adapter.

## Configuration

Copy `.env.example` to `.env` to override local defaults; `.env` is Git-ignored.
Never put wallet signing material in configuration or form fields.

| Setting | Purpose |
|---|---|
| `DEMO_MODE=true` | Enable idempotent demo seed, offline selectors and simulation buttons; live stays the default |
| `ETHEREUM_RPC_URL`, `POLYGON_RPC_URL`, `SEPOLIA_RPC_URL` | Server-only, batch-capable HTTPS EVM endpoints; PublicNode defaults, replace with Alchemy/Infura/free-tier URLs |
| `ETHERSCAN_API_KEY` | Etherscan V2 source-verification status; missing/failed lookup is `unknown` |
| `COINGECKO_API_KEY` | Optional CoinGecko **Demo API** key |
| `BLOCKLISTED_CONTRACTS` | Comma-separated operator-maintained public contract addresses |
| `WALLETCONNECT_PROJECT_ID` | Public Reown project ID for actual QR/mobile pairing |
| `JWT_SECRET_KEY` and DB passwords | App/service credentials; use distinct strong values outside local demo |
| `CDC_PASSWORD`, `GRAFANA_PASSWORD` | CDC database user and initial Grafana admin configuration |
| `VITE_API_ORIGIN` | Build-time API origin for bundled mobile assets; web uses same-origin gateway |

Providers have free-tier limits. Errors are reported, not replaced with fake live
data. ETH/POL/USDC catalog quotes are supported; arbitrary custom-token quotes may
remain unavailable. Balance/price/gas TTLs are 20/60/15 seconds. Source-verification
metadata is stored in MongoDB. No NFT/DeFi/Permit2 or unrestricted full-history claim.

The demo seed does not reset existing passwords, restore deleted wallets or overwrite
user rules. Grafana's initial password is retained by its volume. Recreating containers
does not reset those volumes. `docker compose down` retains state;
`docker compose down --volumes` **deletes local state**.

## Wallet and mobile use

Web supports EIP-6963/injected MetaMask-compatible wallets. Connection shares a public
account; it is not SIWE ownership authentication and does not replace app login.
Uniswap and Aave links open separate apps with their own connection prompts.

Capacitor Android/iOS projects use the same shell and bundled federation remotes.
Android debug APK was built successfully; iOS binary builds require macOS/Xcode.
WalletConnect pairing needs a configured project ID and user approval. Local
notifications need permission and an active/reconnected SSE session, not background
push. **Setup/build/install commands and verification limits:** [docs/mobile.md](docs/mobile.md).

APK output: `apps/shell/android/app/build/outputs/apk/debug/app-debug.apk`.

## Architecture

```mermaid
flowchart LR
  Browser[Web browser] --> Gateway[Nginx gateway]
  Mobile[Capacitor Android / iOS] --> BFF[Flask BFF: JWT REST and SSE]
  Gateway --> Shell[React shell]
  Shell --> Portfolio[portfolio-mfe]
  Shell --> Security[security-mfe]
  Shell --> Alerts[alerts-mfe]
  Shell -->|injected API / stream client| BFF
  BFF --> MySQL[(MySQL)]
  BFF --> Mongo[(MongoDB)]
  BFF --> Redis[(Redis cache)]
  BFF --> Providers[RPC / Etherscan / CoinGecko]
  Security -->|wallet protocol only| Wallet[User-owned wallet]
  BFF --> Prometheus[Prometheus / Grafana]
  BFF --> Logs[Structured logs: Alloy / Loki]
```

Remotes receive the shell's authenticated client; application data goes through the
BFF. The wallet protocol is used only for connection/network/signing/receipt requests.
Tokens are held in memory; reloading requires app login. Access JWTs expire after
15 minutes; the UI reports expiration. Swagger also documents refresh.

## Event flow

```mermaid
flowchart LR
  API[Rule / wallet / tax writes] --> DB[(MySQL binlog)]
  Demo[Simulation controls] --> Outbox[(MySQL transactional outbox)]
  Outbox --> DB
  DB --> Debezium[Debezium connector]
  Debezium --> CDC[Redpanda CDC topics]
  CDC --> Relay[Worker outbox relay]
  RPC[Confirmed RPC blocks / prices / gas] --> Indexer[Indexer + Mongo checkpoints]
  Indexer --> Domain[Redpanda domain topics]
  Relay --> Domain
  Domain --> Consumer[Alert rule evaluation]
  Consumer --> Inbox[(MySQL notifications + dedup IDs)]
  Inbox --> SSE[Authenticated SSE resume stream]
  SSE --> UI[Alerts MFE / mobile local notification]
  Consumer --> Retry[Bounded retry / backoff]
  Retry --> DLQ[Dead-letter topic]
  Consumer --> Metrics[Prometheus / Alertmanager]
```

Domain topics: `walletguard.chain.transfers.v1`, `walletguard.chain.approvals.v1`,
`walletguard.market.gas.v1`, `walletguard.market.prices.v1`,
`walletguard.alerts.triggered.v1`, `walletguard.tax.exports.v1`,
`walletguard.retry.v1`, `walletguard.dead-letter.v1`.
CDC topics use `walletguard.cdc.<database>.<table>`; Connect internal/schema-history
topics are excluded from application consumer subscriptions.

## Deployment and scaling — design only

```mermaid
flowchart TB
  Users[Web / mobile users] --> Global[Global routing + WAF]
  Global --> CDN[Versioned MFE assets on CDN]
  Global --> Primary[Primary-region Kubernetes]
  Global -. failover .-> Secondary[Warm secondary region]
  Primary --> BFFPool[BFF deployment: CPU / latency HPA]
  Primary --> Workers[Consumer deployment: KEDA lag scaling]
  Primary --> Indexers[Partitioned indexer leases]
  BFFPool --> SQL[(MySQL writer + read replicas)]
  BFFPool --> Cache[(Redis)]
  Indexers --> Mongo[(Mongo replica set)]
  Workers --> Kafka[(Replicated Kafka / Redpanda)]
  SQL -. backups / replication .-> Secondary
  Mongo -. replicated state .-> Secondary
  Kafka -. cross-region replication .-> Secondary
```

Peak loads are absorbed with Redis TTLs, coalesced provider reads, bounded work queues,
provider budgets/backoff, pagination and per-user limits. Match consumer replicas to
partition counts; use durable idempotency and commit offsets only after processing.
SSE uses resumable IDs and a dedicated fan-out tier when connection counts outgrow
the demo's threaded BFF. CDC reads the writer binlog. See [deployment design](docs/deployment.md)
for replicas, failure fencing, RPO/RTO targets and recovery tradeoffs. No Kubernetes,
multi-region deployment or autoscaling experiment is claimed here.

## Legacy ERP integration — design only

```mermaid
flowchart LR
  WG[WalletGuard year-end export] --> TX[(MySQL export + outbox transaction)]
  TX --> CDC[Debezium]
  CDC --> Kafka[Kafka tax.exports topic]
  Kafka --> Adapter[Anti-corruption adapter + durable inbox]
  Adapter --> Queue[Retry / rate limit / circuit breaker]
  Queue --> Tunnel[mTLS over VPN]
  Tunnel --> SOAP[SOAP / XML accounting contract]
  SOAP --> ERP[On-premise Java tax ERP]
  ERP --> Reconcile[Acknowledgment + reconciliation]
  Reconcile --> Adapter
  Queue --> DLQ[Operator-reviewed DLQ]
```

Use `export_id` as the immutable idempotency/reconciliation key, escape XML using
an XML library, map exact decimal strings explicitly, and authenticate both ends.
ERP downtime leaves durable queued exports; bounded retries/circuit breaking prevent
request storms and duplicate postings. See [legacy design](docs/legacy-integration.md).

## All 10 judging requirements

| # | Requirement | Files | Visible demonstration / evidence |
|---|---|---|---|
| 1 | Cross-platform | `apps/shell/capacitor.config.ts`, `apps/shell/android`, `apps/shell/ios` | Responsive browser test + Android APK; iOS project/sync, native build pending macOS |
| 2 | Three MFEs + BFF | `apps/*-mfe`, `apps/shell/vite.config.ts`, `packages/contracts` | Three separately fetched `remoteEntry.js` requests; shell-injected authenticated client |
| 3 | REST / JWT / validation / OpenAPI | `services/bff/app`, migrations | Swagger auth/validation, tenant-isolated accounts; backend tests |
| 4 | Cache-aside | `services/bff/app/cache.py`, `chains.py`, `portfolio_features.py` | Repeat refresh; Redis hit/miss/latency logs and Grafana cache ratio |
| 5 | Polyglot persistence | `models.py`, MySQL migrations, Mongo event/metadata collections | Persist watchlists/rules/tax exports; show Mongo history and real restart smoke |
| 6 | Kafka + CDC + alerts | `services/indexer`, `services/alert-worker`, `infra/debezium` | Four simulation IDs traverse real outbox/CDC/Kafka/SSE; retries and DLQ |
| 7 | Review/security automation | `.github/workflows/ci.yml`, `.semgrep.yml`, secret guard | Locally executed scanners; inspect workflow. Hosted CodeQL/Actions pending a GitHub remote/run |
| 8 | Observability | `infra/monitoring`, `observability.py`, worker metrics | Live dashboards/logs; trigger a real Alertmanager alert |
| 9 | Deployment/scaling design | `docs/deployment.md` | CDN/Kubernetes/HPA/KEDA/replica/failover diagram and tradeoffs |
| 10 | Legacy design | `docs/legacy-integration.md` | Download actual ERP payload; explain outbox/Kafka/SOAP/idempotency/downtime flow |

## Verification and local development

Node 22+ and Python 3.12+ are needed for host checks, not for Compose-only startup.
On Windows the workstation's Docker CLI is under
`$env:LOCALAPPDATA\Programs\DockerDesktop\resources\bin`; add that directory to the
process PATH before smoke scripts that invoke `docker`. Ensure Docker Desktop's
Linux engine has finished starting. The earlier virtualization blocker was resolved.

```powershell
npm ci
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r services/bff/requirements-dev.txt
npm run lint
npm run typecheck
npm run build
.\.venv\Scripts\ruff.exe check services/bff/app services/bff/tests services/bff/migrations services/indexer services/alert-worker scripts infra/debezium
.\.venv\Scripts\python.exe -m pytest services/bff/tests -q
.\.venv\Scripts\python.exe scripts/check_wallet_secrets.py --self-test
npx playwright install chromium
npm run test:e2e
```

Default pytest/Playwright use SQLite, mongomock and fakeredis. P3 browser checks skip
without an existing real stack. To verify actual containers, run sequentially:

```powershell
$env:Path = "$env:LOCALAPPDATA\Programs\DockerDesktop\resources\bin;$env:Path"
.\.venv\Scripts\python.exe scripts/smoke_p1.py --restart
.\.venv\Scripts\python.exe scripts/smoke_p2.py --restart --live
.\.venv\Scripts\python.exe scripts/smoke_p3.py
.\.venv\Scripts\python.exe scripts/smoke_p5.py
$env:E2E_BASE_URL = 'http://127.0.0.1:8080'
npm run test:e2e
Remove-Item Env:E2E_BASE_URL
```

Never run restart smoke alongside browser tests. `--live` requires actual external
providers; omit it for database/ledger checks. Injected-wallet tests do not prove real
extension pairing, signatures or broadcasts. Repeated smoke runs create unique local
test accounts; successful runs remove their test wallets/trades, while tax snapshots
and notification evidence are retained.

`npm run dev` starts/builds the three remotes before the shell at http://localhost:5173.
Run the BFF/dependencies in Compose. Reload after remote rebuilds. The helper
`scripts/local_test_bff.py` uses temporary SQLite and in-memory Mongo/Redis, without
durable state. Set `E2E_BFF_PORT=5010` to run the mock browser suite alongside an
existing Compose BFF on port 5000; the test config and Vite proxy use that override.

## Evidence and presentation

- Phase records: [P1](docs/p1-verification.md), [P2](docs/p2-verification.md),
  [P3](docs/p3-verification.md), [P4](docs/p4-verification.md), [P5](docs/p5-verification.md),
  [P6](docs/p6-verification.md).
- [Button/action verification matrix](docs/interaction-checklist.md).
- [API and data reference](docs/api-and-data.md).
- [Judge walkthrough and video script](docs/demo-script.md).
- [Slide-by-slide PPT outline](docs/presentation-outline.md).
- [Deployment design](docs/deployment.md), [legacy integration](docs/legacy-integration.md),
  [mobile build/install guide](docs/mobile.md).

This is a working, bounded hackathon implementation. Real-wallet/device steps,
hosted CodeQL and the documented deployment/ERP designs are identified separately
from checks actually executed.
