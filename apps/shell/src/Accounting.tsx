import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { AccountingReport, ApiRequest } from '@walletguard/contracts';
import { networks, walletError } from './wallet';

export default function Accounting({ request }: { request: ApiRequest }) {
  const [report, setReport] = useState<AccountingReport | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(
    () =>
      request<AccountingReport>('/accounting')
        .then(setReport)
        .catch((cause) => setError(walletError(cause))),
    [request],
  );
  useEffect(() => {
    void load();
  }, [load]);

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    setBusy(true);
    setError('');
    try {
      const data = Object.fromEntries(fields);
      const report = await request<AccountingReport>('/accounting', {
        method: 'POST',
        body: JSON.stringify({
          ...data,
          chain_id: Number(data.chain_id),
          occurred_at: new Date(String(data.occurred_at)).toISOString(),
        }),
      });
      setReport(report);
      form.reset();
    } catch (cause) {
      setError(walletError(cause));
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setBusy(true);
    setError('');
    try {
      await request(`/accounting/${id}`, { method: 'DELETE' });
      await load();
    } catch (cause) {
      setError(walletError(cause));
    } finally {
      setBusy(false);
    }
  }

  async function download() {
    setError('');
    try {
      const csv = await request<string>('/accounting/export.csv');
      const url = URL.createObjectURL(
        new Blob([csv], { type: 'text/csv;charset=utf-8' }),
      );
      const link = document.createElement('a');
      link.href = url;
      link.download = 'walletguard-fifo-usd.csv';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) {
      setError(walletError(cause));
    }
  }

  return (
    <section className="panel p2-panel" id="accounting">
      <div className="section-header">
        <h2>Acquisition ledger</h2>
        <button className="secondary" onClick={() => void download()}>
          Export FIFO CSV
        </button>
      </div>
      <p className="muted">
        Record native or catalog/watched-token purchases and sales in USD. The
        demo account includes synthetic sample trades for exploring FIFO; they
        are manual entries, not on-chain activity. Dates use your local
        timezone.
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <form className="p2-form" onSubmit={add}>
        <label>
          Ledger network
          <select name="chain_id">
            <option value="1">Ethereum · ETH</option>
            <option value="137">Polygon · POL</option>
          </select>
        </label>
        <label>
          Ledger asset
          <input
            name="token_address"
            defaultValue="native"
            required
            pattern="native|0x[a-fA-F0-9]{40}"
            title="native or a catalog/watched ERC-20 contract"
          />
        </label>
        <label>
          Trade side
          <select name="side">
            <option value="buy">Buy</option>
            <option value="sell">Sell</option>
          </select>
        </label>
        <label>
          Trade quantity
          <input
            name="quantity"
            required
            inputMode="decimal"
            pattern="[0-9]+(\.[0-9]{1,18})?"
            placeholder="1.5"
          />
        </label>
        <label>
          Gross amount USD
          <input
            name="total_usd"
            required
            inputMode="decimal"
            pattern="[0-9]+(\.[0-9]{1,18})?"
            placeholder="3000"
          />
        </label>
        <label>
          Fees USD
          <input
            name="fee_usd"
            required
            defaultValue="0"
            inputMode="decimal"
            pattern="[0-9]+(\.[0-9]{1,18})?"
          />
        </label>
        <label>
          Trade date
          <input name="occurred_at" type="datetime-local" step="1" required />
        </label>
        <button className="primary" disabled={busy}>
          Record trade
        </button>
      </form>
      {report?.summary.map((row) => (
        <p key={`${row.chain_id}:${row.token_address}`}>
          {row.token_address === 'native'
            ? networks.find((n) => n.id === row.chain_id)?.symbol
            : row.token_address}{' '}
          · Remaining: {row.quantity} · Cost basis: ${row.remaining_cost_usd} ·
          Average buy price:{' '}
          {row.average_buy_price_usd ? `$${row.average_buy_price_usd}` : '—'} ·
          Realized gain/loss: ${row.realized_gain_usd}
        </p>
      ))}
      <div className="table-wrapper">
        <table>
          <thead>
            <tr>
              <th>Date (UTC)</th>
              <th>Network</th>
              <th>Side</th>
              <th>Quantity</th>
              <th>Gross USD</th>
              <th>Gain/loss USD</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {report?.trades.map((trade) => (
              <tr key={trade.id}>
                <td>{trade.occurred_at}</td>
                <td>
                  {networks.find((n) => n.id === trade.chain_id)?.name}
                  {trade.token_address !== 'native' && (
                    <code className="wallet-address">
                      {trade.token_address}
                    </code>
                  )}
                </td>
                <td>{trade.side}</td>
                <td>{trade.quantity}</td>
                <td>{trade.total_usd}</td>
                <td>{trade.realized_gain_usd ?? '—'}</td>
                <td>
                  <button
                    disabled={busy}
                    onClick={() => void remove(trade.id)}
                    aria-label={`Delete ${trade.side} ${trade.quantity}`}
                  >
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="table-note">{report?.coverage}</p>
    </section>
  );
}
