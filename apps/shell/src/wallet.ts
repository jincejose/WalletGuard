export interface EvmProvider {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
  on?: (event: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (
    event: string,
    listener: (...args: unknown[]) => void,
  ) => void;
}

declare global {
  interface Window {
    ethereum?: EvmProvider;
  }
}

export const networks = [
  {
    id: 1,
    name: 'Ethereum',
    symbol: 'ETH',
    explorer: 'https://etherscan.io',
    rpc: 'https://ethereum-rpc.publicnode.com',
  },
  {
    id: 137,
    name: 'Polygon',
    symbol: 'POL',
    explorer: 'https://polygonscan.com',
    rpc: 'https://polygon-bor-rpc.publicnode.com',
  },
  {
    id: 11155111,
    name: 'Sepolia',
    symbol: 'ETH',
    explorer: 'https://sepolia.etherscan.io',
    rpc: 'https://ethereum-sepolia-rpc.publicnode.com',
  },
];

export const walletError = (cause: unknown) => {
  if (
    typeof cause === 'object' &&
    cause !== null &&
    'code' in cause &&
    cause.code === 4001
  )
    return 'Request declined in your wallet.';
  return cause instanceof Error ? cause.message : 'Wallet request failed.';
};

export function accountsFrom(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter(
        (item): item is string =>
          typeof item === 'string' && /^0x[a-fA-F0-9]{40}$/.test(item),
      )
    : [];
}

export async function sendSepolia(
  provider: EvmProvider,
  owner: string,
  transaction: Record<string, string>,
): Promise<string> {
  const accounts = accountsFrom(
    await provider.request({ method: 'eth_accounts' }),
  );
  const chain = await provider.request({ method: 'eth_chainId' });
  if (!accounts[0] || accounts[0].toLowerCase() !== owner.toLowerCase())
    throw new Error(
      'Wallet account changed. Reconnect and check the approval again.',
    );
  if (typeof chain !== 'string' || BigInt(chain) !== 11155111n)
    throw new Error('Switch your wallet to Sepolia before signing.');
  if (
    transaction.from.toLowerCase() !== owner.toLowerCase() ||
    transaction.chainId !== '0xaa36a7' ||
    transaction.value !== '0x0'
  )
    throw new Error('Invalid Sepolia transaction.');
  const hash = await provider.request({
    method: 'eth_sendTransaction',
    params: [transaction],
  });
  if (typeof hash !== 'string' || !/^0x[a-fA-F0-9]{64}$/.test(hash))
    throw new Error('Wallet returned an invalid transaction hash.');
  return hash;
}
