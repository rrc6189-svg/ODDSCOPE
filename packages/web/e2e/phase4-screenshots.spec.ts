import { expect, test } from '@playwright/test';
import { PHASE4_SHOTS, acknowledge } from './helpers';

for (const width of [390, 1440]) {
  test(`phase 4 screenshots at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const shot = async (name: string, fullPage = true) => {
      if (fullPage) await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: `${PHASE4_SHOTS}/${width}-${name}.png`, fullPage, animations: 'disabled' });
    };
    await page.goto('/#/reality');
    await acknowledge(page);
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) {
      await page.getByTestId(`reality-${id}-run`).click();
      const result = page.getByTestId(`reality-${id}-result`);
      await expect(result.locator('canvas').first()).toBeVisible();
      await result.scrollIntoViewIfNeeded();
      // Scroll to the beginning of the module result even when it exceeds the viewport.
      await result.evaluate((el) => {
        el.scrollIntoView({ block: 'start' });
        window.scrollBy(0, -80);
      });
      await shot(`reality-${id}`, false);
    }
    await page.goto('/#/games');
    await page.getByTestId('game-preset').selectOption('blackjack-assumed-s17');
    await page.getByTestId('blackjack-rules').locator('summary').click();
    await expect(page.getByTestId('chart-payout-chart').locator('canvas').first()).toBeVisible();
    await shot('blackjack');
    await page.getByTestId('tab-side-bets').click();
    await page.getByTestId('side-run').click();
    await expect(page.getByTestId('chart-side-cumulative-chart').locator('canvas').first()).toBeVisible();
    if (width === 390) {
      const comparison = page.getByTestId('side-risk-table');
      await expect(page.locator('#side-comparison')).toContainText('표를 좌우로 스크롤할 수 있습니다');
      const dimensions = await comparison.evaluate((el) => ({
        width: el.clientWidth, scrollWidth: el.scrollWidth,
        rowHeights: [...el.querySelectorAll('tbody tr')].map((row) => row.getBoundingClientRect().height),
      }));
      expect(dimensions.scrollWidth).toBeGreaterThan(dimensions.width);
      expect(Math.max(...dimensions.rowHeights)).toBeLessThan(50);
      await comparison.focus();
      await comparison.press('ArrowRight');
      await expect.poll(() => comparison.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
      await comparison.evaluate((el) => { el.scrollLeft = 0; });
    }
    await shot('side-bets');
    await page.getByTestId('tab-finite-shoe').click();
    await page.getByTestId('shoe-run').click();
    await expect(page.getByTestId('chart-shoe-compare-chart').locator('canvas').first()).toBeVisible();
    await shot('finite-shoe');
    await page.goto('/#/strategies');
    await page.getByTestId('tab-builder').click();
    await page.getByTestId('builder-name').fill('두 단계 예시');
    await page.getByTestId('builder-add').click();
    await page.getByTestId('builder-units-1').fill('2');
    await page.getByTestId('builder-loss-0').selectOption('next');
    await expect(page.getByTestId('chart-rule-graph-chart').locator('canvas').first()).toBeVisible();
    await expect(page.getByTestId('chart-loss-chain-chart').locator('canvas').first()).toBeVisible();
    await shot('strategy-builder');
    await page.goto('/#/simulation');
    await page.getByTestId('sessions-select').selectOption('5000');
    await page.getByTestId('run-button').click();
    await expect(page.getByTestId('chart-hist-chart').locator('canvas').first()).toBeVisible({ timeout: 60_000 });
    await page.getByTestId('chart-hist-guide').locator('summary').click();
    await shot('beginner-results');
    await page.getByTestId('mode-switch').getByRole('radio', { name: '전문가' }).click();
    await page.getByTestId('repro-settings').locator('summary').click();
    await expect(page.getByTestId('repro-json')).toBeVisible();
    await shot('expert-results');
  });
}
