import {
  Component,
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import type { RuntimeInfo, Session } from '@walletguard/contracts';
import Accounting from './Accounting';
import TokenTools from './TokenTools';
import TaxReports from './TaxReports';
import { notificationStream } from './stream';
import { apiOrigin } from './apiOrigin';
import { enableNotifications, notifyAlert } from './mobile';

const Portfolio = lazy(() => import('portfolio/Portfolio'));
const WalletTools = lazy(() => import('security/Security'));
const Alerts = lazy(() => import('alerts/Alerts'));

class RemoteBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <section className="panel" role="alert">
        <h2>A workspace module is unavailable</h2>
        <p>Check remote readiness, then reload this page.</p>
        <button onClick={() => window.location.reload()}>Reload</button>
      </section>
    ) : (
      this.props.children
    );
  }
}

async function jsonRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${apiOrigin}/api/v1${path}`, init);
  if (response.status === 204) return undefined as T;
  const payload = await response.json();
  if (!response.ok) {
    const message = payload.message ?? payload.msg ?? 'Request failed';
    throw new Error(
      `${message}${payload.correlation_id ? ` (reference ${payload.correlation_id})` : ''}`,
    );
  }
  return payload as T;
}

export default function App() {
  const [runtime, setRuntime] = useState<RuntimeInfo | null>(null);
  const [runtimeError, setRuntimeError] = useState('');
  const [session, setSession] = useState<Session | null>(null);
  const [register, setRegister] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [watchlistRevision, setWatchlistRevision] = useState(0);
  const [notificationStatus, setNotificationStatus] = useState(
    'Enable notifications',
  );
  const subscribe = useCallback<ReturnType<typeof notificationStream>>(
    (onEvent, onStatus) =>
      notificationStream(session?.access_token ?? '')(onEvent, onStatus),
    [session?.access_token],
  );

  useEffect(() => {
    jsonRequest<RuntimeInfo>('/runtime')
      .then(setRuntime)
      .catch(() =>
        setRuntimeError('The API is unavailable. Check the BFF container.'),
      );
  }, []);

  const request = useCallback(
    async <T,>(path: string, init?: RequestInit): Promise<T> => {
      const response = await fetch(`${apiOrigin}/api/v1${path}`, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          ...init?.headers,
          Authorization: `Bearer ${session?.access_token ?? ''}`,
        },
      });
      if (response.status === 401) {
        setSession(null);
        setError('Your session expired. Please sign in again.');
        throw new Error('Session expired.');
      }
      if (response.status === 204) return undefined as T;
      const payload = response.headers.get('Content-Type')?.includes('text/csv')
        ? await response.text()
        : await response.json();
      if (!response.ok) {
        throw new Error(
          `${payload.message ?? 'Request failed'}${payload.correlation_id ? ` (reference ${payload.correlation_id})` : ''}`,
        );
      }
      return payload as T;
    },
    [session?.access_token],
  );

  async function authenticate(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const next = await jsonRequest<Session>(
        register ? '/auth/register' : '/auth/login',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password }),
        },
      );
      setSession(next);
      setPassword('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to sign in.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="app-layout">
      <aside className="sidebar">
        <a className="brand" href="#portfolio" aria-label="WalletGuard home">
          <span className="brand-icon">W</span>
          <span>
            WalletGuard<small>YOUR ONCHAIN LOOKOUT</small>
          </span>
        </a>
        <div className="nav-label">WORKSPACE</div>
        <nav aria-label="Main navigation">
          <a href="#portfolio" className="nav-item active" aria-current="page">
            ◈ <span>Portfolio</span>
          </a>
          <a className="nav-item" href="#approval-guard">
            ◇ <span>Approval Guard</span>
            <small>P2</small>
          </a>
          <a className="nav-item" href="#accounting">
            ▤ <span>Accounting</span>
          </a>
          <a href="#alerts" className="nav-item">
            ◎ <span>Alerts</span>
            <small>P3</small>
          </a>
        </nav>
        <div className="sidebar-note">
          <span className="status-dot" /> Watch-only by design
          <p>Public addresses only. Your wallet stays in your control.</p>
        </div>
        <div className="sidebar-footer">
          BUILD 1.0 <span>HACKATHON WORKSPACE</span>
        </div>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <span className="breadcrumb">
            Workspace <span>/</span> Portfolio
          </span>
          <div className="header-actions">
            {runtime && (
              <span className="badge">
                {runtime.demo_mode
                  ? 'DEMO + LIVE READS'
                  : 'LIVE NATIVE COINS · P2'}
              </span>
            )}
            {session && (
              <button
                className="text-button"
                onClick={() =>
                  void enableNotifications()
                    .then(() => setNotificationStatus('Notifications enabled'))
                    .catch((cause) =>
                      setNotificationStatus(
                        cause instanceof Error
                          ? cause.message
                          : 'Permission denied',
                      ),
                    )
                }
              >
                {notificationStatus}
              </button>
            )}
            {session && (
              <button className="text-button" onClick={() => setSession(null)}>
                Sign out
              </button>
            )}
          </div>
        </header>

        <main>
          {runtimeError && (
            <div className="error" role="alert">
              {runtimeError}
            </div>
          )}
          {!session ? (
            <div className="login-layout">
              <section className="intro">
                <div className="eyebrow">LESS GUESSWORK. MORE OVERSIGHT.</div>
                <h1>
                  Your wallets.
                  <br />
                  One clear picture.
                </h1>
                <p>
                  Keep an eye on your assets across Ethereum, Polygon and
                  Sepolia — without handing over control.
                </p>
                <div className="chain-list">
                  <span>Ethereum</span>
                  <span>Polygon</span>
                  <span>Sepolia</span>
                </div>
                <div className="scope-note">
                  Connect your browser wallet, read live native balances, check
                  token allowances and track acquisition costs with FIFO
                  exports.
                </div>
              </section>
              <section className="panel login-panel">
                <div className="eyebrow">WELCOME TO WALLETGUARD</div>
                <h2>
                  {register ? 'Create your account' : 'Open your workspace'}
                </h2>
                <p className="muted">
                  {register
                    ? 'Use an app password, unrelated to any wallet.'
                    : 'Sign in with your WalletGuard account.'}
                </p>
                <form onSubmit={authenticate}>
                  <label htmlFor="email">Email address</label>
                  <input
                    id="email"
                    type="email"
                    autoComplete="username"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                    maxLength={254}
                  />
                  <label htmlFor="password">App password</label>
                  <input
                    id="password"
                    type="password"
                    autoComplete={
                      register ? 'new-password' : 'current-password'
                    }
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    minLength={register ? 12 : 1}
                    maxLength={128}
                    required
                  />
                  {error && (
                    <div className="error" role="alert">
                      {error}
                    </div>
                  )}
                  <button
                    className="primary full-width"
                    disabled={busy || !runtime}
                  >
                    {busy
                      ? 'Please wait…'
                      : register
                        ? 'Create account'
                        : 'Sign in →'}
                  </button>
                </form>
                <button
                  className="text-button"
                  onClick={() => {
                    setRegister(!register);
                    setError('');
                  }}
                >
                  {register
                    ? 'Already have an account? Sign in'
                    : 'New here? Create an account'}
                </button>
                {runtime?.demo_mode && (
                  <div className="demo-login">
                    <strong>Explore the offline demo</strong>
                    <p>Two wallets. Three networks. Synthetic balances.</p>
                    <button
                      className="secondary"
                      onClick={() => {
                        setRegister(false);
                        setEmail('demo@walletguard.local');
                        setPassword('WalletGuard-Demo-2026!');
                      }}
                    >
                      Fill demo credentials
                    </button>
                    <small>
                      Defaults can be changed in server configuration.
                    </small>
                  </div>
                )}
              </section>
            </div>
          ) : (
            <>
              <RemoteBoundary>
                <Suspense
                  fallback={<p role="status">Loading security module…</p>}
                >
                  <WalletTools
                    walletConnectProjectId={runtime?.walletconnect_project_id}
                    demoMode={runtime?.demo_mode ?? false}
                    request={request}
                    onWatchlistChange={() =>
                      setWatchlistRevision((value) => value + 1)
                    }
                  />
                </Suspense>
              </RemoteBoundary>
              <RemoteBoundary>
                <Suspense
                  fallback={
                    <section className="panel" role="status">
                      Loading portfolio module…
                    </section>
                  }
                >
                  <Portfolio
                    key={watchlistRevision}
                    request={request}
                    demoMode={runtime?.demo_mode ?? false}
                  />
                </Suspense>
              </RemoteBoundary>
              <TokenTools
                request={request}
                demoMode={runtime?.demo_mode ?? false}
                onChange={() => setWatchlistRevision((value) => value + 1)}
              />
              <Accounting request={request} />
              <TaxReports request={request} />
              <RemoteBoundary>
                <Suspense
                  fallback={<p role="status">Loading alerts module…</p>}
                >
                  <Alerts
                    notify={notifyAlert}
                    request={request}
                    subscribe={subscribe}
                    demoMode={runtime?.demo_mode ?? false}
                  />
                </Suspense>
              </RemoteBoundary>
            </>
          )}
        </main>
        <footer className="page-footer">
          <span>WalletGuard · Public addresses. Private control.</span>
          <a
            href={`${apiOrigin}/docs`}
            target="_blank"
            rel="noopener noreferrer"
          >
            API / Swagger ↗
          </a>
          <span>Ethereum · Polygon · Sepolia</span>
        </footer>
      </div>
    </div>
  );
}
