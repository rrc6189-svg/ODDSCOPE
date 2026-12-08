/**
 * Cross-engine smoke test (Chromium, Firefox, WebKit desktop engines via Playwright). This is NOT a test on real
 * iOS Safari or Android Chrome devices: the WebKit and mobile-emulation runs approximate them only.
 */
import { expect, test } from '@playwright/test';
import { PAGES, SHOTS, acknowledge, freshStart, horizontalOverflow, trackErrors } from './helpers';

for (const vp of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  test.describe(`${vp.width}px`, () => {
    test.use({ viewport: vp });
    test(`pages, worker run, charts at ${vp.width}px`, async ({ page, browserName }) => {
      const errors = trackErrors(page);
      await freshStart(page, '/');
      await acknowledge(page);
      await page.reload();
      await expect(page.getByRole('heading', { level: 1, name: '개요' })).toBeVisible();
      await expect(page.getByTestId('adult-gate')).toHaveCount(0);
      for (const p of PAGES) {
        await page.goto(`/#${p.path}`);
        await expect(page.getByRole('heading', { level: 1, name: p.heading })).toBeVisible();
        await expect(page.getByTestId('adult-gate')).toHaveCount(0);
        expect(await horizontalOverflow(page), `${p.name} overflow`).toBeLessThanOrEqual(0);
      }
      await page.goto('/#/simulation');
      if (vp.width < 1024) await page.getByTestId('tab-inputs').click();
      await page.getByTestId('sessions-select').selectOption('5000');
      await page.getByTestId('run-button').click();
      await expect(page.getByTestId('key-stats')).toBeVisible({ timeout: 90_000 });
      await expect(page.getByTestId('chart-hist-chart').locator('canvas').first()).toBeVisible();
      await expect(page.getByTestId('exact-status')).toContainText('정확', { timeout: 30_000 });
      await page.getByTestId('details-replay').locator(':scope > summary').click();
      await expect(page.getByTestId('replay-status')).toContainText('/', { timeout: 30_000 });
      await page.screenshot({ path: `${SHOTS}/xb-${browserName}-${vp.width}-results.png`, fullPage: false });
      await page.goto('/#/learn');
      await expect(page.getByTestId('chart-learn-lln-total-chart').locator('canvas').first()).toBeVisible({ timeout: 60_000 });
      // Saved data survives a reload (IndexedDB).
      await page.goto('/#/settings');
      await expect(page.getByTestId('runs-table')).toBeVisible({ timeout: 30_000 });
      await page.reload();
      await expect(page.getByTestId('runs-table')).toBeVisible({ timeout: 30_000 });
      expect(errors).toEqual([]);
    });
  });
}
