# WalletGuardRegistry

Custom non-custodial Solidity contract for **wallet-owned on-chain spender preferences**.
It holds no funds, makes no token calls and has no administrator/upgrader. Only the
transaction sender can update that sender's preference map. Preferences and emitted
events are public. This is a risk signal, not an ERC-20 allowance revocation.

## Actual local deployment

`docker compose up --build` starts the isolated Anvil chain (ID **31337**) and runs
an idempotent deployment job before the BFF starts. The node is exposed only on
`127.0.0.1:8545`; state and the public deployment manifest use named volumes.

Deployment verified December 12, 2026:

- Contract: `0x5FbDB2315678afecb367f032d93F642f64180aa3`
- Creation transaction: `0x2a84bd59b6429b839d36f85d6222523c4c0e1c6b1be6a71775d2c13f5b196687`
- Creation block: `1`
- Runtime code hash: `0xdc623b94013a6fee80a1bf54bc8e587d32e72dccca00a09458e68a743d3323a0`
- Compiler: Solidity `0.8.39`, optimizer 200 runs, EVM target `paris`.

These are **local-chain records, not public Sepolia records**. Current authenticated
deployment status is returned by `GET /api/v1/registry` and shown in Approval Guard.
The BFF checks the chain ID, creation receipt and exact compiled runtime bytecode.
Changing the source or deleting volumes can change the deployment; the live status
is authoritative. The same deployed address was verified after a node restart.

## Compile and test

```powershell
npm ci --prefix contracts
npm run contracts:compile
docker compose up --build --detach walletguard-chain registry-deploy
npm run contracts:test
```

The four contract tests execute real local EVM transactions and cover runtime
matching, block/unblock events, caller isolation, zero-address rejection and refusing
ETH. `contracts:deploy:local` uses the node's unlocked development account through
JSON-RPC and refuses any chain except 31337. It never loads signing material.
Anvil starts quietly so development signing material is not printed to application logs.

Compiled ABI/creation/runtime bytecode is generated at
`services/bff/contract_artifacts/WalletGuardRegistry.json`. The CI contract job
recompiles it, tests against Anvil and checks for artifact/source drift. No hosted
CI execution or independent security audit is claimed by this document.

## Public Sepolia deployment — needs your wallet approval

No authorized funded user wallet is available to the coding agent. **Public Sepolia
deployment has not been executed.** The browser deployment flow is implemented:

1. Sign in to WalletGuard, open **Approval Guard**, and **Connect wallet**.
2. Select **Sepolia** and click **Switch network**. The wallet needs Sepolia test ETH.
3. Under **WalletGuard smart contract**, click **Deploy WalletGuard on Sepolia**.
4. Review/approve the contract-creation request in your wallet.
5. After it is mined, click **Confirm registry deployment**. The BFF verifies the
   transaction's sender, creation bytecode, receipt and deployed runtime, then saves
   the public address for your app account in MongoDB.

Your workspace automatically uses the confirmed deployment. Alternatively an operator
can set the public `WALLETGUARD_REGISTRY_ADDRESS` in `.env` as a shared fallback;
the BFF still requires matching runtime code on Sepolia. A personal registered
deployment takes precedence. Runtime matching is not Etherscan source verification.

## Read and update a preference

With a confirmed Sepolia deployment, enter **Registry spender address**, use
**Read Sepolia preference**, or request **Block spender on Sepolia** /
**Unblock spender on Sepolia**. Writes are signed in the connected wallet; account
and chain are rechecked. Check the transaction, then read the preference again.

For positive Sepolia ERC-20 allowances, an owner-blocked spender raises the Approval
Guard risk score to 100 with an explicit reason. An unavailable registry check is
reported as unavailable, not a confirmed safe preference. To actually revoke an
allowance, use the separate token `approve(spender, 0)` action.

Profit/loss and tax calculations remain in the BFF using recorded trades; financial
history is not written into this registry.
