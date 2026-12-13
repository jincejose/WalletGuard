declare module 'portfolio/Portfolio' {
  import type { ComponentType } from 'react';
  import type { PortfolioProps } from '@walletguard/contracts';
  const Portfolio: ComponentType<PortfolioProps>;
  export default Portfolio;
}
declare module 'security/Security' {
  import type { ComponentType } from 'react';
  import type { ApiRequest } from '@walletguard/contracts';
  const Security: ComponentType<{
    request: ApiRequest;
    demoMode: boolean;
    onWatchlistChange: () => void;
    walletConnectProjectId?: string;
    active?: boolean;
  }>;
  export default Security;
}
declare module 'alerts/Alerts' {
  import type { ComponentType } from 'react';
  import type { AlertsProps } from '@walletguard/contracts';
  const Alerts: ComponentType<AlertsProps>;
  export default Alerts;
}
