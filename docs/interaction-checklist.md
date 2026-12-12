# Button and action verification matrix

This is an inventory of web controls and the evidence that exercises them. A passing
browser test proves its tested scenario, not every wallet brand, network failure or
device. Real signing/pairing/native runtime steps are identified separately.

| Area | Actions | Evidence |
|---|---|---|
| Authentication | Fill demo credentials, sign in/out, switch registration/sign-in, register, validation/error handling | `p1.spec.ts`, backend auth tests |
| Navigation | Portfolio, Approval Guard, Accounting, Alerts and home anchors; session retained | `final-controls.spec.ts` |
| Remote failure | Error boundary, Reload, login and successful module recovery | `final-controls.spec.ts` |
| Portfolio | Live default, offline selection, refresh, add/remove address, source switching during a slow live read | `p1.spec.ts`, `final-controls.spec.ts`, real P2 smoke |
| Wallet | Provider selection/connect, watch address, switch/add unknown network, disconnect, wrong-account/chain and declined request | Injected-provider scenarios in `p2.spec.ts` |
| Sepolia signing | Self-test submit, pending/reverted/success receipt states; check allowance and revoke calldata hand-off | `p2.spec.ts` with injected wallet/intercepted allowance; backend RPC/calldata tests |
| Actual signing | Real extension/device wallet prompt, funded Sepolia transaction and mined receipt | **Manual user step**, not claimed by injected tests |
| WalletConnect | Missing project-ID feedback; QR rendering/cancellation/session adapter implemented | `p4.spec.ts` covers configuration feedback; **actual pairing needs project ID + wallet** |
| Approval Guard | Refresh owners, discovery source/network/range, discover, review, direct live check, contextual revoke/disabled mainnet | `p2.spec.ts`, `final-controls.spec.ts`, backend discovery/allowance tests and real USDC/Aave read |
| Token coverage | Add WETH using actual on-chain metadata, expand catalog, remove custom token, duplicate/invalid metadata validation | `final-controls.spec.ts`, real P2 smoke and API validation |
| Gas | Select offline/live data; refresh fixtures and actual network gas | `p2.spec.ts`, `final-controls.spec.ts` |
| Accounting | Network/asset/side/quantity/fees/date, record, FIFO CSV, delete sale/acquisition, oversell rejection | `p2.spec.ts`, backend accounting/final-quality tests, real P2 smoke |
| Year-end tax | Select year, generate persisted snapshot, refresh saved list, CSV and ERP JSON download | `p2.spec.ts`, `final-controls.spec.ts`, backend tax tests and real P2 smoke |
| Alert rules | Create each type, edit/save, cancel, pause/enable, delete, asset filters | `p3.spec.ts`, `final-controls.spec.ts`, backend alert/final-quality tests |
| Simulations | Gas drop, transfer, risky approval, price target, intentional failed event | `p3.spec.ts`, real P3 smoke, actual outbox/CDC/Kafka/SSE |
| Notifications | Stream connected/reconnect protocol, refresh, read/unread, failed-event refresh | `p3.spec.ts`, backend SSE/dedup tests, real P3 smoke |
| Notifications permission | Browser permission request and enabled state | `p4.spec.ts`; native local-notification display is **device-dependent/manual** |
| Operations | Trigger/clear monitoring alert, show indexer coverage, dashboard/Alertmanager links | `final-controls.spec.ts`; real P5 smoke proves actual alert delivery and Loki log ingestion |
| External apps | Uniswap/Aave and chain explorer URLs | URL assertions and wallet-flow tests; third-party swaps/lending are not executed by WalletGuard |
| Swagger | API documentation/validation/authentication, public offline Swagger assets | Backend tests, P1 smoke, Swagger link assertion |
| Mobile layout/build | 390px overflow check, Android packaging, iOS project/sync | `p1.spec.ts`, P4 Gradle build evidence; no iOS native build or device-runtime claim |

For a judge, use the web UI for export downloads; native WebView file sharing was
not verified. Disabled mainnet-signing and unmatched-owner-revoke controls are
intentional constraints, not nonfunctional placeholders.
