// WORDS ON THE ROAD, THE CAR OVER THEM (V2.9.71): on the generated floor
// video with a BUSY car (tests/fixtures/objects/surface-busy.mp4 — a blue
// panel full of detail drives across much of the floor while the camera
// moves; left in, it would take the floor's corners with it), the car is
// boxed by hand, tracked and segmented in Objects FIRST, so tracking the floor
// ignores it (the card says so) and the corners stay on the floor; a red
// shape is pinned into the floor, and the car is chosen in the shape's
// "Behind a subject" control. On the
// preview's own pixels: the car covers the red where it drives over it, the
// red stays on the floor beside it, and with the car's mask gone (Bring to
// front) the red covers it again.
import { test, expect } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import { makeSurfaceScene } from '../fixtures/surfaceSynth.js';
import { execFileSync } from 'child_process';
import { openTool, showTool } from './helpers/dock.js';

test.describe.configure({ mode: 'default', timeout: 600000 });
const here = path.dirname(fileURLToPath(import.meta.url));
const VIDEO = path.join(here, '..', 'fixtures', 'objects', 'surface-busy.mp4');
const { createCanvas } = createRequire(path.join(here, '..', '..', 'backend', 'package.json'))('@napi-rs/canvas');
const scene = makeSurfaceScene({ createCanvas, car: 'textured' });
const ffmpegPath = createRequire(path.resolve('backend/package.json'))('ffmpeg-static');
// The car's box (0-1 of the frame) at t.
const carAt = (t) => scene.carBoxAt(t);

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

/** What the preview shows at a video point: the topmost opaque layer canvas there, else null (the video). */
const topPixelAt = (page, [vx, vy]) => page.evaluate(([x0, y0]) => {
  const r0 = document.getElementById('state-video').getBoundingClientRect();
  const f = window.__composition.getVideoBoxFraction();
  const sx = r0.left + (0.5 + (x0 - 0.5) * f.width) * r0.width;
  const sy = r0.top + (0.5 + (y0 - 0.5) * f.height) * r0.height;
  let top = null;
  for (const c of document.querySelectorAll('#state-video canvas')) {
    const r = c.getBoundingClientRect();
    if (!r.width || !r.height || !c.classList.contains('active')) continue;
    const x = Math.round(((sx - r.left) * c.width) / r.width);
    const y = Math.round(((sy - r.top) * c.height) / r.height);
    if (x < 0 || y < 0 || x >= c.width || y >= c.height) continue;
    const px = Array.from(c.getContext('2d').getImageData(x, y, 1, 1).data);
    if (px[3] > 200) top = { id: c.id, px };
  }
  return top;
}, [vx, vy]);
const isRed = (hit) => !!hit && hit.px[0] > 200 && hit.px[1] < 80 && hit.px[2] < 80;

test('a shape pinned on the floor goes behind the car that drives over it', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/?splash=0');
  await page.evaluate(() => new Promise((r) => { const q = indexedDB.deleteDatabase('bhynd'); q.onsuccess = q.onerror = q.onblocked = () => r(); }));
  await page.reload();
  // Uploaded (not the demo stand-in), so the export renders this very video.
  await page.locator('#video-file-input').setInputFiles(VIDEO);
  await expect(page.locator('#state-video')).toHaveClass(/active/, { timeout: 90000 });
  await page.waitForFunction(() => document.getElementById('preview-video')?.videoWidth > 0 && window.__appState.baseName);
  await page.evaluate(() => window.__segmentation.setSegmentationConfig({ step: 0.5 }));

  // 1. The car first: a box drawn round it, tracked and segmented.
  await seek(page, 1);
  await openTool(page, 'Objects');
  await page.evaluate((b) => window.__objects.selectManualObject(b, window.__timelineClock.getSourceTime()), carAt(1));
  await page.locator('#objects-track-start').click();
  await page.waitForFunction(() => !window.__tracking.isTracking() && window.__tracking.getSelectedTrack(), null, { timeout: 120000 });
  const track = await page.evaluate(() => { const t = window.__tracking.getSelectedTrack(); return { start: t.startTime, end: t.endTime }; });
  expect(track.start, 'the car is followed back to the start').toBeLessThan(0.2);
  expect(track.end, 'and on past 2.5 s').toBeGreaterThan(2.5);
  await page.locator('#objects-segment-start').click();
  await page.waitForFunction(() => !window.__segmentation.isSegmenting() && window.__segmentation.getSelectedSegmentation(), null, { timeout: 500000 });

  // 2. The floor, tracked as a surface (the corner drag itself is surface-pin.spec's), the car ignored.
  await seek(page, 1);
  await page.locator('#surfaces-mark').click();
  await expect(page.locator('#surfaces-ignore')).toContainText('Ignored while tracking');
  await page.evaluate((q) => q.forEach((c, i) => window.__surfaces.moveMarkCorner(i, c)), scene.truthAt(1));
  await page.locator('#surfaces-track').click();
  await page.waitForFunction(() => !window.__surfaces.isSurfaceTracking() && window.__surfaces.getSurfaces().length === 1, null, { timeout: 300000 });

  const worst = await page.evaluate(() => window.__surfaces.getSurfaces()[0].samples.map((x) => ({ time: x.time, corners: x.corners })));
  let worstPx = 0;
  for (const smp of worst) {
    const truth = scene.truthAt(smp.time);
    smp.corners.forEach((c, i) => { worstPx = Math.max(worstPx, Math.hypot((c[0] - truth[i][0]) * 640, (c[1] - truth[i][1]) * 360)); });
  }
  console.log(`floor tracked with the busy car ignored: worst corner error ${worstPx.toFixed(2)} px of 640`);
  expect(worst[0].time).toBeLessThan(0.1);
  expect(worst.at(-1).time).toBeGreaterThan(2.8);
  expect(worstPx, 'the corners stay on the floor, not on the car').toBeLessThan(640 * 0.015);

  // 3. A red rectangle, pinned into the floor from its own panel.
  const id = await page.evaluate(() => {
    const s = window.__shapeLayers.addShapeLayer('rectangle', { start: 0 });
    window.__shapeLayers.patchShapeLayer(s.id, 'appearance', { fill: { enabled: true, color: '#FF2020' } });
    window.__shapeLayers.updateShapeLayer(s.id, { start: 0, end: 3 });
    window.__shapeLayers.selectShapeLayer(s.id);
    return s.id;
  });
  await showTool(page, 'Shape');
  await page.locator('#pin-surface-apply').click();
  await expect(page.locator('#pin-surface-status')).toContainText('Pinned into Surface 1');
  // The card points at the next step.
  await expect(page.locator('#pin-surface-behind-hint')).toContainText('Behind a subject');

  // Before: the red lies over the car too — a layer is over the video.
  // A point well inside the car where it is over the floor, and one on the floor to its left.
  const onCar = (t) => [carAt(t).x + 0.03, carAt(t).y + carAt(t).height * 0.4];
  const besideCar = () => [0.3, 0.45];
  await seek(page, 1);
  expect(isRed(await topPixelAt(page, onCar(1))), 'to begin with the red covers the car').toBe(true);

  // 4. Behind the car, from the shape panel's own control.
  const select = page.locator('[id$="-behind-select"]').first();
  await select.scrollIntoViewIfNeeded();
  const value = await select.locator('option').evaluateAll((opts) => opts.map((o) => o.value).find((v) => v && v !== 'none' && !v.startsWith('__')));
  await select.selectOption(value);
  await expect(page.locator('[id$="-behind-note"]').first()).toContainText('Behind');
  for (const t of [0.5, 1.0, 1.25]) {
    await seek(page, t);
    await page.waitForFunction((time) => window.__segmentation.getSelectedMaskAt(time) !== null, t, { timeout: 30000 });
    await page.waitForTimeout(300);
    const car = await topPixelAt(page, onCar(t));
    const beside = await topPixelAt(page, besideCar());
    expect(isRed(car), `${t}s: the car drives over the red (${JSON.stringify(car)})`).toBe(false);
    expect(isRed(beside), `${t}s: the red is still on the floor beside it`).toBe(true);
  }

  // 5. A real export: in the file too, the car over the red, the red beside it.
  const comp = await page.evaluate(() => { const f = window.__composition.getVideoBoxFraction(); return { fw: f.width, fh: f.height, w: f.comp.width, h: f.comp.height }; });
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/upload/regenerate'), { timeout: 280000 }),
    (async () => {
      await page.locator('#btn-toolbar-export').click();
      const go = page.locator('#export-dialog-go');
      if (await go.isVisible({ timeout: 1500 }).catch(() => false)) await go.click();
    })()
  ]);
  const body = await response.json();
  expect(body.success).toBe(true);
  const file = path.join('backend', 'output', path.basename(body.renderedVideoPath.split('?')[0]));
  const OW = 360;
  const OH = Math.round((OW * comp.h) / comp.w / 2) * 2;
  const fileFrame = (t) => execFileSync(ffmpegPath, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', `scale=${OW}:${OH}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
  const filePixel = (buf, [vx, vy]) => {
    const x = Math.round((0.5 + (vx - 0.5) * comp.fw) * OW);
    const y = Math.round((0.5 + (vy - 0.5) * comp.fh) * OH);
    const i = (y * OW + x) * 3;
    return { px: [buf[i], buf[i + 1], buf[i + 2], 255] };
  };
  for (const t of [0.5, 1.0, 1.25]) {
    const buf = fileFrame(t);
    expect(isRed(filePixel(buf, onCar(t))), `in the file at ${t}s: the car over the red (${filePixel(buf, onCar(t)).px})`).toBe(false);
    expect(isRed(filePixel(buf, besideCar())), `in the file at ${t}s: the red beside it`).toBe(true);
  }
  fs.rmSync(file, { force: true });
  await page.locator('#export-progress-close').click();
  await page.evaluate((x) => window.__shapeLayers.selectShapeLayer(x), id);
  await showTool(page, 'Shape');

  // Bring to front: the red covers the car again.
  await page.locator('[id$="-behind-clear"]').first().click();
  await seek(page, 1);
  expect(isRed(await topPixelAt(page, onCar(1))), 'brought to front: over the car again').toBe(true);
  expect(await page.evaluate((x) => !!window.__appState.shapeLayers.find((s) => s.id === x).pin, id)).toBe(true);
  expect(errs).toEqual([]);
});
