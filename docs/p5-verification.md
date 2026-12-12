# P5 CI, security and observability verification

Executed December 12, 2026.

## Observability demonstrated

`docker compose up --build` now includes Prometheus, Grafana, Loki, Grafana Alloy
(Docker application-log collection) and Alertmanager. Dashboard provisioning covers
API p95 latency, cache hit ratio, consumer lag, RPC availability, block sync lag,
retry/DLQ counters and structured logs. Correlation IDs are present in API logs/headers.

`python scripts/smoke_p5.py` passed against real services:

1. Prometheus reported BFF, alert-worker, indexer and Redpanda scrape targets **up**.
2. Grafana health/database was OK and its provisioned seven-panel dashboard was returned.
3. The authenticated demo endpoint set a gauge; the Prometheus rule fired and reached
   Alertmanager as an **active WalletGuardDemoAlert**.
4. The matching structured application log was retrieved from Loki.
5. The script cleared the demo alert in its `finally` block.

All 9 existing Nginx-backed browser tests passed after the monitoring deployment.
Backend tests: 27 passed. Lint, typecheck/production Docker builds and Ruff passed.

## Security checks executed locally

| Check | Result |
|---|---|
| `python scripts/check_wallet_secrets.py --self-test` | Passed; synthetic forbidden handling detected, public-address use accepted; application source passed |
| Semgrep 1.131.0, `.semgrep.yml` | 3 custom rules, 62 source targets, zero findings |
| Gitleaks 8.24.3, full current Git history | Passed with zero leaks after narrow public-contract-address exceptions |
| Trivy 0.62.1 filesystem vulnerability/secret scan | Passed; detected npm production lockfile, zero high/critical vulnerabilities and no secret findings |
| `npm audit` after WalletConnect dependency update | Zero known vulnerabilities |
| actionlint 1.7.7 | GitHub Actions workflow syntax/expressions passed |

The first Gitleaks run classified the published WETH/USDC contract addresses in
the smoke script as generic API keys. `.gitleaks.toml` allows only those exact
public-address assignment lines; it does not exempt real credentials or entire files.
The initial Trivy attempt timed out while scanning generated native/build artifacts;
the final explicit exclusions omit dependencies/build products/native generated code
and the local `.env`. Python range-only requirements were not resolved into a
Python vulnerability result by that Trivy run; this is not a claim that all packages
or container OS layers have no vulnerabilities.

## GitHub Actions status

`.github/workflows/ci.yml` defines lint, TypeScript/build, pytest, browser tests,
secret-handling guard, npm audit, Semgrep, Gitleaks, Trivy, CodeQL for Python and
JavaScript/TypeScript, and an Android build artifact job.

No Git remote is configured in this workspace. **Hosted Actions and CodeQL analysis
have not run**. Local actionlint validation and the locally executed scanner results
above are distinct evidence. Push to a configured GitHub repository to obtain hosted
run URLs and CodeQL results; no push was performed by this agent.

## Judge steps

- Open http://localhost:3000/d/walletguard (admin / `walletguard-local-demo`, unless
  `GRAFANA_PASSWORD` was changed before the first volume initialization).
- Show the live charts and Loki logs; filter JSON `correlation_id` from an API response.
- In Alerts click **Trigger monitoring alert**, wait approximately 20 seconds and
  open http://localhost:9093. Click **Clear monitoring alert** afterward.
- Simulate a failed event to show retry/DLQ counters and its separate operational alert.
- Show the workflow and local scanner outputs. Present hosted CodeQL only after a
  real GitHub run exists.

The Alertmanager demo receiver intentionally has no external email/pager destination;
active/resolved alerts are demonstrated in its UI/API. All operational ports are bound
to loopback. Alloy reads the Docker socket to collect BFF/worker/indexer logs; production
deployment should restrict collector privileges and route alerts to an owned receiver.
