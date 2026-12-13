export interface EvmProvider {
  disconnect?: () => Promise<void>;
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
  on?: (event: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (
    event: string,
    listener: (...args: unknown[]) => void,
  ) => void;
}

export async function mobileWallet(
  projectId: string,
  showUri: (uri: string, image: string) => void,
  signal: AbortSignal,
): Promise<EvmProvider> {
  const [{ UniversalProvider }, qr] = await Promise.all([
    import('@walletconnect/universal-provider'),
    import('qrcode'),
  ]);
  const client = await UniversalProvider.init({
    projectId,
    metadata: {
      name: 'WalletGuard',
      description: 'Watch-only portfolio and Sepolia approval guard',
      url: window.location.origin,
      icons: [],
    },
  });
  client.on('display_uri', (uri: string) => {
    void qr.toDataURL(uri).then((image) => showUri(uri, image));
  });
  const session = await Promise.race([
    client.connect({
      optionalNamespaces: {
        eip155: {
          chains: ['eip155:1', 'eip155:137', 'eip155:11155111'],
          methods: [
            'eth_accounts',
            'eth_chainId',
            'eth_estimateGas',
            'eth_gasPrice',
            'eth_getBalance',
            'eth_sendTransaction',
            'wallet_switchEthereumChain',
          ],
          events: ['accountsChanged', 'chainChanged'],
          rpcMap: Object.fromEntries(
            networks.map((network) => [network.id, network.rpc]),
          ),
        },
      },
    }),
    new Promise<never>((_, reject) =>
      signal.addEventListener(
        'abort',
        () => {
          void client.disconnect().catch(() => undefined);
          reject(new Error('WalletConnect cancelled.'));
        },
        { once: true },
      ),
    ),
  ]);
  let chain = session?.namespaces.eip155.accounts[0]?.split(':')[1] ?? '1';
  const accounts = () =>
    (client.session?.namespaces.eip155.accounts ?? [])
      .filter((account) => account.split(':')[1] === chain)
      .map((account) => account.split(':')[2]);
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  const emit = (event: string, value: unknown) =>
    listeners.get(event)?.forEach((listener) => listener(value));
  client.on('accountsChanged', () => emit('accountsChanged', accounts()));
  client.on('chainChanged', (value: unknown) => {
    const part = String(value).split(':').pop()!;
    chain = String(BigInt(part));
    emit('chainChanged', `0x${BigInt(chain).toString(16)}`);
  });
  client.on('disconnect', () => emit('disconnect', null));
  return {
    disconnect: () => client.disconnect(),
    on: (event, listener) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(listener);
    },
    removeListener: (event, listener) => {
      listeners.get(event)?.delete(listener);
    },
    request: async (args) => {
      if (
        args.method === 'eth_accounts' ||
        args.method === 'eth_requestAccounts'
      )
        return accounts();
      if (args.method === 'eth_chainId')
        return `0x${BigInt(chain).toString(16)}`;
      const result = await client.request(args, `eip155:${chain}`);
      if (args.method === 'wallet_switchEthereumChain') {
        const next = (args.params?.[0] as { chainId: string }).chainId;
        chain = String(BigInt(next));
        emit('chainChanged', next);
      }
      return result;
    },
  };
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

export interface SepoliaFeeEstimate {
  gas_limit: string;
  gas_price_gwei: string;
  fee_eth: string;
  balance_eth: string;
  has_balance: boolean;
  sufficient_balance: boolean;
}

function rpcBigInt(value: unknown, label: string): bigint {
  if (typeof value !== 'string' || !/^0x[0-9a-fA-F]+$/.test(value))
    throw new Error(`Wallet could not estimate ${label}.`);
  return BigInt(value);
}

function formatUnits(value: bigint, decimals: number, places: number) {
  const base = 10n ** BigInt(decimals);
  const whole = value / base;
  const fraction = (value % base)
    .toString()
    .padStart(decimals, '0')
    .slice(0, places)
    .replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

export async function estimateSepoliaFee(
  provider: EvmProvider,
  owner: string,
  transaction: Record<string, string>,
): Promise<SepoliaFeeEstimate> {
  const accounts = accountsFrom(
    await provider.request({ method: 'eth_accounts' }),
  );
  const chain = await provider.request({ method: 'eth_chainId' });
  if (!accounts[0] || accounts[0].toLowerCase() !== owner.toLowerCase())
    throw new Error(
      'Wallet account changed. Reconnect before reviewing this transaction.',
    );
  if (typeof chain !== 'string' || BigInt(chain) !== 11155111n)
    throw new Error(
      'Switch your wallet to Sepolia to estimate this transaction.',
    );
  if (
    transaction.from.toLowerCase() !== owner.toLowerCase() ||
    transaction.chainId !== '0xaa36a7' ||
    transaction.value !== '0x0'
  )
    throw new Error('Invalid Sepolia transaction.');

  const [gasRaw, gasPriceRaw, balanceRaw] = await Promise.all([
    provider.request({ method: 'eth_estimateGas', params: [transaction] }),
    provider.request({ method: 'eth_gasPrice' }),
    provider.request({
      method: 'eth_getBalance',
      params: [owner, 'latest'],
    }),
  ]);
  const gas = rpcBigInt(gasRaw, 'the transaction gas limit');
  const gasPrice = rpcBigInt(gasPriceRaw, 'the current gas price');
  const balance = rpcBigInt(balanceRaw, 'your Sepolia ETH balance');
  const fee = gas * gasPrice;
  return {
    gas_limit: gas.toString(),
    gas_price_gwei: formatUnits(gasPrice, 9, 6),
    fee_eth: formatUnits(fee, 18, 10),
    balance_eth: formatUnits(balance, 18, 10),
    has_balance: balance > 0n,
    sufficient_balance: balance >= fee,
  };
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
  const estimate = await estimateSepoliaFee(provider, owner, transaction);
  if (!estimate.has_balance)
    throw new Error(
      'This Sepolia wallet has 0 ETH, so it cannot pay transaction gas. Get Sepolia test ETH from a faucet, then retry. No transaction was sent.',
    );
  if (!estimate.sufficient_balance)
    throw new Error(
      `Insufficient Sepolia ETH for estimated gas (${estimate.fee_eth} ETH). No transaction was sent.`,
    );
  const hash = await provider.request({
    method: 'eth_sendTransaction',
    params: [transaction],
  });
  if (typeof hash !== 'string' || !/^0x[a-fA-F0-9]{64}$/.test(hash))
    throw new Error('Wallet returned an invalid transaction hash.');
  return hash;
}
