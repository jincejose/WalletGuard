import { expect, type Page } from '@playwright/test';

const sections = {
  portfolio: 'Portfolio',
  'approval-guard': 'Approval Guard',
  accounting: 'Accounting',
  tax: 'Tax reports',
  alerts: 'Alerts',
} as const;

export async function fillDemoCredentials(page: Page) {
  await page.getByLabel('Email address').fill('demo@walletguard.local');
  await page.getByLabel('App password').fill('WalletGuard-Demo-2026!');
}

export async function openSection(page: Page, section: keyof typeof sections) {
  const link = page
    .getByRole('navigation', { name: 'Main navigation' })
    .getByRole('link', { name: sections[section], exact: true });
  await link.click();
  await expect(
    page.locator(`[data-workspace-section="${section}"]`),
  ).toBeVisible();
  await expect(link).toHaveAttribute('aria-current', 'page');
}
