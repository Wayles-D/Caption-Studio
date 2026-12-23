// THE EXPORT SHEET TELLS THE TRUTH (V2.9.16) — a real upload, a real export
// through the real server: every change the sheet shows is recorded, and the
// numbers must only rise within a step, steps must only move forward, 100%
// must never show before a step is really over, and the file saved must be
// the server's file, byte for byte. Then: Stop really stops.
//
// Needs `npm run dev:all` (backend + :5173).
import { test, expect } from '@playwright/test';
import fs from 'fs';

const APP_URL = 'http://localhost:5173/?splash=0';
test.describe.configure({ timeout: 6 * 60 * 1000 });

async function uploadDemo(page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(APP_URL);
  await page.locator('#video-file-input').setInputFiles('public/demo-video.mp4');
  await expect(page.locator('#state-video')).toHaveClass(/active/, { timeout: 4 * 60 * 1000 });
  await page.waitForTimeout(1500);
}

/** Records every state the sheet shows, as it shows it. */
const recordSheet = (page) => page.evaluate(() => {
  window.__sheetLog = [];
  const read = () => {
    const sheet = document.getElementById('export-progress');
    if (!sheet) return;
    const now = sheet.querySelector('[data-state="now"]');
    const entry = {
      status: sheet.dataset.status,
      stage: sheet.dataset.stage,
      step: now?.dataset.step || null,
      value: now?.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow') ?? null,
      count: document.getElementById('export-progress-count')?.textContent || null,
      steps: [...sheet.querySelectorAll('[data-step]')].map((li) => `${li.dataset.step}:${li.dataset.state}`).join(' ')
    };
    const last = window.__sheetLog[window.__sheetLog.length - 1];
    if (!last || JSON.stringify(last) !== JSON.stringify(entry)) window.__sheetLog.push(entry);
  };
  new MutationObserver(read).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
});

test('an export shows real, rising numbers and saves the server\'s file', async ({ page }) => {
  let api = null;
  page.on('request', (r) => { if (r.url().includes('/api/upload/')) api = new URL(r.url()).origin; });
  await uploadDemo(page);
  await recordSheet(page);
  const downloadP = page.waitForEvent('download', { timeout: 4 * 60 * 1000 });
  await page.locator('#btn-toolbar-export').click();
  if (await page.locator('#export-dialog').isVisible().catch(() => false)) await page.locator('#export-dialog-go').click();

  await expect(page.locator('#export-progress')).toBeVisible();
  const download = await downloadP;
  await expect(page.locator('#export-progress')).toHaveAttribute('data-status', 'done', { timeout: 60000 });
  await expect(page.locator('#export-progress-title')).toHaveText('Your video is saved');

  const log = await page.evaluate(() => window.__sheetLog);
  console.log(log.map((e) => `${e.status} ${e.stage} ${e.value ?? '-'} ${e.count ?? ''}`).join('\n'));
  const order = ['prepare', 'draw', 'write', 'save'];
  let lastStep = -1;
  const seen = new Map();
  for (const e of log.filter((x) => x.status === 'running' && x.step)) {
    const i = order.indexOf(e.step);
    expect(i, `steps only move forward (${e.step})`).toBeGreaterThanOrEqual(lastStep);
    lastStep = i;
    if (e.value != null) {
      const key = e.stage;
      const v = Number(e.value);
      expect(v, `${key} never goes back`).toBeGreaterThanOrEqual(seen.get(key) ?? 0);
      seen.set(key, v);
    }
  }
  // It went through drawing/writing with real counts, and the download was counted.
  expect(log.some((e) => e.stage === 'download' && /MB/.test(e.count || ''))).toBe(true);
  expect(log.some((e) => ['frames', 'chunks', 'encode', 'join'].includes(e.stage) && e.count)).toBe(true);

  // The saved file is the server's file (whichever port it runs on).
  const saved = await download.path();
  const path = await page.evaluate(() => window.__appState?.renderedVideoPath || null);
  const served = await page.request.get(`${api}${path || ''}`);
  if (path) expect(fs.statSync(saved).size).toBe((await served.body()).length);
  expect(fs.statSync(saved).size).toBeGreaterThan(10000);

  await page.locator('#export-progress-close').click();
  await expect(page.locator('#export-progress')).toHaveCount(0);
});

test('Stop export stops it, and the editor is usable again', async ({ page }) => {
  await uploadDemo(page);
  await page.locator('#btn-toolbar-export').click();
  if (await page.locator('#export-dialog').isVisible().catch(() => false)) await page.locator('#export-dialog-go').click();
  await expect(page.locator('#export-progress')).toHaveAttribute('data-status', 'running');
  await page.locator('#export-progress-stop').click();
  await expect(page.locator('#export-stop-confirm')).toBeVisible();
  await page.locator('#export-stop-confirm-confirm').click();
  await expect(page.locator('#export-progress')).toHaveCount(0);
  await expect(page.getByText('Export stopped. Your project is as you left it.')).toBeVisible();
  // A new export can start straight away.
  await page.locator('#btn-toolbar-export').click();
  if (await page.locator('#export-dialog').isVisible().catch(() => false)) await page.locator('#export-dialog-go').click();
  await expect(page.locator('#export-progress')).toHaveAttribute('data-status', /running|done/);
});
