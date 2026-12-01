// AN ICON PICKED FOR A WORD SHOWS (V2.9.15). It used to be ignored unless the
// caption-wide Keyword icons switch was on AND the word a keyword — so picking
// one "did nothing". Now any word can carry any of Lucide's ~1,700 icons,
// found by name or meaning ("money" → banknote), and it is drawn.
import { test, expect } from '@playwright/test';
import { showTool } from './helpers/dock.js';

const APP_URL = 'http://localhost:5173/?splash=0';

test('a picked icon appears on a plain word with Keyword icons off; the search finds it; None takes it off', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.readyState >= 2);
  await page.evaluate(() => {
    const words = [{ word: 'THIS', start: 0.2, end: 0.6, wordIndex: 0 }, { word: 'MATTERS', start: 0.6, end: 3, wordIndex: 1 }];
    window.__updateState({ words, phrases: [{ start: 0.2, end: 3, words, breakAfterIndices: [] }], keywordIcons: 'off', captionTransforms: {} }, { recordHistory: false });
  });
  await page.evaluate(() => new Promise((r) => { const v = document.getElementById('preview-video'); v.pause(); v.addEventListener('seeked', () => setTimeout(r, 400), { once: true }); v.currentTime = 2; }));
  const ink = () => page.evaluate(() => {
    const c = document.getElementById('captions-canvas');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 40) n++;
    return n;
  });
  const before = await ink();

  // Select MATTERS on the video; its Word panel opens.
  const f = await page.locator('#preview-video').boundingBox();
  const r = await page.evaluate(() => window.__debugWordScreenRect(1));
  await page.mouse.click(f.x + r.centerX, f.y + r.centerY);
  await page.mouse.click(f.x + r.centerX, f.y + r.centerY);
  await showTool(page, 'Word');
  const search = page.locator('#word-icon-search');
  await expect(search).toBeVisible();
  await search.fill('rocket');
  await page.locator('[data-word-icon="Rocket"]').click();
  await expect.poll(() => page.evaluate(() => window.__appState.captionTransforms?.w1?.style?.keywordIcon)).toBe('Rocket');
  await page.waitForTimeout(400);
  const withIcon = await ink();
  expect(withIcon).toBeGreaterThan(before + 30);

  // Meaning search: "money" finds the banknote.
  await search.fill('money');
  await expect(page.locator('[data-word-icon="Banknote"]')).toBeVisible();

  // None takes it off again.
  await search.fill('');
  await page.locator('[data-word-icon="none"]').click();
  await page.waitForTimeout(400);
  expect(Math.abs((await ink()) - before)).toBeLessThan(10);
});
