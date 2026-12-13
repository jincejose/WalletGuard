import { useCallback, useEffect, useState } from 'react';
import type { ApiRequest } from '@walletguard/contracts';
import {
  sendSepolia,
  walletError,
  type EvmProvider,
} from '@walletguard/wallet';

interface Deployment {
  status: string;
  chain_id: number;
  address?: string;
  transaction_hash?: string;
  detail?: string;
}
interface RegistryInfo {
  local: Deployment;
  sepolia: Deployment;
  compiler_version: string;
}
interface Policy {
  status: string;
  blocked: boolean | null;
  owner?: string;
  spender?: string;
  address?: string;
}

export default function RegistryPanel({
  request,
  provider,
  account,
  chain,
  active,
}: {
  request: ApiRequest;
  provider: EvmProvider | null;
  account: string;
  chain: string;
  active: boolean;
}) {
  const [info, setInfo] = useState<RegistryInfo | null>(null);
  const [spender, setSpender] = useState('');
  const [policy, setPolicy] = useState<{
    data: Policy;
    owner: string;
    spender: string;
  } | null>(null);
  const [operation, setOperation] = useState<{
    hash: string;
    owner: string;
    kind: 'deployment' | 'preference';
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const load = useCallback(
    async () =>
      setInfo((await request<{ data: RegistryInfo }>('/registry')).data),
    [request],
  );
  useEffect(() => {
    if (active) void load().catch((cause) => setError(walletError(cause)));
  }, [load, active]);
  useEffect(() => {
    setPolicy(null);
  }, [account]);
  const isSepolia = chain.toLowerCase() === '0xaa36a7';
  const validSpender =
    /^0x[a-fA-F0-9]{40}$/.test(spender) &&
    spender.toLowerCase() !== `0x${'0'.repeat(40)}`;
  const currentPolicy =
    policy?.owner.toLowerCase() === account.toLowerCase() &&
    policy?.spender.toLowerCase() === spender.toLowerCase()
      ? policy
      : null;
  async function act(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await action();
    } catch (cause) {
      setError(walletError(cause));
    } finally {
      setBusy(false);
    }
  }
  async function deploy() {
    if (!provider || !account) throw new Error('Connect your wallet first.');
    const transaction = (
      await request<{ data: Record<string, string> }>(
        '/registry/deployment-transaction',
        { method: 'POST', body: JSON.stringify({ owner: account }) },
      )
    ).data;
    const hash = await sendSepolia(provider, account, transaction);
    setOperation({ hash, owner: account, kind: 'deployment' });
    setMessage('Deployment submitted to Sepolia. Confirm after it is mined.');
  }
  async function read(owner = account) {
    const requestedSpender = spender;
    setPolicy(null);
    const result = await request<{ data: Policy }>(
      `/registry/spender?owner=${encodeURIComponent(owner)}&spender=${encodeURIComponent(requestedSpender)}`,
    );
    if (
      result.data.status === 'verified' &&
      (result.data.owner?.toLowerCase() !== owner.toLowerCase() ||
        result.data.spender?.toLowerCase() !== requestedSpender.toLowerCase())
    )
      throw new Error(
        'Registry response did not match the requested wallet and spender. Please retry.',
      );
    setPolicy({ data: result.data, owner, spender: requestedSpender });
  }
  async function update(blocked: boolean) {
    if (!provider || !account) throw new Error('Connect your wallet first.');
    const transaction = (
      await request<{ data: Record<string, string> }>(
        '/registry/preference-transaction',
        {
          method: 'POST',
          body: JSON.stringify({ owner: account, spender, blocked }),
        },
      )
    ).data;
    const hash = await sendSepolia(provider, account, transaction);
    setOperation({ hash, owner: account, kind: 'preference' });
    setPolicy(null);
    setMessage(
      'Registry update submitted to Sepolia. Check its receipt before treating it as confirmed.',
    );
  }
  async function confirm() {
    if (!operation) return;
    const result =
      operation.kind === 'deployment'
        ? (
            await request<{ data: { state: string } }>(
              '/registry/deployments',
              {
                method: 'POST',
                body: JSON.stringify({
                  owner: operation.owner,
                  transaction_hash: operation.hash,
                }),
              },
            )
          ).data
        : (
            await request<{ data: { state: string } }>(
              `/registry/receipts/${operation.hash}`,
            )
          ).data;
    setMessage(
      result.state === 'confirmed'
        ? operation.kind === 'deployment'
          ? 'WalletGuardRegistry deployment confirmed on Sepolia; runtime bytecode verified.'
          : 'Registry update confirmed. Read the preference to verify its current value.'
        : result.state === 'pending'
          ? 'Registry transaction is still pending.'
          : 'Registry transaction reverted. No successful execution.',
    );
    if (result.state === 'confirmed') {
      await load();
      setOperation(null);
    }
  }
  return (
    <div className="registry-panel" data-testid="registry-panel">
      <h3>WalletGuard smart contract</h3>
      <p>
        The custom <strong>WalletGuardRegistry</strong> stores wallet-owned
        spender blocklist preferences on-chain. It holds no funds. Blocking a
        spender here does not revoke its ERC-20 allowance.
      </p>
      <div className="registry-deployments">
        <div className="wallet-entry">
          <strong>Local development chain · 31337</strong>
          <p>
            {info?.local.status === 'verified'
              ? 'Deployed locally · runtime bytecode checked'
              : (info?.local.status ?? 'Checking deployment…')}
          </p>
          {info?.local.address && (
            <code className="wallet-address">{info.local.address}</code>
          )}
          {info?.local.detail && (
            <p className="table-note">{info.local.detail}</p>
          )}
        </div>
        <div className="wallet-entry">
          <strong>Public Sepolia · 11155111</strong>
          <p>
            {info?.sepolia.status === 'verified'
              ? 'Deployed · runtime bytecode checked'
              : info?.sepolia.status === 'not_deployed'
                ? 'Not deployed or configured for this workspace'
                : (info?.sepolia.status ?? 'Checking deployment…')}
          </p>
          {info?.sepolia.address && (
            <a
              className="wallet-address"
              href={`https://sepolia.etherscan.io/address/${info.sepolia.address}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              {info.sepolia.address}
            </a>
          )}
          {info?.sepolia.detail && (
            <p className="table-note">{info.sepolia.detail}</p>
          )}
        </div>
      </div>
      <div className="p2-actions">
        <button disabled={busy} onClick={() => void act(load)}>
          Refresh contract status
        </button>
        <button
          className="primary"
          disabled={busy || !account || !isSepolia}
          onClick={() => void act(deploy)}
        >
          Deploy WalletGuard on Sepolia
        </button>
      </div>
      <p className="table-note">
        Connect a wallet and switch to Sepolia to deploy. Your wallet reviews
        the contract-creation transaction; Sepolia test ETH is needed for gas.
        Local deployment is not a public Sepolia deployment.
      </p>
      <label>
        Registry spender address
        <input
          value={spender}
          onChange={(event) => {
            setSpender(event.target.value.trim());
            setPolicy(null);
          }}
          pattern="0x[a-fA-F0-9]{40}"
          placeholder="0x…"
        />
      </label>
      <div className="p2-actions">
        <button
          disabled={
            busy ||
            !account ||
            !validSpender ||
            info?.sepolia.status !== 'verified'
          }
          onClick={() => void act(() => read())}
        >
          Read Sepolia preference
        </button>
        <button
          disabled={
            busy ||
            !account ||
            !isSepolia ||
            !validSpender ||
            info?.sepolia.status !== 'verified'
          }
          onClick={() => void act(() => update(true))}
        >
          Block spender on Sepolia
        </button>
        <button
          disabled={
            busy ||
            !account ||
            !isSepolia ||
            !validSpender ||
            info?.sepolia.status !== 'verified'
          }
          onClick={() => void act(() => update(false))}
        >
          Unblock spender on Sepolia
        </button>
      </div>
      {currentPolicy && (
        <p role="status">
          {currentPolicy.data.status === 'verified'
            ? `On-chain preference for ${currentPolicy.owner} → spender ${currentPolicy.spender}: ${currentPolicy.data.blocked ? 'Blocked' : 'Not blocked'}.`
            : 'No verified Sepolia registry preference is available.'}
        </p>
      )}
      {operation && (
        <div className="notice">
          <a
            href={`https://sepolia.etherscan.io/tx/${operation.hash}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            View registry transaction ↗
          </a>
          <code className="wallet-address">{operation.hash}</code>
          <button disabled={busy} onClick={() => void act(confirm)}>
            {operation.kind === 'deployment'
              ? 'Confirm registry deployment'
              : 'Check registry transaction'}
          </button>
        </div>
      )}
      {message && <p role="status">{message}</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
