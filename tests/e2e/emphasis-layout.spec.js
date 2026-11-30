// EMPHASIS LAYOUT (V2.6.8), in the real editor: Captions > Position >
// Layout: Emphasis puts each keyword on its own bigger line, the other words
// stacked around it; with Grow when said it grows there as it is spoken.
// Read from the captions canvas (the export draws with the same code).
import { test, expect } from '@playwright/test';
import { showTool } from './helpers/dock.js';

const APP_URL = 'http://localhost:5173/?splash=0';

async function setup(page) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.readyState >= 2);
  await page.evaluate(() => {
    const words = 'I built a software for myself'.split(' ').map((word, wordIndex) => ({ word, start: 1 + wordIndex * 0.3, end: 1.25 + wordIndex * 0.3, wordIndex, isKeyword: word === 'software' }));
    window.__updateState({ words, phrases: [{ start: 1, end: 3.3, words, breakAfterIndices: [] }], captionEvents: [], currentPreset: 'bold-yellow', enableKeywordHighlighting: true, animationMode: 'karaoke' }, { recordHistory: false });
  });
}

/** The caption's ink at source time t: its height (rows with ink) and widest row span. */
const shapeAt = (page, t) => page.evaluate((time) => new Promise((resolve) => {
  const v = document.getElementById('preview-video');
  v.pause();
  const read = () => requestAnimationFrame(() => requestAnimationFrame(() => {
    const c = document.getElementById('captions-canvas');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let top = Infinity, bottom = -1;
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3] > 40) { top = Math.min(top, y); bottom = Math.max(bottom, y); break; }
    resolve({ height: bottom - top });
  }));
  if (Math.abs(v.currentTime - time) < 1e-6) read(); else { v.addEventListener('seeked', read, { once: true }); v.currentTime = time; }
}), t);

test('Layout: Emphasis — keyword on its own bigger line, growing there as it is said; size; Grow off; Undo', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  await showTool(page, 'Position');
  await expect(page.locator('#caption-layout')).toBeVisible();
  await expect(page.locator('input[name="caption-layout"][value="flow"]')).toBeChecked();
  await expect(page.locator('#emphasis-options')).toHaveCount(0);
  const flow = await shapeAt(page, 3.0);

  await page.locator('label', { has: page.locator('input[name="caption-layout"][value="emphasis"]') }).click();
  expect(await page.evaluate(() => window.__appState.captionLayout)).toBe('emphasis');
  await expect(page.locator('#emphasis-options')).toBeVisible();
  // "software" is said at 1.9s: in line before, on its own line (three lines) after.
  const before = await shapeAt(page, 1.85);
  const after = await shapeAt(page, 3.0);
  console.log('caption height — flow:', flow.height, ' emphasis before said:', before.height, ' after:', after.height);
  expect(Math.abs(before.height - flow.height)).toBeLessThan(4);
  expect(after.height, 'three lines, the middle one bigger').toBeGreaterThan(flow.height * 2.5);

  // Large is bigger again; Grow off puts it on its own line from the start.
  await page.locator('label', { has: page.locator('input[name="emphasis-size"][value="large"]') }).click();
  expect((await shapeAt(page, 3.0)).height).toBeGreaterThan(after.height);
  await page.locator('label:has(#toggle-emphasis-grow)').click();
  expect(await page.evaluate(() => window.__appState.emphasisGrow)).toBe(false);
  expect((await shapeAt(page, 1.2)).height, 'grow off: own line at the start').toBeGreaterThan(flow.height * 2.5);

  // One Undo each: grow back on, size back to Medium, layout back to Flow.
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => window.__appState.emphasisGrow)).toBe(true);
  await expect(page.locator('#toggle-emphasis-grow')).toBeChecked();
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => window.__appState.emphasisSize)).toBe('medium');
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => window.__appState.captionLayout)).toBe('flow');
  expect(errors).toEqual([]);
});
