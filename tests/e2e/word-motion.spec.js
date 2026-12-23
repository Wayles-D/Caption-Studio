// ONE WORD, ITS OWN MOTION (V2.9.18, part B1.2): with a word selected, the
// Motion tool's cards apply to THAT word — a text motion, a mark, a focus
// flash — keyword or not; As caption gives it back to its caption, None
// switches the caption's off for it alone.
//
// Hits :5173 explicitly (caption fonts come from the backend, whose CORS
// allows that port — see per-word-style.spec.js). Requires `npm run dev:all`.
import { test, expect } from '@playwright/test';
import { showTool } from './helpers/dock.js';

const APP_URL = 'http://localhost:5173/?splash=0';

async function setup(page, extra = {}) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate((more) => {
    const words = [
      { word: 'ONE', start: 0, end: 1, wordIndex: 0 },
      { word: 'TWO', start: 1, end: 2, wordIndex: 1, isKeyword: !!more.keyword },
      { word: 'SIX', start: 2, end: 3, wordIndex: 2 }
    ];
    window.__updateState({ words, phrases: [{ start: 0, end: 3, words, breakAfterIndices: [] }], captionTransforms: {}, textMotion: 'none', keywordMark: more.mark || 'none', focusFlash: 'none' }, { recordHistory: false });
  }, extra);
  await seek(page, 1.5);
  await page.waitForFunction(() => window.__debugCaptionBoxRect?.() != null);
}

const seek = (page, t) => page.evaluate((x) => new Promise((r) => {
  const v = document.getElementById('preview-video');
  v.pause();
  v.addEventListener('seeked', () => setTimeout(r, 250), { once: true });
  v.currentTime = x;
}), t);

async function selectWord(page, index) {
  const frame = await page.locator('#preview-video').boundingBox();
  const r = await page.evaluate((i) => window.__debugWordScreenRect(i), index);
  await page.mouse.click(frame.x + r.centerX, frame.y + r.centerY);
  await page.mouse.click(frame.x + r.centerX, frame.y + r.centerY);
  expect((await page.evaluate(() => window.__debugGroupState())).selectedWordIndex).toBe(index);
  // The word's own panel opens first; switching before it does is undone by it.
  await expect(page.locator('#dock-tools').getByRole('button', { name: 'Word', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await showTool(page, 'Motion');
  await page.waitForTimeout(300);
}

const entry = (page, i) => page.evaluate((k) => window.__appState.captionTransforms?.[`w${k}`] || {}, i);

/** Pixels of one word's area on the caption canvas, as a string (to compare frames). */
const wordPixels = (page, i) => page.evaluate((k) => {
  const r = window.__debugWordScreenRect(k);
  const frame = document.getElementById('preview-video').getBoundingClientRect();
  const c = document.getElementById('captions-canvas');
  const cr = c.getBoundingClientRect();
  const s = c.width / cr.width;
  const x = Math.round((frame.x + r.centerX - r.width / 2 - cr.left) * s);
  const y = Math.round((frame.y + r.centerY - r.height / 2 - cr.top) * s);
  return Array.from(c.getContext('2d').getImageData(x, y, Math.max(1, Math.round(r.width * s)), Math.max(1, Math.round(r.height * s))).data).join(',');
}, i);

/** Caption-canvas pixels close to the default mark yellow (#FFD43B). */
const yellow = (page) => page.evaluate(() => {
  const c = document.getElementById('captions-canvas');
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && d[i] > 230 && d[i + 1] > 190 && d[i + 1] < 230 && d[i + 2] < 110) n++;
  return n;
});

test('with a word selected the Motion tool applies to that word: its own mark, on a word that is not a keyword', async ({ page }) => {
  await setup(page);
  await selectWord(page, 1);
  await expect(page.locator('[data-motion-scope="word"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#motion-word-hint')).toContainText('TWO');
  await page.locator('[data-motion-group="mark"] [data-motion-style="underline"]').click();
  expect((await entry(page, 1)).keywordMark).toBe('underline');
  // The project-wide setting is untouched.
  expect(await page.evaluate(() => window.__appState.keywordMark)).toBe('none');
  await seek(page, 1.8);
  expect(await yellow(page)).toBeGreaterThan(10); // a thin underline: 0 without it
  // As caption: back to its caption (no mark).
  await page.locator('#motion-word-inherit-keywordMark').click();
  expect((await entry(page, 1)).keywordMark).toBeUndefined();
  await seek(page, 1.85);
  expect(await yellow(page)).toBe(0);
});

test('None switches the caption\'s mark off for one keyword', async ({ page }) => {
  await setup(page, { keyword: true, mark: 'underline' });
  await seek(page, 1.8);
  expect(await yellow(page)).toBeGreaterThan(30);
  await selectWord(page, 1);
  await page.locator('[data-motion-group="mark"] [data-motion-style="none"]').click();
  expect((await entry(page, 1)).keywordMark).toBe('none');
  await seek(page, 1.85);
  expect(await yellow(page)).toBe(0);
});

test('a word\'s own text motion moves it as it is said; its neighbours keep still', async ({ page }) => {
  await setup(page);
  await selectWord(page, 1);
  await page.locator('[data-motion-group="word"] [data-motion-style="pop"]').click();
  expect((await entry(page, 1)).textMotion).toBe('pop');
  await seek(page, 1.04);
  const early = [await wordPixels(page, 0), await wordPixels(page, 1)];
  await seek(page, 1.9);
  const late = [await wordPixels(page, 0), await wordPixels(page, 1)];
  expect(late[1]).not.toBe(early[1]);
  expect(late[0]).toBe(early[0]);
});

test('a word\'s own focus flash: the video flashes as that word is said', async ({ page }) => {
  await setup(page);
  await selectWord(page, 0);
  await page.locator('#focus-flash input[value="mono"]').check();
  expect((await entry(page, 0)).focusFlash).toBe('mono');
  await seek(page, 0.3);
  await expect.poll(() => page.evaluate(() => document.getElementById('preview-video').style.filter)).toContain('grayscale');
  await seek(page, 2.2);
  await expect.poll(() => page.evaluate(() => document.getElementById('preview-video').style.filter)).toBe('');
});
