import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import type { ApiRequest, Wallet } from '@walletguard/contracts';

export default function WalletWatchlist({
  request,
  revision,
  onChange,
}: {
  request: ApiRequest;
  revision: number;
  onChange: () => void;
}) {
  const [wallets, setWallets] = useState<Wallet[] | null>(null);
  const [label, setLabel] = useState('');
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const controller = useRef<AbortController | null>(null);
  const load = useCallback(async () => {
    controller.current?.abort();
    const next = new AbortController();
    controller.current = next;
    setError('');
    try {
      const entries = await request<Wallet[]>('/wallets', {
        signal: next.signal,
      });
      if (!next.signal.aborted) setWallets(entries);
    } catch (cause) {
      if (!next.signal.aborted) throw cause;
    }
  }, [request]);
  useEffect(() => {
    void load().catch((cause) =>
      setError(
        cause instanceof Error ? cause.message : 'Unable to load watchlist.',
      ),
    );
    return () => controller.current?.abort();
  }, [load, revision]);
  async function change(operation: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await operation();
      await load();
      onChange();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Unable to update watchlist.',
      );
    } finally {
      setBusy(false);
    }
  }
  async function add(event: FormEvent) {
    event.preventDefault();
    await change(async () => {
      await request('/wallets', {
        method: 'POST',
        body: JSON.stringify({ label: label.trim(), address: address.trim() }),
      });
      setLabel('');
      setAddress('');
    });
  }
  return (
    <div className="panel">
      <div className="section-header">
        <h2>Your wallets</h2>
        <span className="section-tag">WATCH-ONLY</span>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {wallets === null ? (
        <p role="status">Loading watched wallets…</p>
      ) : wallets.length ? (
        wallets.map((wallet) => (
          <div className="wallet-entry" key={wallet.id}>
            <div className="wallet-title">
              <strong>{wallet.label}</strong>
              <button
                className="remove-button"
                disabled={busy}
                aria-label={`Remove ${wallet.label}`}
                onClick={() =>
                  void change(async () => {
                    await request(`/wallets/${wallet.id}`, {
                      method: 'DELETE',
                    });
                  })
                }
              >
                Remove
              </button>
            </div>
            <code className="wallet-address">{wallet.address}</code>
            <small>● Ethereum / Polygon / Sepolia</small>
          </div>
        ))
      ) : (
        <p className="empty">Add your first public wallet address.</p>
      )}
      <form className="wallet-form" onSubmit={add}>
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
  );
}
