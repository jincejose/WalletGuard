# P1 verification record

## Implemented

- Shell and portfolio Module Federation remote, shared TypeScript contracts and responsive watchlist UI.
- Flask JWT register/login/refresh/me, password hashing, request validation and per-user wallet access.
- MySQL schema/migration, MongoDB demo snapshots, Redis cache-aside and Compose database services/volumes.
- Offline Swagger UI, health checks, structured logs and initial Prometheus instrumentation.
- API tests, desktop/mobile-width browser tests, real-container smoke/restart script.

## Checks actually executed

Environment: Windows, Node 26.15.0, Python 3.14.3, Docker CLI 29.10.1, Compose 5.8.1.

| Check                                                              | Result                                                                                                               |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `npm install`                                                      | Passed; npm audit reported zero known vulnerabilities at installation                                                |
| Python dev dependency installation in `.venv`                      | Passed                                                                                                               |
| `npm run typecheck`                                                | Passed                                                                                                               |
| `npm run build`                                                    | Passed for remote and shell                                                                                          |
| `npm run lint`                                                     | Passed after formatting                                                                                              |
| `.venv\Scripts\python.exe -m pytest services/bff/tests -q`         | 11 passed, including CLI seeding, app recreation with persisted SQLite state and offline MySQL migration compilation |
| Ruff check and format check for BFF, migrations, tests and scripts | Passed                                                                                                               |
| Playwright development-server suite                                | 2 passed: demo login/federation/aggregation/add/remove/logout and mobile registration/empty state                    |
| Playwright production-built-assets suite                           | The same 2 tests passed using Vite preview, not Nginx                                                                |
| `docker compose config --quiet`                                    | Passed using per-user Docker executable                                                                              |
| `docker compose up --build --detach --wait --wait-timeout 120`     | Attempted; command timed out after 45 seconds without starting the stack                                             |

## Defects found and fixed during P1

- OpenAPI authentication metadata initially assumed all path entries were operations. Replaced private-spec mutation with supported global security plus public-operation overrides.
- Error-response correlation middleware used a nonexistent Flask response method. Fixed and covered by validation/auth/error tests.
- Migration logging configuration disabled application logs. Preserved the BFF logging configuration.
- Shell could start before the remote was available. Added readiness gating.
- Relative remote base generated duplicate `assets/assets` paths. Set an explicit gateway mount path and aligned development proxying.
- Demo CLI seeding required a Flask application-context wrapper; fixed and added CLI/idempotency coverage.
- Real-container smoke cleanup tried to decode an empty successful DELETE response as JSON. The HTTP helper now returns `None` for empty bodies; the complete restart smoke check subsequently passed.

## Initial real-container blocker (resolved)

Docker Desktop is installed at `%LOCALAPPDATA%\Programs\DockerDesktop`, and its processes are running. It was initially missing from the terminal PATH. Docker CLI and Compose configuration validation work through the full executable path.

However, `wsl --status` reports **WSL2 cannot start because virtualization is disabled** and asks for the Virtual Machine Platform feature and firmware virtualization. `docker info` and the Compose startup attempt timed out. No database container, image build, Nginx container, Gunicorn-in-container runtime or persistence-across-container-restart check has been verified.

Enable the Windows prerequisites described in the README, restart if required, and wait for a healthy Docker engine. Then run:

```powershell
docker compose up --build --detach --wait --wait-timeout 180
python scripts/smoke_p1.py --restart
$env:E2E_BASE_URL = 'http://127.0.0.1:8080'
npm run test:e2e
Remove-Item Env:E2E_BASE_URL
```

Pytest/default Playwright use SQLite + mongomock + fakeredis. Their success is **not** evidence that the real database containers work. The smoke script is prepared but has not been run against containers.

## Real-container verification completed — December 12, 2026

Firmware virtualization and the Windows hypervisor were available on resumption. WSL 3.0.5.0 was installed. Docker Desktop initially reported `starting`, then the Linux engine responded with server version 29.10.1. No firmware or Windows feature changes were made during this verification session.

| Check                                                              | Result                                                                                                                                                                                |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docker compose up --build --detach --wait --wait-timeout 180`     | Passed; built the Python 3.12 BFF and Node 22/Nginx frontend images and started all five healthy services                                                                             |
| `.venv\Scripts\python.exe scripts/smoke_p1.py --restart`           | Passed after fixing empty-response parsing; real MySQL/MongoDB/Redis readiness, gateway assets, registration/JWT, wallet CRUD, portfolio and persistence across database/BFF restarts |
| MongoDB cold read after restart                                    | Passed; smoke script deletes the two Redis balance keys before comparing restored holdings                                                                                            |
| `$env:E2E_BASE_URL = 'http://127.0.0.1:8080'; npm run test:e2e`    | 2 passed against the Compose Nginx gateway: federated demo/watchlist workflow and mobile registration/empty state                                                                     |
| `.venv\Scripts\python.exe -m pytest services/bff/tests -q`         | 11 passed; these remain mock/SQLite tests, separate from the real integration checks above                                                                                            |
| Ruff check and format check for BFF, migrations, tests and scripts | Passed; 14 files already formatted                                                                                                                                                    |
| `docker compose ps` and BFF logs                                   | All five services healthy; Gunicorn startup, Redis cache hits/misses and request correlation IDs observed                                                                             |

The first restart smoke attempt verified persistence but failed during cleanup because of the HTTP-helper defect described above. The subsequent full run passed, including wallet removal. The first failed attempt left its unique smoke account and remaining test wallet in the local database; the successful run cleaned up its own wallets. No volumes were deleted. Compose remains running at http://localhost:8080.

P1 is now real-container integration-verified. P2 has not started.

### Judge demo

1. Open http://localhost:8080, enter the published demo login, and sign in. Show the simulated $6,852 portfolio, four wallets, and the per-wallet asset cards.
2. Show `/remotes/portfolio/assets/remoteEntry.js` in browser Network tools; add and remove a public address.
3. Open http://localhost:8080/docs for JWT/API validation and http://localhost:8080/health/ready for dependency readiness.
4. Show `docker compose ps`, run `python scripts/smoke_p1.py --restart`, then show cache hits/misses and correlation IDs with `docker compose logs bff`.
