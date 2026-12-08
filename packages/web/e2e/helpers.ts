import { expect, type Page } from '@playwright/test';

export const PAGES = [
  { path: '/', name: 'overview', heading: '개요' },
  { path: '/games', name: 'game-lab', heading: '게임 랩' },
  { path: '/strategies', name: 'strategy-lab', heading: '전략 랩' },
  { path: '/simulation', name: 'simulation-lab', heading: '시뮬레이션 랩' },
  { path: '/risk', name: 'risk-lab', heading: '위험 랩' },
  { path: '/learn', name: 'learn', heading: '학습 실험실' },
  { path: '/knowledge', name: 'knowledge', heading: '지식' },
  { path: '/settings', name: 'settings', heading: '설정' },
] as const;

export const VIEWPORTS = [
  { width: 320, height: 640 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
] as const;

export const SHOTS = process.env.ODDSCOPE_LEGACY_SHOTS ?? '../../docs/reports/phase3-screenshots';
export const PHASE4_SHOTS = '../../docs/reports/phase4-screenshots';

/** Collect console errors and uncaught page errors. */
export function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    // Firefox logs a font request cancelled by page navigation as an error (NS_BINDING_ABORTED = 2152398850).
    // That is the test navigating away mid-download, not an application error; every other error is kept.
    if (m.type() === 'error' && !/downloadable font: download failed .*status=2152398850/.test(m.text())) errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

export async function acknowledge(page: Page): Promise<void> {
  const gate = page.getByTestId('adult-gate');
  await gate.waitFor({ state: 'visible' });
  await page.getByTestId('adult-ack').click();
  await gate.waitFor({ state: 'detached' });
  await expect.poll(() => page.evaluate(() => new Promise<boolean>((resolve, reject) => {
    const open = indexedDB.open('oddscope');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('kv');
      const request = tx.objectStore('kv').get('settings.v1');
      tx.oncomplete = () => {
        db.close();
        resolve(request.result?.value?.adultAck === true);
      };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }))).toBe(true);
}

export async function freshStart(page: Page, path = '/'): Promise<void> {
  // Each Playwright page fixture already starts in a clean browser context.
  await page.goto(`/#${path}`);
}

/** Horizontal overflow: the document must not be wider than the viewport. */
export async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

/** Elements whose text is clipped (scrollWidth > clientWidth) and that do not scroll on purpose. */
export async function clippedText(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('main h1, main h2, main h3, main button, main label, main dt, main dd, main p, nav a, header button'))) {
      const cs = getComputedStyle(el);
      if (cs.overflowX === 'auto' || cs.overflowX === 'scroll') continue;
      if (el.closest('[data-chart], .overflow-x-auto')) continue;
      // Invisible enlarged touch target (::before inset −12px) widens scrollWidth without clipping any text.
      if (el.classList.contains('hit-area')) continue;
      if (el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0) out.push(`${el.tagName.toLowerCase()}: ${el.textContent?.trim().slice(0, 40)}`);
    }
    return out;
  });
}
