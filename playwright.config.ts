import { defineConfig, devices } from '@playwright/test';
const PORT = 3100;
// În mediul de dezvoltare cu browsere preinstalate, PW_CHROMIUM poate indica un binar existent.
const executablePath = process.env.PW_CHROMIUM || undefined;
export default defineConfig({
  testDir: 'tests/e2e', timeout: 120_000, workers: 1, reporter: 'list', globalSetup: './tests/e2e/setup.ts',
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure', locale: 'ro-RO', launchOptions: { executablePath } },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    // Emulare viewport iPhone în Chromium (WebKit/Safari real nu e disponibil în acest mediu)
    { name: 'mobile', use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 } },
  ],
  webServer: { command: `npx next start -p ${PORT}`, port: PORT, reuseExistingServer: false, timeout: 60_000,
    env: { DATABASE_URL: 'postgres://relavo_app:relavo_app_dev@localhost:5432/relavo_e2e', NEXT_PUBLIC_APP_URL: `http://localhost:${PORT}`, NODE_ENV: 'production', SKIP_ENV_CHECK: '1', RATE_LIMIT_MULTIPLIER: '1000', STRIPE_SECRET_KEY: 'sk_test_dummy_for_ui_tests', NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: 'pk_test_dummy_for_ui_tests' } },
});
