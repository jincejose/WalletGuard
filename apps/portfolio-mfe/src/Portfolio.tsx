import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import type {
  Portfolio as PortfolioData,
  PortfolioProps,
} from '@walletguard/contracts';

const usd = (value: string | null) =>
  value === null
    ? 'Unavailable'
    : new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: 'USD',
      }).format(Number(value));

export default function Portfolio({ request, demoMode }: PortfolioProps) {
  const [data, setData] = useState<PortfolioData | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [label, setLabel] = useState('');
  const [address, setAddress] = useState('');
  const [source, setSource] = useState('live');
  const [loading, setLoading] = useState(false);
  const controller = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    controller.current?.abort();
    const next = new AbortController();
    controller.current = next;
    setError('');
    setLoading(true);
    try {
      setData(
        await request<PortfolioData>(`/portfolio?source=${source}`, {
          signal: next.signal,
        }),
      );
    } catch (cause) {
      if (next.signal.aborted) return;
      setError(
        cause instanceof Error ? cause.message : 'Unable to load portfolio.',
      );
    } finally {
      if (controller.current === next) setLoading(false);
    }
  }, [request, source]);

  useEffect(() => {
    void load();
    return () => controller.current?.abort();
  }, [load]);

  async function addWallet(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await request('/wallets', {
        method: 'POST',
        body: JSON.stringify({ label: label.trim(), address: address.trim() }),
      });
      setLabel('');
      setAddress('');
      await load();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Unable to add wallet.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function removeWallet(id: string) {
    setBusy(true);
    setError('');
    try {
      await request(`/wallets/${id}`, { method: 'DELETE' });
      await load();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Unable to remove wallet.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div data-testid="portfolio-remote" id="portfolio">
      <section className="page-heading">
        <div>
          <div className="eyebrow">YOUR ONCHAIN OVERVIEW</div>
          <h1>Portfolio</h1>
          <p className="muted">A little clarity across all your wallets.</p>
        </div>
        <button
          className="secondary"
          disabled={loading}
          onClick={() => void load()}
        >
          ↻ Refresh
        </button>
      </section>
      <label className="source-picker">
        Portfolio data source
        <select
          value={source}
          onChange={(event) => {
            setData(null);
            setSource(event.target.value);
          }}
        >
          <option value="live">Live blockchain — coins & watched tokens</option>
          {demoMode && (
            <option value="demo">Offline demo — simulated fixtures</option>
          )}
        </select>
      </label>
      {source === 'demo' && (
        <div className="notice">
          <strong>Demo workspace · Simulated data.</strong> This portfolio view
          uses fixtures. Select live blockchain data to read native coins.
        </div>
      )}
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      {!data ? (
        <section className="panel" role="status">
          {error ? 'Portfolio could not be loaded.' : 'Loading your portfolio…'}
        </section>
      ) : (
        <>
          <section className="summary-grid" aria-label="Portfolio summary">
            <div className="panel featured">
              <div className="metric-label">
                {data.total_is_partial
                  ? 'PRICED SUBTOTAL · INCOMPLETE'
                  : 'TOTAL PORTFOLIO VALUE'}
              </div>
              <div className="metric-value">{usd(data.total_value_usd)}</div>
              <div className="metric-foot">
                {data.simulated
                  ? 'Synthetic snapshot · USD'
                  : 'Live native + watched ERC-20 assets · USD'}
              </div>
            </div>
            <div className="panel">
              <div className="metric-label">WATCHED WALLETS</div>
              <div className="metric-value">
                {String(data.wallets.length).padStart(2, '0')}
              </div>
              <div className="metric-foot">Public addresses only</div>
            </div>
            <div className="panel">
              <div className="metric-label">NETWORKS WITH ASSETS</div>
              <div className="metric-value">
                {String(
                  new Set(
                    data.holdings
                      .filter((holding) => Number(holding.quantity) > 0)
                      .map((holding) => holding.chain_id),
                  ).size,
                ).padStart(2, '0')}
              </div>
              <div className="metric-foot">Includes Sepolia testnet</div>
            </div>
          </section>
          <section className="content-grid">
            <div className="panel">
              <div className="section-header">
                <h2>Asset breakdown</h2>
                <span className="section-tag">ALL WALLETS</span>
              </div>
              {data.holdings.length ? (
                <div className="table-wrapper">
                  <table>
                    <thead>
                      <tr>
                        <th>Asset / network</th>
                        <th>Balance</th>
                        <th>Price</th>
                        <th>Value</th>
                        <th>Average buy</th>
                        <th>Net P/L</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.holdings.map((holding) => (
                        <tr
                          key={`${holding.chain_id}:${holding.token_address ?? holding.symbol}`}
                        >
                          <td>
                            <div className="token-cell">
                              <span
                                className={`token-icon ${holding.chain_id === 137 ? 'polygon' : ''}`}
                              >
                                {holding.symbol === 'POL' ? 'P' : 'Ξ'}
                              </span>
                              <span>
                                <strong>{holding.symbol}</strong>
                                <small>{holding.chain}</small>
                              </span>
                            </div>
                          </td>
                          <td>{holding.quantity}</td>
                          <td>{usd(holding.price_usd)}</td>
                          <td>
                            <strong>{usd(holding.value_usd)}</strong>
                          </td>
                          <td title={holding.accounting_coverage}>
                            {usd(holding.average_buy_price_usd ?? null)}
                          </td>
                          <td title={holding.accounting_coverage}>
                            {usd(holding.net_profit_loss_usd ?? null)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="empty">
                  No indexed balances for these addresses yet.
                </p>
              )}
              <p className="table-note">{data.coverage}</p>
              <p className="table-note">
                Balance snapshot: {data.as_of}
                {data.price_as_of ? ` · Quotes: ${data.price_as_of}` : ''}
              </p>
              {data.networks?.map((network) => (
                <p className="table-note" key={network.chain_id}>
                  {network.chain}: {network.status}{' '}
                  {network.block_number !== null
                    ? `· block ${network.block_number}`
                    : ''}{' '}
                  · {network.detail}
                </p>
              ))}
            </div>
            <div className="panel">
              <div className="section-header">
                <h2>Your wallets</h2>
                <span className="section-tag">WATCH-ONLY</span>
              </div>
              {data.wallets.map((wallet) => (
                <div className="wallet-entry" key={wallet.id}>
                  <div className="wallet-title">
                    <strong>{wallet.label}</strong>
                    <button
                      className="remove-button"
                      disabled={busy}
                      aria-label={`Remove ${wallet.label}`}
                      onClick={() => void removeWallet(wallet.id)}
                    >
                      Remove
                    </button>
                  </div>
                  <code className="wallet-address">{wallet.address}</code>
                  <small>● Ethereum / Polygon / Sepolia</small>
                </div>
              ))}
              {!data.wallets.length && (
                <p className="empty">Add your first public wallet address.</p>
              )}
              <form className="wallet-form" onSubmit={addWallet}>
                <h3>Watch another wallet</h3>
                <label htmlFor="wallet-label">Wallet label</label>
                <input
                  id="wallet-label"
                  placeholder="e.g. Long-term savings"
                  value={label}
                  onChange={(event) => setLabel(event.target.value)}
                  maxLength={80}
                  required
                />
                <label htmlFor="wallet-address">Public address</label>
                <input
                  id="wallet-address"
                  placeholder="0x…"
                  value={address}
                  onChange={(event) => setAddress(event.target.value)}
                  pattern="0x[a-fA-F0-9]{40}"
                  maxLength={42}
                  required
                  spellCheck={false}
                  autoComplete="off"
                />
                <button className="primary full-width" disabled={busy}>
                  {busy ? 'Saving…' : '+ Add watch-only wallet'}
                </button>
              </form>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
