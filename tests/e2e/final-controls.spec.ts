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
      `controls-${Date.now()}-${Math.random().toString(16).slice(2)}@example.com`,
    );
  await page.getByLabel('App password').fill('interactive-controls-password!');
  await page
    .getByRole('button', { name: 'Create account', exact: true })
    .click();
  await expect(page.getByTestId('portfolio-remote')).toBeVisible();
}

test('remaining web controls: token add/remove, gas, refreshes, rule cancellation and monitoring', async ({
  page,
}) => {
  test.skip(
    !process.env.E2E_BASE_URL,
    'Exercises actual configured RPC providers and monitoring endpoints.',
  );
  test.setTimeout(120000);
  await register(page);
  await page
    .getByLabel('Watch token contract')
    .fill('0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2');
  await page
    .getByRole('button', { name: 'Add watched token', exact: true })
    .click();
  await page.getByText('View token coverage (4)', { exact: true }).click();
  await page
    .getByRole('button', { name: 'Remove watched token WETH', exact: true })
    .click();
  await expect(
    page.getByRole('button', {
      name: 'Remove watched token WETH',
      exact: true,
    }),
  ).toHaveCount(0);
  await page
    .getByRole('button', { name: 'Refresh gas fees', exact: true })
    .click();
  await expect(page.getByText(/^Ethereum: .*gwei$/)).toBeVisible({
    timeout: 45000,
  });
  await openSection(page, 'approval-guard');
  await page
    .getByRole('button', { name: 'Refresh watched addresses', exact: true })
    .click();
  await openSection(page, 'tax');
  await page
    .getByRole('button', { name: 'Refresh saved reports', exact: true })
    .click();
  await openSection(page, 'alerts');
  const alerts = page.getByTestId('alerts-panel');
  await alerts
    .getByRole('button', { name: 'Create alert rule', exact: true })
    .click();
  await alerts
    .getByRole('button', { name: 'Edit gas_below rule', exact: true })
    .click();
  await alerts.getByLabel('Alert threshold').fill('55');
  await alerts
    .getByRole('button', { name: 'Cancel editing', exact: true })
    .click();
  await expect(
    alerts.getByText('gas_below · chain 1 · 20 · Enabled', { exact: true }),
  ).toBeVisible();
  await alerts
    .getByRole('button', { name: 'Delete gas_below rule', exact: true })
    .click();
  await alerts
    .getByRole('button', { name: 'Trigger monitoring alert', exact: true })
    .click();
  await expect(
    alerts.getByText('Monitoring alert enabled.', { exact: false }),
  ).toBeVisible();
  await alerts
    .getByRole('button', { name: 'Clear monitoring alert', exact: true })
    .click();
  await expect(
    alerts.getByText('Monitoring alert cleared.', { exact: true }),
  ).toBeVisible();
  await alerts
    .getByRole('button', { name: 'Show indexer coverage', exact: true })
    .click();
  await expect(
    alerts.getByText('Indexer coverage:', { exact: false }),
  ).toBeVisible();
  for (const [label, hash] of [
    ['Portfolio', '#portfolio'],
    ['Approval Guard', '#approval-guard'],
    ['Accounting', '#accounting'],
    ['Alerts', '#alerts'],
  ]) {
    await page
      .getByRole('navigation', { name: 'Main navigation' })
      .getByRole('link', { name: label, exact: false })
      .click();
    await expect(page).toHaveURL(new RegExp(`${hash}$`));
  }
  await page
    .getByRole('link', { name: 'WalletGuard home', exact: true })
    .click();
  await expect(
    page.getByRole('button', { name: 'Sign out', exact: true }),
  ).toBeVisible();
  await openSection(page, 'approval-guard');
  await expect(
    page.getByRole('link', { name: 'Aave ↗', exact: true }),
  ).toHaveAttribute('href', 'https://app.aave.com/');
  await expect(
    page.getByRole('link', { name: 'API / Swagger ↗', exact: true }),
  ).toHaveAttribute('href', '/docs');
});

test('offline mode stays selectable while a slow live request is pending', async ({
  page,
}) => {
  let finished = false;
  await page.route('**/api/v1/portfolio?source=live', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    try {
      await route.continue();
    } catch {
      /* Switching source deliberately aborts this request. */
    } finally {
      finished = true;
    }
  });
  await register(page);
  await page
    .getByRole('combobox', { name: 'Portfolio data source', exact: true })
    .selectOption('demo');
  await expect(
    page.getByText('Demo workspace · Simulated data.', { exact: true }),
  ).toBeVisible();
  await expect.poll(() => finished).toBe(true);
  await expect(
    page.getByRole('combobox', { name: 'Portfolio data source', exact: true }),
  ).toHaveValue('demo');
  await expect(
    page.getByText('Demo workspace · Simulated data.', { exact: true }),
  ).toBeVisible();
});

test('a failed remote shows a working reload recovery path', async ({
  page,
}) => {
  await page.route('**/remotes/security/assets/remoteEntry.js*', (route) =>
    route.fulfill({ status: 503, body: 'Temporarily unavailable' }),
  );
  await register(page);
  await openSection(page, 'approval-guard');
  await expect(
    page.getByText('A workspace module is unavailable', { exact: true }),
  ).toBeVisible();
  await page.unroute('**/remotes/security/assets/remoteEntry.js*');
  await page.getByRole('button', { name: 'Reload', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Open your workspace', exact: true }),
  ).toBeVisible();
  await fillDemoCredentials(page);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(
    page.getByRole('heading', {
      name: 'Connect wallet & Approval Guard',
      exact: true,
    }),
  ).toBeVisible();
});
