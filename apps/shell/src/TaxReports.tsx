import { useCallback, useEffect, useState } from 'react';
import type { ApiRequest } from '@walletguard/contracts';
import { walletError } from './wallet';

export default function TaxReports({ request }: { request: ApiRequest }) {
  const [year, setYear] = useState(new Date().getFullYear() - 1);
  const [exports, setExports] = useState<
    { id: string; year: number; method: string }[]
  >([]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const validYear = Number.isInteger(year) && year >= 1970 && year <= 2100;
  const load = useCallback(
    async () =>
      setExports(
        (await request<{ data: typeof exports }>('/tax-exports')).data,
      ),
    [request],
  );
  useEffect(() => {
    void load().catch((cause) => setError(walletError(cause)));
  }, [load]);
  async function refresh() {
    setBusy(true);
    setError('');
    try {
      await load();
    } catch (cause) {
      setError(walletError(cause));
    } finally {
      setBusy(false);
    }
  }
  async function create() {
    if (!validYear) {
      setError('Choose a whole tax year from 1970 to 2100.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await request<{ data: { capital_gain_usd: string } }>(
        '/tax-exports',
        { method: 'POST', body: JSON.stringify({ year }) },
      );
      setMessage(
        `Saved ${year} FIFO report. Capital gain/loss: $${result.data.capital_gain_usd}`,
      );
      await load();
    } catch (cause) {
      setError(walletError(cause));
    } finally {
      setBusy(false);
    }
  }
  async function download(id: string, format: 'csv' | 'erp', year: number) {
    setError('');
    try {
      const payload = await request<unknown>(`/tax-exports/${id}/${format}`);
      const text =
        format === 'csv' ? String(payload) : JSON.stringify(payload, null, 2);
      const url = URL.createObjectURL(
        new Blob([text], {
          type: format === 'csv' ? 'text/csv' : 'application/json',
        }),
      );
      const link = document.createElement('a');
      link.href = url;
      link.download = `walletguard-${year}-${format === 'csv' ? 'fifo.csv' : 'erp.json'}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) {
      setError(walletError(cause));
    }
  }
  return (
    <section className="panel p2-panel" id="tax">
      <h2>Year-end tax reports</h2>
      <p>
        FIFO cost basis uses all earlier acquisitions, then includes only
        disposals in the selected UTC year. Export snapshots are saved in MySQL.
        Based on your recorded trades, not a jurisdiction-specific filing.
      </p>
      <div className="p2-actions">
        <label>
          Tax year
          <input
            type="number"
            min="1970"
            max="2100"
            step="1"
            value={year}
            onChange={(event) => setYear(Number(event.target.value))}
          />
        </label>
        <button disabled={busy || !validYear} onClick={() => void create()}>
          Generate year-end report
        </button>
        <button disabled={busy} onClick={() => void refresh()}>
          Refresh saved reports
        </button>
      </div>
      {message && <p role="status">{message}</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!exports.length && <p>No saved tax reports yet.</p>}
      {exports.map((item) => (
        <div className="p2-actions" key={item.id}>
          <strong>
            {item.year} · {item.method}
          </strong>
          <button onClick={() => void download(item.id, 'csv', item.year)}>
            Download {item.year} CSV
          </button>
          <button onClick={() => void download(item.id, 'erp', item.year)}>
            Download {item.year} ERP payload
          </button>
        </div>
      ))}
    </section>
  );
}
