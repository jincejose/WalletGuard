# Slide-by-slide PPT outline

1. **WalletGuard: one view, private control** — problem: fragmented wallets, hidden
   token allowances and missed gas/price/movement signals. Visual: three networks,
   watch-only addresses and a connected wallet. State hackathon/demo scope.
2. **Live product walkthrough** — portfolio, multiple public addresses, ERC-20
   coverage, explicit live/demo selectors and missing-data transparency.
3. **Approval protection** — Approval events → current allowance → explainable risk
   score → wallet-reviewed Sepolia `approve(spender, 0)`. Show numeric score and reason.
4. **Accounting without invented history** — weighted-average portfolio basis vs
   declared FIFO tax method; reconcile quantities; year-end CSV + ERP payload.
5. **Shared web/mobile codebase** — React/TypeScript/Vite, Capacitor Android APK,
   generated iOS project, injected wallet and WalletConnect QR. Label real-device
   pairing/notification and iOS build verification boundaries.
6. **Federation + BFF** — shell and three independently loaded remote entries;
   shell injects authenticated clients. Swagger, JWT, validation and tenant isolation.
7. **Polyglot storage + caching** — MySQL transactions/outbox; Mongo decoded events,
   metadata/checkpoints; Redis cache-aside TTLs and hit/miss/latency instrumentation.
8. **Real streaming and CDC** — animate a gas-drop ID through MySQL binlog,
   Debezium, Redpanda, worker and SSE. Show durable notification and deduplication.
9. **Failure is demonstrable** — pause/edit a rule, fail an event, show retries/DLQ,
   then trigger a Prometheus/Alertmanager alert. Show correlation-ID log lookup.
10. **Security and code review evidence** — private signing-secret prohibition,
    own-wallet signing, local Semgrep/Gitleaks/Trivy/guard results and Actions jobs.
    Do not present hosted CodeQL as passed until a GitHub run exists.
11. **Deployment and legacy architecture** — CDN + Kubernetes CPU/lag scaling,
    replicas/regional recovery; anti-corruption SOAP adapter with idempotency,
    mTLS/VPN, retries and reconciliation. Label both designs as not deployed.
12. **10-requirement checklist and close** — map each criterion to files and a
    visible demo/evidence link. Close with actual passed checks, Android artifact,
    bounded coverage and the next production-hardening steps.

Suggested deck length: 8–10 minutes plus questions. Keep a backup offline path for
all simulated UI demonstrations and pre-open the verification records/dashboard.
