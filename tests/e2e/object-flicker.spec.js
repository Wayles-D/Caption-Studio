// FLICKER, reworked (V2.9.37): the segmented object itself turns SOLID in the
// flash colour (a person fully white, in their own shape) at its Opacity,
// and it comes with keyframes — a burst of hard on/off steps — that decide
// when. Add more with "Add a flicker here"; change Opacity at the playhead to
// add a keyframe; change the colour.
//
// Real detection, tracking and segmentation (MobileSAM on the CPU, keyframes
// 1 s apart) on segment.mp4, whose two people have real silhouettes. Needs `npm run dev:all` (hits :5173).
import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';
import { truth } from '../fixtures/objects/make-crossing.mjs';
import { serveVideo } from './serveVideo.js';
import { openTool } from './helpers/dock.js';

test.describe.configure({ mode: 'default', timeout: 420000 });

const here = path.dirname(fileURLToPath(import.meta.url));
const SEGMENT = path.join(here, '..', 'fixtures', 'objects', 'segment.mp4');

async function seek(page, t) {
  await page.evaluate((time) => new Promise((resolve) => {
    document.getElementById('preview-video').pause();
    window.__timelineClock.seekTimeline(time);
    const v = document.getElementById('preview-video');
    const done = () => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    if (v.seeking) v.addEventListener('seeked', done, { once: true });
    else done();
  }), t);
  await page.waitForTimeout(250);
}

/** The effects canvas's pixel at canvas fractions [x, y]: [r, g, b, a] (0 everywhere when it is not showing). */
const pixelAt = (page, [x, y]) => page.evaluate(([fx, fy]) => {
  const c = document.getElementById('object-effects-canvas');
  if (!c.classList.contains('active')) return [0, 0, 0, 0];
  return Array.from(c.getContext('2d').getImageData(Math.round(fx * c.width), Math.round(fy * c.height), 1, 1).data);
}, [x, y]);

/** The flicker's region now: its centre (on the person's body) and a corner of its box (beside them), as canvas fractions. */
const regionPoints = (page) => page.evaluate(() => {
  const c = document.getElementById('object-effects-canvas');
  const g = (window.__objectEffects.debugEffectRegions(window.__timelineClock.getTimelineTime()) || []).find((r) => r.type === 'flicker')?.geometry;
  if (!g) return null;
  return {
    body: [g.cx / c.width, (g.cy - g.height * 0.15) / c.height],
    beside: [(g.cx - g.width * 0.47) / c.width, (g.cy - g.height * 0.47) / c.height]
  };
});

const flickerEffect = (page) => page.evaluate(() => window.__appState.objectEffects.find((e) => e.type === 'flicker'));

test('Flicker turns the segmented person solid white in their own shape, on keyframes you can add to', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.setViewportSize({ width: 1400, height: 900 });
  await serveVideo(page, SEGMENT);
  await page.goto('/?splash=0');
  await page.evaluate(() => new Promise((r) => { const q = indexedDB.deleteDatabase('bhynd'); q.onsuccess = q.onerror = q.onblocked = () => r(); }));
  await page.reload();
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.videoWidth > 0);
  await page.evaluate(() => window.__segmentation.setSegmentationConfig({ step: 1.0 }));

  // Track and segment the person in olive.
  await seek(page, 0.5);
  await openTool(page, 'Objects');
  await page.waitForFunction(() => window.__objects.getDetectionsAt(0.5)?.detections.length > 0, null, { timeout: 60000 });
  await page.evaluate((gt) => {
    const dets = window.__objects.getDetectionsAt(0.5).detections.filter((d) => d.class === 'person');
    const c = (b) => b.x + b.width / 2;
    dets.sort((a, b) => Math.abs(c(a.box) - c(gt)) - Math.abs(c(b.box) - c(gt)));
    window.__objects.selectObject(dets[0]);
  }, truth('olive', 0.5, 'segment'));
  await page.locator('#objects-track-start').click();
  await page.waitForFunction(() => !window.__tracking.isTracking() && window.__tracking.getSelectedTrack(), null, { timeout: 120000 });
  await page.locator('#objects-segment-start').click();
  await page.waitForFunction(() => !window.__segmentation.isSegmenting() && window.__segmentation.getSelectedSegmentation(), null, { timeout: 380000 });

  // Apply Flicker at 0.5 s: it comes with a burst of hard on/off keyframes.
  await page.locator('#objects-effect-add-flicker').click();
  let fx = await flickerEffect(page);
  expect(fx.appearance.color).toBe('#FFFFFF');
  expect(fx.appearance.opacity).toBe(1);
  expect(fx.keyframes.map((k) => k.values.opacity)).toEqual([1, 0, 1, 0, 1, 0]);
  expect(fx.keyframes.every((k) => k.easing === 'steps(1)')).toBe(true);
  expect(fx.fade).toBe(0);
  await expect(page.locator('#object-effect-flicker-keyframes')).toContainText('turns solid white');
  const start = fx.start;

  // ON: the person is solid white on their body, and only in their shape.
  await seek(page, start + 0.04);
  const pts = await regionPoints(page);
  expect(pts).toBeTruthy();
  const on = await pixelAt(page, pts.body);
  expect(on[3]).toBeGreaterThan(240);
  expect(Math.min(on[0], on[1], on[2])).toBeGreaterThan(240);
  expect((await pixelAt(page, pts.beside))[3]).toBeLessThan(40);

  // OFF (a hard step, nothing in between), and as filmed once the burst is over.
  await seek(page, start + 0.12);
  expect((await pixelAt(page, (await regionPoints(page)).body))[3]).toBeLessThan(10);
  await seek(page, start + 0.2);
  expect((await pixelAt(page, (await regionPoints(page)).body))[3]).toBeGreaterThan(240);
  await seek(page, start + 0.8);
  expect((await pixelAt(page, (await regionPoints(page)).body))[3]).toBeLessThan(10);

  // Another flicker, at a moment the person is seen (not a keyframe marked
  // hidden, where nothing is drawn for them — V2.9.39): six more keyframes, one Undo.
  const seen = await page.evaluate((from) => window.__segmentation.getSelectedSegmentation().keyframes.find((k) => !k.hidden && k.time > from && !!window.__segmentation.getSelectedMaskAt(k.time + 0.04))?.time, start + 0.7);
  expect(seen).toBeTruthy();
  await seek(page, seen);
  await page.locator('#object-effect-flicker-add').click();
  fx = await flickerEffect(page);
  expect(fx.keyframes).toHaveLength(12);
  await seek(page, seen + 0.04);
  expect((await pixelAt(page, (await regionPoints(page)).body))[3]).toBeGreaterThan(240);
  await page.locator('#timeline-undo-btn').click();
  expect((await flickerEffect(page)).keyframes).toHaveLength(6);

  // Opacity changed at the playhead becomes a keyframe there (a hard step too): half white.
  await seek(page, start + 0.4);
  await page.locator('#object-effect-opacity').fill('0.5');
  fx = await flickerEffect(page);
  const k = fx.keyframes.find((x) => Math.abs(x.t - 0.4) < 0.02);
  expect(k?.values.opacity).toBeCloseTo(0.5, 2);
  expect(k.easing).toBe('steps(1)');
  await seek(page, start + 0.44);
  const half = (await pixelAt(page, (await regionPoints(page)).body))[3];
  expect(half).toBeGreaterThan(100);
  expect(half).toBeLessThan(160);

  // Red instead of white.
  await page.evaluate((id) => window.__objectEffects.patchObjectEffectAppearance(id, { color: '#FF0000' }), fx.id);
  await seek(page, start + 0.04);
  const red = await pixelAt(page, (await regionPoints(page)).body);
  expect(red[0]).toBeGreaterThan(200);
  expect(red[1]).toBeLessThan(60);
  expect(errs).toEqual([]);
});
