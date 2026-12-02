// CAPTIONS IN 3D (V2.9.18): the Position tool's 3D card tilts every caption,
// or — with one selected — that caption alone; drawn flat, then projected,
// the same steps texts, pictures and shapes take.
//
// Hits :5173 explicitly (caption fonts come from the backend, whose CORS
// allows that port — see per-word-style.spec.js). Requires `npm run dev:all`.
import { test, expect } from '@playwright/test';
import { showTool } from './helpers/dock.js';

const APP_URL = 'http://localhost:5173/?splash=0';

async function setup(page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => {
    const words = ['FIRST', 'CAPTION', 'SECOND', 'CAPTION'].map((w, i) => ({ word: w, start: i, end: i + 0.9, wordIndex: i }));
    const a = { start: 0, end: 1.9, words: words.slice(0, 2), breakAfterIndices: [] };
    const b = { start: 2, end: 3.9, words: words.slice(2), breakAfterIndices: [] };
    window.__updateState({ words, phrases: [a, b], captionTransforms: {}, captionTransform3d: null }, { recordHistory: false });
    window.__captionEvents.captureCaptionEventsFromPhrases([a, b], { force: true });
  });
  await seek(page, 1);
  await page.waitForFunction(() => window.__debugCaptionBoxRect?.() != null);
}

const seek = (page, t) => page.evaluate((x) => new Promise((r) => {
  const v = document.getElementById('preview-video');
  v.pause();
  v.addEventListener('seeked', () => setTimeout(r, 300), { once: true });
  v.currentTime = x;
}), t);

/** The drawn caption's extent on its canvas: height of the inked area, and width of its top and bottom rows. */
const inked = (page) => page.evaluate(() => {
  const c = document.getElementById('captions-canvas');
  const { width, height } = c;
  const d = c.getContext('2d').getImageData(0, 0, width, height).data;
  let top = -1, bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) if (d[(y * width + x) * 4 + 3] > 60) { if (top < 0) top = y; bottom = y; break; }
  }
  return { height: bottom - top };
});

test('the 3D card in the Position tool tilts every caption back like a floor', async ({ page }) => {
  await setup(page);
  await showTool(page, 'Position');
  const flat = await inked(page);
  await page.locator('#caption-3d-enabled-on').click();
  await page.locator('#caption-3d-preset-floor').click();
  await page.waitForTimeout(400);
  const t3d = await page.evaluate(() => window.__appState.captionTransform3d);
  expect(t3d.enabled).toBe(true);
  expect(t3d.rotateX).toBe(62);
  const floor = await inked(page);
  // Tipped back, the caption is much shorter on screen.
  expect(floor.height).toBeLessThan(flat.height * 0.8);
  // One Undo puts it back.
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(400);
  expect((await inked(page)).height).toBeGreaterThan(flat.height * 0.9);
});

test('with one caption selected, only that caption stands in 3D', async ({ page }) => {
  await setup(page);
  const flat = await inked(page);
  const frame = await page.locator('#preview-video').boundingBox();
  const box = await page.evaluate(() => window.__debugCaptionBoxRect());
  await page.mouse.click(frame.x + box.centerX, frame.y + box.centerY);
  await showTool(page, 'Position');
  await expect(page.locator('#caption-3d-scope [data-caption-scope="this"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#caption-3d-enabled-on').click();
  await page.locator('#caption-3d-preset-floor').click();
  await page.waitForTimeout(400);
  const state = await page.evaluate(() => ({
    all: window.__appState.captionTransform3d,
    own: Object.entries(window.__appState.captionTransforms).filter(([k, v]) => k.startsWith('event:') && v.transform3d).length
  }));
  expect(state.all?.enabled ?? false).toBe(false);
  expect(state.own).toBe(1);
  expect((await inked(page)).height).toBeLessThan(flat.height * 0.8);
  // It can go back to every caption's 3D (flat), and Undo brings its own back.
  await page.locator('#caption-3d-clear-own').click();
  await page.waitForTimeout(400);
  expect((await inked(page)).height).toBeGreaterThan(flat.height * 0.9);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(400);
  expect((await inked(page)).height).toBeLessThan(flat.height * 0.8);
  // The other caption stays flat.
  await seek(page, 3);
  expect((await inked(page)).height).toBeGreaterThan(flat.height * 0.9);
});
