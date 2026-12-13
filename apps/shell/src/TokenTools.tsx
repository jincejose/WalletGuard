import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import type { ApiRequest } from '@walletguard/contracts';
import { networks, walletError } from './wallet';

interface Token {
  chain_id: number;
  address: string;
  symbol: string;
  decimals: number;
  custom?: boolean;
}
export default function TokenTools({
  request,
  demoMode,
  onChange,
}: {
  request: ApiRequest;
  demoMode: boolean;
  onChange: () => void;
}) {
  const [tokens, setTokens] = useState<Token[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [gasBusy, setGasBusy] = useState(false);
  const gasController = useRef<AbortController | null>(null);
  const [gas, setGas] = useState<{
    simulated: boolean;
    networks: { chain_id: number; gas_gwei: string | null; status: string }[];
  } | null>(null);
  const [source, setSource] = useState('live');
  const load = useCallback(
    () =>
      request<{ data: Token[] }>('/tokens').then((response) =>
        setTokens(response.data),
      ),
    [request],
  );
  useEffect(() => {
    void load().catch((cause) => setError(walletError(cause)));
  }, [load]);
  useEffect(() => () => gasController.current?.abort(), []);
  async function refreshGas() {
    gasController.current?.abort();
    const controller = new AbortController();
    gasController.current = controller;
    setGasBusy(true);
    setError('');
    try {
      const result = await request<{ data: NonNullable<typeof gas> }>(
        `/gas?source=${source}`,
        { signal: controller.signal },
      );
      if (!controller.signal.aborted) setGas(result.data);
    } catch (cause) {
      if (!controller.signal.aborted) setError(walletError(cause));
    } finally {
      if (gasController.current === controller) setGasBusy(false);
    }
  }
  async function act(operation: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await operation();
    } catch (cause) {
      setError(walletError(cause));
    } finally {
      setBusy(false);
    }
  }
  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    await act(async () => {
      await request('/tokens', {
        method: 'POST',
        body: JSON.stringify({
          chain_id: Number(data.get('chain_id')),
          address: data.get('address'),
        }),
      });
      await load();
      form.reset();
      onChange();
    });
  }
  return (
    <section className="panel p2-panel" id="tokens">
      <h2>Watched tokens & gas fees</h2>
      <p>
        Native coins and the USDC catalog are included. Add another ERC-20
        contract to read its live balances. Unknown token prices remain
        unavailable.
      </p>
      <form className="p2-form" onSubmit={add}>
        <label>
          Token network
          <select name="chain_id">
            {networks.map((network) => (
              <option key={network.id} value={network.id}>
                {network.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Watch token contract
          <input
            name="address"
            required
            pattern="0x[a-fA-F0-9]{40}"
            placeholder="0x…"
          />
        </label>
        <button disabled={busy}>Add watched token</button>
      </form>
      <details>
        <summary>View token coverage ({tokens.length})</summary>
        {tokens.map((token) => (
          <div
            className="wallet-entry"
            key={`${token.chain_id}:${token.address}`}
          >
            <strong>
              {token.symbol} ·{' '}
              {networks.find((network) => network.id === token.chain_id)?.name}
            </strong>
            <code className="wallet-address">{token.address}</code>
            {token.custom && (
              <button
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    await request(
                      `/tokens/${token.chain_id}/${token.address}`,
                      { method: 'DELETE' },
                    );
                    await load();
                    onChange();
                  })
                }
              >
                Remove watched token {token.symbol}
              </button>
            )}
          </div>
        ))}
      </details>
      <div className="p2-actions">
        <label>
          Gas data
          <select
            value={source}
            onChange={(event) => {
              gasController.current?.abort();
              setGasBusy(false);
              setSource(event.target.value);
              setGas(null);
            }}
          >
            <option value="live">Live gas</option>
            {demoMode && <option value="demo">Offline demo gas</option>}
          </select>
        </label>
        <button disabled={busy || gasBusy} onClick={() => void refreshGas()}>
          Refresh gas fees
        </button>
      </div>
      {gas && (
        <div role="status">
          {gas.simulated && <strong>SIMULATED · </strong>}
          {gas.networks.map((row) => (
            <p key={row.chain_id}>
              {networks.find((network) => network.id === row.chain_id)?.name}:{' '}
              {row.gas_gwei === null ? 'Unavailable' : `${row.gas_gwei} gwei`}
            </p>
          ))}
        </div>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </section>
  );
}
