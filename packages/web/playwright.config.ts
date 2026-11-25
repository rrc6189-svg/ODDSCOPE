import { defineConfig, devices } from '@playwright/test';

/**
 * Browser verification of the built app (vite preview). Screenshots go to docs/reports/phase3-screenshots.
 * Chromium runs every spec except the perf spec (run separately with `--project=perf`); Firefox and WebKit
 * run the cross-engine smoke spec. Playwright's WebKit/Firefox are desktop engines, not real iOS/Android browsers.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 180_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list'], ['json', { outputFile: '../../docs/reports/phase3-e2e-results.json' }]],
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'off',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] }, testIgnore: /perf\.spec\.ts/ },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] }, testMatch: /cross-browser\.spec\.ts/ },
    { name: 'webkit', use: { ...devices['Desktop Safari'] }, testMatch: /cross-browser\.spec\.ts/ },
    { name: 'perf', use: { ...devices['Desktop Chrome'], launchOptions: { args: ['--enable-precise-memory-info'] } }, testMatch: /perf\.spec\.ts/ },
  ],
  webServer: {
    command: 'npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
