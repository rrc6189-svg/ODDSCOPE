/**
 * Every page at every required width: renders, no horizontal overflow, no clipped text, no console errors,
 * axe accessibility (no serious/critical violations). Screenshots are saved for the report.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { PAGES, SHOTS, VIEWPORTS, acknowledge, clippedText, freshStart, horizontalOverflow, trackErrors } from './helpers';

for (const vp of VIEWPORTS) {
  test.describe(`${vp.width}px`, () => {
    test.use({ viewport: vp });

    test(`all pages render without overflow or errors at ${vp.width}px`, async ({ page }) => {
      const errors = trackErrors(page);
      await freshStart(page);
      await expect(page.getByTestId('adult-gate')).toBeVisible();
      await page.screenshot({ path: `${SHOTS}/${vp.width}-00-adult-notice.png` });
      await acknowledge(page);
      for (const p of PAGES) {
        await page.goto(`/#${p.path}`);
        await expect(page.getByRole('heading', { level: 1, name: p.heading })).toBeVisible();
        await page.waitForTimeout(300);
        expect(await horizontalOverflow(page), `${p.name} horizontal overflow`).toBeLessThanOrEqual(0);
        const clipped = await clippedText(page);
        expect(clipped, `${p.name} clipped text`).toEqual([]);
        await page.screenshot({ path: `${SHOTS}/${vp.width}-${p.name}.png`, fullPage: vp.width >= 768 });
      }
      expect(errors, 'console errors').toEqual([]);
    });

    test(`accessibility (axe) at ${vp.width}px`, async ({ page }) => {
      await freshStart(page);
      await acknowledge(page);
      const report: string[] = [];
      for (const p of PAGES) {
        await page.goto(`/#${p.path}`);
        await expect(page.getByRole('heading', { level: 1, name: p.heading })).toBeVisible();
        await page.waitForTimeout(300);
        const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
        for (const v of r.violations) {
          if (v.impact === 'serious' || v.impact === 'critical') report.push(`${p.name}: ${v.id} (${v.impact}) × ${v.nodes.length} — ${v.nodes[0]?.target.join(' ')}`);
        }
      }
      expect(report).toEqual([]);
    });
  });
}

test.describe('mobile navigation', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('menu opens, navigates, closes; keyboard Escape closes', async ({ page }) => {
    await freshStart(page);
    await acknowledge(page);
    await page.getByTestId('menu-button').click();
    await expect(page.getByTestId('mobile-nav')).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/390-mobile-menu.png` });
    await page.getByTestId('mobile-nav').getByRole('link', { name: '게임 랩' }).click();
    await expect(page.getByRole('heading', { level: 1, name: '게임 랩' })).toBeVisible();
    await expect(page.getByTestId('mobile-nav')).toHaveCount(0);
    await page.getByTestId('menu-button').click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('mobile-nav')).toHaveCount(0);
  });
});

test.describe('keyboard', () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test('skip link and tab order reach the main navigation and controls', async ({ page }) => {
    await freshStart(page);
    await acknowledge(page);
    // After the notice closes, the first Tab reaches the skip link at the top of the page.
    await page.keyboard.press('Tab');
    await expect(page.getByText('본문으로 건너뛰기')).toBeFocused();
    let reachedNav = false;
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      const name = await page.evaluate(() => document.activeElement?.textContent ?? '');
      if (name.includes('시뮬레이션 랩')) {
        reachedNav = true;
        await page.keyboard.press('Enter');
        break;
      }
    }
    expect(reachedNav).toBe(true);
    await expect(page.getByRole('heading', { level: 1, name: '시뮬레이션 랩' })).toBeVisible();
  });
});
