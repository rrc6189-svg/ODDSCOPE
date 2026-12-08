/**
 * PHASE 3 browser verification: graphs H/I/J, Monte Carlo fallback label, beginner/expert result disclosure,
 * strategy rule visualisation, learning lab, game rule registry, keyboard operation of tabs and disclosures,
 * small-screen input/result tabs.
 */
import { expect, test, type Page } from '@playwright/test';
import { SHOTS, acknowledge, freshStart, horizontalOverflow, trackErrors } from './helpers';

test.use({ viewport: { width: 1440, height: 900 } });

async function setExpert(page: Page) {
  await page.getByTestId('mode-switch').getByRole('radio', { name: '전문가' }).click();
}

async function quickRun(page: Page, sessions = '5000') {
  await page.getByTestId('sessions-input').fill(sessions);
  await page.getByTestId('run-button').click();
  await expect(page.getByTestId('run-status')).toContainText('완료', { timeout: 120_000 });
}

test('state-space too large: Monte Carlo fallback is labelled; replay (graph I) plays a computed session', async ({ page }) => {
  const errors = trackErrors(page);
  await freshStart(page, '/simulation');
  await acknowledge(page);
  await setExpert(page);
  await page.getByTestId('strategy-select').selectOption('martingale');
  await quickRun(page);
  await expect(page.getByTestId('exact-status')).toContainText('몬테카를로 추정값', { timeout: 30_000 });
  await expect(page.getByTestId('stat-ev').locator('[data-confidence]')).toHaveAttribute('data-method', 'monte-carlo');
  await expect(page.getByTestId('stat-median').locator('[data-confidence]')).toHaveAttribute('data-confidence', 'PARTIAL');
  // Expert mode: the detail sections are open.
  await expect(page.getByTestId('method-sources')).toBeVisible();
  await expect(page.getByTestId('convergence-status')).toContainText('95% 구간 반폭');
  await expect(page.getByTestId('perf-line')).toContainText('집계 Worker');
  // Replay.
  const replay = page.getByTestId('replay-panel');
  await expect(replay.getByTestId('replay-status')).toContainText('/', { timeout: 30_000 });
  await replay.getByTestId('replay-next').click();
  await expect(replay.getByTestId('replay-status')).toContainText('1 /');
  await replay.getByTestId('replay-end').click();
  await expect(replay.getByTestId('replay-status')).toContainText('종료:');
  await replay.getByTestId('replay-reset').click();
  await expect(replay.getByTestId('replay-status')).toContainText(/^0 \//);
  await replay.getByTestId('replay-play').click();
  await page.waitForTimeout(800);
  await replay.getByTestId('replay-play').click(); // pause
  const paused = (await replay.getByTestId('replay-status').textContent()) ?? '';
  expect(Number(paused.split(' /')[0])).toBeGreaterThan(0);
  await expect(page.getByTestId('chart-replay-chart').locator('canvas').first()).toBeVisible();
  await page.locator('#chart-replay').getByRole('button', { name: '표' }).click();
  await expect(page.getByTestId('chart-replay-table')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/p3-01-fallback-replay.png`, fullPage: true });
  expect(errors).toEqual([]);
});

test('beginner mode: details are collapsed and open with the keyboard', async ({ page }) => {
  await freshStart(page, '/simulation');
  await acknowledge(page);
  await page.getByTestId('run-button').click();
  await expect(page.getByTestId('key-stats')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('method-sources')).toBeHidden();
  await page.getByTestId('details-method').locator(':scope > summary').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('method-sources')).toBeVisible();
  await expect(page.getByTestId('method-sources')).toContainText('바카라');
  await page.screenshot({ path: `${SHOTS}/p3-02-beginner-results.png`, fullPage: true });
});

test('risk lab: sensitivity (graph J) recomputes on the slider, shows method and intervals, no "best" marking', async ({ page }) => {
  const errors = trackErrors(page);
  await freshStart(page, '/simulation');
  await acknowledge(page);
  await setExpert(page);
  await quickRun(page, '2000');
  await page.goto('/#/risk');
  const panel = page.getByTestId('sensitivity-panel');
  await expect(panel.getByTestId('sens-point')).toContainText('기대손익', { timeout: 60_000 });
  await expect(page.getByTestId('chart-sens-money-chart').locator('canvas').first()).toBeVisible({ timeout: 90_000 });
  const before = (await panel.getByTestId('sens-value').textContent()) ?? '';
  const slider = panel.getByTestId('sens-slider');
  await slider.focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
  await expect(panel.getByTestId('sens-value')).not.toHaveText(before);
  await expect(panel.getByTestId('sens-status')).toContainText(/정확 계산|몬테카를로/, { timeout: 60_000 });
  await panel.getByTestId('sens-param').selectOption('maxRounds');
  await expect(page.getByTestId('chart-sens-prob-chart').locator('canvas').first()).toBeVisible({ timeout: 90_000 });
  await expect(panel.getByTestId('sens-status')).not.toContainText('계산 중', { timeout: 90_000 });
  // Regression: the previous input's slider value must never be plotted on the new input's axis.
  await page.locator('#chart-sens-prob').getByRole('button', { name: '표' }).click();
  const xs = await page.getByTestId('chart-sens-prob-table').locator('tbody tr td:first-child').allTextContents();
  expect(xs.length).toBeGreaterThan(0);
  for (const x of xs) {
    expect(x).toMatch(/회$/);
    expect(Number(x.replace(/[^0-9]/g, ''))).toBeLessThanOrEqual(2_000);
  }
  await expect(panel).not.toContainText('최적값');
  await expect(panel).toContainText('“최적”이나 “추천”이 아니며');
  await page.screenshot({ path: `${SHOTS}/p3-03-risk-sensitivity.png`, fullPage: true });
  expect(errors).toEqual([]);
});

test('strategy lab: rule visualisation (state graph, loss chain, exposure); tabs work with arrow keys', async ({ page }) => {
  const errors = trackErrors(page);
  await freshStart(page, '/strategies');
  await acknowledge(page);
  await page.getByTestId('tab-guide').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('tab-graph')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('tab-graph')).toBeFocused();
  await page.getByTestId('graph-strategy').selectOption('martingale');
  await expect(page.getByTestId('chart-rule-graph-chart').locator('canvas').first()).toBeVisible();
  await expect(page.getByTestId('chart-loss-chain-chart').locator('canvas').first()).toBeVisible();
  await expect(page.getByTestId('rule-exposure')).toContainText('연패 뒤');
  await page.locator('#chart-loss-chain').getByRole('button', { name: '표' }).click();
  await expect(page.getByTestId('chart-loss-chain-table')).toContainText('1024');
  await page.screenshot({ path: `${SHOTS}/p3-04-strategy-rules.png`, fullPage: true });
  await page.getByTestId('graph-strategy').selectOption('kelly');
  await expect(page.getByTestId('rule-graph')).toContainText('내부 상태가 없고');
  expect(errors).toEqual([]);
});

test('learning lab: five experiments render from the engine with theory lines and tables', async ({ page }) => {
  const errors = trackErrors(page);
  await freshStart(page, '/learn');
  await acknowledge(page);
  for (const id of ['chart-learn-streak', 'chart-learn-longest', 'chart-learn-share', 'chart-learn-deficit', 'chart-learn-replacement', 'chart-learn-lln-mean', 'chart-learn-lln-total']) {
    await expect(page.getByTestId(`${id}-chart`).locator('canvas').first()).toBeVisible({ timeout: 60_000 });
  }
  await expect(page.getByTestId('learn-example')).toHaveText(/^[RB0]+$/);
  await page.locator('#chart-learn-streak').getByRole('button', { name: '표' }).click();
  await expect(page.getByTestId('chart-learn-streak-table')).toContainText('48.65%');
  await page.screenshot({ path: `${SHOTS}/p3-05-learn.png`, fullPage: true });
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test('game lab: rule registry with statuses, filter, sources and unreached pages', async ({ page }) => {
  const errors = trackErrors(page);
  await freshStart(page, '/games');
  await acknowledge(page);
  await page.getByTestId('tab-registry').click();
  const rows = page.getByTestId('registry-rows').locator('tbody tr');
  const all = await rows.count();
  expect(all).toBeGreaterThanOrEqual(30);
  await page.getByTestId('registry-filter').selectOption('VERIFIED');
  await expect(rows).toHaveCount(3);
  await page.getByTestId('registry-filter').selectOption('SOURCE_CONFLICT');
  await expect(page.getByTestId('registry-rows')).toContainText('박보');
  await page.getByTestId('registry-filter').selectOption('all');
  await page.getByTestId('registry-bac-bo').locator(':scope > summary').click();
  await expect(page.getByTestId('registry-bac-bo')).toContainText('출처 간 차이');
  await page.getByTestId('registry-sources').locator(':scope > summary').click();
  await expect(page.getByTestId('registry-sources')).toContainText('HTTP 404');
  await page.screenshot({ path: `${SHOTS}/p3-06-registry.png`, fullPage: true });
  expect(errors).toEqual([]);
});

test.describe('small screen', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test('input/result tabs: run switches to results, inputs keep their values', async ({ page }) => {
    await freshStart(page, '/simulation');
    await acknowledge(page);
    await expect(page.getByTestId('tab-inputs')).toHaveAttribute('aria-selected', 'true');
    await page.getByTestId('sessions-select').selectOption('5000');
    await page.getByTestId('run-button').tap();
    await expect(page.getByTestId('tab-results')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('result-headline')).toBeVisible({ timeout: 60_000 });
    await page.screenshot({ path: `${SHOTS}/p3-07-390-results-tab.png`, fullPage: true });
    await page.getByTestId('tab-inputs').tap();
    await expect(page.getByTestId('sessions-select')).toHaveValue('5000');
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });
});
