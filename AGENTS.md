# WalletGuard agent context

- Work proceeds P1–P6; verify each phase, report judge demo steps, and commit before the next. Current phase/evidence: `docs/p1-verification.md`.
- `docker compose up --build` starts the current app and real MySQL/MongoDB/Redis. Startup runs migrations before idempotent demo seeding. Normal shutdown retains named volumes; `down --volumes` deletes state.
- Default pytest/Playwright use SQLite, mongomock and fakeredis, not database containers. Real integration: `python scripts/smoke_p1.py --restart` against Compose. Do not conflate these results.
- Node checks from root: `npm run lint`, `npm run typecheck`, `npm run build`, `npm run test:e2e`. Browser tests need `.venv` dev dependencies and `npx playwright install chromium`; `E2E_BASE_URL` targets an existing stack and disables test-service startup.
- Python checks from root: `.venv\Scripts\python.exe -m pytest services/bff/tests -q`; `.venv\Scripts\ruff.exe check services/bff/app services/bff/tests services/bff/migrations scripts`. Substitute `.venv/bin/` on POSIX. Flask migration commands run from `services/bff` with `--app app:create_app`.
- Federation remote must be built/served; Vite dev mode alone cannot expose it. `npm run dev` gates shell startup on remote readiness. Keep `/remotes/portfolio/` base, gateway mount and proxy paths aligned; reload after remote rebuilds.
- The shell injects the authenticated API client into remotes via `packages/contracts`; application data goes only through the BFF. Tokens are memory-only. Never add wallet signing-secret inputs, transport or persistence.
- P1 fixture balances exist only for the two addresses in `app/seed.py`; unknown addresses have no holdings. Sepolia assets are valued at zero. Live balances are explicitly unavailable in P1.
- Docker CLI on this workstation is under `%LOCALAPPDATA%\Programs\DockerDesktop\resources\bin`; WSL2 reported disabled virtualization. See README troubleshooting before attempting real-container verification.
