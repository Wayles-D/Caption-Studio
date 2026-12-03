import { test, expect } from '@playwright/test';

// BLEND LAYERS (V2.9.20, shared/wordBlend.js): one canvas per blend mode the
// words use. "Blend Applies To: Keywords only" puts the keywords on a canvas
// of their own that carries the blend mode, the other words on the unblended
// captions canvas; and any word can pick a mode of its own (the Word panel).
// Requires `npm run dev:all`.
const APP_URL = 'http://localhost:5173/?splash=0';
const WORDS = 'build public series reducing workloads'.split(' ');

async function setup(page) {
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.evaluate(() => new Promise((r) => {
    const v = document.getElementById('preview-video');
    if (v.duration > 0) return r();
    v.addEventListener('loadedmetadata', r, { once: true });
  }));
  await page.evaluate((list) => {
    const words = list.map((w, i) => ({ word: w, start: 1 + i * 0.5, end: 1 + i * 0.5 + 0.45, wordIndex: i, isKeyword: i === 1 || i === 4 }));
    window.__updateState({
      words, phrases: [{ start: 1, end: 3.5, words, breakAfterIndices: [] }], captionEvents: [],
      currentPreset: 'bold-yellow', enableKeywordHighlighting: true, animationMode: 'karaoke', textBlendMode: 'difference'
    }, { recordHistory: false });
  }, WORDS);
  await expect(page.locator('#timeline-captions-track .timeline-text-clip.is-transcript')).toHaveCount(1);
  await page.evaluate(() => new Promise((res) => {
    const v = document.getElementById('preview-video');
    v.pause();
    v.addEventListener('seeked', () => requestAnimationFrame(() => requestAnimationFrame(res)), { once: true });
    v.currentTime = 3.2;
  }));
}

const info = (page) => page.evaluate(() => {
  const px = (c) => {
    if (!c || !c.width) return 0;
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
    return n;
  };
  const main = document.getElementById('captions-canvas');
  const kw = document.getElementById('captions-blend-difference');
  const layers = [...document.querySelectorAll('.captions-blend-layer.active')].map((c) => ({ blend: c.style.mixBlendMode, px: px(c) }));
  return {
    mainBlend: main.style.mixBlendMode, kwBlend: kw?.style.mixBlendMode ?? '',
    kwActive: !!kw?.classList.contains('active'), mainPx: px(main), kwPx: px(kw), layers
  };
});

test('keywords only: keywords on their own blended canvas, other words unblended', async ({ page }) => {
  await setup(page);
  let i = await info(page);
  expect(i.mainBlend).toBe('difference'); // All text: one blended canvas
  expect(i.kwActive).toBe(false);

  await page.evaluate(() => window.__updateState({ blendScope: 'keywords' }, { recordHistory: false }));
  await expect.poll(async () => (await info(page)).kwActive).toBe(true);
  i = await info(page);
  expect(i.mainBlend).toBe('');
  expect(i.kwBlend).toBe('difference');
  expect(i.kwPx).toBeGreaterThan(0);
  expect(i.mainPx).toBeGreaterThan(0);

  await page.evaluate(() => window.__updateState({ blendScope: 'all' }, { recordHistory: false }));
  await expect.poll(async () => (await info(page)).kwActive).toBe(false);
  expect((await info(page)).mainBlend).toBe('difference');
});

test('one word in its own blend mode: one more layer, just that word', async ({ page }) => {
  await setup(page);
  // Every word blends with Difference; word 2 is set to Multiply, word 0 to Normal.
  await page.evaluate(() => window.__updateState({ captionTransforms: { w2: { style: { blendMode: 'multiply' } }, w0: { style: { blendMode: 'normal' } } } }, { recordHistory: false }));
  await expect.poll(async () => (await info(page)).layers.length).toBe(2);
  const i = await info(page);
  // Plain first (word 0), then Difference (the caption's words), then Multiply (word 2).
  expect(i.mainBlend).toBe('');
  expect(i.layers.map((l) => l.blend)).toEqual(['difference', 'multiply']);
  expect(i.layers.every((l) => l.px > 0)).toBe(true);
  expect(i.mainPx).toBeGreaterThan(0);
  // Back to the caption's mode: one blended canvas again.
  await page.evaluate(() => window.__updateState({ captionTransforms: {} }, { recordHistory: false }));
  await expect.poll(async () => (await info(page)).layers.length).toBe(0);
  expect((await info(page)).mainBlend).toBe('difference');
});

test('the Word panel picks a word blend mode', async ({ page }) => {
  await setup(page);
  const frame = await page.locator('#preview-video').boundingBox();
  const r = await page.evaluate(() => window.__debugWordScreenRect(3));
  await page.mouse.click(frame.x + r.centerX, frame.y + r.centerY);
  await page.mouse.click(frame.x + r.centerX, frame.y + r.centerY);
  await page.locator('#word-blend-select').click();
  await page.locator('[data-hover-option="screen"]').click();
  await expect.poll(() => page.evaluate(() => window.__appState.captionTransforms?.w3?.style?.blendMode)).toBe('screen');
  // Two modes now, one canvas each (plain-first order: Screen before Difference).
  await expect.poll(async () => { const i = await info(page); return [i.mainBlend, ...i.layers.map((l) => l.blend)]; }).toEqual(['screen', 'difference']);
});
