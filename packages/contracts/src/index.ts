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
  price_usd: string;
  value_usd: string;
}

export interface Portfolio {
  wallets: Wallet[];
  holdings: Holding[];
  total_value_usd: string;
  simulated: boolean;
  as_of: string;
  coverage: string;
}

export interface RuntimeInfo {
  demo_mode: boolean;
  phase: string;
}

export interface PortfolioProps {
  request: <T>(path: string, init?: RequestInit) => Promise<T>;
  demoMode: boolean;
}
