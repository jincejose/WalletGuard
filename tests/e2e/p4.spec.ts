import { expect, test } from '@playwright/test';
import { fillDemoCredentials, openSection } from './navigation';

test('three independent remotes, notification permission and WalletConnect setup feedback', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['notifications']);
  const loaded = new Set<string>();
  page.on('response', (response) => {
    for (const name of ['portfolio', 'security', 'alerts'])
      if (
        response.url().includes(`/remotes/${name}/assets/remoteEntry.js`) &&
        response.ok()
      )
        loaded.add(name);
  });
  await page.goto('/');
  await fillDemoCredentials(page);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByTestId('portfolio-remote')).toBeVisible();
  await openSection(page, 'alerts');
  await expect(page.getByTestId('alerts-panel')).toBeVisible();
  await expect.poll(() => loaded.size).toBe(3);
  await page
    .getByRole('button', { name: 'Enable notifications', exact: true })
    .click();
  await expect(
    page.getByRole('button', { name: 'Notifications enabled', exact: true }),
  ).toBeVisible();
  const runtime = await page.request.get('/api/v1/runtime');
  if (!(await runtime.json()).walletconnect_project_id) {
    await openSection(page, 'approval-guard');
    await page
      .getByRole('button', {
        name: 'Connect with WalletConnect (QR/mobile)',
        exact: true,
      })
      .click();
    await expect(
      page
        .getByRole('alert')
        .filter({ hasText: 'Configure WALLETCONNECT_PROJECT_ID' }),
    ).toBeVisible();
  }
});
