import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { AlertNotification, AlertsProps } from '@walletguard/contracts';
import { walletError } from '@walletguard/wallet';

interface Rule {
  id: string;
  kind: string;
  chain_id: number;
  asset: string;
  threshold: string;
  enabled: boolean;
}
export default function Alerts({
  request,
  subscribe,
  demoMode,
  notify,
}: AlertsProps) {
  const [rules, setRules] = useState<Rule[]>([]);
  const [notifications, setNotifications] = useState<AlertNotification[]>([]);
  const [status, setStatus] = useState('Connecting');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Rule | null>(null);
  const [failed, setFailed] = useState<
    { id: string; attempts: number; error_type: string }[]
  >([]);
  const [kind, setKind] = useState('gas_below');
  useEffect(() => setKind(editing?.kind ?? 'gas_below'), [editing]);
  const load = useCallback(async () => {
    setRules((await request<{ data: Rule[] }>('/alert-rules')).data);
    setNotifications(
      (await request<{ data: AlertNotification[] }>('/notifications')).data,
    );
  }, [request]);
  useEffect(() => {
    void load().catch((cause) => setError(walletError(cause)));
  }, [load]);
  useEffect(
    () =>
      subscribe((event) => {
        setNotifications((rows) =>
          [event, ...rows.filter((row) => row.id !== event.id)].slice(0, 100),
        );
        if (notify)
          void notify(event).catch((cause) => setError(walletError(cause)));
      }, setStatus),
    [subscribe, notify],
  );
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
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = Object.fromEntries(new FormData(form));
    await act(async () => {
      await request(editing ? `/alert-rules/${editing.id}` : '/alert-rules', {
        method: editing ? 'PUT' : 'POST',
        body: JSON.stringify({
          ...fields,
          chain_id: Number(fields.chain_id),
          enabled: editing?.enabled ?? true,
        }),
      });
      setEditing(null);
      form.reset();
      await load();
      setMessage('Alert rule saved.');
    });
  }
  return (
    <section className="panel p2-panel" id="alerts" data-testid="alerts-panel">
      <div className="section-header">
        <h2>Alerts & event stream</h2>
        <span role="status">SSE: {status}</span>
      </div>
      <p>
        Gas/price rules trigger when a threshold is crossed. Approval and
        transfer discovery covers confirmed ERC-20 logs for watched wallets and
        catalog/custom tokens in the bounded indexed range. Unverified means the
        provider explicitly reported no verified source; unknown provider status
        does not trigger it. Suspicious activity uses the configured blocklist
        and approval risk score, not a general fraud scan.
      </p>
      <form className="p2-form" onSubmit={save} key={editing?.id ?? 'new'}>
        <label>
          Alert type
          <select
            name="kind"
            value={kind}
            onChange={(event) => setKind(event.target.value)}
          >
            <option value="gas_below">Gas below (gwei)</option>
            <option value="high_gas_fee">High network gas price (gwei)</option>
            <option value="price_above">Price above (USD)</option>
            <option value="price_below">Price below (USD)</option>
            <option value="transfer">
              Assets move (native delta / ERC-20)
            </option>
            <option value="risky_approval">Risk score at least</option>
            <option value="unlimited_allowance">
              Unlimited token allowance
            </option>
            <option value="unverified_contract">
              Unverified approval contract
            </option>
            <option value="suspicious_transaction">
              Suspicious activity indicator
            </option>
            <option value="network_change">Wallet network changes</option>
            <option value="dangerous_permission">
              Dangerous active permission
            </option>
          </select>
        </label>
        <label>
          Alert network
          <select name="chain_id" defaultValue={editing?.chain_id ?? 1}>
            <option value="1">Ethereum</option>
            <option value="137">Polygon</option>
            <option value="11155111">Sepolia</option>
          </select>
        </label>
        <label>
          Alert asset
          <input
            name="asset"
            defaultValue={editing?.asset ?? 'native'}
            required
            pattern="native|0x[a-fA-F0-9]{40}"
          />
        </label>
        <label>
          Alert threshold{' '}
          {kind === 'high_gas_fee'
            ? '(gwei)'
            : kind === 'gas_below'
              ? '(gwei)'
              : kind === 'price_above' || kind === 'price_below'
                ? '(USD)'
                : kind === 'risky_approval' ||
                    kind === 'suspicious_transaction' ||
                    kind === 'dangerous_permission'
                  ? '(risk score 0–100)'
                  : '(not used by this rule)'}
          <input
            name="threshold"
            defaultValue={
              editing?.threshold ??
              (kind === 'high_gas_fee'
                ? '50'
                : kind === 'risky_approval' ||
                    kind === 'suspicious_transaction' ||
                    kind === 'dangerous_permission'
                  ? '60'
                  : '20')
            }
            required
            pattern="[0-9]+(\.[0-9]+)?"
            inputMode="decimal"
          />
        </label>
        <button className="primary" disabled={busy}>
          {editing ? 'Save alert changes' : 'Create alert rule'}
        </button>
        {editing && (
          <button type="button" onClick={() => setEditing(null)}>
            Cancel editing
          </button>
        )}
      </form>
      {rules.map((rule) => (
        <div className="p2-actions" key={rule.id}>
          <span>
            {rule.kind} ·{' '}
            {rule.kind === 'network_change'
              ? 'any network'
              : `chain ${rule.chain_id}`}{' '}
            · {rule.threshold} · {rule.enabled ? 'Enabled' : 'Paused'}
          </span>
          <button
            disabled={busy}
            onClick={() => {
              setKind(rule.kind);
              setEditing(rule);
            }}
            aria-label={`Edit ${rule.kind} rule`}
          >
            Edit
          </button>
          <button
            disabled={busy}
            onClick={() =>
              void act(async () => {
                await request(`/alert-rules/${rule.id}`, {
                  method: 'PUT',
                  body: JSON.stringify({
                    kind: rule.kind,
                    chain_id: rule.chain_id,
                    asset: rule.asset,
                    threshold: rule.threshold,
                    enabled: !rule.enabled,
                  }),
                });
                await load();
              })
            }
            aria-label={`${rule.enabled ? 'Pause' : 'Enable'} ${rule.kind} rule`}
          >
            {rule.enabled ? 'Pause' : 'Enable'}
          </button>
          <button
            disabled={busy}
            onClick={() =>
              void act(async () => {
                await request(`/alert-rules/${rule.id}`, { method: 'DELETE' });
                await load();
              })
            }
            aria-label={`Delete ${rule.kind} rule`}
          >
            Delete
          </button>
        </div>
      ))}
      {demoMode && (
        <div className="notice">
          <strong>
            Simulated event controls · require matching Ethereum rules
          </strong>
          <p>
            Events pass through MySQL outbox → Debezium → Redpanda → consumer →
            SSE. Failed infrastructure leaves them queued.
          </p>
          <div className="p2-actions">
            {[
              ['gas-drop', 'Simulate gas drop'],
              ['high-gas-fee', 'Simulate high gas'],
              ['transfer', 'Simulate transfer'],
              ['risky-approval', 'Simulate risky approval'],
              ['unlimited-allowance', 'Simulate unlimited allowance'],
              ['unverified-contract', 'Simulate unverified contract'],
              ['suspicious-transaction', 'Simulate suspicious activity'],
              ['network-change', 'Simulate network change'],
              ['dangerous-permission', 'Simulate dangerous permission'],
              ['price-target', 'Simulate price target'],
              ['failure', 'Simulate failed event'],
            ].map(([kind, label]) => (
              <button
                key={kind}
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    const result = await request<{
                      data: { event_id: string };
                    }>(`/demo/simulations/${kind}`, { method: 'POST' });
                    setMessage(
                      `Queued simulated event ${result.data.event_id}. Waiting for the event pipeline.`,
                    );
                  })
                }
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
      <button
        disabled={busy}
        onClick={() =>
          void act(async () =>
            setFailed(
              (await request<{ data: typeof failed }>('/dead-letters')).data,
            ),
          )
        }
      >
        Refresh failed events
      </button>
      {failed.map((event) => (
        <p key={event.id}>
          Dead-letter event {event.id} · {event.attempts} attempts ·{' '}
          {event.error_type}
        </p>
      ))}
      <button disabled={busy} onClick={() => void act(load)}>
        Refresh notifications
      </button>
      {demoMode && (
        <div className="p2-actions">
          {[true, false].map((enabled) => (
            <button
              key={String(enabled)}
              disabled={busy}
              onClick={() =>
                void act(async () => {
                  await request('/demo/monitoring-alert', {
                    method: 'POST',
                    body: JSON.stringify({ enabled }),
                  });
                  setMessage(
                    enabled
                      ? 'Monitoring alert enabled. Wait about 20 seconds, then inspect Alertmanager.'
                      : 'Monitoring alert cleared.',
                  );
                })
              }
            >
              {enabled ? 'Trigger monitoring alert' : 'Clear monitoring alert'}
            </button>
          ))}
        </div>
      )}
      <button
        disabled={busy}
        onClick={() =>
          void act(async () => {
            const result = await request<{ data: unknown }>('/indexing/status');
            setMessage(`Indexer coverage: ${JSON.stringify(result.data)}`);
          })
        }
      >
        Show indexer coverage
      </button>
      <p>
        <a
          href="http://localhost:3000/d/walletguard"
          target="_blank"
          rel="noopener noreferrer"
        >
          Grafana dashboard ↗
        </a>{' '}
        ·{' '}
        <a
          href="http://localhost:9093"
          target="_blank"
          rel="noopener noreferrer"
        >
          Alertmanager ↗
        </a>
      </p>
      {message && <p role="status">{message}</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!notifications.length && (
        <p>
          No notifications yet. Create a rule, then wait for a matching event or
          use a labelled simulation.
        </p>
      )}
      {notifications.map((notification) => (
        <div className="wallet-entry" key={notification.id}>
          <strong>
            {notification.simulated ? 'SIMULATED · ' : ''}
            {notification.message}
          </strong>
          <p>
            {notification.created_at} · {notification.read ? 'Read' : 'Unread'}
          </p>
          <button
            disabled={busy}
            onClick={() =>
              void act(async () => {
                await request(`/notifications/${notification.id}`, {
                  method: 'PATCH',
                  body: JSON.stringify({ read: !notification.read }),
                });
                await load();
              })
            }
          >
            {notification.read ? 'Mark unread' : 'Mark read'} #{notification.id}
          </button>
        </div>
      ))}
    </section>
  );
}
