// ROLLING STACK TAKES EVERY LOOK (V2.9.20, part B1.4): a word's own pill,
// its colour while said and a curve all show in Rolling Stack captions, as
// they do in Sentence captions — drawn on the video.
//
// Hits :5173 explicitly (see per-word-style.spec.js). Requires `npm run dev:all`.
import { test, expect } from '@playwright/test';

const APP_URL = 'http://localhost:5173/?splash=0';

const seek = (page, t) => page.evaluate((x) => new Promise((r) => {
  const v = document.getElementById('preview-video');
  v.pause();
  const done = () => setTimeout(r, 300);
  if (Math.abs(v.currentTime - x) < 1e-9) return done();
  v.addEventListener('seeked', done, { once: true });
  v.currentTime = x;
}), t);

async function setup(page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => {
    const words = ['EDIT', 'LIKE', 'THE', 'GREAT', 'ONES', 'TODAY'].map((w, i) => ({ word: w, start: i * 0.5, end: i * 0.5 + 0.45, wordIndex: i }));
    window.__updateState({
      words, phrases: [{ start: 0, end: 3, words, breakAfterIndices: [] }], captionTransforms: {},
      captionMode: 'rolling-stack', textCurve: null, textCurveAmount: null
    }, { recordHistory: false });
  });
  await seek(page, 2.9);
}

/** How many caption-canvas pixels are close to pure red. */
const redCount = (page) => page.evaluate(() => {
  const c = document.getElementById('captions-canvas');
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let red = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && d[i] > 200 && d[i + 1] < 60 && d[i + 2] < 60) red++;
  return red;
});

/** The highest inked row in the left, middle and right thirds of the caption's ink. */
const inkTops = (page) => page.evaluate(() => {
  const c = document.getElementById('captions-canvas');
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let x0 = c.width, x1 = -1;
  const top = new Array(c.width).fill(Infinity);
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
    if (d[(y * c.width + x) * 4 + 3] > 128) {
      if (top[x] === Infinity) top[x] = y;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x);
    }
  }
  const third = (x1 - x0) / 3;
  const minIn = (a, b) => Math.min(...top.slice(Math.floor(a), Math.ceil(b)));
  return { left: minIn(x0, x0 + third * 0.5), middle: minIn(x0 + third * 1.25, x0 + third * 1.75), right: minIn(x1 - third * 0.5, x1 + 1) };
});

test('a word\'s own pill shows in Rolling Stack', async ({ page }) => {
  await setup(page);
  expect(await redCount(page)).toBe(0);
  await page.evaluate(() => window.__applyWordStyleFields?.(0, { bgEnabled: true, bgRadius: 99, bgColor: '#FF0000' }));
  await page.waitForTimeout(400);
  expect(await redCount(page)).toBeGreaterThan(200);
});

test('a word\'s colour while said lights up only while it is spoken, in Rolling Stack', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => window.__applyWordStyleFields?.(1, { sayingColor: '#FF0000' }));
  await seek(page, 0.7);
  expect(await redCount(page)).toBeGreaterThan(40);
  await seek(page, 2.9);
  expect(await redCount(page)).toBe(0);
});

test('an arc bends a Rolling Stack caption: its middle rises above its ends', async ({ page }) => {
  await setup(page);
  const flat = await inkTops(page);
  await page.evaluate(() => window.__updateState({ textCurve: { shape: 'arc' }, textCurveAmount: 80 }, { recordHistory: false }));
  await page.waitForTimeout(400);
  const arc = await inkTops(page);
  // Flat: the ends sit about level with the middle. Arched: clearly lower.
  const drop = (t) => Math.min(t.left, t.right) - t.middle;
  expect(drop(arc) - drop(flat)).toBeGreaterThan(8);
});
