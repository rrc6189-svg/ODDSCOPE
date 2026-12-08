/**
 * Builds a PHASE result report (REPORT_PHASE env, default 3):
 *   docs/reports/PHASE{N}-RESULT-REPORT.html            (images referenced from phase{N}-screenshots/)
 *   docs/reports/PHASE{N}-RESULT-REPORT-standalone.html (same page, real screenshots embedded as JPEG data URLs)
 *   docs/reports/PHASE{N}-RESULT-REPORT.pdf             (Chromium print of the standalone page)
 * Usage: [REPORT_PHASE=4] node packages/web/scripts/build-report.mjs <head+style file> <body file> <e2e summary text>
 */
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const [styleFile, bodyFile, e2eText] = process.argv.slice(2);
const N = process.env.REPORT_PHASE ?? '3';
const reports = resolve(dirname(fileURLToPath(import.meta.url)), '../../../docs/reports');
const head = `<!doctype html>\n<html lang="ko">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>ODDSCOPE PHASE ${N} 결과 보고서</title>\n`;
const html = head + readFileSync(styleFile, 'utf8') + readFileSync(bodyFile, 'utf8').replace('{{E2E_HTML}}', e2eText);
writeFileSync(`${reports}/PHASE${N}-RESULT-REPORT.html`, html);

const browser = await chromium.launch();
const page = await browser.newPage();
// Re-encode each screenshot as JPEG (max 1400 px wide) so the standalone file stays small. Pixels are not edited.
let standalone = html;
for (const m of [...html.matchAll(new RegExp(`src="(phase${N}-screenshots/[^"]+\\.png)"`, 'g'))]) {
  const png = readFileSync(`${reports}/${m[1]}`).toString('base64');
  const jpeg = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const scale = Math.min(1, 1400 / img.naturalWidth);
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.82);
  }, png);
  standalone = standalone.replace(`src="${m[1]}"`, `src="${jpeg}"`);
}
writeFileSync(`${reports}/PHASE${N}-RESULT-REPORT-standalone.html`, standalone);
await page.goto(pathToFileURL(`${reports}/PHASE${N}-RESULT-REPORT-standalone.html`).href);
await page.pdf({ path: `${reports}/PHASE${N}-RESULT-REPORT.pdf`, format: 'A4', printBackground: true, margin: { top: '16mm', bottom: '18mm', left: '14mm', right: '14mm' } });
await browser.close();
console.log('report built');
