// SEGMENTED BUT HIDDEN (V2.9.39): where a person's segmentation has a
// keyframe marked hidden (someone crosses in front), a Flicker draws nothing
// for them there — not a white box — and their own shape everywhere else.
//
// Real detection, tracking and segmentation (MobileSAM on the CPU, keyframes
// 1 s apart) on segment.mp4. Needs `npm run dev:all` (hits :5173).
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

/** The effects canvas's alpha at the flicker's box centre now (0 when nothing shows). */
const alphaAtBox = (page) => page.evaluate(() => {
  const c = document.getElementById('object-effects-canvas');
  const g = (window.__objectEffects.debugEffectRegions(window.__timelineClock.getTimelineTime()) || []).find((r) => r.type === 'flicker')?.geometry;
  if (!g || !c.classList.contains('active')) return 0;
  return c.getContext('2d').getImageData(Math.round(g.cx), Math.round(g.cy - g.height * 0.15), 1, 1).data[3];
});

test('a Flicker draws nothing where its segmented person is hidden, and their shape elsewhere', async ({ page }) => {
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
  const rec = await page.evaluate(() => window.__segmentation.getSelectedSegmentation());
  const hiddenKf = rec.keyframes.find((k) => k.hidden);
  const visibleKf = rec.keyframes.find((k) => !k.hidden && k.time > 0.4);
  test.skip(!hiddenKf, 'this run found no hidden keyframe to test against');

  // A Flicker held fully on (one keyframe at 100%), so only "hidden or not" decides what shows.
  await seek(page, 0.2);
  await page.locator('#objects-effect-add-flicker').click();
  await page.evaluate(() => {
    const fx = window.__appState.objectEffects.find((e) => e.type === 'flicker');
    window.__objectEffects.updateObjectEffect(fx.id, { start: 0, keyframes: [{ t: 0, easing: 'steps(1)', values: { opacity: 1 } }] });
  });

  // Where the person is seen: solid, in their shape.
  await seek(page, visibleKf.time);
  expect(await alphaAtBox(page)).toBeGreaterThan(240);
  // Where their keyframe is hidden: nothing — no white box.
  await seek(page, hiddenKf.time);
  const regions = await page.evaluate(() => window.__objectEffects.debugEffectRegions(window.__timelineClock.getTimelineTime()));
  expect(regions.some((r) => r.type === 'flicker')).toBe(true); // the track still has the person there...
  expect(await alphaAtBox(page)).toBe(0); // ...but nothing is drawn for them
  expect(errs).toEqual([]);
});
