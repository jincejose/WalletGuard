import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://127.0.0.1:5173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : [
        {
          command:
            process.platform === 'win32'
              ? '.venv\\Scripts\\python.exe scripts/local_test_bff.py'
              : '.venv/bin/python scripts/local_test_bff.py',
          url: `http://127.0.0.1:${process.env.E2E_BFF_PORT ?? '5000'}/health/live`,
          reuseExistingServer: false,
        },
        {
          command: process.env.E2E_PRODUCTION
            ? 'npm run preview'
            : 'npm run dev',
          url: 'http://127.0.0.1:5173',
          reuseExistingServer: false,
          timeout: 120_000,
        },
      ],
});
