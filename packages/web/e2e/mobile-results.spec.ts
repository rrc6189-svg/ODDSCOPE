/** Results, charts and risk lab after a run on a phone-sized viewport. */
import { expect, test } from '@playwright/test';
import { SHOTS, acknowledge, clippedText, freshStart, horizontalOverflow, trackErrors } from './helpers';

for (const vp of [
  { width: 320, height: 640 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
]) {
  test.describe(`${vp.width}px results`, () => {
    test.use({ viewport: vp, hasTouch: true });
    test(`run, results and risk lab render without overflow at ${vp.width}px`, async ({ page }) => {
      const errors = trackErrors(page);
      await freshStart(page, '/simulation');
      await acknowledge(page);
      await page.getByTestId('sessions-select').selectOption('5000');
      await page.getByTestId('run-button').tap();
      await expect(page.getByTestId('key-stats')).toBeVisible({ timeout: 60_000 });
      if (vp.width < 1024) {
        // Small screens: the results pane opens automatically; the input pane is one tab away.
        await expect(page.getByTestId('tab-results')).toHaveAttribute('aria-selected', 'true');
        await expect(page.getByTestId('run-button')).toBeHidden();
      }
      await expect(page.getByTestId('result-headline')).toBeVisible();
      for (const id of ['chart-paths-chart', 'chart-hist-chart', 'chart-reasons-chart']) {
        await expect(page.getByTestId(id).locator('canvas').first()).toBeVisible();
      }
      expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
      expect(await clippedText(page)).toEqual([]);
      await page.screenshot({ path: `${SHOTS}/${vp.width}-results.png`, fullPage: true });
      await page.goto('/#/risk');
      await expect(page.getByTestId('chart-exceedance-chart').locator('canvas').first()).toBeVisible();
      expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
      await page.screenshot({ path: `${SHOTS}/${vp.width}-risk-results.png`, fullPage: true });
      await page.goto('/#/games');
      await page.getByTestId('game-preset').selectOption('sicbo-macau');
      await expect(page.getByTestId('chart-payout-chart').locator('canvas').first()).toBeVisible();
      expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
      expect(errors).toEqual([]);
    });
  });
}
