import AxeBuilder from '@axe-core/playwright';
import { realityJackpot, realityLongRun, realityMartingale } from '@oddscope/simulation';
import { expect, test } from '@playwright/test';
import { acknowledge, clippedText, horizontalOverflow, trackErrors } from './helpers';

test.use({ actionTimeout: 15_000 });

test('runs every Reality Lab experiment and exposes the source values in tables on mobile', async ({ page, browserName }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const errors = trackErrors(page);
  await page.goto('/#/learn');
  await acknowledge(page);
  await page.getByRole('main').getByRole('link', { name: '리얼리티 랩' }).click();
  await expect(page.getByRole('heading', { name: '리얼리티 랩', level: 1 })).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: '학습 실험실' })).toHaveAttribute('href', '#/learn');
  await page.getByTestId('menu-button').click();
  await expect(page.getByTestId('mobile-nav').getByRole('link', { name: '리얼리티 랩' })).toHaveAttribute('href', '#/reality');
  await page.getByTestId('menu-button').press('Escape');

  for (const [id, confidence, charts] of [
    ['a', 'PARTIAL', ['a', 'a-average']],
    ['b', 'ESTIMATED', ['b']],
    // Dragon Tiger shoe study: 8 decks and cut/burn are study assumptions → PARTIAL.
    ['c', 'PARTIAL', ['c-independent', 'c-shoe']],
    ['d', 'EXACT', ['d']],
    ['e', 'UNVERIFIED', ['e', 'e-mean']],
    // Baccarat standard: official payouts, 8-deck count assumed → PARTIAL under MODEL_VERIFICATION.
    ['f', 'PARTIAL', ['f', 'f-loss']],
  ] as const) {
    await page.getByTestId(`reality-${id}-run`).click();
    const result = page.getByTestId(`reality-${id}-result`);
    await expect(result).toBeVisible();
    await expect(page.locator(`#reality-${id}`).getByRole('status')).toHaveText('계산 완료');
    for (const chart of charts) {
      const card = result.locator(`#reality-chart-${chart}`);
      await expect(card.locator(`[data-confidence="${confidence}"]`)).toBeVisible();
      await expect(page.getByTestId(`reality-chart-${chart}-chart`)).toBeVisible();
      const toggle = card.getByRole('button', { name: '표', exact: true });
      await toggle.focus();
      await toggle.press('Enter');
      await expect(page.getByTestId(`reality-chart-${chart}-table`).getByRole('table')).toBeVisible();
    }
  }

  const engine = await realityLongRun({ preset: 'baccarat-standard', betId: 'banker', stake: 1_000, trials: 100 });
  const ten = page.getByTestId('reality-chart-a-table').getByRole('row').nth(1);
  await expect(ten.getByRole('cell').nth(1)).toHaveText(`${(engine.rows[0]!.positive.value * 100).toFixed(4)}%`);
  const aRows = page.getByTestId('reality-chart-a-table').locator('tbody tr');
  await expect(aRows.locator('td:nth-child(5)')).toHaveText(['정확 합성곱', '정확 합성곱', '몬테카를로', '몬테카를로']);
  await expect(page.locator('#reality-chart-a [data-method="mixed"]')).toContainText('혼합 계산');
  const martingale = await realityMartingale({ rounds: 8, tableMax: 128_000, bankroll: 255_000 });
  const worst = martingale.distribution[0]!;
  await expect(page.getByTestId('reality-d-rare-loss')).toContainText(`${(worst.probability.value * 100).toFixed(4)}%`);
  await expect(page.getByTestId('reality-d-rare-loss')).toContainText('255,000');
  const jackpot = realityJackpot({ id: 'sicbo-macau', rounds: 100, stake: 1_000 });
  const across = page.getByTestId('reality-chart-e-table').getByRole('row').nth(2);
  await expect(across.getByRole('cell').nth(2)).toHaveText(`${(jackpot.atLeastOne * 100).toFixed(4)}%`);

  await page.getByRole('radio', { name: '전문가', exact: true }).click();
  const disclosures = page.getByTestId(/^reality-[a-f]-result$/).locator('details');
  await expect(disclosures).toHaveCount(6);
  for (const disclosure of await disclosures.all()) {
    await expect(disclosure).toHaveJSProperty('open', true);
  }
  for (const width of [390, 430, 320]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await horizontalOverflow(page), `${width}px horizontal overflow`).toBeLessThanOrEqual(0);
    expect(await clippedText(page), `${width}px clipped text`).toEqual([]);
  }
  // Firefox exercises the same keyboard and mobile flows. Run the DOM accessibility audit in Chromium and WebKit.
  if (browserName !== 'firefox') {
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(axe.violations.map((v) => ({ id: v.id, targets: v.nodes.map((n) => n.target) }))).toEqual([]);
  }
  expect(errors).toEqual([]);
});

test('cancels a running calculation and accepts new inputs and recalculation', async ({ page }) => {
  await page.goto('/#/reality');
  await acknowledge(page);
  const run = page.getByTestId('reality-a-run');
  await run.click();
  const cancel = page.getByTestId('reality-a-cancel');
  await expect(cancel).toBeEnabled();
  await cancel.click();
  await expect(page.locator('#reality-a').getByRole('status')).toHaveText('계산을 취소했습니다.');
  await expect(run).toBeFocused();
  await expect(page.getByTestId('reality-a-result')).toHaveCount(0);
  const section = page.locator('#reality-a');
  await section.getByLabel('게임', { exact: true }).selectOption('roulette-european');
  await expect(section.getByLabel('베팅', { exact: true }).locator('option[value="black"]')).toHaveCount(1);
  await section.getByLabel('베팅', { exact: true }).selectOption('black');
  await run.click();
  await expect(page.getByTestId('reality-a-result')).toBeVisible();
  await expect(section.getByRole('status')).toHaveText('계산 완료');
});
