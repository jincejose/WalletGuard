import { expect, test, type Page } from '@playwright/test';
import { openSection } from './navigation';

const owner = `0x${'4'.repeat(40)}`;
const spenderA = `0x${'b'.repeat(40)}`;
const spenderB = `0x${'d'.repeat(40)}`;
const registryAddress = `0x${'c'.repeat(40)}`;

async function register(page: Page) {
  await page.goto('/');
  await page
    .getByRole('button', { name: 'New here? Create an account' })
    .click();
  await page
    .getByLabel('Email address')
    .fill(
      `button-audit-${Date.now()}-${Math.random().toString(16).slice(2)}@example.com`,
    );
  await page.getByLabel('App password').fill('button-audit-password!');
  await page
    .getByRole('button', { name: 'Create account', exact: true })
    .click();
  await expect(page.getByTestId('portfolio-remote')).toBeVisible();
}

async function registryFixture(page: Page) {
  // Browser control fixture only: no real wallet signature or public transaction.
  await page.addInitScript(() => {
    const state = window as unknown as {
      ethereum: unknown;
      auditTransactions: Record<string, string>[];
    };
    state.auditTransactions = [];
    state.ethereum = {
      request: async ({
        method,
        params,
      }: {
        method: string;
        params?: Record<string, string>[];
      }) => {
        if (method === 'eth_accounts' || method === 'eth_requestAccounts')
          return [`0x${'4'.repeat(40)}`];
        if (method === 'eth_chainId') return '0xaa36a7';
        if (method === 'eth_getBalance') return '0xde0b6b3a7640000';
        if (method === 'eth_sendTransaction') {
          state.auditTransactions.push(params![0]);
          return `0x${state.auditTransactions.length.toString(16).padStart(64, '0')}`;
        }
        throw new Error(`Unexpected wallet request: ${method}`);
      },
    };
  });
  await page.route('**/api/v1/registry', (route) =>
    route.fulfill({
      json: {
        data: {
          local: { status: 'not_deployed', chain_id: 31337 },
          sepolia: {
            status: 'verified',
            chain_id: 11155111,
            address: registryAddress,
          },
          compiler_version: 'intercepted browser fixture',
        },
      },
    }),
  );
  await register(page);
  await openSection(page, 'approval-guard');
  await page
    .getByRole('button', { name: 'Connect wallet', exact: true })
    .click();
  return page.getByTestId('registry-panel');
}

test('registry read/block/unblock and receipt buttons handle pending, confirmed and reverted updates', async ({
  page,
}) => {
  const preferences = new Map<string, boolean>();
  let update: { spender: string; blocked: boolean } | null = null;
  let receiptState = 'pending';
  await page.route('**/api/v1/registry/spender?*', (route) => {
    const spender = new URL(route.request().url()).searchParams.get('spender')!;
    return route.fulfill({
      json: {
        data: {
          status: 'verified',
          owner,
          spender,
          address: registryAddress,
          blocked: preferences.get(spender) ?? false,
        },
      },
    });
  });
  await page.route(
    '**/api/v1/registry/preference-transaction',
    async (route) => {
      const data = route.request().postDataJSON() as {
        owner: string;
        spender: string;
        blocked: boolean;
      };
      expect(data.owner).toBe(owner);
      update = { spender: data.spender, blocked: data.blocked };
      await route.fulfill({
        json: {
          data: {
            from: owner,
            to: registryAddress,
            chainId: '0xaa36a7',
            value: '0x0',
            data: `0xf1d54a01${data.spender.slice(2).padStart(64, '0')}${(data.blocked ? '1' : '0').padStart(64, '0')}`,
          },
        },
      });
    },
  );
  await page.route('**/api/v1/registry/receipts/*', (route) => {
    if (receiptState === 'confirmed' && update)
      preferences.set(update.spender, update.blocked);
    return route.fulfill({ json: { data: { state: receiptState } } });
  });
  const panel = await registryFixture(page);
  await panel.getByLabel('Registry spender address').fill(spenderA);
  await panel
    .getByRole('button', { name: 'Read Sepolia preference', exact: true })
    .click();
  await expect(
    panel.getByRole('status').filter({ hasText: 'On-chain preference' }),
  ).toContainText('Not blocked');
  await panel
    .getByRole('button', { name: 'Block spender on Sepolia', exact: true })
    .click();
  await panel
    .getByRole('button', { name: 'Check registry transaction', exact: true })
    .click();
  await expect(
    panel.getByText('Registry transaction is still pending.', { exact: true }),
  ).toBeVisible();
  receiptState = 'confirmed';
  await panel
    .getByRole('button', { name: 'Check registry transaction', exact: true })
    .click();
  await panel
    .getByRole('button', { name: 'Read Sepolia preference', exact: true })
    .click();
  await expect(
    panel.getByRole('status').filter({ hasText: 'On-chain preference' }),
  ).toContainText(': Blocked.');
  await panel
    .getByRole('button', { name: 'Unblock spender on Sepolia', exact: true })
    .click();
  await panel
    .getByRole('button', { name: 'Check registry transaction', exact: true })
    .click();
  await panel
    .getByRole('button', { name: 'Read Sepolia preference', exact: true })
    .click();
  await expect(
    panel.getByRole('status').filter({ hasText: 'On-chain preference' }),
  ).toContainText('Not blocked');
  receiptState = 'reverted';
  await panel
    .getByRole('button', { name: 'Block spender on Sepolia', exact: true })
    .click();
  await panel
    .getByRole('button', { name: 'Check registry transaction', exact: true })
    .click();
  await expect(
    panel.getByText('Registry transaction reverted. No successful execution.', {
      exact: true,
    }),
  ).toBeVisible();
  await panel
    .getByRole('button', { name: 'Read Sepolia preference', exact: true })
    .click();
  await expect(
    panel.getByRole('status').filter({ hasText: 'On-chain preference' }),
  ).toContainText('Not blocked');
  const sent = await page.evaluate(
    () =>
      (window as unknown as { auditTransactions: Record<string, string>[] })
        .auditTransactions,
  );
  expect(sent).toHaveLength(3);
  expect(sent.map((transaction) => transaction.data.slice(-64))).toEqual([
    '1'.padStart(64, '0'),
    '0'.repeat(64),
    '1'.padStart(64, '0'),
  ]);
  expect(
    sent.every(
      (transaction) =>
        transaction.to === registryAddress && transaction.value === '0x0',
    ),
  ).toBe(true);
});

test('changing the registry spender cannot display a stale preference for the previous spender', async ({
  page,
}) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/registry/spender?*', async (route) => {
    const spender = new URL(route.request().url()).searchParams.get('spender')!;
    if (spender === spenderA) await held;
    await route.fulfill({
      json: {
        data: {
          status: 'verified',
          owner,
          spender,
          blocked: spender === spenderA,
        },
      },
    });
  });
  const panel = await registryFixture(page);
  await panel.getByLabel('Registry spender address').fill(spenderA);
  const started = page.waitForRequest((request) =>
    request.url().includes('/registry/spender?'),
  );
  await panel
    .getByRole('button', { name: 'Read Sepolia preference', exact: true })
    .click();
  await started;
  await panel.getByLabel('Registry spender address').fill(spenderB);
  release();
  await expect(
    panel.getByRole('button', { name: 'Read Sepolia preference', exact: true }),
  ).toBeEnabled();
  await expect(
    panel.getByRole('status').filter({ hasText: 'On-chain preference' }),
  ).toHaveCount(0);
  await panel
    .getByRole('button', { name: 'Read Sepolia preference', exact: true })
    .click();
  await expect(
    panel.getByRole('status').filter({ hasText: 'On-chain preference' }),
  ).toContainText(spenderB);
});

test('changing gas source discards a delayed quote from the previous mode', async ({
  page,
}) => {
  let release = () => {};
  let responseFinished = false;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/gas?source=live', async (route) => {
    await held;
    try {
      await route.fulfill({
        json: {
          data: {
            simulated: false,
            networks: [{ chain_id: 1, gas_gwei: '999', status: 'ok' }],
          },
        },
      });
    } catch {
      /* A source change can deliberately abort the old request. */
    } finally {
      responseFinished = true;
    }
  });
  await register(page);
  const started = page.waitForRequest((request) =>
    request.url().endsWith('/gas?source=live'),
  );
  await page
    .getByRole('button', { name: 'Refresh gas fees', exact: true })
    .click();
  await started;
  await page
    .getByRole('combobox', { name: 'Gas data', exact: true })
    .selectOption('demo');
  release();
  await expect.poll(() => responseFinished).toBe(true);
  await expect(
    page.getByRole('button', { name: 'Refresh gas fees', exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByText('Ethereum: 999 gwei', { exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole('button', { name: 'Refresh gas fees', exact: true })
    .click();
  await expect(
    page.getByText('Ethereum: 12 gwei', { exact: true }),
  ).toBeVisible();
});

test('year-end report generation rejects fractional years in the UI', async ({
  page,
}) => {
  await register(page);
  await openSection(page, 'tax');
  await page.getByLabel('Tax year', { exact: true }).fill('2025.5');
  await expect(
    page.getByRole('button', { name: 'Generate year-end report', exact: true }),
  ).toBeDisabled();
  await page.getByLabel('Tax year', { exact: true }).fill('2025');
  await expect(
    page.getByRole('button', { name: 'Generate year-end report', exact: true }),
  ).toBeEnabled();
});

test('watchlist add and remove remain usable while live balances are delayed', async ({
  page,
}) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/portfolio?source=live', async (route) => {
    await held;
    try {
      await route.fulfill({
        json: {
          wallets: [],
          holdings: [],
          total_value_usd: '0',
          simulated: false,
          as_of: new Date().toISOString(),
          coverage: 'Delayed browser test response.',
        },
      });
    } catch {
      /* A watchlist mutation can cancel the prior balance read. */
    }
  });
  try {
    await register(page);
    await page
      .getByLabel('Wallet label', { exact: true })
      .fill('Wallet during slow balances');
    await page
      .getByLabel('Public address', { exact: true })
      .fill(`0x${'7'.repeat(40)}`);
    await page
      .getByRole('button', { name: '+ Add watch-only wallet', exact: true })
      .click();
    await expect(
      page.getByText('Wallet during slow balances', { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', {
        name: '+ Add watch-only wallet',
        exact: true,
      }),
    ).toBeEnabled();
    await expect(
      page.getByRole('status').filter({ hasText: 'Loading your portfolio…' }),
    ).toBeVisible();
    await page
      .getByRole('button', {
        name: 'Remove Wallet during slow balances',
        exact: true,
      })
      .click();
    await expect(
      page.getByText('Wallet during slow balances', { exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole('status').filter({ hasText: 'Loading your portfolio…' }),
    ).toBeVisible();
  } finally {
    release();
  }
});

test('saved-report refresh clears its error after a successful retry', async ({
  page,
}) => {
  await register(page);
  await openSection(page, 'tax');
  let calls = 0;
  await page.route('**/api/v1/tax-exports', (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    calls++;
    return calls === 1
      ? route.fulfill({
          status: 503,
          json: { message: 'Temporary report refresh failure' },
        })
      : route.fulfill({ json: { data: [] } });
  });
  await page
    .getByRole('button', { name: 'Refresh saved reports', exact: true })
    .click();
  await expect(
    page
      .getByRole('alert')
      .filter({ hasText: 'Temporary report refresh failure' }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Refresh saved reports', exact: true })
    .click();
  await expect.poll(() => calls).toBe(2);
  await expect(
    page
      .getByRole('alert')
      .filter({ hasText: 'Temporary report refresh failure' }),
  ).toHaveCount(0);
});
