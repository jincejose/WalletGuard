# WalletGuard

Watch-only, multi-wallet portfolio and approval protection for Ethereum, Polygon and Sepolia.

**Current milestone: P1 skeleton implemented; real-container execution blocked on this workstation's WSL2/virtualization setup.** See [the verification record](docs/p1-verification.md) for what was actually run.

## P1 includes

- React + TypeScript shell loading `portfolio-mfe` through real Module Federation.
- Responsive sign-in/registration, JWT authentication, and user-isolated public-address watchlists.
- Flask REST API, request validation, offline Swagger UI and OpenAPI.
- MySQL migrations for users/wallets, MongoDB synthetic balance snapshots, Redis cache-aside with a 20-second TTL.
- Structured request/cache logs, correlation IDs, Prometheus metrics, liveness/readiness.
- Compose-managed MySQL, MongoDB, Redis, BFF and Nginx-hosted frontend, with persistent database volumes.

Only the two seeded addresses have fixture balances. Adding another address does **not** claim to retrieve live holdings. P2 adds acquisition accounting, live-data adapters, approval risk analysis and tax exports; P3 adds streaming/alerts; P4 adds the other two remotes and mobile packaging; P5 adds CI scanners and the monitoring stack; P6 completes the judging/deployment/legacy presentation documents.

## Start with Docker

Install Docker Desktop with its WSL2 backend on Windows, or Docker Engine + Compose on Linux. Docker must be running **Linux containers**. Node/Python installations on the host are unnecessary for the full Compose application.

From the repository root:

```sh
docker compose up --build
```

Subsequent starts can use `docker compose up`. Compose has local-demo defaults, so an `.env` file is optional. To customize, copy `.env.example` to `.env` and edit it; `.env` is ignored by Git. Database credentials are interpolated into connection URLs, so use URL-safe values for these local settings. RPC/market keys are unused in P1.

Initial image builds/package downloads require internet. After images are built and cached, demo runtime uses local fixtures and local Swagger assets; no RPC, pricing service, fonts or CDN is required.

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

`wsl --status` currently reports that WSL2 cannot start because virtualization is disabled. Enable CPU virtualization in firmware and the **Virtual Machine Platform** Windows feature. In an administrator terminal, Windows recommends:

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

For a temporary UI preview while Docker is blocked, use `.venv\Scripts\python.exe scripts/local_test_bff.py` in one PowerShell terminal and `npm run dev` in another. That helper is explicitly **test-only**, with in-memory SQLite/Mongo/Redis substitutes and no durable data.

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

**WalletGuard accepts only public addresses. Wallet signing secrets are never requested, transmitted, or stored.** Wallet-based Sepolia transaction signing is a P2 feature.

## P1 judge walkthrough

1. Sign in to the labelled demo; show the two wallets and three-chain fixture aggregation.
2. Open browser Network tools and show `/remotes/portfolio/assets/remoteEntry.js` loading separately from the shell bundle.
3. Add a public address, refresh, and remove it; register another account to show isolated watchlists.
4. Show Swagger validation and JWT authorization.
5. With real Compose running, show healthy database containers, run `python scripts/smoke_p1.py --restart`, and show cache hits/correlation IDs in BFF logs.

Detailed actual results and remaining blockers: [docs/p1-verification.md](docs/p1-verification.md).
