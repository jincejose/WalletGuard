import { useEffect, useRef, useState, type FormEvent } from 'react';
import type {
  ApiRequest,
  ApprovalReport,
  Wallet,
} from '@walletguard/contracts';
import {
  accountsFrom,
  estimateSepoliaFee,
  networks,
  sendSepolia,
  mobileWallet,
  walletError,
  type EvmProvider,
  type SepoliaFeeEstimate,
} from '@walletguard/wallet';
import ApprovalDiscovery from './ApprovalDiscovery';
import RegistryPanel from './RegistryPanel';

interface ProviderChoice {
  id: string;
  name: string;
  provider: EvmProvider;
}

function publishWalletConnection(
  account: string,
  chain_id: string,
  provider: string,
) {
  window.dispatchEvent(
    new CustomEvent('walletguard:wallet-connection', {
      detail: account && chain_id ? { account, chain_id, provider } : null,
    }),
  );
}

export default function WalletTools({
  request,
  onWatchlistChange,
  demoMode,
  walletConnectProjectId,
  active = true,
}: {
  request: ApiRequest;
  onWatchlistChange: () => void;
  demoMode: boolean;
  walletConnectProjectId?: string;
  active?: boolean;
}) {
  const [choices, setChoices] = useState<ProviderChoice[]>([]);
  const [selected, setSelected] = useState('');
  const [provider, setProvider] = useState<EvmProvider | null>(null);
  const [connectedProvider, setConnectedProvider] = useState('');
  const [account, setAccount] = useState('');
  const [chain, setChain] = useState('');
  const [target, setTarget] = useState(11155111);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [hash, setHash] = useState('');
  const [feeEstimate, setFeeEstimate] = useState<SepoliaFeeEstimate | null>(
    null,
  );
  const [pendingTransaction, setPendingTransaction] = useState<Record<
    string,
    string
  > | null>(null);
  const [report, setReport] = useState<ApprovalReport | null>(null);
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [pairing, setPairing] = useState<{ uri: string; image: string } | null>(
    null,
  );
  const pairingController = useRef<AbortController | null>(null);
  const chainRef = useRef('');

  useEffect(() => {
    const announce = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          info: { uuid: string; name: string };
          provider: EvmProvider;
        }>
      ).detail;
      if (!detail?.info?.uuid || !detail.provider?.request) return;
      setChoices((current) =>
        current.some((item) => item.id === detail.info.uuid)
          ? current
          : [
              ...current,
              {
                id: detail.info.uuid,
                name: detail.info.name,
                provider: detail.provider,
              },
            ],
      );
    };
    window.addEventListener('eip6963:announceProvider', announce);
    if (window.ethereum)
      setChoices([
        {
          id: 'injected',
          name: 'Browser wallet (MetaMask / Rabby / Coinbase)',
          provider: window.ethereum,
        },
      ]);
    window.dispatchEvent(new Event('eip6963:requestProvider'));
    return () =>
      window.removeEventListener('eip6963:announceProvider', announce);
  }, []);

  useEffect(() => {
    if (!active) return;
    request<Wallet[]>('/wallets')
      .then(setWallets)
      .catch((cause) => setError(walletError(cause)));
  }, [request, active]);

  useEffect(() => {
    if (!provider) return;
    const reset = () => {
      setReport(null);
      setHash('');
      setMessage('');
      setFeeEstimate(null);
      setPendingTransaction(null);
    };
    const accounts = (...args: unknown[]) => {
      const nextAccount = accountsFrom(args[0])[0] ?? '';
      setAccount(nextAccount);
      publishWalletConnection(nextAccount, chainRef.current, connectedProvider);
      reset();
    };
    const changedChain = (...args: unknown[]) => {
      const next = typeof args[0] === 'string' ? args[0] : '';
      const previous = chainRef.current;
      chainRef.current = next;
      setChain(next);
      publishWalletConnection(account, next, connectedProvider);
      reset();
      if (account && previous && next && previous !== next) {
        try {
          void request('/wallet-events/network-change', {
            method: 'POST',
            body: JSON.stringify({
              address: account,
              from_chain_id: Number(BigInt(previous)),
              to_chain_id: Number(BigInt(next)),
            }),
          })
            .then(() =>
              setMessage('Network change queued for your alert stream.'),
            )
            .catch((cause) => setError(walletError(cause)));
        } catch (cause) {
          setError(walletError(cause));
        }
      }
    };
    const disconnected = () => {
      setAccount('');
      setChain('');
      chainRef.current = '';
      publishWalletConnection('', '', '');
      reset();
    };
    provider.on?.('accountsChanged', accounts);
    provider.on?.('chainChanged', changedChain);
    provider.on?.('disconnect', disconnected);
    return () => {
      provider.removeListener?.('accountsChanged', accounts);
      provider.removeListener?.('chainChanged', changedChain);
      provider.removeListener?.('disconnect', disconnected);
    };
  }, [provider, account, request, connectedProvider]);

  async function action(operation: () => Promise<void>) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await operation();
    } catch (cause) {
      setError(walletError(cause));
    } finally {
      setBusy(false);
    }
  }

  async function connect() {
    const choice =
      choices.find((item) => item.id === selected) ??
      choices.find((item) => item.name.trim().toLowerCase() === 'metamask') ??
      choices.find((item) => item.id === 'injected') ??
      choices[0];
    if (!choice)
      throw new Error(
        'Install or enable an Ethereum browser wallet, then reload this page.',
      );
    setProvider(choice.provider);
    setConnectedProvider(choice.name);
    const accounts = accountsFrom(
      await choice.provider.request({ method: 'eth_requestAccounts' }),
    );
    if (!accounts.length)
      throw new Error('No public account was shared by your wallet.');
    const chainId = await choice.provider.request({ method: 'eth_chainId' });
    setAccount(accounts[0]);
    setChain(String(chainId));
    chainRef.current = String(chainId);
    publishWalletConnection(accounts[0], String(chainId), choice.name);
    setReport(null);
    setHash('');
  }

  async function connectMobile() {
    if (!walletConnectProjectId)
      throw new Error(
        'Configure WALLETCONNECT_PROJECT_ID on the server for QR/mobile connection.',
      );
    const controller = new AbortController();
    pairingController.current = controller;
    const next = await mobileWallet(
      walletConnectProjectId,
      (uri, image) => setPairing({ uri, image }),
      controller.signal,
    ).finally(() => setPairing(null));
    setProvider(next);
    setConnectedProvider('WalletConnect');
    setAccount(
      accountsFrom(await next.request({ method: 'eth_accounts' }))[0] ?? '',
    );
    const nextChain = String(await next.request({ method: 'eth_chainId' }));
    setChain(nextChain);
    chainRef.current = nextChain;
    publishWalletConnection(
      accountsFrom(await next.request({ method: 'eth_accounts' }))[0] ?? '',
      nextChain,
      'WalletConnect',
    );
  }

  async function switchChain() {
    if (!provider) throw new Error('Connect your browser wallet first.');
    const network = networks.find((item) => item.id === target)!;
    try {
      await provider.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: `0x${target.toString(16)}` }],
      });
    } catch (cause) {
      if (!(
        typeof cause === 'object' &&
        cause !== null &&
        'code' in cause &&
        cause.code === 4902
      ))
        throw cause;
      await provider.request({
        method: 'wallet_addEthereumChain',
        params: [
          {
            chainId: `0x${target.toString(16)}`,
            chainName: network.name,
            nativeCurrency: {
              name: network.symbol,
              symbol: network.symbol,
              decimals: 18,
            },
            rpcUrls: [network.rpc],
            blockExplorerUrls: [network.explorer],
          },
        ],
      });
      await provider.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: `0x${target.toString(16)}` }],
      });
    }
    const nextChain = String(await provider.request({ method: 'eth_chainId' }));
    setChain(nextChain);
    chainRef.current = nextChain;
    publishWalletConnection(account, nextChain, connectedProvider);
    setReport(null);
    setHash('');
  }

  async function watchConnected() {
    if (!account) throw new Error('Connect a wallet first.');
    const current = await request<Wallet[]>('/wallets');
    if (
      !current.some(
        (wallet) => wallet.address.toLowerCase() === account.toLowerCase(),
      )
    ) {
      await request('/wallets', {
        method: 'POST',
        body: JSON.stringify({
          address: account,
          label: 'Connected browser wallet',
        }),
      });
    }
    setWallets(await request<Wallet[]>('/wallets'));
    onWatchlistChange();
    setMessage(
      'Public address added to your watchlist. Select live blockchain data below to read balances.',
    );
  }

  async function check(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setReport(null);
    setHash('');
    setFeeEstimate(null);
    setPendingTransaction(null);
    await action(async () =>
      setReport(
        await request<ApprovalReport>('/approvals/check', {
          method: 'POST',
          body: JSON.stringify({
            wallet_id: form.get('wallet_id'),
            chain_id: Number(form.get('chain_id')),
            token: form.get('token'),
            spender: form.get('spender'),
          }),
        }),
      ),
    );
  }

  async function reviewTransaction(revoke: boolean) {
    if (!provider || !account)
      throw new Error('Connect your browser wallet first.');
    setFeeEstimate(null);
    setPendingTransaction(null);
    let transaction: Record<string, string> = {
      from: account,
      to: account,
      value: '0x0',
      data: '0x',
      chainId: '0xaa36a7',
    };
    if (revoke) {
      if (
        !report ||
        report.owner.toLowerCase() !== account.toLowerCase() ||
        !report.revoke_transaction
      )
        throw new Error(
          'Check a Sepolia approval owned by the connected account first.',
        );
      transaction = report.revoke_transaction;
    }
    const estimate = await estimateSepoliaFee(provider, account, transaction);
    setFeeEstimate(estimate);
    setPendingTransaction(transaction);
    setMessage(
      estimate.sufficient_balance
        ? 'Review the estimated fee, then continue to MetaMask for final approval.'
        : `Estimated fee is ${estimate.fee_eth} Sepolia ETH, above the available balance. No transaction was sent.`,
    );
  }

  async function signReviewedTransaction() {
    if (!provider || !account || !pendingTransaction)
      throw new Error('Review a transaction fee before opening your wallet.');
    setHash('');
    const nextHash = await sendSepolia(provider, account, pendingTransaction);
    setHash(nextHash);
    setPendingTransaction(null);
    setFeeEstimate(null);
    setReport(null);
    setMessage(
      'Transaction submitted, not yet confirmed. Check its receipt below.',
    );
  }

  async function receipt() {
    if (!provider || !hash) return;
    const currentChain = await provider.request({ method: 'eth_chainId' });
    if (typeof currentChain !== 'string' || BigInt(currentChain) !== 11155111n)
      throw new Error('Switch to Sepolia to check this receipt.');
    const result = (await provider.request({
      method: 'eth_getTransactionReceipt',
      params: [hash],
    })) as { status?: string } | null;
    setMessage(
      !result
        ? 'Transaction is still pending.'
        : result.status === '0x1'
          ? 'Transaction confirmed successfully on Sepolia. Recheck any revoked allowance to verify its current value.'
          : result.status === '0x0'
            ? 'Transaction reverted. No successful execution.'
            : 'Receipt returned without an execution status.',
    );
  }

  const network = networks.find(
    (item) => `0x${item.id.toString(16)}` === chain.toLowerCase(),
  );

  return (
    <section className="panel p2-panel" id="approval-guard">
      <h2>Connect wallet & Approval Guard</h2>
      <p className="muted">
        Connect a browser wallet to share a public address. Your WalletGuard app
        login stays separate. Signing happens inside your wallet.
      </p>
      <div className="p2-actions">
        <label>
          Browser wallet
          <select
            value={selected}
            onChange={(event) => setSelected(event.target.value)}
            disabled={busy || !!account}
          >
            <option value="">Choose detected wallet</option>
            {choices.map((choice) => (
              <option key={choice.id} value={choice.id}>
                {choice.name}
              </option>
            ))}
          </select>
        </label>
        {!account ? (
          <button
            className="primary"
            disabled={busy}
            onClick={() => void action(connect)}
          >
            Connect wallet
          </button>
        ) : (
          <button
            disabled={busy}
            onClick={() => {
              void provider
                ?.disconnect?.()
                .catch((cause) => setError(walletError(cause)));
              setProvider(null);
              setConnectedProvider('');
              setAccount('');
              setChain('');
              setFeeEstimate(null);
              setPendingTransaction(null);
              chainRef.current = '';
              publishWalletConnection('', '', '');
              setReport(null);
              setHash('');
              setMessage(
                'Disconnected from this app. Wallet permissions can be removed in your wallet.',
              );
            }}
          >
            Disconnect wallet
          </button>
        )}
      </div>
      {!account && (
        <button
          className="secondary"
          disabled={busy}
          onClick={() => void action(connectMobile)}
        >
          Connect with WalletConnect (QR/mobile)
        </button>
      )}
      {pairing && (
        <div role="dialog" aria-label="WalletConnect pairing">
          <img
            src={pairing.image}
            width="240"
            height="240"
            alt="Scan with your WalletConnect-compatible wallet"
          />
          <p>
            <a href={`metamask://wc?uri=${encodeURIComponent(pairing.uri)}`}>
              Open MetaMask on this device
            </a>
          </p>
          <button onClick={() => pairingController.current?.abort()}>
            Cancel WalletConnect
          </button>
        </div>
      )}
      {!choices.length && (
        <p>
          No injected wallet detected. Install{' '}
          <a
            href="https://metamask.io/"
            target="_blank"
            rel="noopener noreferrer"
          >
            MetaMask
          </a>
          ,{' '}
          <a href="https://rabby.io/" target="_blank" rel="noopener noreferrer">
            Rabby
          </a>
          , or enable Coinbase Wallet’s browser extension, then reload.
        </p>
      )}
      {account && (
        <>
          <code className="wallet-address">{account}</code>
          <p>Connected network: {network?.name ?? `Unsupported (${chain})`}</p>
          <div className="p2-actions">
            <button disabled={busy} onClick={() => void action(watchConnected)}>
              Watch connected address
            </button>
            <label>
              Wallet network
              <select
                value={target}
                onChange={(event) => setTarget(Number(event.target.value))}
              >
                {networks.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <button disabled={busy} onClick={() => void action(switchChain)}>
              Switch network
            </button>
            <button
              className="secondary"
              disabled={busy || network?.id !== 11155111}
              onClick={() => void action(() => reviewTransaction(false))}
            >
              Estimate fee for Sepolia self-test
            </button>
          </div>
          <p className="table-note">
            First review the estimated gas limit and fee for a 0 ETH self-send
            on Sepolia. Continue to MetaMask only after reviewing; the wallet
            shows the final details before you approve.
          </p>
        </>
      )}
      <RegistryPanel
        request={request}
        provider={provider}
        account={account}
        chain={chain}
        active={active}
      />
      <div className="dapp-links">
        <strong>Blockchain applications: </strong>
        <a
          href="https://app.uniswap.org/"
          target="_blank"
          rel="noopener noreferrer"
        >
          Uniswap ↗
        </a>{' '}
        ·{' '}
        <a
          href="https://app.aave.com/"
          target="_blank"
          rel="noopener noreferrer"
        >
          Aave ↗
        </a>
        {account && network && (
          <>
            {' '}
            ·{' '}
            <a
              href={`${network.explorer}/address/${account}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              View connected address ↗
            </a>
          </>
        )}
        <p className="table-note">
          External applications open separately and request their own wallet
          connection. WalletGuard does not execute swaps or lending
          transactions.
        </p>
      </div>
      <ApprovalDiscovery
        request={request}
        wallets={wallets}
        demoMode={demoMode}
        onSelect={setReport}
      />
      <h3>Check a token spending approval</h3>
      <p className="muted">
        Specify a token contract and spender from your transaction history.
        Checks always read the live network, including in demo mode.
      </p>
      <p className="table-note">
        Run this review before approving a spender in another app. It checks the
        current allowance, spender verification, and WalletGuard blocklist.
        WalletGuard cannot inspect or stop a pending MetaMask request from a
        separate dApp; review the recipient and allowance in your wallet.
      </p>
      <button
        disabled={busy}
        onClick={() =>
          void action(async () =>
            setWallets(await request<Wallet[]>('/wallets')),
          )
        }
      >
        Refresh watched addresses
      </button>
      <form
        className="p2-form"
        onSubmit={check}
        onChange={() => {
          setReport(null);
          setFeeEstimate(null);
          setPendingTransaction(null);
        }}
      >
        <label>
          Approval owner
          <select name="wallet_id" required defaultValue="">
            <option value="" disabled>
              Choose watched address
            </option>
            {wallets.map((wallet) => (
              <option key={wallet.id} value={wallet.id}>
                {wallet.label} · {wallet.address}
              </option>
            ))}
          </select>
        </label>
        <label>
          Approval network
          <select name="chain_id" defaultValue="11155111">
            {networks.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Token contract
          <input
            name="token"
            required
            pattern="0x[a-fA-F0-9]{40}"
            placeholder="0x…"
          />
        </label>
        <label>
          Spender address
          <input
            name="spender"
            required
            pattern="0x[a-fA-F0-9]{40}"
            placeholder="0x…"
          />
        </label>
        <button className="primary" disabled={busy}>
          Check live approval
        </button>
      </form>
      {report && (
        <div className={`notice risk-report risk-${report.risk}`}>
          <strong>Risk: {report.risk.toUpperCase()}</strong>
          <p>
            {report.simulated ? 'SIMULATED · ' : ''}Score:{' '}
            {report.risk_score ?? '—'}/100 · Source verification:{' '}
            {report.verification_status ?? 'unknown'}
          </p>
          <p>
            Network:{' '}
            {networks.find((item) => item.id === report.chain_id)?.name}
          </p>
          <p>
            Owner <code className="wallet-address">{report.owner}</code>
          </p>
          <p>
            Token contract{' '}
            <code className="wallet-address">{report.token}</code>
          </p>
          <p>
            Spender <code className="wallet-address">{report.spender}</code>
          </p>
          <p>
            Allowance (raw base units):{' '}
            <code className="wallet-address">{report.allowance_raw}</code>
          </p>
          <ul>
            {report.reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
          <p>
            Block {report.block_number} · {report.checked_at}
          </p>
          <p className="table-note">{report.coverage}</p>
          {report.revoke_transaction && (
            <button
              disabled={
                busy ||
                account.toLowerCase() !== report.owner.toLowerCase() ||
                network?.id !== 11155111
              }
              onClick={() => void action(() => reviewTransaction(true))}
            >
              Estimate fee before revoking
            </button>
          )}
        </div>
      )}
      {feeEstimate && pendingTransaction && (
        <div className="notice">
          <strong>Sepolia transaction fee estimate</strong>
          <p>
            Estimated network fee: {feeEstimate.fee_eth} ETH
            {' · '}gas limit {feeEstimate.gas_limit}
            {' · '}gas price {feeEstimate.gas_price_gwei} gwei
          </p>
          <p className="table-note">
            Available balance: {feeEstimate.balance_eth} Sepolia ETH. The final
            fee can change; MetaMask shows the final transaction details before
            you approve. WalletGuard will recheck the account, network, and
            balance before opening MetaMask.
          </p>
          {!feeEstimate.sufficient_balance && (
            <p className="error" role="alert">
              Balance is below the estimated fee. No transaction was sent.
            </p>
          )}
          <button
            className="primary"
            disabled={busy || !feeEstimate.sufficient_balance}
            onClick={() => void action(signReviewedTransaction)}
          >
            Continue to MetaMask
          </button>
          <button
            disabled={busy}
            onClick={() => {
              setFeeEstimate(null);
              setPendingTransaction(null);
              setMessage(
                'Transaction review cancelled. No transaction was sent.',
              );
            }}
          >
            Cancel review
          </button>
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
      {hash && (
        <div>
          <a
            className="wallet-address"
            href={`https://sepolia.etherscan.io/tx/${hash}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            {hash}
          </a>
          <button disabled={busy} onClick={() => void action(receipt)}>
            Check transaction receipt
          </button>
        </div>
      )}
    </section>
  );
}
