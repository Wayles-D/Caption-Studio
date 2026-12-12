// V2.9.30 — a caption or a word BECOMES a graphic, and colours get tones and
// glass. Driven through the real UI and checked on real pixels:
//   - the caption capsule's "Graphic" opens the gallery playing the caption's
//     own words; a card turns the caption into that piece (its words, span
//     and place; the caption gone), and ONE Undo brings the caption back;
//   - a word from the Word panel does the same, leaving the rest of its caption;
//   - a colour's darker / lighter changes the pixels drawn;
//   - glass on a shape, a graphic and a picture's card blurs the VIDEO behind
//     it on the canvas that sits on the video (the export: backend/test_glass_export.js).
//
// Hits :5173 explicitly (see interlude.spec.js). Requires `npm run dev:all`.
import path from 'path';
import { fileURLToPath } from 'url';
import { test, expect } from '@playwright/test';
import { clickTimelineButton } from './helpers/timeline.js';
import { showTool } from './helpers/dock.js';

const APP_URL = 'http://localhost:5173/?splash=0';
const PICTURE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'test-image.png');

async function setup(page, wordsIn = ['this', 'is', 'the', 'big', 'idea']) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(APP_URL);
  await page.evaluate(() => new Promise((r) => { const q = indexedDB.deleteDatabase('bhynd'); q.onsuccess = q.onerror = q.onblocked = () => r(); }));
  await page.reload();
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.videoWidth > 0);
  await page.evaluate((list) => {
    const words = list.map((w, i) => ({ word: w, start: 1 + i * 0.5, end: 1 + i * 0.5 + 0.45, wordIndex: i }));
    const phrases = [{ start: words[0].start, end: words.at(-1).end, words, breakAfterIndices: [] }];
    window.__updateState({ words, phrases, captionTransforms: {}, position: 'bottom' }, { recordHistory: false });
    window.__captionEvents.captureCaptionEventsFromPhrases(phrases, { force: true });
  }, wordsIn);
  await expect(page.locator('#timeline-captions-track .timeline-text-clip.is-transcript')).toHaveCount(1);
}

async function seek(page, t) {
  await page.evaluate((time) => new Promise((resolve) => {
    const v = document.getElementById('preview-video');
    v.pause();
    const done = () => requestAnimationFrame(() => requestAnimationFrame(resolve));
    if (Math.abs(v.currentTime - time) < 1e-9) return done();
    v.addEventListener('seeked', done, { once: true });
    v.currentTime = time;
  }), t);
}

const state = (page) => page.evaluate(() => ({
  captions: window.__appState.captionEvents.map((e) => ({ start: e.start, end: e.end, words: e.wordIndices })),
  graphics: window.__appState.graphicLayers || []
}));

/**
 * Fine detail on the effects canvas (the one on the video) inside a box of
 * the frame (fractions): the mean step between neighbouring pixels' colour,
 * and how much of the box it covers. A blurred copy of the video is smooth.
 */
const effectsIn = (page, box) => page.evaluate(([x0, y0, x1, y1]) => {
  const c = document.getElementById('object-effects-canvas');
  if (!c.classList.contains('active')) return { covered: 0, detail: 0 };
  const w = c.width; const h = c.height;
  const px = (f, n) => Math.round(f * n);
  const d = c.getContext('2d').getImageData(px(x0, w), px(y0, h), px(x1 - x0, w), px(y1 - y0, h));
  let covered = 0; let steps = 0; let n = 0;
  for (let y = 0; y < d.height; y++) {
    for (let x = 0; x < d.width - 1; x++) {
      const i = (y * d.width + x) * 4;
      if (d.data[i + 3] > 200) covered++;
      if (d.data[i + 3] > 200 && d.data[i + 7] > 200) { steps += Math.abs(d.data[i] - d.data[i + 4]) + Math.abs(d.data[i + 1] - d.data[i + 5]) + Math.abs(d.data[i + 2] - d.data[i + 6]); n++; }
    }
  }
  return { covered: covered / (d.width * d.height), detail: n ? steps / n : 0 };
}, box);

test('a caption becomes a graphic from its capsule: its words, span and place; one Undo brings the caption back', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await setup(page);
  const [caption] = (await state(page)).captions;
  const capsule = page.locator('#timeline-captions-track .timeline-text-clip.is-transcript').first();
  await capsule.hover();
  await capsule.locator('.timeline-caption-convert').click();
  await page.locator('#timeline-convert-menu [data-convert-to="graphic"]').click();
  // The gallery, picking for this caption — its cards play the caption's words.
  await expect(page.locator('#graphic-pick-title')).toContainText('this is the big idea');
  await page.locator('[data-graphic-kind="highlight"]').click();
  const after = await state(page);
  expect(after.captions).toHaveLength(0);
  expect(after.graphics).toHaveLength(1);
  const g = after.graphics[0];
  expect(g.kind).toBe('highlight');
  expect(`${g.content.line1} ${g.content.line2}`).toBe('this is the big idea');
  expect(g.start).toBeCloseTo(caption.start, 3);
  expect(g.end).toBeCloseTo(caption.end, 3);
  // Where the caption sat (Bottom), selected, and its panel open.
  expect(g.transform.y).toBeGreaterThan(75);
  expect(await page.evaluate(() => window.__appState.selectedGraphicLayerId)).toBe(g.id);
  await expect(page.locator('#graphic-editor')).toBeVisible();
  await expect(page.locator('#graphic-pick-title')).toHaveCount(0);
  // It moves like any graphic.
  await page.evaluate((id) => window.__graphicLayers.patchGraphicLayer(id, 'transform', { y: 30 }), g.id);
  expect((await state(page)).graphics[0].transform.y).toBe(30);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  const undone = await state(page);
  expect(undone.graphics).toHaveLength(0);
  expect(undone.captions).toEqual([caption]);
  expect(errs).toEqual([]);
});

test('one word becomes a graphic from the Word panel; the rest of its caption stays', async ({ page }) => {
  await setup(page, ['THIS', 'IS', 'BEHIND']);
  const frame = await page.locator('#preview-video').boundingBox();
  await seek(page, 2.2);
  await page.waitForFunction(() => window.__debugWordScreenRect?.(2) != null);
  const r = await page.evaluate(() => window.__debugWordScreenRect(2));
  const pt = { x: frame.x + r.centerX, y: frame.y + r.centerY };
  await page.mouse.click(pt.x, pt.y);
  await page.mouse.click(pt.x, pt.y);
  await showTool(page, 'Word');
  await page.locator('#word-to-graphic').click();
  await expect(page.locator('#graphic-pick-title')).toContainText('BEHIND');
  await page.locator('[data-graphic-kind="tag"]').click();
  const out = await state(page);
  expect(out.graphics.map((g) => g.content.text)).toEqual(['BEHIND']);
  expect(out.captions.map((c) => c.words)).toEqual([[0, 1]]);
  // One Undo: the word back in its caption, no graphic.
  await page.keyboard.press('Control+z');
  const back = await state(page);
  expect(back.graphics).toHaveLength(0);
  expect(back.captions.map((c) => c.words)).toEqual([[0, 1, 2]]);
});

test('a colour made darker draws darker, and graphic glass blurs the video behind its surface', async ({ page }) => {
  await setup(page);
  await seek(page, 1);
  await clickTimelineButton(page, '#timeline-add-graphic-btn');
  await page.locator('[data-graphic-kind="typed"]').click();
  const id = await page.evaluate(() => window.__appState.graphicLayers[0].id);
  await page.evaluate((gid) => window.__graphicLayers.updateGraphicLayer(gid, { transform: { x: 50, y: 50, scale: 1.3, rotation: 0, opacity: 100 }, keyframes: [] }), id);
  await seek(page, 3);
  // The card's colour just inside its left edge (clear of its words), on
  // whichever layer canvas it is drawn.
  const panelAt = () => page.evaluate(() => {
    for (const cid of ['text-elements-canvas', 'images-under-canvas']) {
      const c = document.getElementById(cid);
      if (!c?.classList.contains('active')) continue;
      const y = Math.round(c.height * 0.5);
      const row = c.getContext('2d').getImageData(0, y, c.width, 1).data;
      for (let x = 0; x < c.width; x++) {
        if (row[x * 4 + 3] > 240) { const i = (x + 6) * 4; return [row[i], row[i + 1], row[i + 2], row[i + 3]]; }
      }
    }
    return null;
  });
  const before = await panelAt();
  const shade = page.locator('#graphic-panel-shade');
  await shade.focus();
  for (let i = 0; i < 10; i++) await shade.press('ArrowLeft');
  expect((await page.evaluate(() => window.__appState.graphicLayers[0].tones.panel.shade))).toBe(-50);
  await seek(page, 3.01);
  const darker = await panelAt();
  console.log('panel before', before, '| 50% darker', darker);
  expect(before[0]).toBeGreaterThan(230);
  expect(darker[0]).toBeLessThan(150);
  await expect(page.locator('#graphic-panel-shade')).toBeVisible();

  // Glass on: the panel turns see-through and the video behind it is blurred.
  await page.locator('#graphic-glass-toggle-on').click();
  const g = await page.evaluate(() => window.__appState.graphicLayers[0]);
  expect(g.glass.enabled).toBe(true);
  expect(g.tones.panel.opacity).toBe(35);
  await seek(page, 3.02);
  const fx = await effectsIn(page, [0.3, 0.46, 0.7, 0.54]);
  console.log('glass graphic — effects canvas covered', fx.covered.toFixed(2), 'detail', fx.detail.toFixed(1));
  expect(fx.covered).toBeGreaterThan(0.9);
  // Off again: nothing on the video.
  await page.locator('#graphic-glass-toggle-off').click();
  await seek(page, 3.03);
  expect((await effectsIn(page, [0.3, 0.46, 0.7, 0.54])).covered).toBe(0);
});

test('glass on a shape and a picture card: the blurred video behind them only, and smoother than the video', async ({ page }) => {
  await setup(page);
  await seek(page, 1);
  await page.locator('#timeline-add-shape-btn').click();
  await page.locator('#timeline-shape-menu [data-shape-kind="rectangle"]').click();
  await page.waitForFunction(() => (window.__appState.shapeLayers || []).length === 1);
  await page.locator('#shape-glass-toggle-on').click();
  const shape = await page.evaluate(() => window.__appState.shapeLayers[0]);
  expect(shape.glass).toEqual({ enabled: true, frost: 50 });
  expect(shape.appearance.fill.opacity).toBe(35);
  await seek(page, 1.5);
  // The shape is 50% wide and 30% of the width tall, centred.
  const inside = await effectsIn(page, [0.35, 0.47, 0.65, 0.53]);
  const outside = await effectsIn(page, [0.02, 0.02, 0.2, 0.1]);
  console.log('glass shape — inside covered', inside.covered.toFixed(2), 'detail', inside.detail.toFixed(1), '| outside covered', outside.covered.toFixed(2));
  expect(inside.covered).toBeGreaterThan(0.95);
  expect(outside.covered).toBe(0);
  // More frost, smoother: frost 0 (clear) has more fine detail than frost 100.
  const frost = page.locator('#shape-glass-frost');
  await frost.focus();
  for (let i = 0; i < 5; i++) await frost.press('ArrowLeft');
  await seek(page, 1.51);
  const clear = await effectsIn(page, [0.35, 0.47, 0.65, 0.53]);
  for (let i = 0; i < 10; i++) await frost.press('ArrowRight');
  await seek(page, 1.52);
  const frosted = await effectsIn(page, [0.35, 0.47, 0.65, 0.53]);
  console.log('frost 0 detail', clear.detail.toFixed(2), '| frost 100 detail', frosted.detail.toFixed(2));
  expect(frosted.detail).toBeLessThan(clear.detail);

  // A picture's glass card reaches past the picture.
  await page.evaluate(() => window.__updateState({ shapeLayers: [] }, { recordHistory: true }));
  const chooser = page.waitForEvent('filechooser');
  await page.locator('#timeline-add-image-btn').click();
  await (await chooser).setFiles(PICTURE);
  await page.waitForFunction(() => (window.__appState.imageLayers || []).length === 1);
  await page.locator('#img-glass-toggle-on').click();
  const img = await page.evaluate(() => window.__appState.imageLayers[0]);
  expect(img.glass.padding).toBe(12);
  await seek(page, 1.6);
  const card = await page.evaluate(() => {
    const c = document.getElementById('object-effects-canvas');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let x0 = c.width; let x1 = 0;
    for (let y = Math.round(c.height / 2), x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3] > 200) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); }
    return { w: (x1 - x0) / c.width };
  });
  console.log('picture card width', card.w.toFixed(3), 'picture width', (img.transform.width / 100).toFixed(3));
  expect(card.w).toBeGreaterThan(img.transform.width / 100 + 0.05);
});
