import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';
import { BLACKJACK_ASSUMED_S17, analyzeBet, analyzeSideBet, buildModel } from '@oddscope/games';
import { compileSession, materializeConfig, runBatch, summarize, type SerializableSessionConfig } from '@oddscope/simulation';
import { expect, test, type Page } from '@playwright/test';
import { acknowledge, clippedText, horizontalOverflow, trackErrors } from './helpers';

test.use({ viewport: { width: 1440, height: 900 }, actionTimeout: 20_000 });

async function open(page: Page, path: string) {
  await page.goto(`/#/${path}`);
  await acknowledge(page);
}

async function table(page: Page, id: string) {
  await page.locator(`#${id}`).getByRole('button', { name: '표', exact: true }).click();
  return page.getByTestId(`${id}-table`).locator('tbody tr');
}

test('builder edits, reorders, validates and persists named strategies', async ({ page }) => {
  await open(page, 'strategies');
  await page.getByTestId('tab-builder').click();
  await page.getByTestId('builder-name').fill('두 단계 검증');
  await page.getByTestId('builder-add').click();
  await page.getByTestId('builder-units-0').fill('3');
  await page.getByTestId('builder-units-1').fill('0');
  await expect(page.getByTestId('builder-save')).toBeDisabled();
  await expect(page.getByTestId('builder-validation')).toContainText('정수');
  await expect(page.getByTestId('rule-graph')).toHaveCount(0);
  await page.getByTestId('builder-units-1').fill('2');
  await page.getByTestId('builder-loss-0').selectOption('1');
  await page.getByTestId('builder-loss-1').selectOption('0');
  await expect(page.getByTestId('builder-validation')).toContainText('반복 경로');
  await page.getByTestId('builder-up-1').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('builder-units-0')).toHaveValue('2');
  await expect(page.getByTestId('builder-loss-0')).toHaveValue('1');
  await expect(page.getByTestId('chart-rule-graph-chart').locator('canvas').first()).toBeVisible();
  await page.getByTestId('builder-remove-1').click();
  await expect(page.getByTestId('builder-save')).toBeDisabled();
  await expect(page.getByTestId('builder-validation')).toContainText('목록에 있는 단계');
  await page.getByTestId('builder-loss-0').selectOption('complete');
  const states = await table(page, 'chart-rule-graph');
  await expect(states.filter({ has: page.getByRole('cell', { name: '예', exact: true }) }).getByRole('cell').nth(1)).toHaveText('0u');
  await page.getByTestId('builder-save').click();
  await expect(page.getByTestId('builder-validation')).toContainText('전략을 저장했습니다');
  await page.getByTestId('builder-units-0').fill('4');
  await page.getByTestId('builder-save').click();
  await expect(page.getByTestId('builder-validation')).toContainText('전략을 저장했습니다');
  await page.getByTestId('builder-duplicate').click();
  await expect(page.getByTestId('builder-validation')).toContainText('복제했습니다');
  await page.getByTestId('builder-units-0').fill('2');
  await page.getByTestId('builder-save').click();
  await expect(page.getByTestId('builder-validation')).toContainText('전략을 저장했습니다');
  await page.getByTestId('builder-reset').click();
  await expect(page.getByTestId('builder-name')).toHaveValue('');
  await expect(page.getByTestId('builder-units-0')).toHaveValue('1');
  await page.reload();
  await page.getByTestId('tab-builder').click();
  const saved = page.getByTestId('builder-saved');
  await saved.selectOption({ label: '두 단계 검증 (복제)' });
  await expect(page.getByTestId('builder-units-0')).toHaveValue('2');
  const duplicateId = await saved.inputValue();
  await saved.selectOption({ label: '두 단계 검증' });
  await expect(page.getByTestId('builder-units-0')).toHaveValue('4');
  const originalId = await saved.inputValue();
  await page.goto('/#/simulation');
  const strategies = page.getByTestId('strategy-select');
  await page.getByTestId('mode-switch').getByRole('radio', { name: '전문가' }).click();
  await strategies.selectOption(originalId);
  await expect(page.getByText('불러온 설정 · 4배')).toBeVisible();
  await page.getByTestId('rounds-input').fill('1');
  await page.goto('/#/strategies');
  await page.getByTestId('tab-compare').click();
  const checked = page.locator('#compare-setup input:checked');
  while (await checked.count()) await checked.first().uncheck();
  await page.getByRole('checkbox', { name: '두 단계 검증', exact: true }).check();
  await page.getByRole('checkbox', { name: '두 단계 검증 (복제)', exact: true }).check();
  await page.getByTestId('compare-run').click();
  await expect(page.getByTestId('compare-run')).toBeVisible({ timeout: 60_000 });
  const comparison = await table(page, 'chart-ev-compare');
  await expect(comparison).toHaveCount(2);
  await expect(comparison.filter({ hasText: '두 단계 검증 (복제)' }).getByRole('cell').last()).toHaveText('20,000원');
  await expect(comparison.filter({ has: page.getByText('두 단계 검증', { exact: true }) }).getByRole('cell').last()).toHaveText('40,000원');
  await page.getByTestId('tab-builder').click();
  await saved.selectOption(duplicateId);
  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByTestId('builder-delete').click();
  await expect(saved.locator(`option[value="${duplicateId}"]`)).toHaveCount(0);
  await expect(saved.locator(`option[value="${originalId}"]`)).toHaveCount(1);
  await page.goto('/#/settings');
  const downloadEvent = page.waitForEvent('download');
  await page.getByTestId('export').click();
  const download = await downloadEvent;
  const archive = JSON.parse(await readFile(await download.path(), 'utf8')) as {
    schemaVersion: number; kv: { key: string; value: { name?: string } }[];
  };
  expect(archive.schemaVersion).toBe(1);
  expect(archive.kv.find((row) => row.key === originalId)?.value.name).toBe('두 단계 검증');
});

test('blackjack rules and source conflicts, side bet and finite shoe charts', async ({ page }) => {
  const errors = trackErrors(page);
  await open(page, 'games');
  await page.getByTestId('game-preset').selectOption('blackjack-assumed-s17');
  await expect(page.locator('#chart-payout [data-confidence]')).toHaveAttribute('data-confidence', 'UNVERIFIED');
  await expect(page.getByText('가정 규칙 하의 정확값(무한 덱), 플레이어 최선 행동 가정', { exact: true }).first()).toBeVisible();
  await expect(page.getByTestId('game-source-check')).toContainText('외부 기준값 대조 없음');
  await expect(page.getByTestId('game-source-check')).not.toContainText('공개 하우스 엣지와 일치');
  await page.getByTestId('blackjack-rules').locator('summary').click();
  await page.getByTestId('blackjack-soft17').selectOption('h17');
  const h17 = analyzeBet(buildModel({ game: 'blackjack', rules: { ...BLACKJACK_ASSUMED_S17, dealerHitsSoft17: true } }), 'main');
  await expect(page.getByTestId('game-variance')).toHaveText(h17.variance.toFixed(4));
  await expect(page.getByTestId('house-edge')).toHaveText(`${(h17.houseEdge * 100).toFixed(3)}%`);
  await page.getByTestId('use-in-simulation').click();
  await page.goto('/#/simulation');
  await expect(page.getByTestId('preset-select')).toHaveValue('blackjack-assumed-s17');
  await page.getByTestId('blackjack-rules').locator('summary').click();
  await expect(page.getByTestId('blackjack-soft17')).toHaveValue('h17');
  await expect(page.getByText(/한 라운드 최대 노출은 기본 베팅액의 4배/)).toBeVisible();
  await page.goto('/#/games');
  await page.getByTestId('tab-side-bets').click();
  await page.getByTestId('side-game').selectOption('dragontiger-evolution');
  await expect(page.getByTestId('side-bet')).toHaveValue('suited-tie');
  await page.getByTestId('side-rounds').selectOption('1');
  await page.getByTestId('side-run').click();
  const engine = analyzeSideBet(buildModel({ game: 'dragon-tiger', variant: 'evolution' }), {
    sideBetId: 'suited-tie', mainBetId: 'dragon', rounds: [1],
  });
  expect(engine.available).toBe(true);
  if (!engine.available) throw new Error('side bet engine unavailable');
  await expect(page.getByTestId('side-risk-table').locator('tbody tr').first().getByRole('cell').nth(2))
    .toHaveText(`${(engine.side.houseEdge * 100).toFixed(4)}%`);
  await expect(page.getByTestId('side-correlation')).toContainText('상관계수');
  await expect(page.getByTestId('chart-side-cumulative-chart').locator('canvas').first()).toBeVisible();
  const cumulative = await table(page, 'chart-side-cumulative');
  await expect(cumulative.first().getByRole('cell').first()).toHaveText('-100');
  await expect(cumulative.last().getByRole('cell').first()).toHaveText('5000');
  await page.getByTestId('side-deferred').locator('summary').click();
  await expect(page.getByTestId('side-deferred')).toContainText('퍼펙트 페어');
  await page.getByTestId('tab-finite-shoe').click();
  await expect(page.getByTestId('finite-shoe-study')).toContainText('카운팅·예측 도구 아님');
  await page.getByTestId('shoe-run').click();
  const shoe = await table(page, 'chart-shoe-compare');
  await expect(shoe).toHaveCount(40);
  const totals = await shoe.evaluateAll((rows) => rows.reduce((sum, row) => [
    sum[0]! + Number(row.children[1]!.textContent), sum[1]! + Number(row.children[2]!.textContent),
  ], [0, 0]));
  expect(totals).toEqual([2000, 2000]);
  await expect(page.getByTestId('chart-shoe-position-chart').locator('canvas').first()).toBeVisible();
  await page.getByTestId('tab-registry').click();
  await page.getByTestId('deferred-games').locator('summary').click();
  await expect(page.getByTestId('deferred-games')).toContainText('드림 캐처');
  expect(errors).toEqual([]);
});

test('modes, reproducible run settings, chart values and legacy JSON', async ({ page, context, browserName }) => {
  if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page, 'simulation');
  await page.getByTestId('sessions-select').selectOption('5000');
  await page.getByTestId('run-button').click();
  await expect(page.getByTestId('chart-hist-chart')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('run-button')).toBeEnabled();
  await expect(page.locator('#ev-vs-win')).toBeVisible();
  await page.getByTestId('chart-hist-guide').locator('summary').click();
  await expect(page.getByTestId('chart-hist-guide')).toContainText('가로축은 최종 손익');
  await page.getByTestId('mode-switch').getByRole('radio', { name: '전문가' }).click();
  await expect(page.getByTestId('chart-hist-guide')).toHaveCount(0);
  await expect(page.getByTestId('details-method')).toHaveJSProperty('open', true);
  await page.getByTestId('repro-settings').locator('summary').click();
  const json = await page.getByTestId('repro-json').textContent();
  const settings = JSON.parse(json!) as { config: SerializableSessionConfig; seed: number; completedSessions: number; engineVersion: string };
  expect(settings.config.model.game).toBe('baccarat');
  expect(settings.seed).toBe(20261124);
  expect(settings.engineVersion).toBeTruthy();
  await page.getByTestId('copy-repro-config').click();
  if (browserName === 'chromium') {
    await expect(page.getByTestId('repro-settings').getByRole('status')).toHaveText('전체 설정을 복사했습니다.');
    expect(JSON.parse(await page.evaluate(() => navigator.clipboard.readText()))).toEqual(settings);
  } else {
    await expect(page.getByTestId('repro-settings').getByRole('status')).toContainText(/복사했습니다|선택해 복사/);
  }
  const compiled = compileSession(materializeConfig(settings.config));
  const summary = summarize(runBatch(compiled, { config: compiled.config, sessions: settings.completedSessions, seed: settings.seed }), compiled);
  for (const [id, counts] of [
    ['chart-hist', summary.profit.histogram.counts],
    ['chart-mdd', summary.maxDrawdown.histogram!.counts],
  ] as const) {
    const rows = await table(page, id);
    expect(await rows.getByRole('cell').evaluateAll((cells) => cells
      .filter((_, i) => i % 2 === 1).map((cell) => Number(cell.textContent)))).toEqual(counts);
  }
  await expect(page.locator('#chart-tail')).toContainText(/CVaR 5%/);
  await expect(page.locator('#chart-convergence')).toContainText(/이론선/);
  await page.goto('/#/settings');
  await expect(page.getByTestId('runs-table')).toBeVisible({ timeout: 30_000 });
  await page.locator('input[type=file]').setInputFiles({
    name: 'legacy.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'oddscope-export', schemaVersion: 1, kv: [{ key: 'legacy-example', value: 23 }], runs: [] })),
  });
  await expect(page.getByText('0개의 실행 기록을 가져왔습니다.')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('runs-table')).toBeVisible();
});

for (const width of [320, 390, 768, 1440]) {
  test(`phase 4 layout and accessibility at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page, 'strategies');
    await page.getByTestId('tab-builder').click();
    await page.getByTestId('builder-add').click();
    await expect(page.getByTestId('chart-rule-graph-chart')).toBeVisible();
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
    expect(await clippedText(page)).toEqual([]);
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(axe.violations.map((v) => v.id)).toEqual([]);
  });
}

