import { expect, test } from '@playwright/test';

test('real federated remote: login, aggregate, add, remove and logout', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') console.error(message.text());
  });
  page.on('requestfailed', (request) =>
    console.error(request.url(), request.failure()),
  );
  const remoteEntry = page.waitForResponse(
    (response) =>
      response.url().includes('/remotes/portfolio/assets/remoteEntry.js') &&
      response.ok(),
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Fill demo credentials' }).click();
  await page.getByRole('button', { name: 'Sign in →', exact: true }).click();
  await remoteEntry;
  await expect(page.getByTestId('portfolio-remote')).toBeVisible();
  await expect(page.getByLabel('Portfolio data source')).toBeEnabled({
    timeout: 45000,
  });
  await page.getByLabel('Portfolio data source').selectOption('demo');
  await expect(page.getByText('$3,840.00').first()).toBeVisible();
  await expect(
    page.getByText('Simulated data.', { exact: false }).first(),
  ).toBeVisible();
  await page
    .getByLabel('Wallet label', { exact: true })
    .fill('Browser test wallet');
  await page
    .getByLabel('Public address', { exact: true })
    .fill(`0x${'3'.repeat(40)}`);
  await page.getByRole('button', { name: '+ Add watch-only wallet' }).click();
  await expect(
    page.getByText('Browser test wallet', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: '↻ Refresh', exact: true }).click();
  await expect(
    page.getByText('Browser test wallet', { exact: true }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Remove Browser test wallet', exact: true })
    .click();
  await expect(
    page.getByText('Browser test wallet', { exact: true }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(
    page.getByRole('heading', { name: 'Open your workspace' }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test('mobile-width registration and empty watchlist', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page
    .getByRole('button', { name: 'New here? Create an account' })
    .click();
  await page
    .getByLabel('Email address')
    .fill(`mobile-${Date.now()}@example.com`);
  await page.getByLabel('App password').fill('browser-test-password!');
  await page
    .getByRole('button', { name: 'Create account', exact: true })
    .click();
  await expect(
    page.getByText('Add your first public wallet address.'),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});
