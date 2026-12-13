import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import type { ApiRequest } from '@walletguard/contracts';

interface WalletRow {
  id: string;
  label: string;
  address: string;
}

interface AssistantSummary {
  assistant_mode: 'guided' | 'openai';
  wallets: WalletRow[];
  portfolio: {
    holdings: {
      chain_id: number;
      chain: string;
      symbol: string;
      quantity: string;
      value_usd: string | null;
    }[];
    networks: { chain_id: number; chain: string; status: string }[];
    as_of: string | null;
    coverage: string;
  };
  alerts: {
    rules: { kind: string; chain_id: number; enabled: boolean }[];
    notifications: {
      id: number;
      read: boolean;
      message?: string;
      created_at: string;
    }[];
  };
  accounting: {
    trades: { side: string; quantity: string; occurred_at: string }[];
    coverage: string;
  };
  recent_activity: { coverage: string; status: string };
  registry: { status: string; address: string | null; purpose: string };
  watched_tokens: { address: string; chain_id: number; symbol: string }[];
  tax_exports: { year: number; created_at: string }[];
}

interface ActivityRow {
  kind: string;
  hash: string;
  timestamp: string | null;
  from: string;
  to: string | null;
  value_raw: string;
  gas_used?: string;
  status: string;
  token?: string;
  symbol?: string;
  decimals?: string;
}

interface ActivityResponse {
  status: string;
  transactions: ActivityRow[];
  coverage: string;
  explorer?: string;
}

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface WalletConnection {
  account: string;
  chain_id: string;
  provider: string;
}

const chains = [
  { id: 1, label: 'Ethereum' },
  { id: 137, label: 'Polygon' },
  { id: 11155111, label: 'Sepolia' },
];

function formatTokenValue(raw: string, decimals: number) {
  try {
    const amount = BigInt(raw);
    const scale = 10n ** BigInt(decimals);
    const integer = amount / scale;
    const fraction = (amount % scale)
      .toString()
      .padStart(decimals, '0')
      .replace(/0+$/, '');
    return `${integer}${fraction ? `.${fraction}` : ''}`;
  } catch {
    return raw;
  }
}

function shortAddress(address: string) {
  return `${address.slice(0, 8)}...${address.slice(-6)}`;
}

export default function Assistant({
  request,
  active,
  connection,
}: {
  request: ApiRequest;
  active: boolean;
  connection: WalletConnection | null;
}) {
  const [summary, setSummary] = useState<AssistantSummary | null>(null);
  const [summaryError, setSummaryError] = useState('');
  const [walletId, setWalletId] = useState('');
  const [chainId, setChainId] = useState(11155111);
  const [activity, setActivity] = useState<ActivityResponse | null>(null);
  const [activityError, setActivityError] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: 'assistant',
      content:
        "Hi, I'm your WalletGuard assistant. What would you like to look at first: your wallets and balances, recent activity, an approval risk, alerts, or recorded trades? I'll ask a follow-up if I need a wallet, network, or token to answer accurately.",
    },
  ]);
  const [assistantMode, setAssistantMode] = useState<'guided' | 'openai'>(
    'guided',
  );
  const [message, setMessage] = useState('');
  const [chatError, setChatError] = useState('');
  const [busy, setBusy] = useState(false);
  const chatEnd = useRef<HTMLDivElement | null>(null);

  const loadSummary = useCallback(async () => {
    setSummaryError('');
    try {
      const result = await request<{ data: AssistantSummary }>(
        '/assistant/summary',
      );
      setSummary(result.data);
      setAssistantMode(result.data.assistant_mode);
      setWalletId((current) => current || result.data.wallets[0]?.id || '');
    } catch (cause) {
      setSummaryError(
        cause instanceof Error
          ? cause.message
          : 'Could not load workspace data.',
      );
    }
  }, [request]);

  useEffect(() => {
    if (active) void loadSummary();
  }, [active, loadSummary]);

  useEffect(() => {
    if (!active || !walletId) return;
    let cancelled = false;
    setActivity(null);
    setActivityError('');
    request<{ data: ActivityResponse }>(
      `/assistant/activity?wallet_id=${encodeURIComponent(walletId)}&chain_id=${chainId}`,
    )
      .then((result) => {
        if (!cancelled) setActivity(result.data);
      })
      .catch((cause) => {
        if (!cancelled)
          setActivityError(
            cause instanceof Error
              ? cause.message
              : 'Could not load wallet activity.',
          );
      });
    return () => {
      cancelled = true;
    };
  }, [active, chainId, request, walletId]);

  useEffect(() => {
    chatEnd.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, busy]);

  async function send(question: string) {
    const trimmed = question.trim();
    if (!trimmed || busy) return;
    const userMessage: ChatMessage = { role: 'user', content: trimmed };
    const prior = messages.slice(-6);
    setMessages((current) => [...current, userMessage]);
    setMessage('');
    setBusy(true);
    setChatError('');
    try {
      const result = await request<{
        data: { message: string; mode: 'guided' | 'openai' };
      }>('/assistant/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: trimmed,
          history: prior,
          wallet_id: walletId || null,
          chain_id: chainId,
          connection,
        }),
      });
      setAssistantMode(result.data.mode);
      setMessages((current) => [
        ...current,
        { role: 'assistant', content: result.data.message },
      ]);
    } catch (cause) {
      setChatError(
        cause instanceof Error
          ? cause.message
          : 'The assistant could not answer.',
      );
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void send(message);
  }

  const unread =
    summary?.alerts.notifications.filter((item) => !item.read).length ?? 0;
  const holdings = summary?.portfolio.holdings ?? [];

  return (
    <div className="assistant-page">
      <section className="assistant-summary-grid">
        <article className="panel assistant-stat">
          <span>Watched wallets</span>
          <strong>{summary?.wallets.length ?? '—'}</strong>
          <small>
            {connection
              ? `${connection.provider} connected`
              : 'No browser wallet connected'}
          </small>
        </article>
        <article className="panel assistant-stat">
          <span>Live asset rows</span>
          <strong>{holdings.length || '—'}</strong>
          <small>Native and configured ERC-20 coverage</small>
        </article>
        <article className="panel assistant-stat">
          <span>Unread alerts</span>
          <strong>{summary ? unread : '—'}</strong>
          <small>
            {summary?.alerts.rules.filter((rule) => rule.enabled).length ?? 0}{' '}
            active rules
          </small>
        </article>
        <article className="panel assistant-stat">
          <span>Recorded trades</span>
          <strong>{summary?.accounting.trades.length ?? '—'}</strong>
          <small>Manual accounting entries</small>
        </article>
      </section>

      <section className="panel assistant-context-panel">
        <div className="assistant-section-title">
          <div>
            <h2>Wallet connections & live overview</h2>
            <p className="muted">
              Connection details stay in this browser session; watched addresses
              and account summaries come from your WalletGuard workspace.
            </p>
          </div>
          <button
            className="secondary"
            disabled={busy}
            onClick={() => void loadSummary()}
          >
            Refresh overview
          </button>
        </div>
        <div className="assistant-connection">
          <strong>
            {connection
              ? `${connection.provider} · ${chains.find((chain) => `0x${chain.id.toString(16)}` === connection.chain_id.toLowerCase())?.label ?? `Chain ${connection.chain_id}`}`
              : 'Browser wallet not connected'}
          </strong>
          {connection ? (
            <code>{connection.account}</code>
          ) : (
            <span>
              Connect from Approval Guard to include the active browser wallet.
            </span>
          )}
        </div>
        {summaryError && (
          <p className="error" role="alert">
            {summaryError}
          </p>
        )}
        {summary && (
          <>
            <div className="assistant-holdings">
              {holdings.length ? (
                holdings.map((holding) => (
                  <div
                    className="assistant-holding"
                    key={`${holding.chain_id}:${holding.symbol}:${holding.value_usd}`}
                  >
                    <strong>
                      {holding.quantity} {holding.symbol}
                    </strong>
                    <span>
                      {holding.chain} ·{' '}
                      {holding.value_usd === null
                        ? 'USD value unavailable'
                        : holding.chain_id === 11155111
                          ? 'Testnet · $0'
                          : `$${holding.value_usd}`}
                    </span>
                  </div>
                ))
              ) : (
                <p className="muted">
                  No live holdings are currently available for the watched
                  wallets.
                </p>
              )}
            </div>
            <p className="table-note">
              {summary.portfolio.coverage}{' '}
              {summary.portfolio.as_of
                ? `Sampled ${summary.portfolio.as_of}.`
                : ''}
            </p>
            <p className="table-note">
              Registry:{' '}
              {summary.registry.status === 'verified'
                ? `Verified Sepolia contract ${summary.registry.address ?? ''}`
                : summary.registry.status === 'unavailable'
                  ? 'Sepolia registry is configured but could not be verified now.'
                  : 'No Sepolia registry configured'}
              . {summary.registry.purpose}
            </p>
          </>
        )}
      </section>

      <section className="panel assistant-activity-panel">
        <div className="assistant-section-title">
          <div>
            <h2>Recent wallet activity</h2>
            <p className="muted">
              Indexed explorer data is bounded; it is not a complete transaction
              archive.
            </p>
          </div>
          <div className="assistant-filters">
            <label>
              Wallet
              <select
                value={walletId}
                onChange={(event) => setWalletId(event.target.value)}
              >
                <option value="">Choose a watched wallet</option>
                {summary?.wallets.map((wallet) => (
                  <option key={wallet.id} value={wallet.id}>
                    {wallet.label} · {shortAddress(wallet.address)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Network
              <select
                value={chainId}
                onChange={(event) => setChainId(Number(event.target.value))}
              >
                {chains.map((chain) => (
                  <option key={chain.id} value={chain.id}>
                    {chain.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
        {activityError && (
          <p className="error" role="alert">
            {activityError}
          </p>
        )}
        {activity?.status === 'not_configured' && (
          <p className="table-note">
            {activity.coverage} Transaction history needs a server-side
            Etherscan V2 key.
          </p>
        )}
        {activity && activity.status === 'ok' && (
          <>
            {activity.transactions.length ? (
              <div className="assistant-table-wrap">
                <table className="assistant-table">
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Type</th>
                      <th>From → To</th>
                      <th>Amount</th>
                      <th>Status</th>
                      <th>Transaction</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activity.transactions.map((row, index) => {
                      const decimals =
                        row.kind === 'erc20_transfer'
                          ? Number(row.decimals ?? 18)
                          : 18;
                      const amount = formatTokenValue(row.value_raw, decimals);
                      const symbol =
                        row.kind === 'erc20_transfer'
                          ? row.symbol
                          : chains.find((chain) => chain.id === chainId)?.id ===
                              137
                            ? 'POL'
                            : 'ETH';
                      return (
                        <tr key={`${row.hash}:${row.kind}:${index}`}>
                          <td>
                            {row.timestamp
                              ? new Date(row.timestamp).toLocaleString()
                              : '—'}
                          </td>
                          <td>
                            {row.kind === 'erc20_transfer'
                              ? `${row.symbol ?? 'ERC-20'} transfer`
                              : 'Transaction'}
                          </td>
                          <td
                            title={`${row.from} → ${row.to ?? 'contract creation'}`}
                          >
                            {shortAddress(row.from)} →{' '}
                            {row.to ? shortAddress(row.to) : 'contract'}
                          </td>
                          <td>
                            {amount} {symbol}
                          </td>
                          <td>{row.status}</td>
                          <td>
                            <a
                              href={`${activity.explorer}/tx/${row.hash}`}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              View ↗
                            </a>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted">
                No indexed transactions or token transfers were found for this
                wallet and network.
              </p>
            )}
            <p className="table-note">{activity.coverage}</p>
          </>
        )}
      </section>

      <section className="panel assistant-chat-panel">
        <div className="assistant-section-title">
          <div>
            <h2>Ask WalletGuard</h2>
            <p className="muted">
              Ask follow-up questions about your workspace, activity,
              connections, risk, alerts, or accounting.
            </p>
          </div>
          <span className="assistant-readonly">
            {assistantMode === 'guided' ? 'Guided mode' : 'OpenAI assistant'}
          </span>
        </div>
        <p className="table-note">
          {assistantMode === 'guided'
            ? 'Guided replies use the current WalletGuard workspace data on this server. Add OPENAI_API_KEY to enable generated OpenAI replies.'
            : 'Your question and current workspace summary are sent to OpenAI through the server. The OpenAI key stays on the server.'}{' '}
          Chat messages are kept in this page only. The assistant cannot
          connect, sign, or submit transactions.
        </p>
        <div
          className="assistant-chat-log"
          role="log"
          aria-label="Assistant conversation"
          aria-live="polite"
        >
          {messages.map((item, index) => (
            <article
              className={`assistant-message ${item.role}`}
              key={`${item.role}:${index}`}
            >
              <strong>
                {item.role === 'assistant' ? 'WalletGuard' : 'You'}
              </strong>
              <p>{item.content}</p>
            </article>
          ))}
          {busy && (
            <p className="muted" role="status">
              WalletGuard is reviewing your workspace…
            </p>
          )}
          <div ref={chatEnd} />
        </div>
        <div className="assistant-prompts">
          {[
            'Summarize my wallets and balances',
            'What needs my attention?',
            'Explain recent activity',
            'Review approval and registry status',
          ].map((prompt) => (
            <button
              className="secondary"
              key={prompt}
              disabled={busy}
              onClick={() => void send(prompt)}
            >
              {prompt}
            </button>
          ))}
        </div>
        <form className="assistant-composer" onSubmit={submit}>
          <label className="sr-only" htmlFor="assistant-message">
            Ask WalletGuard
          </label>
          <textarea
            id="assistant-message"
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            maxLength={3000}
            placeholder="Ask about your WalletGuard data…"
            rows={3}
          />
          <button className="primary" disabled={busy || !message.trim()}>
            {busy ? 'Sending…' : 'Send'}
          </button>
        </form>
        {chatError && (
          <p className="error" role="alert">
            {chatError}
          </p>
        )}
      </section>
    </div>
  );
}
