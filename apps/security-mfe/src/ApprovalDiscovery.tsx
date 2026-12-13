import { useState, type FormEvent } from 'react';
import type {
  ApiRequest,
  ApprovalReport,
  Wallet,
} from '@walletguard/contracts';
import { networks, walletError } from '@walletguard/wallet';

export default function ApprovalDiscovery({
  request,
  wallets,
  demoMode,
  onSelect,
}: {
  request: ApiRequest;
  wallets: Wallet[];
  demoMode: boolean;
  onSelect: (report: ApprovalReport) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [data, setData] = useState<{
    approvals: ApprovalReport[];
    coverage: string;
    from_block?: number;
    to_block?: number;
    candidate_pairs?: number;
    truncated?: boolean;
    errors?: unknown[];
  } | null>(null);
  async function scan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setData(null);
    const form = new FormData(event.currentTarget);
    try {
      const response = await request<{ data: NonNullable<typeof data> }>(
        '/approvals/discover',
        {
          method: 'POST',
          body: JSON.stringify({
            wallet_id: form.get('owner'),
            chain_id: Number(form.get('network')),
            source: form.get('source'),
            from_block: form.get('from_block')
              ? Number(form.get('from_block'))
              : null,
          }),
        },
      );
      setData(response.data);
    } catch (cause) {
      setError(walletError(cause));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="discovery">
      <h3>Discover active approvals from events</h3>
      <form className="p2-form" onSubmit={scan}>
        <label>
          Discovery owner
          <select name="owner" required>
            <option value="">Choose watched owner</option>
            {wallets.map((wallet) => (
              <option key={wallet.id} value={wallet.id}>
                {wallet.label} · {wallet.address}
              </option>
            ))}
          </select>
        </label>
        <label>
          Discovery network
          <select name="network">
            {networks.map((network) => (
              <option key={network.id} value={network.id}>
                {network.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Discovery data
          <select name="source">
            <option value="live">Live events + allowance</option>
            {demoMode && <option value="demo">Offline demo approvals</option>}
          </select>
        </label>
        <label>
          Start block (optional)
          <input
            name="from_block"
            type="number"
            min="0"
            placeholder="Latest 500 confirmed blocks"
          />
        </label>
        <button className="primary" disabled={busy}>
          {busy ? 'Scanning events…' : 'Discover approvals'}
        </button>
      </form>
      <p className="table-note">
        Scans up to 2,000 confirmed blocks per request and rechecks previously
        discovered pairs. Specify a recent start block to extend coverage; this
        is not a full-history audit.
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {data && (
        <>
          <p role="status">
            {data.coverage}{' '}
            {data.from_block !== undefined
              ? `Blocks ${data.from_block}–${data.to_block}.`
              : ''}{' '}
            {data.truncated ? 'Candidate limit reached; narrow the range.' : ''}{' '}
            {data.errors?.length
              ? `${data.errors.length} allowance checks unavailable.`
              : ''}
          </p>
          {!data.approvals.length && (
            <p>No active ERC-20 approvals found in the scanned coverage.</p>
          )}
          {data.approvals.map((report) => (
            <div
              className={`wallet-entry approval-result risk-${report.risk}`}
              key={`${report.chain_id}:${report.owner}:${report.token}:${report.spender}`}
            >
              <strong>
                {report.simulated ? 'SIMULATED · ' : ''}
                {report.risk.toUpperCase()} · score {report.risk_score}/100
              </strong>
              <code className="wallet-address">
                Token {report.token} → spender {report.spender}
              </code>
              <p>{report.reasons.join(' ')}</p>
              <button onClick={() => onSelect(report)}>Review approval</button>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
