import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';
import { truth } from '../fixtures/objects/make-crossing.mjs';
import { serveVideo } from './serveVideo.js';
import { openTool } from './helpers/dock.js';

// SEGMENTING A PART (V2.9.37) in the real Objects panel: a talking head needs
// a few seconds segmented for a flash or text behind it, not the whole video.
// Track a real person on segment.mp4, choose This part, set From at the
// playhead and type To, see a mistake stop the button in plain words, segment
// (real MobileSAM, CPU) and find masks only inside the part; then the whole
// track replaces it.

test.describe.configure({ mode: 'default', timeout: 420000 });

const here = path.dirname(fileURLToPath(import.meta.url));
const SEGMENT = path.join(here, '..', 'fixtures', 'objects', 'segment.mp4');

async function seek(page, t) {
  await page.evaluate((time) => new Promise((resolve) => {
    const v = document.getElementById('preview-video');
    v.pause();
    const done = () => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    if (Math.abs(v.currentTime - time) < 1e-6) return done();
    v.addEventListener('seeked', done, { once: true });
    v.currentTime = time;
  }), t);
}

test('segment only a part: From at the playhead, To typed, masks only there; the whole track replaces it', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await serveVideo(page, SEGMENT);
  await page.goto('/?splash=0');
  await page.evaluate(() => new Promise((r) => { const q = indexedDB.deleteDatabase('bhynd'); q.onsuccess = q.onerror = q.onblocked = () => r(); }));
  await page.reload();
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.videoWidth > 0);
  // The CPU is slow: keyframes 1s apart (a dev hook; its own cache key).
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
  const track = await page.evaluate(() => { const t = window.__tracking.getSelectedTrack(); return { start: t.startTime, end: t.endTime }; });

  // A clip this short is segmented whole unless a part is chosen.
  await expect(page.locator('#objects-segment-whole')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#objects-segment-from')).toHaveCount(0);

  // This part: From at the playhead.
  await page.locator('#objects-segment-part').click();
  await expect(page.locator('#objects-segment-part')).toHaveAttribute('aria-pressed', 'true');
  await seek(page, 1.0);
  await page.locator('#objects-segment-from-here').click();
  await expect(page.locator('#objects-segment-from')).toHaveValue('1.00');
  await expect(page.locator('#objects-segment-span-hint')).toContainText(`tracked from ${track.start.toFixed(1)}s to ${track.end.toFixed(1)}s`);

  // A To before From: said in plain words, and the button will not start.
  await page.locator('#objects-segment-to').fill('0.5');
  await page.locator('#objects-segment-to').press('Enter');
  await expect(page.locator('#objects-segment-span-error')).toContainText('To has to be later than From');
  await expect(page.locator('#objects-segment-start')).toBeDisabled();

  // Fixed by typing it.
  await page.locator('#objects-segment-to').fill('2.5');
  await page.locator('#objects-segment-to').press('Enter');
  await expect(page.locator('#objects-segment-span-error')).toHaveCount(0);
  await expect(page.locator('#objects-segment-start')).toBeEnabled();

  await page.locator('#objects-segment-start').click();
  await expect(page.locator('#objects-segment')).toHaveAttribute('data-state', 'segmenting');
  await page.waitForFunction(() => !window.__segmentation.isSegmenting(), null, { timeout: 380000 });
  const rec = await page.evaluate(() => window.__segmentation.getSelectedSegmentation());
  expect(rec.config.span).toEqual({ start: 1, end: 2.5 });
  const times = rec.keyframes.map((k) => k.time);
  expect(times[0]).toBeCloseTo(1, 5);
  expect(times[times.length - 1]).toBeCloseTo(2.5, 5);
  expect(times.every((t) => t >= 1 - 1e-6 && t <= 2.5 + 1e-6)).toBe(true);
  await expect(page.locator('#objects-segment-status')).toContainText('Only 1.0–2.5s; elsewhere effects follow its box.');

  // Masks inside the part, none outside it.
  const maskAt = (t) => page.evaluate((tt) => !!window.__segmentation.getSelectedMaskAt(tt), t);
  // (A keyframe where the other person crosses is marked hidden and has no mask: probe one that is not.)
  const visible = rec.keyframes.find((k) => !k.hidden);
  expect(visible).toBeTruthy();
  await seek(page, visible.time);
  await page.waitForFunction((t) => !!window.__segmentation.getSelectedMaskAt(t), visible.time, { timeout: 30000 });
  expect(await maskAt(0.5)).toBe(false);
  expect(await maskAt(3.5)).toBe(false);

  // The whole track instead: it replaces the part (one segmentation per object).
  await page.locator('#objects-segment-whole').click();
  await expect(page.locator('#objects-segment-from')).toHaveCount(0);
  await page.locator('#objects-segment-start').click();
  await page.waitForFunction(() => !window.__segmentation.isSegmenting(), null, { timeout: 380000 });
  const whole = await page.evaluate(() => window.__segmentation.getSelectedSegmentation());
  expect(whole.config.span ?? null).toBeNull();
  expect(whole.keyframes[0].time).toBeCloseTo(track.start, 5);
  const ofThisTrack = await page.evaluate((key) => Object.values(window.__appState.objectSegmentations || {}).filter((r) => r.trackKey === key).length, whole.trackKey);
  expect(ofThisTrack).toBe(1);
  expect(await maskAt(3.5)).toBe(true);
});
