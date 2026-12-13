export interface User {
  id: string;
  email: string;
}

export interface Session {
  access_token: string;
  refresh_token: string;
  user: User;
}

export interface Wallet {
  id: string;
  address: string;
  label: string;
}

export interface Holding {
  chain_id: number;
  chain: string;
  symbol: string;
  quantity: string;
  price_usd: string | null;
  value_usd: string | null;
  token_address?: string;
  average_buy_price_usd?: string | null;
  net_profit_loss_usd?: string | null;
  accounting_coverage?: string;
}

export interface Portfolio {
  wallets: Wallet[];
  wallet_breakdown: {
    id: string;
    address: string;
    label: string;
    holdings: Holding[];
    total_value_usd: string | null;
    total_is_partial: boolean;
  }[];
  holdings: Holding[];
  total_value_usd: string;
  simulated: boolean;
  as_of: string;
  coverage: string;
  total_is_partial?: boolean;
  networks?: {
    chain_id: number;
    chain: string;
    status: string;
    detail: string;
    block_number: number | null;
    as_of: string;
  }[];
  price_as_of?: string | null;
}

export interface RuntimeInfo {
  demo_mode: boolean;
  phase: string;
  walletconnect_project_id?: string;
}

export interface PortfolioProps {
  request: <T>(path: string, init?: RequestInit) => Promise<T>;
  demoMode: boolean;
}

export type ApiRequest = PortfolioProps['request'];
export interface AlertNotification {
  id: number;
  kind: string;
  message: string;
  read: boolean;
  simulated: boolean;
  created_at: string;
}
export type SubscribeNotifications = (
  onEvent: (event: AlertNotification) => void,
  onStatus: (status: string) => void,
) => () => void;
export interface AlertsProps {
  request: ApiRequest;
  subscribe: SubscribeNotifications;
  demoMode: boolean;
  notify?: (notification: AlertNotification) => Promise<void>;
}

export interface AccountingReport {
  method: string;
  coverage: string;
  trades: {
    id: string;
    chain_id: number;
    token_address: string;
    side: string;
    quantity: string;
    total_usd: string;
    fee_usd: string;
    occurred_at: string;
    cost_basis_usd: string | null;
    realized_gain_usd: string | null;
  }[];
  summary: {
    chain_id: number;
    token_address: string;
    quantity: string;
    remaining_cost_usd: string;
    average_buy_price_usd: string | null;
    realized_gain_usd: string;
  }[];
}

export interface ApprovalReport {
  risk_score?: number;
  verification_status?: string;
  simulated?: boolean;
  chain_id: number;
  owner: string;
  token: string;
  spender: string;
  allowance_raw: string;
  risk: string;
  reasons: string[];
  block_number: number;
  checked_at: string;
  coverage: string;
  revoke_transaction: {
    from: string;
    to: string;
    chainId: string;
    value: string;
    data: string;
  } | null;
}
