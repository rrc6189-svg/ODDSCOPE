/**
 * Functional verification in a real browser: Web Worker pool, progress, cancel, charts, exact-vs-estimate
 * labels, persistence, save/load/reproduce/delete, single vs parallel equality, main-thread responsiveness.
 */
import { expect, test, type Page } from '@playwright/test';
import { MODEL_PRESETS, analyzeBet, buildModel } from '@oddscope/games';
import { SHOTS, acknowledge, freshStart, trackErrors } from './helpers';

test.use({ viewport: { width: 1440, height: 900 } });

async function setExpert(page: Page) {
  await page.getByTestId('mode-switch').getByRole('radio', { name: '전문가' }).click();
}

/** Longest gap between animation frames while `during` runs — main-thread blocking indicator. */
async function measureFrames(page: Page, during: () => Promise<void>): Promise<number> {
  await page.evaluate(() => {
    const w = window as unknown as { __gaps: number[]; __stop: boolean };
    w.__gaps = [];
    w.__stop = false;
    let last = performance.now();
    const tick = (t: number) => {
      w.__gaps.push(t - last);
      last = t;
      if (!w.__stop) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await during();
  return page.evaluate(() => {
    const w = window as unknown as { __gaps: number[]; __stop: boolean };
    w.__stop = true;
    return Math.max(...w.__gaps.slice(2));
  });
}

test('run a simulation with the worker pool: progress, results, charts, exact label', async ({ page }) => {
  const errors = trackErrors(page);
  await freshStart(page, '/simulation');
  await acknowledge(page);
  await expect(page.getByTestId('empty-results')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/flow-01-simulation-empty.png`, fullPage: true });

  const maxGap = await measureFrames(page, async () => {
    await page.getByTestId('run-button').click();
    await expect(page.getByTestId('run-status')).toContainText('완료', { timeout: 120_000 });
  });
  await expect(page.getByTestId('key-stats')).toBeVisible();
  await expect(page.getByTestId('stat-ev')).toContainText('원');
  // PHASE 3: the compressed DP solves the default config (200 rounds, flat) exactly within its budget.
  await expect(page.getByTestId('exact-status')).toContainText('정확 계산(동적 계획법) 완료', { timeout: 30_000 });
  await expect(page.getByTestId('stat-ev').locator('[data-confidence]')).toHaveAttribute('data-confidence', 'PARTIAL');
  await expect(page.getByTestId('exact-status')).toContainText('덱 수 8덱 가정');
  // Beginner reading order: headline → key risks → plain explanation → key charts → (collapsed) details.
  await expect(page.getByTestId('result-headline')).toBeVisible();
  await expect(page.getByTestId('key-risks')).toBeVisible();
  await expect(page.getByTestId('plain-explanation')).toBeVisible();
  for (const id of ['chart-paths-chart', 'chart-hist-chart', 'chart-reasons-chart']) {
    await expect(page.getByTestId(id).locator('canvas').first()).toBeVisible();
  }
  await expect(page.getByTestId('chart-fan-chart')).toBeHidden();
  await page.getByTestId('details-stats').locator(':scope > summary').click();
  await expect(page.getByTestId('chart-fan-chart').locator('canvas').first()).toBeVisible();
  await expect(page.getByTestId('metric-table')).toBeVisible();
  await expect(page.getByTestId('explanation')).toContainText('평균적으로');
  await page.screenshot({ path: `${SHOTS}/flow-02-simulation-results.png`, fullPage: true });
  // Table view of a chart.
  await page.locator('#chart-hist').getByRole('button', { name: '표' }).click();
  await expect(page.getByTestId('chart-hist-table')).toBeVisible();

  // Main thread stayed responsive (no frame gap longer than 500 ms while 20,000 sessions ran).
  test.info().annotations.push({ type: 'max-frame-gap-ms', description: maxGap.toFixed(0) });
  expect(maxGap).toBeLessThan(500);

  // Risk lab uses the same run.
  await page.goto('/#/risk');
  await expect(page.getByTestId('risk-stats')).toBeVisible();
  await expect(page.getByTestId('risk-stats').locator('[data-confidence="PARTIAL"][data-method="monte-carlo"]').first()).toBeVisible();
  for (const id of ['chart-exceedance-chart', 'chart-survival-chart', 'chart-streak-chart']) {
    await expect(page.getByTestId(id).locator('canvas').first()).toBeVisible();
  }
  await expect(page.getByTestId('streak-risk-table')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/flow-03-risk-lab.png`, fullPage: true });
  expect(errors).toEqual([]);
});

test('short session is solved exactly: exact labels in simulation and risk labs', async ({ page }) => {
  await freshStart(page, '/simulation');
  await acknowledge(page);
  await setExpert(page);
  await page.getByTestId('preset-select').selectOption('roulette-european');
  await page.getByTestId('rounds-input').fill('30');
  await page.getByTestId('sessions-input').fill('5000');
  await page.getByTestId('run-button').click();
  await expect(page.getByTestId('exact-status')).toContainText('정확 계산(동적 계획법) 완료', { timeout: 30_000 });
  await expect(page.getByTestId('stat-ev')).toContainText('정확값');
  await expect(page.getByTestId('stat-target')).toContainText('정확값');
  const median = page.getByTestId('stat-median');
  await expect(median).toContainText('최종 손익 중앙값');
  await expect(median).toContainText(/\d원/);
  for (const id of ['stat-median', 'stat-neg', 'stat-p01', 'stat-p05', 'stat-cvar']) {
    await expect(page.getByTestId(id).locator('[data-confidence]')).toHaveAttribute('data-confidence', 'EXACT');
  }
  await expect(page.getByTestId('metric-table').getByRole('row', { name: /최종 손익 중앙값/ })).toContainText('정확값');
  await page.screenshot({ path: `${SHOTS}/flow-02b-exact-results.png`, fullPage: true });
  await page.goto('/#/risk');
  await expect(page.getByTestId('risk-stats').getByText('정확값').first()).toBeVisible();
});

test('cancel a long run: partial results are kept and labelled', async ({ page }) => {
  await freshStart(page, '/simulation');
  await acknowledge(page);
  await setExpert(page);
  await page.getByTestId('strategy-select').selectOption('martingale');
  await page.getByTestId('sessions-input').fill('1000000');
  await page.getByTestId('rounds-input').fill('2000');
  await page.getByTestId('run-button').click();
  await expect(page.getByTestId('cancel-button')).toBeVisible();
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${SHOTS}/flow-04-running.png` });
  await page.getByTestId('cancel-button').click();
  await expect(page.getByTestId('run-status')).toContainText('취소됨', { timeout: 30_000 });
  await expect(page.getByTestId('run-button')).toBeEnabled();
  await expect(page.getByText(/세션에서 취소되었습니다/)).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/flow-05-cancelled.png`, fullPage: true });
});

test('input validation blocks invalid runs with a clear message', async ({ page }) => {
  await freshStart(page, '/simulation');
  await acknowledge(page);
  await setExpert(page);
  await page.getByTestId('unit-input').fill('1500');
  await expect(page.getByTestId('input-errors')).toContainText('칩 단위의 배수');
  await expect(page.getByTestId('run-button')).toBeDisabled();
  await page.getByTestId('unit-input').fill('10000');
  await expect(page.getByTestId('input-errors')).toHaveCount(0);
  await page.getByTestId('unit-input').fill('');
  await page.getByTestId('unit-input').blur();
  await expect(page.getByTestId('input-errors')).toContainText('숫자 형식');
  await expect(page.getByTestId('run-button')).toBeDisabled();
  await page.getByTestId('unit-input').fill('10000');
  await expect(page.getByTestId('run-button')).toBeEnabled();
});

test('expert strategy parameters: labelled fields, composite phases JSON editor', async ({ page }) => {
  await freshStart(page, '/simulation');
  await acknowledge(page);
  await setExpert(page);
  await page.getByTestId('strategy-select').selectOption('composite');
  const phases = page.getByLabel('단계 구성 (JSON)');
  await expect(phases).toBeVisible();
  await phases.fill('[{ "strategy": { "id": "flat" }, "switchWhen": { "lossStreakAtLeast": 3 } }, { "strategy": { "id": "dalembert" } }]');
  await phases.blur();
  await expect(page.getByTestId('input-errors')).toHaveCount(0);
  await expect(page.getByTestId('run-button')).toBeEnabled();
  await phases.fill('[{ "strategy": ');
  await phases.blur();
  await expect(phases).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByTestId('input-errors')).toContainText('JSON 형식이 올바르지 않습니다.');
  await expect(page.getByTestId('run-button')).toBeDisabled();
  await page.getByTestId('strategy-select').selectOption('martingale');
  await expect(page.getByLabel('승리 시 규칙 (JSON)')).toBeVisible();
  await expect(page.getByLabel('패배 시 규칙 (JSON)')).toBeVisible();
  await expect(page.getByTestId('run-button')).toBeEnabled();
});

test('inputs persist across reload and mode switches; results persist across mode switch', async ({ page }) => {
  await freshStart(page, '/simulation');
  await acknowledge(page);
  await setExpert(page);
  await page.getByTestId('bankroll-input').fill('2500000');
  await page.getByTestId('bankroll-input').blur();
  await page.getByTestId('sessions-input').fill('2000');
  await page.getByTestId('run-button').click();
  await expect(page.getByTestId('run-status')).toContainText('완료', { timeout: 60_000 });
  // Wait for the exact DP to settle (it replaces the estimate) before reading the value.
  await expect(page.getByTestId('exact-status')).toContainText('정확 계산(동적 계획법) 완료', { timeout: 30_000 });
  const ev = (await page.getByTestId('stat-ev').textContent()) ?? '';
  await page.getByTestId('mode-switch').getByRole('radio', { name: '초보자' }).click();
  await expect(page.getByTestId('stat-ev')).toHaveText(ev);
  await page.getByTestId('mode-switch').getByRole('radio', { name: '전문가' }).click();
  await expect(page.getByTestId('bankroll-input')).toHaveValue('2500000');
  await page.reload();
  await expect(page.getByTestId('bankroll-input')).toHaveValue('2500000');
});

test('saved runs: list, reproduce with the same seed, load, delete; single vs parallel equality', async ({ page }) => {
  await freshStart(page, '/simulation');
  await acknowledge(page);
  await setExpert(page);
  await page.getByTestId('sessions-input').fill('5000');
  await page.getByTestId('run-button').click();
  await expect(page.getByTestId('run-status')).toContainText('완료', { timeout: 60_000 });
  await page.waitForTimeout(3000); // run is saved after the exact DP settles
  await page.goto('/#/settings');
  await expect(page.getByTestId('runs-table')).toBeVisible();
  await page.getByTestId('reproduce').first().click();
  await expect(page.getByTestId('reproduce-msg').first()).toContainText('재현 일치', { timeout: 60_000 });
  await page.getByTestId('parallel-check').click();
  await expect(page.getByTestId('parallel-result')).toContainText('일치', { timeout: 120_000 });
  await expect(page.getByTestId('parallel-result')).not.toContainText('불일치');
  await page.screenshot({ path: `${SHOTS}/flow-06-settings-runs.png`, fullPage: true });
  await page.getByTestId('delete-run').first().click();
  await expect(page.getByTestId('no-runs')).toBeVisible();
});

test('game lab: every variant renders its distribution; conflicting-source warning on Bac Bo', async ({ page }) => {
  const errors = trackErrors(page);
  await freshStart(page, '/games');
  await acknowledge(page);
  await expect(page.getByTestId('game-preset')).toBeVisible();
  const options = page.getByTestId('game-preset').locator('option');
  await expect(options).toHaveCount(MODEL_PRESETS.length);
  for (const preset of MODEL_PRESETS) {
    await page.getByTestId('game-preset').selectOption(preset.key);
    const analysis = analyzeBet(buildModel(preset.spec), preset.defaultBet);
    await expect(page.getByTestId('house-edge')).toHaveText(`${(analysis.houseEdge * 100).toFixed(3)}%`);
    await expect(page.getByTestId('chart-payout-chart').locator('canvas').first()).toBeVisible();
    await page.locator('#chart-payout').getByRole('button', { name: '표', exact: true }).click();
    await expect(page.getByTestId('chart-payout-table').locator('tbody tr').first()).toBeVisible();
    await page.locator('#chart-payout').getByRole('button', { name: '그래프', exact: true }).click();
  }
  await page.getByTestId('game-preset').selectOption('bacbo-evolution');
  await expect(page.getByText('배당표 출처 불일치')).toBeVisible();
  await expect(page.getByTestId('game-source-check')).toContainText('98.87%와 일치');
  await expect(page.locator('#chart-payout [data-confidence]')).toHaveAttribute('data-confidence', 'UNVERIFIED');
  await page.getByTestId('game-preset').selectOption('roulette-european');
  await expect(page.getByTestId('house-edge')).toHaveText('2.703%');
  await expect(page.locator('#chart-payout [data-confidence]')).toHaveAttribute('data-confidence', 'EXACT');
  await expect(page.locator('#chart-payout')).toContainText('자료: 공식 확인');
  await page.screenshot({ path: `${SHOTS}/flow-07-game-lab-roulette.png`, fullPage: true });
  expect(errors).toEqual([]);
});

test('strategy lab: encyclopedia, comparison chart, 30-item tracking table', async ({ page }) => {
  await freshStart(page, '/strategies');
  await acknowledge(page);
  await page.getByTestId('strategy-1-3-2-6').click();
  await expect(page.getByTestId('guide-fields')).toContainText('1, 3, 2, 6');
  await page.getByTestId('tab-compare').click();
  await page.getByTestId('compare-run').click();
  await expect(page.getByTestId('chart-ev-compare-chart').locator('canvas').first()).toBeVisible({ timeout: 120_000 });
  await expect(page.getByRole('button', { name: '비교 실행' })).toBeVisible({ timeout: 120_000 });
  await page.screenshot({ path: `${SHOTS}/flow-08-strategy-compare.png`, fullPage: true });
  await page.getByTestId('tab-rules').click();
  await expect(page.getByTestId('tracking-table').locator('tbody tr')).toHaveCount(30);
  // Graph H: radar of the compared strategies, with the normalisation disclosed.
  await page.getByTestId('tab-compare').click();
  await expect(page.getByTestId('chart-radar-chart').locator('canvas').first()).toBeVisible();
  await expect(page.locator('#chart-radar')).toContainText('정규화 방법');
  await page.locator('#chart-radar').getByRole('button', { name: '표' }).click();
  await expect(page.getByTestId('chart-radar-table')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/flow-09-strategy-radar.png`, fullPage: true });
});
