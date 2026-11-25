/**
 * Performance measurement (PHASE 3, STEP 2): 5k / 20k / 100k / 200k / 500k / 1M sessions of the default lab
 * configuration with a fixed seed. Records wall time, longest animation-frame gap (UI responsiveness), main-thread
 * JS heap (Chromium `performance.memory`), worker count and errors. Only measured values are written.
 *
 * Run against another build (e.g. the PHASE 2 baseline) with PERF_BASE_URL=http://localhost:4174 PERF_LABEL=phase2.
 * The test only uses selectors that exist in both versions (expert form, sessions-input, run-button, run-status).
 */
import { expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { acknowledge, freshStart, trackErrors } from './helpers';

const SIZES = (process.env.PERF_SIZES ?? '5000,20000,100000,200000,500000,1000000').split(',').map(Number);
const LABEL = process.env.PERF_LABEL ?? 'phase3';
const BASE = process.env.PERF_BASE_URL;

test.use({ viewport: { width: 1440, height: 900 }, ...(BASE ? { baseURL: BASE } : {}) });
test.setTimeout(1_800_000);

test(`performance: ${SIZES.join(', ')} sessions (${LABEL})`, async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'performance.memory and the reference numbers are Chromium-only');
  const errors = trackErrors(page);
  await freshStart(page, '/simulation');
  await acknowledge(page);
  await page.getByTestId('mode-switch').getByRole('radio', { name: '전문가' }).click();
  const results: Record<string, unknown>[] = [];
  for (const n of SIZES) {
    await page.getByTestId('sessions-input').fill(String(n));
    await page.getByTestId('sessions-input').blur();
    await expect(page.getByTestId('run-button')).toBeEnabled();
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
    const t0 = Date.now();
    await page.getByTestId('run-button').click();
    await expect(page.getByTestId('run-status')).toContainText('완료', { timeout: 1_500_000 });
    const wallMs = Date.now() - t0;
    const m = await page.evaluate(() => {
      const w = window as unknown as { __gaps: number[]; __stop: boolean };
      w.__stop = true;
      const gaps = w.__gaps.slice(2).sort((a, b) => a - b);
      const mem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
      return {
        maxFrameGapMs: Math.round(gaps[gaps.length - 1] ?? 0),
        p99FrameGapMs: Math.round(gaps[Math.floor(gaps.length * 0.99)] ?? 0),
        frames: gaps.length,
        mainHeapMB: mem ? +(mem.usedJSHeapSize / 1048576).toFixed(1) : null,
      };
    });
    const status = (await page.getByTestId('run-status').textContent()) ?? '';
    const workerText = (await page.getByText(/Worker \d+개 · 코어/).first().textContent()) ?? '';
    const perfLine = (await page.getByTestId('perf-line').count()) ? ((await page.getByTestId('perf-line').textContent()) ?? '') : null;
    results.push({ sessions: n, wallMs, ...m, status: status.trim(), workers: workerText.trim(), perfLine: perfLine?.trim() ?? null, errors: [...errors] });
    test.info().annotations.push({ type: `perf-${n}`, description: `${wallMs} ms · max gap ${m.maxFrameGapMs} ms · heap ${m.mainHeapMB} MB` });
  }
  mkdirSync('../../docs/reports', { recursive: true });
  writeFileSync(`../../docs/reports/perf-${LABEL}.json`, JSON.stringify({ label: LABEL, measuredAt: new Date().toISOString(), userAgent: await page.evaluate(() => navigator.userAgent), cores: await page.evaluate(() => navigator.hardwareConcurrency), results }, null, 2));
  expect(errors).toEqual([]);
});
