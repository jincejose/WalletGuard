# WalletGuard

Watch-only, multi-wallet portfolio and approval protection for Ethereum, Polygon and Sepolia.

**Current milestone: P2 live-chain, browser-wallet, approval-check and accounting features implemented.** Real Ethereum/Polygon/Sepolia RPC reads, CoinGecko pricing, an Ethereum USDC/Aave allowance read and MySQL ledger restart persistence passed on December 12, 2026. See [P2 setup and verification](docs/p2-verification.md) and the earlier [P1 record](docs/p1-verification.md).

## P1 includes

- React + TypeScript shell loading `portfolio-mfe` through real Module Federation.
- Responsive sign-in/registration, JWT authentication, and user-isolated public-address watchlists.
- Flask REST API, request validation, offline Swagger UI and OpenAPI.
- MySQL migrations for users/wallets, MongoDB synthetic balance snapshots, Redis cache-aside with a 20-second TTL.
- Structured request/cache logs, correlation IDs, Prometheus metrics, liveness/readiness.
- Compose-managed MySQL, MongoDB, Redis, BFF and Nginx-hosted frontend, with persistent database volumes.

Only the two seeded addresses have fixture balances in **Simulated fixtures** mode. Select **Live blockchain — native coins** to read real native ETH/POL from Ethereum, Polygon and Sepolia. P2 adds manual FIFO acquisition accounting/CSV exports, explicit ERC-20 token/spender approval checks, browser-wallet connection and Sepolia-only transaction signing. P3 adds streaming/alerts; P4 adds the other two remotes and mobile packaging; P5 adds CI scanners and the monitoring stack; P6 completes the judging/deployment/legacy presentation documents.

## P2: connect your wallet and use live networks

1. Start Compose and open http://localhost:8080. Sign in or register; the public demo login still works.
2. Install/enable MetaMask, Rabby or Coinbase Wallet's browser extension. Select the detected wallet, click **Connect wallet**, and approve public-account access in the wallet.
3. Click **Watch connected address**. In the portfolio, select **Live blockchain — native coins**. Network status, sampled blocks, balance time and quote time are shown. Missing providers/prices are labelled unavailable; the value becomes a priced subtotal when incomplete.
4. **Switch network** requests Ethereum, Polygon or Sepolia in your wallet. **Send Sepolia self-test (0 ETH)** requests a zero-value transaction to your own account. Sepolia test ETH is needed for gas. Check the receipt or explorer link after submission.
5. **Approval Guard:** select a watched owner, network, ERC-20 token contract and spender. The server reads that exact allowance and contract bytecode at a specified block. An unlimited/extremely large allowance or an approved spender without bytecode is flagged high risk. On Sepolia, the matching connected owner can request `approve(spender, 0)` and then recheck the allowance after confirmation.
6. **Acquisition ledger:** manually enter native ETH (Ethereum) or POL (Polygon) purchases/sales, transaction USD totals, fees and timestamps. FIFO computes realized gain/loss, remaining cost basis and average acquisition price. **Export FIFO CSV** downloads the authenticated ledger.

The Uniswap and Aave links open their official applications separately. Those applications request their own wallet connection; WalletGuard does not share its app session or execute swaps/lending operations. Browser-wallet connection is not proof of wallet ownership and does not replace app login.

### P2 providers and scope

Compose defaults to PublicNode HTTPS RPCs. Override `ETHEREUM_RPC_URL`, `POLYGON_RPC_URL` and `SEPOLIA_RPC_URL` in `.env` with server-side Alchemy, Infura or another compatible **batch-capable** HTTPS EVM JSON-RPC provider if desired. Secrets in provider URLs stay in the BFF. CoinGecko's public simple-price API supplies ETH/POL quotes; `COINGECKO_API_KEY` optionally supplies a **Demo API** key. Live mode needs internet; simulated fixtures remain offline.

- Portfolio coverage is native currency only, not ERC-20/NFT/DeFi indexing. Sepolia has a deliberate $0 valuation. The reported total covers only the supported native assets.
- RPC chain IDs are checked, balances use a common block per network, and network failures remain explicit. Live balances cache for 20 seconds and quotes for 60 seconds; per-pair approval checks are uncached.
- Approval analysis is a specified-pair heuristic, not automatic historical discovery, a contract audit, Permit2/NFT coverage or a wallet-safety guarantee. Allowances are displayed as exact raw base units.
- Signing is enabled only on Sepolia. Wallet signing prompts stay inside the browser wallet; WalletGuard never requests private keys or seed phrases. Connection/signing account and chain are rechecked before requesting a transaction.
- The ledger is user-entered, account-level and native-asset-only; it does not infer trades from transfers, fetch historical acquisition prices, calculate unrealized P/L or produce jurisdiction-specific tax filings. Sepolia is excluded. Sales cannot exceed earlier acquisitions; acquisitions with dependent sales cannot be removed.

P2 integration commands (Docker must be on PATH for `--restart`):

```powershell
.\.venv\Scripts\python.exe scripts/smoke_p2.py --restart --live
$env:E2E_BASE_URL = 'http://127.0.0.1:8080'
npm run test:e2e
Remove-Item Env:E2E_BASE_URL
```

Omit `--live` to verify ledger persistence without contacting public providers. Browser tests inject a test wallet; they do not establish that a real extension signed/broadcast a transaction. A real-wallet Sepolia walkthrough requires the user's wallet approval and test ETH.

## Start with Docker

Install Docker Desktop with its WSL2 backend on Windows, or Docker Engine + Compose on Linux. Docker must be running **Linux containers**. Node/Python installations on the host are unnecessary for the full Compose application.

From the repository root:

```sh
docker compose up --build
```

Subsequent starts can use `docker compose up`. Compose has local-demo defaults, so an `.env` file is optional. To customize, copy `.env.example` to `.env` and edit it; `.env` is ignored by Git. Database credentials are interpolated into connection URLs, so use URL-safe values for these local settings. P2 reads the provider settings documented above.

Initial image builds/package downloads require internet. After images are built and cached, simulated-portfolio runtime uses local fixtures and local Swagger assets; no RPC, pricing service, fonts or CDN is required for that view. Live reads and approval checks require external providers.

| Service | Address |
|---|---|
| Application | http://localhost:8080 |
| Swagger UI | http://localhost:8080/docs |
| OpenAPI | http://localhost:8080/openapi.json |
| Dependency readiness | http://localhost:8080/health/ready |
| BFF / Prometheus metrics | http://localhost:5000/metrics |

Database ports stay inside the Compose network. Enter them with `docker compose exec`; native database installations are not required.

### Demo login

Click **Fill demo credentials**, then **Sign in**:

```text
Email:    demo@walletguard.local
Password: WalletGuard-Demo-2026!
```

These are deliberately public, local-demo application credentials. They can be changed through `DEMO_EMAIL` and `DEMO_PASSWORD` before first startup; the fill button uses the published defaults. Seeding does not reset an existing account's password or restore deleted wallets.

The initial portfolio totals **$3,840.00**: 1.5 synthetic ETH at $2,400, 600 synthetic POL at $0.40, and 0.2 Sepolia ETH at $0. All screens label this data as simulated. Demo public addresses are `0x1111111111111111111111111111111111111111` and `0x2222222222222222222222222222222222222222`.

### Windows Docker troubleshooting

On the development workstation, Docker Desktop was found under the per-user install directory, but the current terminal had no `docker` on PATH. Open a new terminal after installation or, for that installation layout, run:

```powershell
$env:Path = "$env:LOCALAPPDATA\Programs\DockerDesktop\resources\bin;$env:Path"
docker compose version
wsl --status
```

The initial setup was blocked by disabled virtualization. On December 12, 2026, firmware virtualization and the Windows hypervisor were available, and Docker's Linux engine started successfully. If WSL2 reports disabled virtualization on another setup, enable CPU virtualization in firmware and the **Virtual Machine Platform** Windows feature. In an administrator terminal, Windows recommends:

```powershell
wsl --install --no-distribution
```

Complete any requested restart, launch Docker Desktop, and wait for `docker info` to show a working server before starting Compose. Firmware changes and machine restarts were not performed by this project.

### Database integration and persistence checks

With Compose healthy, use host Python 3.12+ (standard library only):

```sh
python scripts/smoke_p1.py
python scripts/smoke_p1.py --restart
```

The smoke check exercises the actual HTTP gateway, remote entry, Swagger assets, registration, JWT, wallets and portfolio. `--restart` restarts MySQL/MongoDB/Redis and the BFF, then verifies persisted account/wallet/snapshot state. It creates a unique test account and removes its test wallets on success. It is intended for `DEMO_MODE=true` with the seeded snapshots.

```sh
docker compose ps
docker compose logs -f bff
docker compose exec mysql sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" mysql -u "$MYSQL_USER" "$MYSQL_DATABASE" -e "SHOW TABLES"'
docker compose exec redis redis-cli INFO stats
docker compose down
```

Normal shutdown keeps named database volumes. `docker compose down --volumes` deletes local state and allows a fresh seed on the next start.

## Local development and checks

Toolchains: Node 22+ and Python 3.12+; Compose uses Node 22 and Python 3.12 images. This workstation's local checks used Node 26.15.0 and Python 3.14.3.

```sh
npm ci
python -m venv .venv
```

Windows PowerShell:

```powershell
.\.venv\Scripts\python.exe -m pip install -r services/bff/requirements-dev.txt
npm run lint
npm run typecheck
npm run build
.\.venv\Scripts\ruff.exe check services/bff/app services/bff/tests services/bff/migrations scripts
.\.venv\Scripts\ruff.exe format --check services/bff/app services/bff/tests services/bff/migrations scripts
.\.venv\Scripts\python.exe -m pytest services/bff/tests -q
npx playwright install chromium
npm run test:e2e
```

On macOS/Linux, substitute `.venv/bin/python` and `.venv/bin/ruff` for the Windows executable paths.

**Test boundary:** pytest and default Playwright tests use SQLite, mongomock and fakeredis. They do not establish real MySQL/MongoDB/Redis integration. The MySQL migration is also compiled offline; only the Compose smoke check verifies actual database containers.

To run the browser suite against production-built assets:

```powershell
npm run build
$env:E2E_PRODUCTION = 'true'
npm run test:e2e
Remove-Item Env:E2E_PRODUCTION
```

To run the same browser tests against the real, already-running Compose app:

```powershell
$env:E2E_BASE_URL = 'http://127.0.0.1:8080'
npm run test:e2e
Remove-Item Env:E2E_BASE_URL
```

Use the default demo account and unmodified demo fixtures for that suite. Playwright does not start mock services when `E2E_BASE_URL` is set.

### Interactive frontend development

Run the BFF with its real dependencies in Docker:

```sh
docker compose up --build mysql mongodb redis bff
```

In another terminal:

```sh
npm run dev
```

Open http://localhost:5173. The remote is built and served on 4174 before the shell starts. Edits rebuild the remote; reload the shell after remote edits. Shell changes have Vite HMR.

For a temporary UI preview without Docker, use `.venv\Scripts\python.exe scripts/local_test_bff.py` in one PowerShell terminal and `npm run dev` in another. That helper is explicitly **test-only**, with in-memory SQLite/Mongo/Redis substitutes and no durable data.

## P1 architecture

```mermaid
flowchart LR
    Browser[Browser] --> Gateway[Nginx :8080]
    Gateway --> Shell[React shell]
    Shell --> Remote[portfolio-mfe remoteEntry.js]
    Shell -->|application API calls| BFF[Flask BFF :5000]
    Remote -->|injected shell API client| BFF
    BFF --> MySQL[(MySQL: users + wallets)]
    BFF --> Redis[(Redis: 20s balance cache)]
    BFF --> Mongo[(MongoDB: simulated snapshots)]
```

The shell owns authentication and the only frontend API client. The remote receives that client through typed props and has no database/provider credentials. API tokens live in React memory; page reload requires login. Access tokens expire after 15 minutes; the API also exposes refresh, but P1's UI asks the user to log in again on expiration. Sign-out clears the in-memory session.

Startup order: healthy databases → Alembic migration → idempotent seed (only in demo mode) → Gunicorn → healthy BFF → Nginx. One Gunicorn process with four threads keeps P1's in-process Prometheus counters coherent; multiprocess/scaled aggregation is future work.

## P1 API

| Method | Path | Auth |
|---|---|---|
| POST | `/api/v1/auth/register` | Public |
| POST | `/api/v1/auth/login` | Public |
| POST | `/api/v1/auth/refresh` | Refresh JWT |
| GET | `/api/v1/auth/me` | Access JWT |
| GET / POST | `/api/v1/wallets` | Access JWT |
| DELETE | `/api/v1/wallets/{id}` | Access JWT, owner only |
| GET | `/api/v1/portfolio` | Access JWT |
| GET | `/api/v1/runtime` | Public |
| GET | `/health/live`, `/health/ready`, `/metrics` | Local operational endpoints |

Use Swagger's **Authorize** button with the access token returned by login. Errors carry a correlation ID that also appears in response headers and structured logs. Balance cache logs include hit/miss/unavailable and latency; refresh twice within 20 seconds to demonstrate cache hits. Redis failure falls back to MongoDB, while readiness correctly becomes degraded.

**WalletGuard accepts only public addresses. Wallet signing secrets are never requested, transmitted, or stored.** P2 requests Sepolia transaction signing through a connected browser wallet.

### P2 API additions

All endpoints below require an app access JWT.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/v1/chains` | Supported networks, explorers and provider configuration status |
| GET | `/api/v1/portfolio?source=live` | Real native balances and current quotes, independent of the default demo view |
| POST | `/api/v1/approvals/check` | Live owner/token/spender allowance, risk reasons and Sepolia revoke calldata |
| GET / POST | `/api/v1/accounting` | FIFO report / record manual trade |
| DELETE | `/api/v1/accounting/{trade_id}` | Remove an owned trade if the remaining ledger stays valid |
| GET | `/api/v1/accounting/export.csv` | Authenticated FIFO CSV download |

## P1 judge walkthrough

1. Sign in to the labelled demo; show the two wallets and three-chain fixture aggregation.
2. Open browser Network tools and show `/remotes/portfolio/assets/remoteEntry.js` loading separately from the shell bundle.
3. Add a public address, refresh, and remove it; register another account to show isolated watchlists.
4. Show Swagger validation and JWT authorization.
5. With real Compose running, show healthy database containers, run `python scripts/smoke_p1.py --restart`, and show cache hits/correlation IDs in BFF logs.

Detailed actual results and remaining blockers: [docs/p1-verification.md](docs/p1-verification.md).
