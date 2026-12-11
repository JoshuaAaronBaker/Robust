import { defineConfig } from '@playwright/test';
import { config } from 'dotenv';
config({ path: '.env.test.local', quiet: true });
const databaseUrl = process.env.TEST_DATABASE_URL;
if (!databaseUrl || !/^robust_test(?:_[a-z0-9_]+)?$/.test(new URL(databaseUrl).pathname.slice(1))) throw new Error('Browser tests require a disposable TEST_DATABASE_URL');
export default defineConfig({
  testDir: './tests/e2e',
  workers: 1,
  timeout: 45000,
  globalSetup: './tests/e2e/setup.ts',
  use: { actionTimeout: 10000, launchOptions: { executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH }, baseURL: process.env.TEST_BASE_URL ?? 'http://127.0.0.1:3100', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  webServer: process.env.TEST_EXTERNAL_SERVER === '1' ? undefined : {
    command: 'node scripts/start-test-app.mjs',
    url: 'http://127.0.0.1:3100/login',
    reuseExistingServer: false,
    timeout: 60000,
    env: { DATABASE_URL: databaseUrl, DEPLOYMENT_ENV: 'test', AUTH_MODE: 'password', AUTH_URL: 'http://127.0.0.1:3100', AUTH_SECRET: 'isolated-test-session-secret-at-least-32-characters', NEXT_DIST_DIR: '.next-test', DOCUMENT_ROOT: '/tmp/robust-browser-documents' },
  },
});
