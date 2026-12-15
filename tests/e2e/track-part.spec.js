// TRACKING ONLY A PART (V2.9.38) in the real Objects panel: a talking head
// does not need following through the whole video. Pick a real person on
// crossing.mp4, choose This part, see a part that leaves out the moment they
// were picked stopped in plain words, track only through the part, and find
// the track, its words and its effect right; then the whole video replaces
// it under the same key, so the effect stays on its object.
//
// Real detection and tracking. Needs `npm run dev:all` (hits :5173).
import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';
import { truth } from '../fixtures/objects/make-crossing.mjs';
import { serveVideo } from './serveVideo.js';
import { openTool } from './helpers/dock.js';

test.describe.configure({ mode: 'default', timeout: 300000 });

const here = path.dirname(fileURLToPath(import.meta.url));
const CROSSING = path.join(here, '..', 'fixtures', 'objects', 'crossing.mp4');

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

async function typeTime(page, id, value) {
  await page.locator(id).fill(String(value));
  await page.locator(id).press('Enter');
}

test('track only a part: a part without the pick is stopped, the track stays inside the part, the whole video keeps its effect', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.setViewportSize({ width: 1400, height: 900 });
  await serveVideo(page, CROSSING);
  await page.goto('/?splash=0');
  await page.evaluate(() => new Promise((r) => { const q = indexedDB.deleteDatabase('bhynd'); q.onsuccess = q.onerror = q.onblocked = () => r(); }));
  await page.reload();
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.videoWidth > 0);

  // Pick the person in white at 0.5 s.
  await seek(page, 0.5);
  await openTool(page, 'Objects');
  await page.waitForFunction(() => window.__objects.getDetectionsAt(0.5)?.detections.length > 0, null, { timeout: 60000 });
  await page.evaluate((gt) => {
    const dets = window.__objects.getDetectionsAt(0.5).detections.filter((d) => d.class === 'person');
    const c = (b) => b.x + b.width / 2;
    dets.sort((a, b) => Math.abs(c(a.box) - c(gt)) - Math.abs(c(b.box) - c(gt)));
    window.__objects.selectObject(dets[0]);
  }, truth('white', 0.5));

  // A 4 s clip: the whole video unless a part is chosen.
  await expect(page.locator('#objects-track-whole')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#objects-track-from')).toHaveCount(0);

  // This part: it starts where the object was picked.
  await page.locator('#objects-track-part').click();
  await expect(page.locator('#objects-track-from')).toHaveValue('0.50');
  await expect(page.locator('#objects-track-span-hint')).toContainText('starting at 0.5s where you picked it');

  // A part that leaves out the moment it was picked: said plainly, and Track will not start.
  await typeTime(page, '#objects-track-from', 1.0);
  await typeTime(page, '#objects-track-to', 2.0);
  await expect(page.locator('#objects-track-span-error')).toContainText('has to include 0.5s, where the object was picked');
  await expect(page.locator('#objects-track-start')).toBeDisabled();

  // Fixed: 0.3 to 2.0 s.
  await typeTime(page, '#objects-track-from', 0.3);
  await expect(page.locator('#objects-track-span-error')).toHaveCount(0);
  await page.locator('#objects-track-start').click();
  await page.waitForFunction(() => !window.__tracking.isTracking() && window.__tracking.getSelectedTrack(), null, { timeout: 120000 });
  const track = await page.evaluate(() => window.__tracking.getSelectedTrack());
  const key = await page.evaluate(() => window.__tracking.getSelectedTrackKey());
  expect(track.span).toEqual({ start: 0.3, end: 2 });
  expect(track.startTime).toBeGreaterThanOrEqual(0.3 - 1e-6);
  expect(track.endTime).toBeLessThanOrEqual(2 + 1e-6);
  expect(track.ends.backward.reason).toBe('span');
  expect(track.ends.forward.reason).toBe('span');
  await expect(page.locator('#objects-track-status')).toContainText('the start of the part you chose');
  await expect(page.locator('#objects-track-status')).toContainText('the end of the part you chose');

  // Segmenting it then covers just that track: a short one, so the whole track by default.
  await expect(page.locator('#objects-segment-whole')).toHaveAttribute('aria-pressed', 'true');

  // An effect on it.
  await page.locator('#objects-effect-add-outline').click();
  await expect(page.locator('#object-effect-editor')).toHaveAttribute('data-linked', 'yes');

  // The whole video instead: same key, so the effect keeps its object.
  await page.locator('#objects-track-whole').click();
  await page.locator('#objects-track-start').click();
  await page.waitForFunction(() => !window.__tracking.isTracking(), null, { timeout: 120000 });
  await page.waitForFunction((k) => !window.__tracking.getSelectedTrack()?.span && window.__tracking.getSelectedTrackKey() === k, key, { timeout: 30000 });
  const whole = await page.evaluate(() => window.__tracking.getSelectedTrack());
  expect(whole.startTime).toBeLessThan(0.1);
  expect(whole.endTime).toBeGreaterThan(2.5);
  await expect(page.locator('#object-effect-editor')).toHaveAttribute('data-linked', 'yes');
  expect(errs).toEqual([]);
});
