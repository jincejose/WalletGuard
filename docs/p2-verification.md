# P2 verification record

## Full-brief P2 completion — December 12, 2026

The later full product brief supersedes the original native-only/specified-pair scope below.
The UI and API now default to **live**, with explicit offline demo selection. Added catalog
USDC and custom ERC-20 watchlists (on-chain decimals/symbol/balanceOf), bounded Approval-event
discovery with live allowance confirmation, numeric risk scores, operator blocklist and
Etherscan verification status (unknown when a key/provider is unavailable). The UI shows
weighted-average acquisition price and net P/L when the recorded quantity reconciles with
the live balance; missing history stays unavailable. FIFO remains the declared tax method.
Year-filtered immutable tax exports and ERP JSON snapshots are stored in MySQL (migration 0003).
Offline approval/gas fixtures remain labelled and cannot produce live revoke requests.

Executed: 25 pytest tests passed; lint/typecheck/local and Docker builds passed; all five
Compose services healthy; 7 Nginx-backed browser tests passed, including demo discovery,
review, gas refresh and year-end CSV/ERP buttons. Extended real smoke passed WETH metadata
add/remove, persisted tax exports, concurrent-sale protection and live Ethereum/Polygon/
Sepolia reads with prices at 2026-12-12T10:29:05.608080+00:00 (Ethereum block 26613550).
A restart smoke also verified ledger persistence. One browser attempt overlapped the
deliberate database restart and was invalidated; rerunning separately passed. A wrapped
select locator was corrected to use its accessible combobox role.

Discovery covers at most 2,000 selected confirmed blocks per request (500 by default),
with up to 20 candidate pairs and explicit coverage/truncation/errors. It does not claim
an unrestricted whole-chain history scan. Portfolio P/L uses recorded trades, including
fees, with moving weighted-average basis; tax reports calculate FIFO across all earlier
acquisitions before selecting a disposal year. Unknown custom-token quotes stay unavailable.

Judge additions: select live/demo Portfolio data source; add/remove a custom token; refresh
gas; discover offline seeded approvals and review risk; generate a past-year tax report
and download both CSV and ERP JSON. Real discovery needs a watched owner with Approval
events in the selected range. Actual signing remains an interactive Sepolia wallet step.

Verified on December 12, 2026, against the existing P1 project and named database volumes.

## Implemented scope

- Live native ETH/POL aggregation on Ethereum (1), Polygon (137) and Sepolia (11155111), using server-owned HTTPS EVM JSON-RPC endpoints and CoinGecko simple-price quotes. Each provider's chain ID is checked. Reads within a network use one sampled block. Network/block/timestamp coverage is returned.
- Explicit simulated/live portfolio selector, available independently of `DEMO_MODE` for live reads. Missing RPCs and prices stay unavailable; incomplete native-asset totals are labelled priced subtotals. Sepolia has a $0 valuation. Balances cache for 20 seconds; quotes cache for 60 seconds.
- Browser-wallet connection using EIP-6963 provider announcements or the injected `window.ethereum` fallback, public-account watchlisting, supported-network switching and account/chain/disconnect event handling. MetaMask/Rabby/Coinbase-compatible injected wallets are supported by protocol; individual extension brands have not each been manually verified.
- Sepolia-only zero-value self-test and ERC-20 `approve(spender, 0)` transaction requests. The current connected account and chain are rechecked before sending. Users approve signatures in their wallet. Transaction submission, pending/confirmed/reverted receipt states and explorer links are distinct.
- Authenticated, watchlist-owner-scoped, uncached ERC-20 allowance checks for an explicit owner/token/spender/network. Very large allowances and approved spenders without contract bytecode receive high-risk heuristic flags. Only Sepolia responses can include revoke calldata. Results disclose their scope and sampled block.
- Manual, account-level native ETH/POL acquisition ledger: exact decimal strings, fee-aware FIFO realized gain/loss, remaining basis, average remaining acquisition price and authenticated CSV download. User-row locks serialize MySQL writes; oversells, invalid backdated ledgers, future timestamps and deletion of needed acquisitions are rejected. Sepolia is excluded. Migration `0002` adds `trades`.
- Official Uniswap and Aave external links, plus connected-address/blockchain-transaction explorer links. External dApps open separately and request their own wallet permissions; WalletGuard does not implement swaps or lending.

## Checks actually executed

| Check | Result |
|---|---|
| `npm run lint` | Passed |
| `npm run typecheck` | Passed |
| `npm run build` | Passed locally; subsequent Compose frontend build also passed |
| Ruff check and formatting | Passed for BFF, tests, migrations and scripts |
| `.venv\Scripts\python.exe -m pytest services/bff/tests -q` | 22 passed: P1 regressions, FIFO fees/partial lots/precision/temporal validation/deletion/isolation/CSV, mocked live aggregation/cache/pricing failures/wrong networks, allowance risk/calldata/ownership and mainnet signing exclusion |
| `docker compose up --build --detach --wait --wait-timeout 180` | Passed against real MySQL/MongoDB/Redis, BFF and Nginx; all five services healthy |
| `docker compose exec -T bff flask db current` | `0002 (head)` |
| `.venv\Scripts\python.exe scripts/smoke_p2.py --restart --live` | Passed: actual MySQL ledger values, CSV export, persistence across DB/BFF restarts, concurrent sales (one accepted, one rejected for overselling), live reads and cleanup |
| `E2E_BASE_URL=http://127.0.0.1:8080 npm run test:e2e` (set via PowerShell) | 6 passed against Nginx: original desktop/mobile workflows, injected-wallet connect/watch/switch/self-test/receipt/disconnect, manual ledger/CSV, missing wallet and current-account/current-chain/rejected-signature guards |
| `docker compose ps` | All five services healthy after verification |

### Actual external-provider evidence

A complete real-provider restart smoke run returned:

| Provider operation | Observed result |
|---|---|
| Ethereum native balances | Available, sampled block **26613463** |
| Polygon native balances | Available, sampled block **98909788** |
| Sepolia native balances | Available, sampled block **12321661** |
| CoinGecko quotes | Available, fetched at **2026-12-12T10:12:34.826678+00:00** |
| Ethereum USDC allowance for spender Aave V3 pool | Available at block **26613463**, heuristic risk `none` for the smoke owner's exact pair; no mainnet revoke calldata returned |

The live smoke owner's address was `0x1111111111111111111111111111111111111111`; these reads used `source=live`, not the MongoDB fixture for that same address. The Ethereum USDC contract was `0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48`; the specified spender was `0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2`. This result describes only that pair at the sampled block.

Default Compose RPCs were PublicNode's Ethereum, Polygon and Sepolia HTTPS endpoints. No wallet signing material was used. Public providers can subsequently become unavailable/rate limited; the UI reports those failures explicitly.

### Test boundaries and corrections

- Pytest uses SQLite/mongomock/fakeredis and mocked RPCs. Those tests are distinct from the actual MySQL restart/concurrency and external-provider evidence above.
- Browser tests use the real Nginx/BFF/database application, with an injected test wallet for wallet RPC responses. They verify request handling and transaction guards, not a real signature or broadcast.
- A real extension connection and mined user-signed Sepolia transaction remain a **user-operated demo step**. No wallet belonging to the user has been connected or signed by this agent.
- One initial browser run failed because the original P1 test's partial `Refresh` locator matched two buttons after adding the watched-address controls. The locator now names the portfolio refresh exactly. Its known failed-test wallet was removed, and all six tests subsequently passed.
- Smoke runs leave uniquely named test accounts but remove their successful-run ledger entries and wallets. Browser registration tests similarly create local test accounts. Named volumes were preserved.

## Deliberate P2 limits

- No ERC-20/NFT/DeFi portfolio discovery, historical transaction ingestion, cross-chain bridge accounting or non-EVM wallets.
- Approval analysis checks a user-specified ERC-20 pair. It is not spender discovery, a security audit, NFT/Permit2/signed-permit analysis or proof that a wallet is safe.
- Connection is public-address sharing, not SIWE authentication or proof of ownership. WalletGuard app authentication remains separate.
- No mainnet signing, server-side signing, wallet-secret input, embedded swap execution or shared login to third-party dApps.
- Accounting covers manual native ETH/POL trades in USD at account level, with FIFO only. Transfers are not automatically classified, historical prices are not inferred, unrealized P/L is not calculated, and CSV is not a jurisdiction-specific tax filing.

## Judge / user walkthrough

1. Open **http://localhost:8080**, sign in with the demo credentials or register, and show the unchanged labelled fixture portfolio.
2. In a browser with MetaMask/Rabby/Coinbase-compatible wallet, choose the detected provider, click **Connect wallet**, and approve sharing a public account. Click **Watch connected address**.
3. Select **Live blockchain — native coins** in Portfolio. Show Ethereum/Polygon/Sepolia availability, sampled blocks, ETH/POL balances and timestamps. Show that fixtures and live reads are distinct.
4. Request **Switch network → Sepolia**. With test ETH for gas, click **Send Sepolia self-test (0 ETH)**. Review/approve inside the wallet, then use **Check transaction receipt** and the Sepolia explorer link. Mainnet signing controls stay unavailable.
5. In Approval Guard, specify a watched owner and a real token/spender pair from that network's transaction history. Show the raw allowance and risk reasons. For a Sepolia pair owned by the connected account with a positive allowance, request **Revoke on Sepolia**, confirm in the wallet, wait for successful execution and check the allowance again. A real allowance is required to demonstrate revocation; the app does not fabricate a risky fixture.
6. Open **Uniswap** or **Aave** to show the separate existing blockchain application. Its own **Connect wallet** flow is independent of WalletGuard's app session.
7. Record a buy of 2 ETH for $200 with $10 fees, then a buy of 1 ETH for $200, then a sale of 2.5 ETH for $500 with $5 fees, using increasing past timestamps. Show FIFO basis $310, realized gain $185, remaining 0.5 ETH with $100 basis / $200 average buy price. Export CSV.
8. Run `.venv\Scripts\python.exe scripts/smoke_p2.py --restart --live` to demonstrate real persistence, write serialization and external RPC/pricing reads. Add Docker's installation directory to the process PATH first, as documented in README.

P2's implemented scope is verified as described above; real-wallet signing requires the user's interactive wallet approval. P3 has not started.
