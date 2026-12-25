// SUBJECT FLICKER REVEAL (V2.9.68): Objects > + Flicker reveal on a tracked,
// segmented person. The person strobes over a dark frame (lit white on an
// ON step, all dark on an OFF step), stays while the light dies, then the
// dark lifts and the room is revealed. The four styles set the timings and
// the effect is always as long as the reveal; one Undo each.
//
// Real detection, tracking and segmentation (MobileSAM on the CPU, keyframes
// 1 s apart) on segment.mp4, as in object-flicker.spec.js.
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

const pixelAt = (page, [x, y]) => page.evaluate(([fx, fy]) => {
  const c = document.getElementById('object-effects-canvas');
  if (!c.classList.contains('active')) return [0, 0, 0, 0];
  return Array.from(c.getContext('2d').getImageData(Math.round(fx * c.width), Math.round(fy * c.height), 1, 1).data);
}, [x, y]);

/** A point on the person's body, as canvas fractions. */
const bodyPoint = (page) => page.evaluate(() => {
  const c = document.getElementById('object-effects-canvas');
  const g = (window.__objectEffects.debugEffectRegions(window.__timelineClock.getTimelineTime()) || []).find((r) => r.type === 'reveal')?.geometry;
  return g ? [g.cx / c.width, (g.cy - g.height * 0.15) / c.height] : null;
});
const CORNER = [0.03, 0.05];
const revealEffect = (page) => page.evaluate(() => window.__appState.objectEffects.find((e) => e.type === 'reveal'));

test('Flicker reveal: the person strobes over a dark frame, then the room is revealed; styles set its length', async ({ page }) => {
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

  // Added at 0.5 s: the Cinematic flicker, as long as its timings, no fade.
  await page.locator('#objects-effect-add-reveal').click();
  let fx = await revealEffect(page);
  expect(fx.appearance.preset).toBe('cinematic');
  expect(fx.fade).toBe(0);
  expect(fx.end - fx.start).toBeCloseTo(2.1, 5);
  await expect(page.locator('#object-effect-reveal-cinematic')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#object-effect-reveal-total')).toHaveText('The whole reveal takes 2.1 s; the effect is as long as that.');
  await expect(page.locator('#object-effect-fade')).toHaveCount(0);

  // Rapid strobe: steady, 16 a second, a 0.85 s reveal in all. One Undo puts the Cinematic back.
  await page.locator('#object-effect-reveal-rapid').click();
  fx = await revealEffect(page);
  expect(fx.appearance.speed).toBe(16);
  expect(fx.end - fx.start).toBeCloseTo(0.85, 5);
  await expect(page.locator('#object-effect-reveal-style')).toHaveText('Fast, hard flashes, then the room snaps in.');
  await page.locator('#timeline-undo-btn').click();
  expect((await revealEffect(page)).appearance.preset).toBe('cinematic');

  // Light burst, then the pixels: speed 10 = a step every 0.05 s.
  await page.locator('#object-effect-reveal-burst').click();
  fx = await revealEffect(page);
  const s = fx.start;
  await seek(page, s + 0.02);
  const body = await bodyPoint(page);
  expect(body).toBeTruthy();
  const on = await pixelAt(page, body);
  expect(on[3]).toBeGreaterThan(240);
  expect(Math.min(on[0], on[1], on[2])).toBeGreaterThan(240);
  const dark = await pixelAt(page, CORNER);
  expect(dark[3]).toBe(255);
  expect(Math.max(dark[0], dark[1], dark[2])).toBeLessThan(10);
  await seek(page, s + 0.07);
  const offBody = await pixelAt(page, (await bodyPoint(page)) || body);
  expect(offBody[3]).toBe(255);
  expect(Math.max(offBody[0], offBody[1], offBody[2])).toBeLessThan(10);
  // The reveal (after 0.5 s flicker + 0.15 s hold, 0.4 s long): the dark lifting, then gone.
  await seek(page, s + 0.85);
  const lifting = (await pixelAt(page, CORNER))[3];
  expect(lifting).toBeGreaterThan(20);
  expect(lifting).toBeLessThan(235);
  await seek(page, s + 1.2);
  expect((await pixelAt(page, CORNER))[3]).toBe(0);

  // A slider changes the timing, the style becomes your own, the length follows.
  await page.locator('#object-effect-reveal-length').fill('1');
  fx = await revealEffect(page);
  expect(fx.appearance.preset).toBe('custom');
  expect(fx.end - fx.start).toBeCloseTo(1.65, 2);
  await expect(page.locator('#object-effect-reveal-style')).toContainText('Your own settings');
  expect(errs).toEqual([]);
});
