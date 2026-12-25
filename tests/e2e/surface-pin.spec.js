// SURFACE TRACKING + PIN (V2.9.70): on a generated video of a textured floor
// seen by a moving, leaning camera (tests/fixtures/objects/surface.mp4, made
// by make-surface.mjs from tests/fixtures/surfaceSynth.js, whose true corners
// are known), the four corners are dragged onto the floor in Objects, the
// floor is tracked with OpenCV in the browser's worker, and a red shape is
// pinned into it from the shape's own panel: its pixels on the preview fill
// the floor's true corners as the camera moves; one Undo takes it out.
import { test, expect } from '@playwright/test';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import { makeSurfaceScene } from '../fixtures/surfaceSynth.js';
import { serveVideo } from './serveVideo.js';
import { openTool } from './helpers/dock.js';

test.describe.configure({ mode: 'default', timeout: 400000 });
const here = path.dirname(fileURLToPath(import.meta.url));
const VIDEO = path.join(here, '..', 'fixtures', 'objects', 'surface.mp4');
const { createCanvas } = createRequire(path.join(here, '..', '..', 'backend', 'package.json'))('@napi-rs/canvas');
const scene = makeSurfaceScene({ createCanvas });

async function seek(page, t) {
  await page.evaluate((time) => new Promise((resolve) => {
    document.getElementById('preview-video').pause();
    window.__timelineClock.seekTimeline(time);
    const v = document.getElementById('preview-video');
    const done = () => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    if (v.seeking) v.addEventListener('seeked', done, { once: true });
    else done();
  }), t);
  await page.waitForTimeout(300);
}

async function openVideo(page) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await serveVideo(page, VIDEO);
  await page.goto('/?splash=0');
  await page.evaluate(() => new Promise((r) => { const q = indexedDB.deleteDatabase('bhynd'); q.onsuccess = q.onerror = q.onblocked = () => r(); }));
  await page.reload();
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.videoWidth > 0);
}

/** A point of the video (0-1) on the screen, the video in its resting box. */
const toScreen = (page, [x, y]) => page.evaluate(([vx, vy]) => {
  const r = document.getElementById('state-video').getBoundingClientRect();
  const f = window.__composition.getVideoBoxFraction();
  return { x: r.left + (0.5 + (vx - 0.5) * f.width) * r.width, y: r.top + (0.5 + (vy - 0.5) * f.height) * r.height };
}, [x, y]);

/** The red pixels on the preview: centre and how many, as fractions of the canvas. */
const redPixels = (page) => page.evaluate(() => {
  let n = 0; let sx = 0; let sy = 0; let w = 0; let h = 0;
  document.querySelectorAll('canvas[id^="layer-run-"], #images-under-canvas, #text-elements-canvas').forEach((cv) => {
    if (!cv.width || !cv.classList.contains('active')) return;
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    for (let y = 0; y < cv.height; y += 2) for (let x = 0; x < cv.width; x += 2) {
      const i = (y * cv.width + x) * 4;
      if (d[i + 3] > 200 && d[i] > 220 && d[i + 1] < 70 && d[i + 2] < 70) { n++; sx += x; sy += y; }
    }
    w = cv.width; h = cv.height;
  });
  return n ? { x: sx / n / w, y: sy / n / h, count: n, w, h } : null;
});

/** The floor's true corners at `t` on the canvas (0-1), and their area there. */
const truthOnCanvas = (page, t) => page.evaluate((q) => {
  const f = window.__composition.getVideoBoxFraction();
  const c = q.map(([x, y]) => [0.5 + (x - 0.5) * f.width, 0.5 + (y - 0.5) * f.height]);
  let a = 0;
  for (let i = 0; i < 4; i++) a += c[i][0] * c[(i + 1) % 4][1] - c[(i + 1) % 4][0] * c[i][1];
  return { corners: c, area: Math.abs(a) / 2 };
}, scene.truthAt(t));

/** The centre of mass of a quad (what a filled quad's red pixels average to). */
function quadCentroid(c) {
  const tri = (a, b, d) => ({ area: Math.abs((b[0] - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (b[1] - a[1])) / 2, x: (a[0] + b[0] + d[0]) / 3, y: (a[1] + b[1] + d[1]) / 3 });
  const t1 = tri(c[0], c[1], c[2]);
  const t2 = tri(c[0], c[2], c[3]);
  const A = t1.area + t2.area;
  return { x: (t1.x * t1.area + t2.x * t2.area) / A, y: (t1.y * t1.area + t2.y * t2.area) / A };
}

test('mark a floor by dragging its corners, track it, pin a shape into it; one Undo', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await openVideo(page);
  await seek(page, 1);
  await openTool(page, 'Objects');
  await expect(page.locator('#surfaces-card')).toBeVisible();
  await page.locator('#surfaces-mark').click();
  await expect(page.locator('#surfaces-mark-help')).toBeVisible();
  for (let i = 0; i < 4; i++) await expect(page.locator(`#surface-handle-${i}`)).toBeVisible();

  // Drag each dot onto the floor's true corner at 1 s, with the real mouse.
  const truth = scene.truthAt(1);
  for (let i = 0; i < 4; i++) {
    const box = await page.locator(`#surface-handle-${i}`).boundingBox();
    const to = await toScreen(page, truth[i]);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 12 });
    await page.mouse.up();
  }
  const marked = await page.evaluate(() => window.__appState.surfaceMark);
  expect(marked.time).toBeCloseTo(1, 1);
  marked.corners.forEach((c, i) => {
    expect(Math.abs(c[0] - truth[i][0]), `corner ${i} x after the drag`).toBeLessThan(0.012);
    expect(Math.abs(c[1] - truth[i][1]), `corner ${i} y after the drag`).toBeLessThan(0.02);
  });
  // Exactly on them (the drag is a screen pixel or two off), then tracked.
  await page.evaluate((q) => q.forEach((c, i) => window.__surfaces.moveMarkCorner(i, c)), truth);
  await page.locator('#surfaces-track').click();
  await expect(page.locator('#surfaces-status')).toContainText('Tracking the surface');
  await page.waitForFunction(() => !window.__surfaces.isSurfaceTracking() && window.__surfaces.getSurfaces().length === 1, null, { timeout: 300000 });
  await expect(page.locator('#surfaces-list')).toContainText('Surface 1');
  const surface = await page.evaluate(() => window.__surfaces.getSurfaces()[0]);
  expect(surface.startTime).toBeLessThan(0.1);
  expect(surface.endTime).toBeGreaterThan(2.8);
  for (const t of [0.25, 2, 2.8]) {
    const got = await page.evaluate((x) => window.__surfaces.getSurfaces()[0].samples.reduce((best, s) => (Math.abs(s.time - x) < Math.abs(best.time - x) ? s : best)), t);
    const want = scene.truthAt(got.time);
    got.corners.forEach((c, i) => {
      expect(Math.abs(c[0] - want[i][0]), `tracked corner ${i} x at ${got.time}s`).toBeLessThan(0.012);
      expect(Math.abs(c[1] - want[i][1]), `tracked corner ${i} y at ${got.time}s`).toBeLessThan(0.02);
    });
  }
  // The selected surface shows on the frame (outline, no dots) once tracked.
  await expect(page.locator('#surface-overlay')).toBeVisible();
  await expect(page.locator('#surface-handle-0')).toBeHidden();

  // A red rectangle across the clip, pinned from its own panel.
  await seek(page, 1);
  await page.locator('#timeline-add-shape-btn').click();
  await page.locator('#timeline-shape-menu [data-shape-kind="rectangle"]').click();
  await page.waitForFunction(() => window.__appState.shapeLayers?.length === 1);
  const id = await page.evaluate(() => window.__appState.shapeLayers[0].id);
  await page.evaluate((x) => {
    window.__shapeLayers.patchShapeLayer(x, 'appearance', { fill: { enabled: true, color: '#FF2020' } });
    window.__shapeLayers.updateShapeLayer(x, { start: 0, end: 3 });
  }, id);
  await seek(page, 1);
  await expect(page.locator('#pin-surface-card')).toBeVisible();
  await expect(page.locator('#pin-surface-pick option')).toHaveCount(1);
  await page.locator('#pin-surface-apply').click();
  await expect(page.locator('#pin-surface-status')).toContainText('Pinned into Surface 1');
  await expect(page.locator('#pin-surface-current')).toContainText('Pinned into Surface 1');

  // On the preview: the red fills the floor's true corners, moving with them.
  for (const t of [0.5, 1.5, 2.5]) {
    await seek(page, t);
    const red = await redPixels(page);
    const want = await truthOnCanvas(page, t);
    const centre = quadCentroid(want.corners);
    expect(red, `red at ${t}s`).not.toBeNull();
    expect(Math.abs(red.x - centre.x), `centre x at ${t}s`).toBeLessThan(0.012);
    expect(Math.abs(red.y - centre.y), `centre y at ${t}s`).toBeLessThan(0.012);
    const area = (red.count * 4) / (red.w * red.h);
    expect(Math.abs(area / want.area - 1), `fills the floor's area at ${t}s`).toBeLessThan(0.08);
  }
  const moved = (await truthOnCanvas(page, 2.5)).corners[0][0] - (await truthOnCanvas(page, 0.5)).corners[0][0];
  expect(Math.abs(moved), 'the floor really moves (so the check means something)').toBeGreaterThan(0.02);

  // One Undo: flat again.
  await page.locator('#timeline-undo-btn').click();
  expect(await page.evaluate((x) => !!window.__appState.shapeLayers.find((s) => s.id === x).pin, id)).toBe(false);
  expect(errs).toEqual([]);
});

test('nothing tracked: the pin card says what to do; a fold is refused', async ({ page }) => {
  await openVideo(page);
  await seek(page, 1);
  await page.locator('#timeline-add-shape-btn').click();
  await page.locator('#timeline-shape-menu [data-shape-kind="rectangle"]').click();
  await expect(page.locator('#pin-surface-empty')).toContainText('No surface is tracked yet');
  await expect(page.locator('#pin-surface-apply')).toHaveCount(0);
  await openTool(page, 'Objects');
  await page.locator('#surfaces-mark').click();
  // Dragging a corner across the opposite side would fold the four: it stays put.
  const before = await page.evaluate(() => window.__appState.surfaceMark.corners);
  const folded = await page.evaluate(() => window.__surfaces.moveMarkCorner(0, [0.9, 0.9]));
  expect(folded).toBe(false);
  expect(await page.evaluate(() => window.__appState.surfaceMark.corners)).toEqual(before);
  await page.locator('#surfaces-cancel').click();
  await expect(page.locator('#surfaces-mark')).toBeVisible();
  await expect(page.locator('#surface-overlay')).toBeHidden();
});
