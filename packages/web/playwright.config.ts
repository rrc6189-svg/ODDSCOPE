import { defineConfig, devices } from '@playwright/test';

const portOverride = process.env.ODDSCOPE_E2E_PORT;
const port = Number(portOverride ?? 4173);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('ODDSCOPE_E2E_PORT must be a valid TCP port');
const baseURL = `http://localhost:${port}`;

/**
 * Browser verification of the built app (vite preview). Screenshots go to docs/reports/phase3-screenshots.
 * Chromium runs every spec except the perf spec (run separately with `--project=perf`); Firefox and WebKit
 * run the cross-engine smoke, Reality Lab and PHASE 4 specs. Playwright's WebKit/Firefox are desktop engines.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 180_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list'], ['json', { outputFile: process.env.ODDSCOPE_E2E_REPORT ?? '../../docs/reports/phase3-e2e-results.json' }]],
  use: {
    baseURL,
    trace: 'off',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] }, testIgnore: /perf\.spec\.ts/ },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] }, testMatch: /(?:cross-browser|reality|phase4)\.spec\.ts/ },
    { name: 'webkit', use: { ...devices['Desktop Safari'] }, testMatch: /(?:cross-browser|reality|phase4)\.spec\.ts/ },
    { name: 'perf', use: { ...devices['Desktop Chrome'], launchOptions: { args: ['--enable-precise-memory-info'] } }, testMatch: /perf\.spec\.ts/ },
  ],
  webServer: {
    command: `npx vite preview --port ${port} --strictPort`,
    url: baseURL,
    reuseExistingServer: portOverride === undefined || process.env.ODDSCOPE_E2E_REUSE_SERVER === '1',
    timeout: 60_000,
  },
});
