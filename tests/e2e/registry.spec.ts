import { expect, test } from '@playwright/test';
import { fillDemoCredentials, openSection } from './navigation';

test('login and registration have no sidebar at desktop or mobile widths', async ({
  page,
}) => {
  await page.goto('/');
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.getByRole('complementary')).toHaveCount(0);
    await expect(
      page.getByRole('navigation', { name: 'Main navigation' }),
    ).toHaveCount(0);
    await expect(
      page.getByRole('heading', { name: 'Open your workspace', exact: true }),
    ).toBeVisible();
    await page
      .getByRole('button', { name: 'New here? Create an account' })
      .click();
    await expect(page.getByRole('complementary')).toHaveCount(0);
    await expect(
      page.getByRole('heading', { name: 'Create your account', exact: true }),
    ).toBeVisible();
    await page
      .getByRole('button', { name: 'Already have an account? Sign in' })
      .click();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  }
  await fillDemoCredentials(page);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('complementary')).toBeVisible();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByRole('complementary')).toHaveCount(0);
});

test('registry status and Sepolia deployment hand-off use the connected wallet', async ({
  page,
}) => {
  await page.addInitScript(() => {
    let chain = '0x1';
    const listeners: Record<string, ((...args: unknown[]) => void)[]> = {};
    const state = window as unknown as {
      ethereum: unknown;
      deployment: Record<string, string> | null;
    };
    state.deployment = null;
    // Test provider: no actual signature or public-network broadcast occurs.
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
          return [`0x${'4'.repeat(40)}`];
        if (method === 'eth_chainId') return chain;
        if (method === 'eth_getBalance') return '0xde0b6b3a7640000';
        if (method === 'wallet_switchEthereumChain') {
          chain = params![0].chainId;
          listeners.chainChanged?.forEach((callback) => callback(chain));
          return null;
        }
        if (method === 'eth_sendTransaction') {
          state.deployment = params![0];
          return `0x${'a'.repeat(64)}`;
        }
        throw new Error(method);
      },
    };
  });
  await page.goto('/');
  await page
    .getByRole('button', { name: 'New here? Create an account' })
    .click();
  await page
    .getByLabel('Email address')
    .fill(`registry-${Date.now()}@example.com`);
  await page.getByLabel('App password').fill('registry-browser-password!');
  await page
    .getByRole('button', { name: 'Create account', exact: true })
    .click();
  await openSection(page, 'approval-guard');
  const panel = page.getByTestId('registry-panel');
  await panel
    .getByRole('button', { name: 'Refresh contract status', exact: true })
    .click();
  if (process.env.E2E_BASE_URL)
    await expect(
      panel.getByText('Deployed locally · runtime bytecode checked', {
        exact: true,
      }),
    ).toBeVisible();
  const deploy = panel.getByRole('button', {
    name: 'Deploy WalletGuard on Sepolia',
    exact: true,
  });
  await expect(deploy).toBeDisabled();
  await page
    .getByRole('button', { name: 'Connect wallet', exact: true })
    .click();
  await expect(deploy).toBeDisabled();
  await page
    .getByRole('button', { name: 'Switch network', exact: true })
    .click();
  await expect(deploy).toBeEnabled();
  await deploy.click();
  await expect(
    panel.getByText('Deployment submitted to Sepolia.', { exact: false }),
  ).toBeVisible();
  const transaction = await page.evaluate(
    () =>
      (window as unknown as { deployment: Record<string, string> }).deployment,
  );
  expect(transaction.from).toBe(`0x${'4'.repeat(40)}`);
  expect(transaction.chainId).toBe('0xaa36a7');
  expect(transaction.value).toBe('0x0');
  expect(transaction.to).toBeUndefined();
  expect(transaction.data).toMatch(/^0x[0-9a-f]+$/i);
  await page.route('**/api/v1/registry/deployments', (route) =>
    route.fulfill({ json: { data: { state: 'pending' } } }),
  );
  await panel
    .getByRole('button', { name: 'Confirm registry deployment', exact: true })
    .click();
  await expect(
    panel.getByText('Registry transaction is still pending.', { exact: true }),
  ).toBeVisible();
});
