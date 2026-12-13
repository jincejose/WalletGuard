import { expect, test, type Page } from '@playwright/test';
import { fillDemoCredentials, openSection } from './navigation';

async function signIn(page: Page, path = '/') {
  await page.goto(path);
  await fillDemoCredentials(page);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

test('sidebar and mobile navigation show exactly one matching workspace section', async ({
  page,
}) => {
  await signIn(page);
  const sections = [
    'portfolio',
    'approval-guard',
    'accounting',
    'tax',
    'alerts',
  ] as const;
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const section of sections) {
      await openSection(page, section);
      await expect(page.locator('.workspace-view:visible')).toHaveCount(1);
      for (const other of sections.filter((item) => item !== section))
        await expect(
          page.locator(`[data-workspace-section="${other}"]`),
        ).toBeHidden();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      await expect(page.locator('main')).toBeFocused();
    }
  }
});

test('section switching and browser history preserve form drafts and portfolio mode', async ({
  page,
}) => {
  await signIn(page);
  await page
    .getByRole('combobox', { name: 'Portfolio data source', exact: true })
    .selectOption('demo');
  await openSection(page, 'accounting');
  await page.getByLabel('Trade quantity', { exact: true }).fill('1.2345');
  await page.getByLabel('Gross amount USD', { exact: true }).fill('42');
  await page
    .getByRole('link', { name: 'Go to year-end tax reports', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Year-end tax reports', exact: true }),
  ).toBeVisible();
  await page.goBack();
  await expect(
    page.getByRole('region', { name: 'Accounting section', exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel('Trade quantity', { exact: true })).toHaveValue(
    '1.2345',
  );
  await expect(
    page.getByLabel('Gross amount USD', { exact: true }),
  ).toHaveValue('42');
  await page.goForward();
  await expect(
    page.getByRole('region', { name: 'Tax reports section', exact: true }),
  ).toBeVisible();
  await page
    .getByRole('link', { name: 'Manage your acquisition ledger', exact: true })
    .click();
  await expect(page.getByLabel('Trade quantity', { exact: true })).toHaveValue(
    '1.2345',
  );
  await openSection(page, 'portfolio');
  await expect(
    page.getByRole('combobox', { name: 'Portfolio data source', exact: true }),
  ).toHaveValue('demo');
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page
    .getByRole('link', { name: 'WalletGuard home', exact: true })
    .click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});

test('direct section links survive app login and unknown sections fall back to Portfolio', async ({
  page,
}) => {
  await signIn(page, '/#tax');
  await expect(
    page.getByRole('region', { name: 'Tax reports section', exact: true }),
  ).toBeVisible();
  await expect(page.getByTestId('portfolio-remote')).toBeHidden();
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Open your workspace', exact: true }),
  ).toBeVisible();
  await fillDemoCredentials(page);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(
    page.getByRole('region', { name: 'Tax reports section', exact: true }),
  ).toBeVisible();
  await page.evaluate(() => {
    window.location.hash = 'unknown-section';
  });
  await expect(
    page.getByRole('region', { name: 'Portfolio section', exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole('navigation', { name: 'Main navigation' })
      .getByRole('link', { name: 'Portfolio', exact: true }),
  ).toHaveAttribute('aria-current', 'page');
});
