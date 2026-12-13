# WalletGuard judging scorecard

This is a self-assessment against the supplied ten-point rubric, not an official
judge score. Each requirement is scored out of 10 based on the implementation
and evidence available in this repository.

| # | Requirement | Self-score | Evidence and demo | Limits / score caveat |
|---|---|---:|---|---|
| 1 | Cross-platform web and mobile | 8/10 | React shell/remotes, Capacitor Android project and APK, responsive browser flows; see `docs/mobile.md`. | Android APK is built, but no physical-device wallet pairing or iOS binary has been verified. |
| 2 | Micro Frontends and BFF | 10/10 | Three separately served remotes are loaded by the shell and receive the authenticated client through `packages/contracts`; see `docs/p1-verification.md`. | Demo requires the remotes and gateway paths to be served together. |
| 3 | Structured BFF API | 10/10 | Flask REST API, JWT auth, schema validation, OpenAPI/Swagger and tenant-isolation tests; see `docs/api-and-data.md`. | Public RPC and explorer data depends on configured providers. |
| 4 | Caching | 10/10 | Redis cache-aside paths and cache metrics; demonstrate repeat portfolio refresh and inspect Grafana. | Live provider responses can still be unavailable or rate-limited. |
| 5 | SQL and NoSQL persistence | 10/10 | MySQL stores user records, rules, trades, alerts and outbox; MongoDB stores indexed chain events and metadata; Redis provides cache. Compose and restart smoke evidence is documented in P1/P5 verification. | Default automated tests use isolated substitutes; use the documented Compose smoke for real containers. |
| 6 | Event streaming and CDC | 10/10 | MySQL outbox → Debezium → Redpanda → consumer → notification/SSE; `docs/p3-verification.md` and Alerts simulations demonstrate delivery, retries and dead letters. | Real-time alerts require a signed-in open app with its SSE stream connected. Chain indexing is bounded. |
| 7 | Code review and security scans | 8/10 | CI workflow, dependency/code scanners, secret guard and documented local scan results; see `.github/workflows/ci.yml` and P5 evidence. | Hosted GitHub Actions/CodeQL evidence requires a configured remote and an actual hosted run. |
| 8 | Observability and alerting | 10/10 | Prometheus, Grafana, Loki and Alertmanager; monitoring smoke and dashboard/alert controls are documented in `docs/p5-verification.md`. | A local demo monitoring trigger is separate from blockchain alert rules. |
| 9 | Deployment and scaling strategy | 10/10 | Theoretical architecture, peak-hour scaling, load handling and regional failover are in `docs/deployment.md`. | This requirement is design-only per the brief; it is not a deployed multi-region system. |
| 10 | Legacy Java/API integration | 10/10 | ERP export payload and SOAP/API, idempotency, authentication, retry and downtime design are in `docs/legacy-integration.md`. | This requirement is design-only per the brief; no live legacy ERP is connected. |
| | **Estimated total** | **96/100** | | Self-assessment only; judges determine the final score. |

## Alert coverage and semantics

The Alerts page supports gas below/above, price above/below, transfer, risky
approval, unlimited allowance, explicitly unverified approval contract,
suspicious activity indicator, network change, and dangerous active permission.
Demo controls enqueue labelled synthetic events through the same durable event
pipeline. Live browser-wallet network changes are submitted by the connected
wallet UI for the authenticated user.

Live ERC-20 transfer/approval discovery is restricted to configured networks,
watched wallet addresses, catalog/custom token contracts, and the indexer's
bounded confirmed-block range. Approval verification only reports unverified
when the explorer explicitly says the source is unverified; no API key or an
unavailable provider yields `unknown`. Suspicious activity means an operator
blocklist match or configured approval-risk threshold; it is not a general
transaction-fraud model. High gas compares the live network gas price in gwei,
not the final cost of a particular transaction. Wallet-dependent alerts require
the wallet to be connected; notifications arrive while the app is signed in and
its SSE connection remains open (or can be refreshed from the notification API).
