// MOTION FOR PICTURES AND SHAPES (V2.6.3): the Image and Shape panels' motion
// gallery, in the real editor. Every card plays its motion on the selected
// object itself; picking one sets that slot of the object's motion list (one
// Undo), and the preview — drawn by the export's own functions — moves it.
import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

const APP_URL = 'http://localhost:5173/?splash=0';
const PICTURE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'test-image.png');

async function openDemo(page) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.readyState >= 2);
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

async function addShape(page, kind, at) {
  await seek(page, at);
  await page.locator('#timeline-add-shape-btn').click();
  await page.locator(`#timeline-shape-menu [data-shape-kind="${kind}"]`).click();
  await page.waitForFunction(() => (window.__appState.shapeLayers || []).length === 1);
  return page.evaluate(() => window.__appState.shapeLayers[0]);
}

async function addImage(page, at) {
  await seek(page, at);
  const chooser = page.waitForEvent('filechooser');
  await page.locator('#timeline-add-image-btn').click();
  await (await chooser).setFiles(PICTURE);
  await page.waitForFunction(() => (window.__appState.imageLayers || []).length === 1);
  await page.waitForTimeout(400);
  return page.evaluate(() => window.__appState.imageLayers[0]);
}

/** Summed alpha on a preview canvas. */
const ink = (page, canvasId) => page.evaluate((id) => {
  const c = document.getElementById(id);
  if (!c || !c.classList.contains('active')) return 0;
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let a = 0;
  for (let i = 3; i < d.length; i += 4) a += d[i];
  return a;
}, canvasId);

const card = (page, group, preset) => page.locator(`[data-object-motion-group="${group}"] [data-motion-preset="${preset}"]`);

/** Each card's canvas over a few frames: how many differ (a playing card changes). */
async function playingCards(page) {
  const snap = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('canvas[data-object-motion-thumb]')].map((c) => [c.dataset.objectMotionThumb, c.toDataURL()])));
  const frames = [];
  for (let k = 0; k < 20; k++) { frames.push(await snap()); await page.waitForTimeout(140); } // one whole 2.6s cycle
  return Object.fromEntries(Object.keys(frames[0]).map((key) => [key, new Set(frames.map((f) => f[key])).size]));
}

test('a shape: the gallery plays on the shape itself; an exit and a loop move it in the preview; one Undo each', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openDemo(page);
  const s = await addShape(page, 'rectangle', 3);
  await expect(page.locator('#shape-motion')).toBeVisible();
  // Motion engine V2 (V2.9.31): four groups, each showing its first six cards
  // until "Show all" opens the whole library.
  const counts = await page.evaluate(async () => {
    const { listMotionPresets } = await import('/shared/motion/presets.js');
    return Object.fromEntries(['entrance', 'emphasis', 'exit', 'loop'].map((k) => [k, listMotionPresets(k).length + 1]));
  });
  for (const kind of ['entrance', 'emphasis', 'exit', 'loop']) {
    await expect(page.locator(`[data-object-motion-group="${kind}"] [data-motion-preset]`)).toHaveCount(6);
  }
  await page.locator('[data-motion-show-all="loop"]').click();
  await expect(page.locator('[data-object-motion-group="loop"] [data-motion-preset]')).toHaveCount(counts.loop);
  await page.locator('[data-motion-show-all="exit"]').click();
  await expect(page.locator('[data-object-motion-group="exit"] [data-motion-preset]')).toHaveCount(counts.exit);

  // Every motion card is playing — on the shape (a None card holds still).
  const playing = await playingCards(page);
  for (const [key, distinct] of Object.entries(playing)) {
    if (key.endsWith(':none')) expect(distinct, `${key} holds still`).toBe(1);
    // A blink is only ever there or not: two pictures, never a third.
    else expect(distinct, `${key} is playing`).toBeGreaterThan(key === 'exit:blink-out' ? 1 : 2);
  }

  // Exit: Sink, with its defaults; the shape fades as its time ends.
  await card(page, 'exit', 'sink').click();
  let motions = await page.evaluate(() => window.__appState.shapeLayers[0].motions);
  expect(motions).toEqual([{ kind: 'exit', preset: 'sink', duration: 0.4, easing: 'ease-in', intensity: 1, anchor: 'self' }]);
  await expect(page.locator('#shape-exit-duration')).toBeVisible();
  await seek(page, s.end - 1);
  const atRest = await ink(page, 'text-elements-canvas');
  await seek(page, s.end - 0.06);
  const leaving = await ink(page, 'text-elements-canvas');
  expect(leaving, 'sink: fading as it ends').toBeLessThan(atRest * 0.6);

  // Loop: Pulse, at its own speed; it changes the shape while it is up.
  await card(page, 'loop', 'pulse').click();
  motions = await page.evaluate(() => window.__appState.shapeLayers[0].motions);
  expect(motions.find((m) => m.kind === 'loop')).toMatchObject({ preset: 'pulse', duration: 1.3 });
  await seek(page, s.start + 1.3 * 0);
  await seek(page, s.start + 0.65);
  const mid = await ink(page, 'text-elements-canvas');
  await seek(page, s.start + 1.3);
  const cycleStart = await ink(page, 'text-elements-canvas');
  expect(mid, 'pulse: bigger half way through a cycle').toBeGreaterThan(cycleStart * 1.03);
  expect((await page.evaluate(() => window.__appState.shapeLayers[0].transform))).toEqual(s.transform);

  // One Undo each; None empties the slot.
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => window.__appState.shapeLayers[0].motions.map((m) => m.kind))).toEqual(['exit']);
  await card(page, 'exit', 'none').click();
  await expect.poll(() => page.evaluate(() => window.__appState.shapeLayers[0].motions)).toEqual([]);
  expect(errors).toEqual([]);
});

test('a drawn underline is straight by default; Hand-drawn makes it a marker\'s line', async ({ page }) => {
  await openDemo(page);
  await addShape(page, 'underline-annotation', 3);
  await expect(page.locator('#shape-drawn')).toBeVisible();
  await expect(page.locator('#shape-line-style-straight')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => window.__appState.shapeLayers[0].appearance.lineStyle)).toBe('straight');
  // Drawn: its ink, straight, is one flat band; hand-drawn spans more rows.
  const rows = () => page.evaluate(() => {
    const c = document.getElementById('text-elements-canvas');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    const ys = new Set();
    for (let i = 3; i < d.length; i += 4) if (d[i] > 120) ys.add(Math.floor((i >> 2) / c.width));
    return ys.size;
  });
  await seek(page, 4);
  const straight = await rows();
  await page.locator('#shape-line-style-hand').click();
  expect(await page.evaluate(() => window.__appState.shapeLayers[0].appearance.lineStyle)).toBe('hand');
  await seek(page, 4.01);
  const hand = await rows();
  console.log('ink rows — straight:', straight, ' hand-drawn:', hand);
  expect(straight).toBeGreaterThan(0);
  expect(hand).toBeGreaterThan(straight);
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => window.__appState.shapeLayers[0].appearance.lineStyle)).toBe('straight');
});

test('a picture: the same gallery, playing on the picture; an exit fades it as its time ends', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openDemo(page);
  const img = await addImage(page, 3);
  await expect(page.locator('#img-motion')).toBeVisible();
  const playing = await playingCards(page);
  expect(playing['entrance:pop'], 'the picture pops in its card').toBeGreaterThan(2);
  expect(playing['exit:fly-up']).toBeGreaterThan(2);
  expect(playing['loop:float']).toBeGreaterThan(2);

  await card(page, 'exit', 'fade-out').click();
  expect(await page.evaluate(() => window.__appState.imageLayers[0].motions)).toEqual([{ kind: 'exit', preset: 'fade-out', duration: 0.4, easing: 'ease-in', intensity: 1, anchor: 'self' }]);
  await seek(page, img.end - 1);
  const atRest = await ink(page, 'images-under-canvas');
  await seek(page, img.end - 0.05);
  expect(await ink(page, 'images-under-canvas'), 'fade out: nearly gone at its end').toBeLessThan(atRest * 0.4);
  expect(errors).toEqual([]);
});
