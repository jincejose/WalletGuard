# Judge walkthrough and demo video script

Before recording: `docker compose up --build`; verify application readiness and
Debezium `RUNNING`; open app, Swagger, Grafana and Alertmanager tabs. Run the smoke
scripts sequentially. Use a browser with a wallet only for the optional real signing
segment, with Sepolia test ETH for gas. Never type wallet signing material into the app.

| Time | Screen/action                                    | Narration / behind the screen                                                                                                                                                                                                                           |
| ---- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0:00 | Title + login                                    | “WalletGuard combines a multi-wallet view, approval oversight and alerts while signing remains in your wallet.” Enter the published local demo login. App JWT login is separate from wallet connection.                                                 |
| 0:25 | Sign in; show live default                       | “These are real native/catalog-token reads. Every network has a sampled block and timestamp; missing data stays unavailable.” BFF calls RPCs and cached CoinGecko quotes.                                                                               |
| 0:55 | Add a public address, refresh, remove it         | “Watch-only lists are per user.” Show a second account's empty list if time permits. MySQL holds ownership; browser only sees BFF endpoints.                                                                                                            |
| 1:20 | Switch to Offline demo                           | “This four-wallet $6,852 fixture view is deliberately simulated and survives lack of internet.” Show the all-wallet asset table and per-wallet balance cards; Mongo fixtures + Redis cache-aside keep simulated data labelled. |
| 1:45 | Browser Network: three remote entries            | “Portfolio, security and alerts are separately built federation remotes. The shell supplies the authenticated API/stream clients.”                                                                                                                      |
| 2:05 | Approval discovery, offline fixture, Review      | “Live discovery scans the displayed confirmed block range for watched token contracts and confirms active allowance. Offline mode demonstrates explainable risk without creating a real revoke request.” Show score/reasons/verification status.        |
| 2:40 | Optional real wallet / Sepolia                   | Connect, watch public account, request Sepolia switch. Explain `approve(spender,0)`. Only show “confirmed” after a real wallet-approved transaction receipt succeeds; otherwise demonstrate the injected-wallet test record, not a fictional broadcast. |
| 3:20 | Gas refresh + Alerts rules                       | Create gas below 20, price below 1000, transfer and risky approval >=60 rules on Ethereum. Edit/pause/enable a rule.                                                                                                                                    |
| 3:45 | Click simulation buttons, show notification IDs  | “This is not a UI-only timer: a MySQL outbox row reaches Debezium, Kafka topics, the rule consumer, a durable inbox and authenticated SSE.” Show live relay logs and read/unread controls.                                                              |
| 4:30 | Simulate failed event; refresh failures          | “The worker retries three times, then publishes a dead letter. Event IDs prevent duplicate notifications during replay.”                                                                                                                                |
| 4:55 | Ledger + year-end tax report                     | Record increasing past-date buys/sale; show FIFO basis and gains. “The portfolio uses weighted-average basis only when recorded quantities reconcile; this tax export declares FIFO and includes earlier acquisitions.” Download CSV + ERP JSON.        |
| 5:45 | Swagger + cache/latency dashboard                | Show validation/auth and a correlation ID. Repeat a demo refresh and inspect cache hit/miss metrics/logs.                                                                                                                                               |
| 6:10 | Trigger monitoring alert; Grafana / Alertmanager | Wait ~20 seconds. “Prometheus evaluates the actual BFF gauge; Alertmanager receives the firing alert.” Show API p95, hit ratio, consumer lag, RPC status, sync lag and Loki logs. Clear it.                                                             |
| 6:55 | Android APK + mobile-width UI                    | “The same shell and three remotes are bundled with Capacitor.” Show actual APK/build record. Device QR pairing needs a configured project ID; iOS native builds need macOS.                                                                             |
| 7:25 | CI workflow and scanner evidence                 | Show locally run guard/Semgrep/Gitleaks/Trivy results. Hosted Actions/CodeQL are pending a remote run; do not substitute a workflow file for a green run.                                                                                               |
| 7:55 | Deployment + legacy diagrams                     | “Production design uses CDN assets, CPU/lag autoscaling, replicas and fenced regional recovery. A documented adapter translates immutable Kafka exports to SOAP/XML for an on-premise Java ERP.” Explain idempotency/outage buffering.                  |
| 8:30 | Requirements table + close                       | Point to all ten criteria and phase evidence. State bounded chain/token coverage and actual verification results.                                                                                                                                       |

## Deterministic accounting example

Use three distinct dates in the same past year (e.g. 2025): buy 2 ETH for $200 + $10
fees; buy 1 ETH for $200; sell 2.5 ETH for $500 with $5 fees. FIFO disposal basis is
$310, realized gain $185, remaining FIFO basis $100 for 0.5 ETH. The remaining FIFO
average is $200; moving weighted-average portfolio basis is a different calculation.
Real portfolio P/L is unavailable if the watched live balance does not reconcile.

## Offline contingency

Choose offline portfolio/approval/gas selectors. Keep local Compose databases,
Redpanda, Debezium and monitoring running: simulation alerts still traverse real
local infrastructure. Skip live provider and signing claims if internet/wallet
approval is unavailable. Show saved verification records and label injected-wallet
test footage explicitly. External dApps are separate sites, not embedded swaps.
