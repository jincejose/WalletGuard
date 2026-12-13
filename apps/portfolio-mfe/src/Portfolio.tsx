import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  Portfolio as PortfolioData,
  PortfolioProps,
} from '@walletguard/contracts';
import WalletWatchlist from './WalletWatchlist';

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
  const [walletRevision, setWalletRevision] = useState(0);
  const [source, setSource] = useState('live');
  const [loading, setLoading] = useState(false);
  const controller = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    setWalletRevision((value) => value + 1);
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

  return (
    <div data-testid="portfolio-remote" id="portfolio">
      <section className="page-heading">
        <div>
          <div className="eyebrow">YOUR ONCHAIN OVERVIEW</div>
          <h2>Portfolio overview</h2>
          <p className="muted">A little clarity across all your wallets.</p>
        </div>
        <div className="portfolio-toolbar">
          <label className="source-picker">
            Portfolio data source
            <select
              value={source}
              onChange={(event) => {
                setData(null);
                setSource(event.target.value);
              }}
            >
              <option value="live">
                Live blockchain — coins & watched tokens
              </option>
              {demoMode && (
                <option value="demo">Offline demo — simulated fixtures</option>
              )}
            </select>
          </label>
          {demoMode && (
            <button
              className="secondary"
              disabled={loading}
              onClick={() => {
                setData(null);
                setSource((current) => (current === 'demo' ? 'live' : 'demo'));
              }}
            >
              {source === 'demo' ? 'Back to live balances' : 'Preview sample values'}
            </button>
          )}
          <button
            className="secondary"
            disabled={loading}
            onClick={() => void load()}
          >
            ↻ Refresh
          </button>
        </div>
      </section>
      {source === 'demo' && (
        <div className="notice">
          <strong>Demo workspace · Simulated data.</strong> The four seeded
          wallets show sample ETH/POL quantities and illustrative USD values.
          These are examples, not on-chain balances. Select live blockchain
          data to read saved public addresses.
        </div>
      )}
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      {data && (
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
      )}
      <section className="content-grid">
        <div className="panel">
          <div className="section-header">
            <h2>Asset breakdown</h2>
            <span className="section-tag">ALL WALLETS</span>
          </div>
          {!data ? (
            <p className="empty" role="status">
              {error
                ? 'Portfolio could not be loaded.'
                : 'Loading your portfolio…'}
            </p>
          ) : (
            <>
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
                                className={`token-icon ${holding.symbol === 'USDC' ? 'usdc' : holding.chain_id === 137 ? 'polygon' : ''}`}
                              >
                                {holding.symbol === 'USDC'
                                  ? '$'
                                  : holding.symbol === 'POL'
                                    ? 'P'
                                    : holding.symbol === 'ETH'
                                      ? 'Ξ'
                                      : holding.symbol.slice(0, 1)}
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
                          <td
                            title={holding.accounting_coverage}
                            className={
                              holding.average_buy_price_usd == null
                                ? 'amount-muted'
                                : ''
                            }
                          >
                            {usd(holding.average_buy_price_usd ?? null)}
                          </td>
                          <td
                            title={holding.accounting_coverage}
                            className={
                              holding.net_profit_loss_usd == null
                                ? 'amount-muted'
                                : holding.net_profit_loss_usd.startsWith('-')
                                  ? 'amount-negative'
                                  : 'amount-positive'
                            }
                          >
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
              {!!data.networks?.length && (
                <div className="network-status-grid">
                  {data.networks.map((network) => (
                    <div
                      className="network-status"
                      data-status={network.status}
                      key={network.chain_id}
                    >
                      <span className="status-dot" />
                      <strong>{network.chain}</strong>
                      <span>{network.status}</span>
                      <small>
                        {network.block_number !== null
                          ? `Block ${network.block_number}`
                          : 'No block available'}
                      </small>
                      <p>{network.detail}</p>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
        <WalletWatchlist
          request={request}
          revision={walletRevision}
          onChange={() => {
            setData(null);
            void load();
          }}
        />
      </section>
      {data && (
        <section className="panel wallet-allocation-panel">
          <div className="section-header">
            <div>
              <h2>Breakdown by watched wallet</h2>
              <p className="muted">
                {data.simulated
                  ? 'Synthetic demo balances, shown separately for each wallet.'
                  : 'Live balances read from each saved public address.'}
              </p>
            </div>
            <span className="section-tag">
              {data.wallet_breakdown.length} WALLETS
            </span>
          </div>
          {data.wallet_breakdown.length ? (
            <div className="wallet-allocation-grid">
              {data.wallet_breakdown.map((wallet) => (
                <article className="wallet-allocation-card" key={wallet.id}>
                  <div className="wallet-allocation-heading">
                    <div>
                      <strong>{wallet.label}</strong>
                      <code>{`${wallet.address.slice(0, 8)}…${wallet.address.slice(-6)}`}</code>
                    </div>
                    <strong>
                      {wallet.total_is_partial ? '≈ ' : ''}
                      {usd(wallet.total_value_usd)}
                    </strong>
                  </div>
                  {wallet.holdings.length ? (
                    <ul>
                      {wallet.holdings.map((holding) => (
                        <li
                          key={`${holding.chain_id}:${holding.token_address ?? holding.symbol}`}
                        >
                          <span>
                            {holding.symbol} <small>{holding.chain}</small>
                          </span>
                          <span>
                            {holding.quantity} · {usd(holding.value_usd)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="empty">
                      No indexed balances for this address.
                    </p>
                  )}
                </article>
              ))}
            </div>
          ) : (
            <p className="empty">
              Add watched addresses to see wallet allocations.
            </p>
          )}
        </section>
      )}
    </div>
  );
}
