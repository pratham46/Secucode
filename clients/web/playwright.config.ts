import { defineConfig, devices } from '@playwright/test';
import { API_URL, WEB_PORT } from './e2e/global-setup';

const web = `http://localhost:${WEB_PORT}`;

export default defineConfig({
  testDir: 'e2e',
  testMatch: process.env.E2E_SEED ? '*.shots.ts' : '*.spec.ts', // E2E_SEED="seed demo": pictures of the demo college instead of tests
  timeout: 90_000,
  workers: 1, // one API and database for the run
  fullyParallel: true, // with one worker this only lets --shard split by test instead of by file
  reporter: 'list',
  globalSetup: './e2e/global-setup.ts',
  use: {
    baseURL: web,
    trace: 'retain-on-failure',
    permissions: ['camera', 'microphone'],
    launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 860 } } }],
  webServer: {
    command: `npm run dev -- --port ${WEB_PORT}`,
    url: web,
    reuseExistingServer: false,
    env: { SECUCODE_API: API_URL },
  },
});
