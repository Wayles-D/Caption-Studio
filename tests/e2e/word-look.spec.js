// ONE WORD, EVERY LOOK (V2.9.17, part B1.1): a word's own size, letter
// spacing, stretch, background box/pill, colour while it is said, and the
// As caption / On / Off switches — set from the Word panel, drawn on the
// video, keyframeable.
//
// Hits :5173 explicitly (see per-word-style.spec.js): caption fonts come from
// the backend, whose CORS allows that port. Requires `npm run dev:all`.
import { test, expect } from '@playwright/test';
import { showTool } from './helpers/dock.js';

const APP_URL = 'http://localhost:5173/?splash=0';

async function setup(page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => {
    const words = [
      { word: 'ONE', start: 0, end: 1, wordIndex: 0 },
      { word: 'TWO', start: 1, end: 2, wordIndex: 1 },
      { word: 'SIX', start: 2, end: 3, wordIndex: 2 }
    ];
    window.__updateState({ words, phrases: [{ start: 0, end: 3, words, breakAfterIndices: [] }], captionTransforms: {} }, { recordHistory: false });
  });
  await seek(page, 1.5);
  await page.waitForFunction(() => window.__debugCaptionBoxRect?.() != null);
}

const seek = (page, t) => page.evaluate((x) => new Promise((r) => {
  const v = document.getElementById('preview-video');
  v.pause();
  v.addEventListener('seeked', () => setTimeout(r, 250), { once: true });
  v.currentTime = x;
}), t);

/** Click the caption, then the word: the word is selected and its panel open. */
async function selectWord(page, index) {
  const frame = await page.locator('#preview-video').boundingBox();
  const r = await page.evaluate((i) => window.__debugWordScreenRect(i), index);
  await page.mouse.click(frame.x + r.centerX, frame.y + r.centerY);
  await page.mouse.click(frame.x + r.centerX, frame.y + r.centerY);
  expect((await page.evaluate(() => window.__debugGroupState())).selectedWordIndex).toBe(index);
  await showTool(page, 'Word');
  await page.waitForTimeout(300);
}

async function setSlider(page, id, value) {
  await page.locator(`#${id}`).evaluate((el, v) => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(el, String(v));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
  await page.waitForTimeout(350);
}

const styleOf = (page, i) => page.evaluate((k) => window.__appState.captionTransforms?.[`w${k}`]?.style || {}, i);
const wordRect = (page, i) => page.evaluate((k) => window.__debugWordScreenRect(k), i);

/** How many caption-canvas pixels are close to pure red. */
const redCount = (page) => page.evaluate(() => {
  const c = document.getElementById('captions-canvas');
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let red = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && d[i] > 200 && d[i + 1] < 60 && d[i + 2] < 60) red++;
  return red;
});

test('size, letter spacing and stretch make the word wider; a bigger word makes its line taller', async ({ page }) => {
  await setup(page);
  await selectWord(page, 1);
  const base = await wordRect(page, 1);
  const base0 = await wordRect(page, 0);
  const boxBefore = await page.evaluate(() => window.__debugCaptionBoxRect());

  await setSlider(page, 'word-size', 40);
  expect((await styleOf(page, 1)).fontSize).toBe(40);
  const sized = await wordRect(page, 1);
  expect(sized.width).toBeGreaterThan(base.width * 1.5);
  const boxAfter = await page.evaluate(() => window.__debugCaptionBoxRect());
  expect(boxAfter.height).toBeGreaterThan(boxBefore.height * 1.4);
  // Its neighbours keep their own size (their line is taller, their width is not).
  expect(Math.abs((await wordRect(page, 0)).width - base0.width)).toBeLessThan(2);

  await page.locator('#word-size').locator('xpath=../..').getByRole('button', { name: 'inherit' }).click();
  await page.waitForTimeout(300);
  expect((await styleOf(page, 1)).fontSize).toBeUndefined();

  await setSlider(page, 'word-letter-spacing', 10);
  const spaced = await wordRect(page, 1);
  expect(spaced.width).toBeGreaterThan(base.width + 6);

  await setSlider(page, 'word-letter-spacing', 0);
  const unspaced = await wordRect(page, 1);
  await setSlider(page, 'word-stretch', 200);
  expect((await styleOf(page, 1)).stretch).toBe(2);
  const stretched = await wordRect(page, 1);
  expect(stretched.width / unspaced.width).toBeGreaterThan(1.8);
  expect(stretched.width / unspaced.width).toBeLessThan(2.2);
});

test('a background pill behind one word, in its own colour; switched off it is gone', async ({ page }) => {
  await setup(page);
  await selectWord(page, 1);
  expect(await redCount(page)).toBe(0);
  await page.locator('label:has(#word-bg-1)').click();
  await page.waitForTimeout(250);
  // Red, through the store (the colour picker has its own tests).
  await page.evaluate(() => window.__applyWordStyleFields?.(1, { bgColor: '#FF0000' }));
  await page.locator('#word-bg-pill').click();
  await page.waitForTimeout(400);
  const s = await styleOf(page, 1);
  expect(s.bgEnabled).toBe(true);
  expect(s.bgRadius).toBe(99);
  expect(s.bgColor).toBe('#FF0000');
  expect(await redCount(page)).toBeGreaterThan(200);
  await page.locator('label:has(#word-bg-1)').click();
  await page.waitForTimeout(400);
  expect(await redCount(page)).toBe(0);
});

test('a colour while said: the word lights up only while it is spoken', async ({ page }) => {
  await setup(page);
  await selectWord(page, 0);
  await page.evaluate(() => window.__applyWordStyleFields?.(0, { sayingColor: '#FF0000' }));
  await seek(page, 0.5);
  expect(await redCount(page)).toBeGreaterThan(40);
  await seek(page, 1.5);
  expect(await redCount(page)).toBe(0);
});

test('italic, underline and shadow: As caption / On / Off', async ({ page }) => {
  await setup(page);
  await selectWord(page, 0);
  await page.locator('#word-italic').click();
  expect((await styleOf(page, 0)).italic).toBe(true);
  await page.locator('#word-italic-off').click();
  expect((await styleOf(page, 0)).italic).toBe(false);
  await page.locator('#word-italic-inherit').click();
  expect((await styleOf(page, 0)).italic).toBeUndefined();
  await page.locator('#word-shadow-off').click();
  expect((await styleOf(page, 0)).shadowEnabled).toBe(false);
  await expect(page.locator('#word-shadow-off')).toHaveAttribute('aria-checked', 'true');
  await page.locator('#word-underline-off').click();
  expect((await styleOf(page, 0)).underline).toBe(false);
});

test('a word\'s size keyframed: it grows smoothly between keyframes', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => {
    window.__updateState({ captionTransforms: { w1: { keyframes: [
      { id: 'a', t: 0, values: { fontSize: 14 } },
      { id: 'b', t: 2, values: { fontSize: 42 } }
    ] } } }, { recordHistory: false });
  });
  await seek(page, 0.2);
  const small = (await wordRect(page, 1)).width;
  await seek(page, 1);
  const middle = (await wordRect(page, 1)).width;
  await seek(page, 1.95);
  const big = (await wordRect(page, 1)).width;
  expect(middle).toBeGreaterThan(small * 1.4);
  expect(big).toBeGreaterThan(middle * 1.1); // eased (ease-out): most of the growth comes early
});
