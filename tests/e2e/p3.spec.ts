import { expect, test } from '@playwright/test';
import { openSection } from './navigation';

test('alert controls, real streamed simulations, notification state and dead letters', async ({
  page,
}) => {
  test.skip(
    !process.env.E2E_BASE_URL,
    'Requires real Compose Kafka/CDC services, not the mock test server.',
  );
  test.setTimeout(90000);
  await page.goto('/');
  await page
    .getByRole('button', { name: 'New here? Create an account' })
    .click();
  await page
    .getByLabel('Email address')
    .fill(`alerts-ui-${Date.now()}@example.com`);
  await page.getByLabel('App password').fill('alerts-browser-password!');
  await page
    .getByRole('button', { name: 'Create account', exact: true })
    .click();
  const panel = page.getByTestId('alerts-panel');
  await openSection(page, 'alerts');
  await expect(panel.getByText('SSE: Connected')).toBeVisible();
  for (const [kind, threshold] of [
    ['gas_below', '20'],
    ['price_below', '1000'],
    ['transfer', '0'],
    ['risky_approval', '60'],
  ]) {
    await panel
      .getByRole('combobox', { name: 'Alert type', exact: true })
      .selectOption(kind);
    await panel.getByLabel('Alert threshold').fill(threshold);
    await panel
      .getByRole('button', { name: 'Create alert rule', exact: true })
      .click();
    await expect(
      panel.getByRole('button', { name: `Edit ${kind} rule`, exact: true }),
    ).toBeVisible();
  }
  await panel
    .getByRole('button', { name: 'Edit gas_below rule', exact: true })
    .click();
  await panel.getByLabel('Alert threshold').fill('21');
  await panel
    .getByRole('button', { name: 'Save alert changes', exact: true })
    .click();
  await panel
    .getByRole('button', { name: 'Pause gas_below rule', exact: true })
    .click();
  await panel
    .getByRole('button', { name: 'Enable gas_below rule', exact: true })
    .click();
  for (const [button, message] of [
    ['Simulate gas drop', 'gas below'],
    ['Simulate transfer', 'transfer'],
    ['Simulate risky approval', 'risky approval'],
    ['Simulate price target', 'price below'],
  ]) {
    await panel.getByRole('button', { name: button, exact: true }).click();
    await expect(
      panel.getByText(`SIMULATED · Simulated ${message} alert on chain 1`, {
        exact: true,
      }),
    ).toBeVisible({ timeout: 20000 });
  }
  await panel
    .getByRole('button', { name: /^Mark read #/ })
    .first()
    .click();
  await expect(
    panel.getByRole('button', { name: /^Mark unread #/ }).first(),
  ).toBeVisible();
  await panel
    .getByRole('button', { name: /^Mark unread #/ })
    .first()
    .click();
  await panel
    .getByRole('button', { name: 'Refresh notifications', exact: true })
    .click();
  await panel
    .getByRole('button', { name: 'Simulate failed event', exact: true })
    .click();
  await expect(async () => {
    await panel
      .getByRole('button', { name: 'Refresh failed events', exact: true })
      .click();
    await expect(
      panel.getByText(/Dead-letter event .*3 attempts/),
    ).toBeVisible();
  }).toPass({ timeout: 20000 });
  for (const kind of ['gas_below', 'price_below', 'transfer', 'risky_approval'])
    await panel
      .getByRole('button', { name: `Delete ${kind} rule`, exact: true })
      .click();
  await expect(
    panel.getByRole('button', { name: 'Edit gas_below rule', exact: true }),
  ).toHaveCount(0);
});
