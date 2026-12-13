# Button/workflow audit

Executed December 12, 2026 against the current Nginx-backed Compose application.

## Results

- Existing baseline: **17 browser tests passed**.
- Added registry preference/receipt and delayed-response/error-recovery scenarios.
  The first targeted run reproduced four failures; the normal registry read/block/
  unblock flow passed with its explicitly injected wallet/API fixture.
- The expanded full run exposed a fifth issue: a slow live balance request hid the
  wallet list. Watchlist membership/CRUD now loads independently from the BFF's
  fast wallet endpoint while the balance snapshot is pending.
- Final full browser run: **23 passed** against Compose, including the new six
  audit scenarios and all previous authentication, navigation, export and alert flows.
- Backend suite: **36 passed**, including rejection of fractional/non-integer tax
  years without creating an export.
- Contract suite: **4 passed on the actual local development EVM**; deployment
  runtime, preference writes/events, caller isolation and invalid calls were checked.
- `scripts/smoke_registry.py` passed against the authenticated BFF and actual local
  deployment. The public Sepolia status remained `not_deployed`; no public transaction
  was signed or sent by this audit.
- Lint, TypeScript, Ruff and production Docker builds passed.

## Defects reproduced and fixed

| Control | Failure | Fix / regression |
|---|---|---|
| Read Sepolia preference | A response for spender A could appear after the field changed to B | Bind the result to the requested owner/spender; discard it from display when the current fields differ; validate echoed identity and show spender explicitly |
| Gas data / Refresh gas fees | A delayed live response could appear under the selected demo mode | Abort old gas requests on mode changes and prevent cancelled results from updating the view |
| Generate year-end report | Fractional years left the button enabled; integer coercion was possible in the API | Require a whole year in the UI and strict integer request validation in the BFF |
| Refresh saved reports | A successful retry kept the previous failure message visible | Clear errors and track busy state for the refresh lifecycle |
| Watch/add/remove wallet | Membership controls were hidden while external balance reads were slow | Separate authenticated watchlist loading/CRUD from balance loading; do not wait for RPCs to finish a wallet edit |

`tests/e2e/button-audit.spec.ts` exercises all six added scenarios, including normal
registry reads, block/unblock payloads and pending/confirmed/reverted receipt states.
The other browser files cover login/logout, sidebar views/history, wallet connection,
network changes, self-test/revoke hand-offs, token coverage, gas, ledger operations,
yearly CSV/ERP downloads, rule CRUD, simulations, notifications, monitoring controls
and remote reload recovery. See `docs/interaction-checklist.md` for the inventory.

## Boundaries

The browser registry/write/signature scenarios use an injected test provider and
intercepted public-network API responses. They verify button wiring, payloads and
state handling; they do not prove a real MetaMask signature or Sepolia broadcast.
Contract execution is separately verified on local chain 31337.

Actual WalletConnect QR pairing/cancellation requires a valid project configuration
and external wallet session; that real path was not exercised. Missing-configuration
feedback was tested. Public deployment/revocation and native-device notifications/
downloads remain user/device verification steps. Disabled signing buttons on the
wrong network or without a matching connected owner are intentional constraints.
