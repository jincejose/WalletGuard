import {
  Component,
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import type { RuntimeInfo, Session } from '@walletguard/contracts';
import Accounting from './Accounting';
import TokenTools from './TokenTools';
import TaxReports from './TaxReports';
import Assistant from './Assistant';
import { notificationStream } from './stream';
import { apiOrigin } from './apiOrigin';
import { enableNotifications, notifyAlert } from './mobile';
import Icon from './Icon';

const Portfolio = lazy(() => import('portfolio/Portfolio'));
const WalletTools = lazy(() => import('security/Security'));
const Alerts = lazy(() => import('alerts/Alerts'));

const navigation = [
  { id: 'portfolio', label: 'Portfolio', icon: 'overview' },
  { id: 'approval-guard', label: 'Approval Guard', icon: 'shield' },
  { id: 'accounting', label: 'Accounting', icon: 'ledger' },
  { id: 'tax', label: 'Tax reports', icon: 'report' },
  { id: 'assistant', label: 'AI Assistant', icon: 'assistant' },
  { id: 'alerts', label: 'Alerts', icon: 'bell' },
] as const;
type SectionId = (typeof navigation)[number]['id'];

interface WalletConnectionState {
  account: string;
  chain_id: string;
  provider: string;
}

function currentSection() {
  return (
    navigation.find((item) => item.id === window.location.hash.slice(1))?.id ??
    'portfolio'
  );
}

function SectionHeading({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description: string;
}) {
  return (
    <header className="section-page-heading">
      <div className="eyebrow">{eyebrow}</div>
      <h1>{title}</h1>
      <p>{description}</p>
    </header>
  );
}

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
  const [activeSection, setActiveSection] = useState(currentSection);
  const mainRef = useRef<HTMLElement | null>(null);
  const refreshingSession = useRef(false);
  const authenticatedUserId = session?.user.id;
  const [notificationStatus, setNotificationStatus] = useState(
    'Enable notifications',
  );
  const [walletConnection, setWalletConnection] =
    useState<WalletConnectionState | null>(null);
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

  useEffect(() => {
    if (!session) return;
    let disposed = false;
    let lastRefresh = Date.now();
    const refreshSession = async () => {
      if (refreshingSession.current) return;
      refreshingSession.current = true;
      try {
        const response = await fetch(`${apiOrigin}/api/v1/auth/refresh`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${session.refresh_token}` },
        });
        if (!response.ok)
          throw new Error('Session refresh expired. Sign in again.');
        const next = (await response.json()) as Session;
        if (!disposed) {
          lastRefresh = Date.now();
          setSession(next);
        }
      } catch (cause) {
        if (!disposed) {
          setSession(null);
          setError(
            cause instanceof Error
              ? cause.message
              : 'Session expired. Sign in again.',
          );
        }
      } finally {
        refreshingSession.current = false;
      }
    };
    const interval = window.setInterval(
      () => void refreshSession(),
      12 * 60 * 1000,
    );
    const onVisibility = () => {
      if (
        document.visibilityState === 'visible' &&
        Date.now() - lastRefresh >= 12 * 60 * 1000
      )
        void refreshSession();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      disposed = true;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [session]);

  useEffect(() => {
    const update = () => setActiveSection(currentSection());
    window.addEventListener('hashchange', update);
    window.addEventListener('popstate', update);
    return () => {
      window.removeEventListener('hashchange', update);
      window.removeEventListener('popstate', update);
    };
  }, []);

  useEffect(() => {
    const updateWallet = (event: Event) => {
      const detail = (event as CustomEvent<WalletConnectionState | null>)
        .detail;
      setWalletConnection(detail?.account && detail.chain_id ? detail : null);
    };
    window.addEventListener('walletguard:wallet-connection', updateWallet);
    return () =>
      window.removeEventListener('walletguard:wallet-connection', updateWallet);
  }, []);

  useEffect(() => {
    if (!authenticatedUserId) return;
    mainRef.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [activeSection, authenticatedUserId]);

  function navigate(event: MouseEvent<HTMLAnchorElement>, section: SectionId) {
    if (
      event.button !== 0 ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    if (window.location.hash !== `#${section}`)
      window.history.pushState(null, '', `#${section}`);
    setActiveSection(section);
    if (authenticatedUserId) {
      mainRef.current?.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }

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
    <div className={`app-layout ${session ? 'authenticated' : 'signed-out'}`}>
      {session && (
        <aside className="sidebar">
          <a
            className="brand"
            href="#portfolio"
            aria-label="WalletGuard home"
            onClick={(event) => navigate(event, 'portfolio')}
          >
            <span className="brand-icon">
              <Icon name="shield" />
            </span>
            <span>
              WalletGuard<small>CLARITY. WITHOUT COMPROMISE.</small>
            </span>
          </a>
          <div className="nav-label">YOUR WORKSPACE</div>
          <nav aria-label="Main navigation">
            {navigation.map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                onClick={(event) => navigate(event, item.id)}
                className={`nav-item ${activeSection === item.id ? 'active' : ''}`}
                aria-current={activeSection === item.id ? 'page' : undefined}
              >
                <Icon name={item.icon} />
                <span>{item.label}</span>
                {activeSection === item.id && (
                  <span className="nav-indicator" />
                )}
              </a>
            ))}
          </nav>
          <div className="sidebar-note">
            <span className="sidebar-note-icon">
              <Icon name="lock" />
            </span>
            <strong>Watch-only by design</strong>
            <p>Public addresses only. Your wallet stays in your control.</p>
          </div>
          {session && (
            <div className="account-card">
              <span className="account-avatar">
                {session.user.email.slice(0, 2).toUpperCase()}
              </span>
              <div>
                <strong>Your workspace</strong>
                <span title={session.user.email}>{session.user.email}</span>
              </div>
            </div>
          )}
          <div className="sidebar-footer">
            <span className="status-dot" /> WALLETGUARD <span>V1.0</span>
          </div>
        </aside>
      )}

      <div className="workspace">
        <header className="topbar">
          {!session && (
            <a
              className="brand auth-brand"
              href="#portfolio"
              aria-label="WalletGuard home"
              onClick={(event) => navigate(event, 'portfolio')}
            >
              <span className="brand-icon">
                <Icon name="shield" />
              </span>
              <span>
                WalletGuard<small>CLARITY. WITHOUT COMPROMISE.</small>
              </span>
            </a>
          )}
          {session && (
            <>
              <span className="breadcrumb">
                Workspace <span>/</span>{' '}
                <strong>
                  {session
                    ? (navigation.find((item) => item.id === activeSection)
                        ?.label ?? 'Portfolio')
                    : register
                      ? 'Create account'
                      : 'Sign in'}
                </strong>
              </span>
            </>
          )}
          <div className="header-actions">
            {runtime && session && (
              <span className="badge">
                <span className="status-dot" />
                {runtime.demo_mode
                  ? 'LIVE + DEMO MODES'
                  : 'LIVE BLOCKCHAIN READS'}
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
                <Icon name="bell" />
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

        <main ref={mainRef} tabIndex={-1}>
          {runtimeError && (
            <div className="error" role="alert">
              {runtimeError}
            </div>
          )}
          {!session ? (
            <div className="landing-page">
              <section className="login-layout" id="company">
                <div className="intro">
                  <div className="intro-pill">
                    <span className="status-dot" /> WELCOME TO YOUR WALLET
                  </div>
                  <h1>
                    Jump start
                    <br />
                    <span className="hero-highlight">your crypto</span>
                    <br />
                    portfolio.
                  </h1>
                  <p>
                    One clear view of your wallets, assets and approvals.
                    Explore your crypto portfolio while your keys stay yours.
                  </p>
                  <a className="hero-cta" href="#login">
                    Get Started <Icon name="arrow" />
                  </a>
                </div>
                <div className="hero-art" aria-hidden="true">
                  <div className="hero-art-orbit" />
                  <img src="/images/walletguard-hero.png" alt="" />
                  <span className="hero-art-caption">
                    YOUR WALLET. YOUR CONTROL.
                  </span>
                </div>
              </section>

              <section className="landing-story" id="work">
                <div className="story-art" aria-hidden="true">
                  <div className="story-coin story-coin-one">?</div>
                  <div className="story-coin story-coin-two">?</div>
                  <div className="story-grid-line" />
                </div>
                <div className="story-copy" id="services">
                  <div className="eyebrow">A CLEARER KIND OF CRYPTO</div>
                  <h2>Built around your wallet.</h2>
                  <p>
                    Follow supported networks, understand token permissions and
                    keep a careful record of your portfolio in one place.
                  </p>
                  <div className="story-links">
                    <span>
                      <Icon name="overview" /> Live portfolio
                    </span>
                    <span>
                      <Icon name="shield" /> Approval insights
                    </span>
                    <span>
                      <Icon name="report" /> Accounting and tax
                    </span>
                  </div>
                  <div className="scope-note" id="blog">
                    Watch-only by design. Wallet signatures stay in your own
                    connected wallet.
                  </div>
                </div>
              </section>

              <section className="auth-entry" id="login">
                <div className="auth-entry-copy">
                  <div className="eyebrow">YOUR ONCHAIN WORKSPACE</div>
                  <h2>See the whole picture.</h2>
                  <p>Sign in to keep exploring your wallets and approvals.</p>
                </div>
                <section className="panel login-panel">
                  <div className="login-heading-icon">
                    <Icon name="lock" />
                  </div>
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
                        ? 'Please wait'
                        : register
                          ? 'Create account'
                          : 'Sign in'}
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
                </section>
              </section>
            </div>
          ) : (
            <>
              {/* Keep mounted views resident so wallet sessions, drafts and SSE survive navigation. */}
              <div
                className="workspace-view"
                data-workspace-section="portfolio"
                role="region"
                aria-label="Portfolio section"
                hidden={activeSection !== 'portfolio'}
              >
                <section className="workspace-hero">
                  <div>
                    <div className="eyebrow">
                      A LITTLE PERSPECTIVE GOES A LONG WAY
                    </div>
                    <h1>
                      Your onchain
                      <br />
                      <span>command center.</span>
                    </h1>
                    <p>
                      Your assets, permissions and activity.
                      <br />
                      Connected in one watch-only workspace.
                    </p>
                    <div className="hero-links">
                      <a
                        href="#approval-guard"
                        onClick={(event) => navigate(event, 'approval-guard')}
                      >
                        Review permissions <Icon name="arrow" />
                      </a>
                      <a
                        href="#alerts"
                        onClick={(event) => navigate(event, 'alerts')}
                      >
                        Explore alerts <Icon name="arrow" />
                      </a>
                    </div>
                  </div>
                  <div className="network-art" aria-hidden="true">
                    <div className="orbit orbit-outer" />
                    <div className="orbit orbit-inner" />
                    <span className="orbit-node orbit-eth">Ξ</span>
                    <span className="orbit-node orbit-pol">P</span>
                    <span className="orbit-node orbit-sep">S</span>
                    <span className="orbit-center">
                      <Icon name="shield" />
                    </span>
                    <span className="orbit-caption">
                      YOUR WALLET. YOUR CONTROL.
                    </span>
                  </div>
                </section>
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
              </div>
              <div
                className="workspace-view"
                data-workspace-section="approval-guard"
                role="region"
                aria-label="Approval Guard section"
                hidden={activeSection !== 'approval-guard'}
              >
                <SectionHeading
                  eyebrow="PERMISSION INTELLIGENCE"
                  title="Approval Guard"
                  description="Connect your wallet, review token permissions and manage supported Sepolia approvals."
                />
                <RemoteBoundary>
                  <Suspense
                    fallback={<p role="status">Loading security module…</p>}
                  >
                    <WalletTools
                      active={activeSection === 'approval-guard'}
                      walletConnectProjectId={runtime?.walletconnect_project_id}
                      demoMode={runtime?.demo_mode ?? false}
                      request={request}
                      onWatchlistChange={() =>
                        setWatchlistRevision((value) => value + 1)
                      }
                    />
                  </Suspense>
                </RemoteBoundary>
              </div>
              <div
                className="workspace-view"
                data-workspace-section="accounting"
                role="region"
                aria-label="Accounting section"
                hidden={activeSection !== 'accounting'}
              >
                <SectionHeading
                  eyebrow="EVERY TRADE, ACCOUNTED FOR"
                  title="Accounting"
                  description="Record acquisitions and sales, review your cost basis and export your FIFO ledger."
                />
                <Accounting request={request} />
                <a
                  className="section-shortcut"
                  href="#tax"
                  onClick={(event) => navigate(event, 'tax')}
                >
                  Go to year-end tax reports <Icon name="arrow" />
                </a>
              </div>
              <div
                className="workspace-view"
                data-workspace-section="tax"
                role="region"
                aria-label="Tax reports section"
                hidden={activeSection !== 'tax'}
              >
                <SectionHeading
                  eyebrow="READY WHEN YOU NEED IT"
                  title="Tax reports"
                  description="Create year-end FIFO reports from your recorded trades, then download CSV or ERP payloads."
                />
                <TaxReports request={request} />
                <a
                  className="section-shortcut"
                  href="#accounting"
                  onClick={(event) => navigate(event, 'accounting')}
                >
                  Manage your acquisition ledger <Icon name="arrow" />
                </a>
              </div>
              <div
                className="workspace-view"
                data-workspace-section="assistant"
                role="region"
                aria-label="AI Assistant section"
                hidden={activeSection !== 'assistant'}
              >
                <SectionHeading
                  eyebrow="YOUR WALLETGUARD COPILOT"
                  title="AI Assistant"
                  description="Ask questions across your wallets, balances, approvals, alerts, activity and accounting. WalletGuard data coverage stays explicit."
                />
                <Assistant
                  request={request}
                  active={activeSection === 'assistant'}
                  connection={walletConnection}
                />
              </div>
              <div
                className="workspace-view"
                data-workspace-section="alerts"
                role="region"
                aria-label="Alerts section"
                hidden={activeSection !== 'alerts'}
              >
                <SectionHeading
                  eyebrow="STAY ONE STEP INFORMED"
                  title="Alerts"
                  description="Manage your rules, follow incoming notifications and inspect the event pipeline."
                />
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
              </div>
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
