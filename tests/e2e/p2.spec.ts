import { expect, test, type Page } from '@playwright/test';
import { fillDemoCredentials, openSection } from './navigation';

async function register(page: Page) {
  await page.goto('/');
  await page
    .getByRole('button', { name: 'New here? Create an account' })
    .click();
  await page
    .getByLabel('Email address')
    .fill(
      `p2-${Date.now()}-${Math.random().toString(16).slice(2)}@example.com`,
    );
  await page.getByLabel('App password').fill('p2-browser-password!');
  await page
    .getByRole('button', { name: 'Create account', exact: true })
    .click();
  await expect(page.getByTestId('portfolio-remote')).toBeVisible();
}

test('browser wallet connection, network switch, explicit Sepolia signing and disconnect', async ({
  page,
}) => {
  // Injected test wallet only: this does not prove a real wallet signed or broadcast anything.
  await page.addInitScript(() => {
    let chain = '0x1';
    let switchAttempts = 0;
    let receipts = 0;
    const account = `0x${'4'.repeat(40)}`;
    const listeners: Record<string, ((...args: unknown[]) => void)[]> = {};
    const state = window as unknown as { ethereum: unknown; sent: unknown[] };
    state.sent = [];
    state.ethereum = {
      on: (name: string, callback: (...args: unknown[]) => void) => {
        (listeners[name] ??= []).push(callback);
      },
      removeListener: (
        name: string,
        callback: (...args: unknown[]) => void,
      ) => {
        listeners[name] = listeners[name]?.filter((item) => item !== callback);
      },
      request: async ({
        method,
        params,
      }: {
        method: string;
        params?: Record<string, string>[];
      }) => {
        if (method === 'eth_requestAccounts' || method === 'eth_accounts')
          return [account];
        if (method === 'eth_chainId') return chain;
        if (method === 'eth_getBalance') return '0xde0b6b3a7640000';
        if (method === 'wallet_switchEthereumChain') {
          if (switchAttempts++ === 0) throw { code: 4902 };
          chain = params![0].chainId;
          listeners.chainChanged?.forEach((callback) => callback(chain));
          return null;
        }
        if (method === 'wallet_addEthereumChain') return null;
        if (method === 'eth_sendTransaction') {
          state.sent.push(params![0]);
          return `0x${'a'.repeat(64)}`;
        }
        if (method === 'eth_getTransactionReceipt') {
          receipts++;
          return receipts === 1
            ? null
            : { status: receipts === 2 ? '0x0' : '0x1' };
        }
        throw new Error(`Unexpected method ${method}`);
      },
    };
  });
  await register(page);
  await openSection(page, 'approval-guard');
  await page
    .getByRole('button', { name: 'Connect wallet', exact: true })
    .click();
  await expect(page.getByText('Connected network: Ethereum')).toBeVisible();
  await expect(
    page.getByRole('button', {
      name: 'Send Sepolia self-test (0 ETH)',
      exact: true,
    }),
  ).toBeDisabled();
  await page.getByRole('button', { name: 'Watch connected address' }).click();
  await openSection(page, 'portfolio');
  await expect(
    page
      .getByRole('region', { name: 'Portfolio section' })
      .getByText('Connected browser wallet', { exact: true })
      .first(),
  ).toBeVisible();
  await openSection(page, 'approval-guard');
  await expect(page.getByText('Connected network: Ethereum')).toBeVisible();
  await page.getByRole('button', { name: 'Switch network' }).click();
  await expect(page.getByText('Connected network: Sepolia')).toBeVisible();
  await page
    .getByRole('button', {
      name: 'Send Sepolia self-test (0 ETH)',
      exact: true,
    })
    .click();
  await expect(
    page.getByText('Transaction submitted, not yet confirmed.', {
      exact: false,
    }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => (window as unknown as { sent: unknown[] }).sent),
  ).toEqual([
    {
      from: `0x${'4'.repeat(40)}`,
      to: `0x${'4'.repeat(40)}`,
      value: '0x0',
      data: '0x',
      chainId: '0xaa36a7',
    },
  ]);
  await page.getByRole('button', { name: 'Check transaction receipt' }).click();
  await expect(
    page.getByText('Transaction is still pending.', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Check transaction receipt' }).click();
  await expect(
    page.getByText('Transaction reverted. No successful execution.', {
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Check transaction receipt' }).click();
  await expect(
    page.getByText('Transaction confirmed successfully on Sepolia.', {
      exact: false,
    }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Uniswap ↗' })).toHaveAttribute(
    'href',
    'https://app.uniswap.org/',
  );
  const owner = `0x${'4'.repeat(40)}`;
  const token = `0x${'b'.repeat(40)}`;
  const spender = `0x${'c'.repeat(40)}`;
  const transaction = {
    from: owner,
    to: token,
    chainId: '0xaa36a7',
    value: '0x0',
    data: `0x095ea7b3${spender.slice(2).padStart(64, '0')}${'0'.repeat(64)}`,
  };
  // Stub the allowance response to exercise the UI signing hand-off; RPC/calldata are separately tested in pytest.
  await page.route('**/api/v1/approvals/check', (route) =>
    route.fulfill({
      json: {
        owner,
        chain_id: 11155111,
        token,
        spender,
        allowance_raw: '1000',
        risk: 'high',
        risk_score: 85,
        reasons: ['Intercepted test allowance'],
        block_number: 1,
        checked_at: new Date().toISOString(),
        coverage: 'Test allowance response, not a real chain read.',
        revoke_transaction: transaction,
      },
    }),
  );
  await page
    .getByRole('combobox', { name: 'Approval owner', exact: true })
    .selectOption({ label: `Connected browser wallet · ${owner}` });
  await page
    .getByRole('textbox', { name: 'Token contract', exact: true })
    .fill(token);
  await page
    .getByRole('textbox', { name: 'Spender address', exact: true })
    .fill(spender);
  await page
    .getByRole('button', { name: 'Check live approval', exact: true })
    .click();
  await page
    .getByRole('button', {
      name: 'Revoke on Sepolia (set allowance to 0)',
      exact: true,
    })
    .click();
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { sent: unknown[] }).sent.length,
      ),
    )
    .toBe(2);
  expect(
    await page.evaluate(
      () => (window as unknown as { sent: unknown[] }).sent[1],
    ),
  ).toEqual(transaction);
  await page
    .getByRole('button', { name: 'Disconnect wallet', exact: true })
    .click();
  await expect(
    page.getByRole('button', { name: 'Connect wallet', exact: true }),
  ).toBeVisible();
});

test('manual acquisitions, sale FIFO gain and downloadable CSV', async ({
  page,
}) => {
  await register(page);
  await openSection(page, 'accounting');
  const add = async (
    side: string,
    quantity: string,
    total: string,
    date: string,
  ) => {
    await page.getByLabel('Trade side').selectOption(side);
    await page.getByLabel('Trade quantity').fill(quantity);
    await page.getByLabel('Gross amount USD').fill(total);
    await page.getByLabel('Trade date').fill(date);
    await page
      .getByRole('button', { name: 'Record trade', exact: true })
      .click();
  };
  await add('buy', '2', '200', '2025-01-01T12:00:00');
  await expect(
    page.getByText('Average buy price: $100', { exact: false }),
  ).toBeVisible();
  await add('sell', '1', '150', '2025-02-01T12:00:00');
  await expect(
    page.getByText('Realized gain/loss: $50', { exact: false }),
  ).toBeVisible();
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export FIFO CSV' }).click();
  expect((await downloaded).suggestedFilename()).toBe(
    'walletguard-fifo-usd.csv',
  );
  await openSection(page, 'tax');
  await page.getByLabel('Tax year', { exact: true }).fill('2025');
  await page.getByRole('button', { name: 'Generate year-end report' }).click();
  await expect(
    page.getByText('Saved 2025 FIFO report.', { exact: false }),
  ).toBeVisible();
  const taxDownload = page.waitForEvent('download');
  await page
    .getByRole('button', { name: 'Download 2025 CSV', exact: true })
    .click();
  expect((await taxDownload).suggestedFilename()).toBe(
    'walletguard-2025-fifo.csv',
  );
  const erpDownload = page.waitForEvent('download');
  await page
    .getByRole('button', { name: 'Download 2025 ERP payload', exact: true })
    .click();
  expect((await erpDownload).suggestedFilename()).toBe(
    'walletguard-2025-erp.json',
  );
  await openSection(page, 'accounting');
  await page
    .getByRole('button', { name: 'Delete sell 1', exact: true })
    .click();
  await expect(
    page.getByRole('button', { name: 'Delete sell 1', exact: true }),
  ).toHaveCount(0);
});

test('missing browser wallet gives an actionable error', async ({ page }) => {
  await register(page);
  await openSection(page, 'approval-guard');
  await page
    .getByRole('button', { name: 'Connect wallet', exact: true })
    .click();
  await expect(
    page
      .getByRole('alert')
      .filter({ hasText: 'Install or enable an Ethereum browser wallet' }),
  ).toBeVisible();
});

test('offline approval discovery, review and gas controls remain labelled', async ({
  page,
}) => {
  await page.goto('/');
  await fillDemoCredentials(page);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await openSection(page, 'approval-guard');
  await page
    .getByLabel('Discovery owner')
    .selectOption({ label: `Demo savings · 0x${'1'.repeat(40)}` });
  await page.getByLabel('Discovery data').selectOption('demo');
  await page
    .getByRole('button', { name: 'Discover approvals', exact: true })
    .click();
  await expect(page.getByText('SIMULATED · HIGH · score 85/100')).toBeVisible();
  await page
    .getByRole('button', { name: 'Review approval', exact: true })
    .click();
  await expect(page.getByText('Risk: HIGH')).toBeVisible();
  await expect(
    page.getByRole('button', {
      name: 'Revoke on Sepolia (set allowance to 0)',
    }),
  ).toHaveCount(0);
  await openSection(page, 'portfolio');
  await page
    .getByRole('combobox', { name: 'Gas data', exact: true })
    .selectOption('demo');
  await page
    .getByRole('button', { name: 'Refresh gas fees', exact: true })
    .click();
  await expect(
    page.getByText('Ethereum: 12 gwei', { exact: true }),
  ).toBeVisible();
});

test('signing rechecks the current wallet account and chain and handles rejection', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const owner = `0x${'5'.repeat(40)}`;
    const state = window as unknown as {
      ethereum: unknown;
      walletMode: string;
      sendCount: number;
    };
    state.walletMode = 'normal';
    state.sendCount = 0;
    state.ethereum = {
      request: async ({ method }: { method: string }) => {
        if (method === 'eth_requestAccounts') return [owner];
        if (method === 'eth_accounts')
          return [
            state.walletMode === 'account' ? `0x${'6'.repeat(40)}` : owner,
          ];
        if (method === 'eth_chainId')
          return state.walletMode === 'chain' ? '0x1' : '0xaa36a7';
        if (method === 'eth_getBalance') return '0xde0b6b3a7640000';
        if (method === 'eth_sendTransaction') {
          state.sendCount++;
          throw { code: 4001 };
        }
        throw new Error(method);
      },
    };
  });
  await register(page);
  await openSection(page, 'approval-guard');
  await page
    .getByRole('button', { name: 'Connect wallet', exact: true })
    .click();
  const send = page.getByRole('button', {
    name: 'Send Sepolia self-test (0 ETH)',
    exact: true,
  });
  await page.evaluate(() => {
    (window as unknown as { walletMode: string }).walletMode = 'account';
  });
  await send.click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Wallet account changed' }),
  ).toBeVisible();
  await page.evaluate(() => {
    (window as unknown as { walletMode: string }).walletMode = 'chain';
  });
  await send.click();
  await expect(
    page
      .getByRole('alert')
      .filter({ hasText: 'Switch your wallet to Sepolia before signing' }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => (window as unknown as { sendCount: number }).sendCount,
    ),
  ).toBe(0);
  await page.evaluate(() => {
    (window as unknown as { walletMode: string }).walletMode = 'normal';
  });
  await send.click();
  await expect(
    page
      .getByRole('alert')
      .filter({ hasText: 'Request declined in your wallet' }),
  ).toBeVisible();
});

test('demo mode requires a connected wallet for Sepolia self-test', async ({
  page,
}) => {
  await register(page);
  await openSection(page, 'approval-guard');
  await expect(
    page.getByRole('button', { name: 'Connect wallet', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', {
      name: 'Run Sepolia self-test (demo)',
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('button', {
      name: 'Check wallet & balance (no transaction)',
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('button', {
      name: 'Send Sepolia self-test (0 ETH)',
      exact: true,
    }),
  ).toHaveCount(0);
});
