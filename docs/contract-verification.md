# Custom contract and authentication layout verification

Executed December 12, 2026.

## Deployed contract: local chain only

`WalletGuardRegistry` is a custom non-custodial contract under `contracts/src/`.
It stores the sender's spender blocklist preferences and emits indexed update events.
It does not hold funds, call ERC-20 tokens, revoke allowances or calculate portfolio P/L.

Actual local chain **31337** deployment:

- Address: `0x5FbDB2315678afecb367f032d93F642f64180aa3`
- Transaction: `0x2a84bd59b6429b839d36f85d6222523c4c0e1c6b1be6a71775d2c13f5b196687`
- Block: `1`
- Runtime hash: `0xdc623b94013a6fee80a1bf54bc8e587d32e72dccca00a09458e68a743d3323a0`
- Solidity `0.8.39`, optimizer 200, EVM Paris.

Compose starts the isolated node and idempotent deployment job. The BFF's authenticated
registry endpoint checks the node's chain ID, mined creation receipt and exact runtime
bytecode against the compiled artifact. The script only uses an unlocked account owned
by the local development node; no signing material is requested or loaded by the app.

## Executed checks

| Check | Result |
|---|---|
| `npm run contracts:compile` | Passed; ABI, selectors, creation/runtime bytecode generated |
| `npm run contracts:test` | **4 real local EVM tests passed**: runtime match; block/unblock and events; caller isolation; zero spender/ETH rejection |
| `npm --prefix contracts audit --omit=dev` | Zero known vulnerabilities after compatible `tmp`/`ws` patch overrides |
| `docker compose up --build --detach --wait` | Passed, including actual contract deployment/reuse before BFF startup |
| `python scripts/smoke_registry.py --restart` | Passed: authenticated BFF verifies real receipt/runtime; same address survives node restart; Sepolia creation transaction prepared without sending it |
| Backend pytest | **35 passed**, including deployment confirmation, pending/revert/foreign transaction rejection, code mismatch, owner-scoped persistence, ABI encoding and registry-influenced risk scores |
| Nginx-backed browser suite | **17 passed**: all previous flows plus sidebar-free desktop/mobile authentication, local deployment status and injected-wallet Sepolia deployment hand-off/pending state |
| Frontend lint/typecheck/production build and Ruff | Passed |
| `check_wallet_secrets.py --self-test` | Passed; now includes contract/Node source in addition to application source |
| actionlint | Contract test job/workflow syntax passed; hosted Actions were not executed |

Desktop (1440px) and mobile (390px) authentication screenshots were inspected: no
sidebar or reserved sidebar space before login. The workspace sidebar appears after
authentication and is removed on logout. The actual local registry status was also
reviewed in Approval Guard.

## Public Sepolia status: not deployed by the agent

No authorized funded external wallet was available. The actual registry endpoint
reported `sepolia.status = not_deployed`. No public address, transaction or signature
has been fabricated. The browser test injects a test provider and intercepts the pending
receipt response; it is not a real Sepolia broadcast.

To finish public deployment, the user connects a funded Sepolia wallet in Approval
Guard, clicks **Deploy WalletGuard on Sepolia**, approves in the wallet, then clicks
**Confirm registry deployment** after mining. The BFF checks sender, creation bytecode,
receipt and deployed runtime before saving the public address for that app account.
The confirmed registry can then read/update wallet-owned policies; positive allowances
for an owner-blocked spender receive risk score 100. ERC-20 revocation remains separate.

The contract source/build/deployment instructions are in `contracts/README.md`.
These tests are implementation evidence, not an independent smart-contract audit.
