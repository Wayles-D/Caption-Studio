// STICK TO AN OBJECT (V2.9.69): a person tracked in Objects (real detection
// and tracking on segment.mp4), then a red shape stuck to them from the
// shape's own panel: its pixels on the preview stay beside the person as
// they walk, it grows with them when asked, one Undo takes it off; a text
// sticks the same way; with nothing tracked the card says what to do.
import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';
import { truth } from '../fixtures/objects/make-crossing.mjs';
import { serveVideo } from './serveVideo.js';
import { openTool } from './helpers/dock.js';

test.describe.configure({ mode: 'default', timeout: 300000 });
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
  await page.waitForTimeout(300);
}

/** The red shape's centre on the preview, as fractions of the canvas. */
const redCentre = (page) => page.evaluate(() => {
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
  return n ? { x: sx / n / w, y: sy / n / h, area: n } : null;
});
/** The tracked person's box centre at `t`, on the canvas (the video sits in its resting box, untransformed). */
const personAt = (page, t) => page.evaluate((x) => {
  const s = window.__tracking.getTrackedStateAt(x);
  if (!s) return null;
  const f = window.__composition.getVideoBoxFraction();
  return { x: 0.5 + (s.box.x + s.box.width / 2 - 0.5) * f.width, y: 0.5 + (s.box.y + s.box.height / 2 - 0.5) * f.height, size: Math.sqrt(s.box.width * s.box.height) };
}, t);

async function openDemo(page) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await serveVideo(page, SEGMENT);
  await page.goto('/?splash=0');
  await page.evaluate(() => new Promise((r) => { const q = indexedDB.deleteDatabase('bhynd'); q.onsuccess = q.onerror = q.onblocked = () => r(); }));
  await page.reload();
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.videoWidth > 0);
}

async function trackOlive(page) {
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
}

async function redShape(page, at) {
  await seek(page, at);
  await page.locator('#timeline-add-shape-btn').click();
  await page.locator('#timeline-shape-menu [data-shape-kind="rectangle"]').click();
  await page.waitForFunction(() => window.__appState.shapeLayers?.length === 1);
  const id = await page.evaluate(() => window.__appState.shapeLayers[0].id);
  await page.evaluate((x) => {
    window.__shapeLayers.patchShapeLayer(x, 'appearance', { fill: { enabled: true, color: '#FF2020' } });
    // Left of the person, so it stays in the frame as they walk right.
    window.__shapeLayers.patchShapeLayer(x, 'transform', { width: 8, height: 5, x: 20, y: 40 });
    window.__shapeLayers.updateShapeLayer(x, { start: 0.5, end: 3.5 });
  }, id);
  await seek(page, at);
  await expect(page.locator('#stick-to-card')).toBeVisible();
  return id;
}

test('nothing tracked: the card says what to do', async ({ page }) => {
  await openDemo(page);
  await redShape(page, 0.5);
  await expect(page.locator('#stick-empty')).toContainText('Nothing is tracked yet');
  await expect(page.locator('#stick-apply')).toHaveCount(0);
});

test('a shape stuck to a walking person stays beside them; grows with them; one Undo', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await openDemo(page);
  await trackOlive(page);
  const track = await page.evaluate(() => { const t = window.__tracking.getSelectedTrack(); return { start: t.startTime, end: t.endTime, label: t.label }; });
  const id = await redShape(page, 1);

  await expect(page.locator('#stick-object option')).toHaveCount(1);
  await expect(page.locator('#stick-object')).toContainText('Person');
  await page.locator('#stick-apply').click();
  await expect(page.locator('#stick-status')).toContainText('Stuck to Person from');
  const keyCount = await page.evaluate((x) => window.__appState.shapeLayers.find((s) => s.id === x).keyframes.length, id);
  expect(keyCount).toBeGreaterThan(1);

  // The shape keeps the gap it had to the person at 1 s, at other moments.
  const startShape = await redCentre(page);
  const startPerson = await personAt(page, 1);
  const gap = { x: startShape.x - startPerson.x, y: startShape.y - startPerson.y };
  for (const t of [0.6, 2, 3.2].filter((x) => x > track.start && x < Math.min(track.end, 3.5))) {
    await seek(page, t);
    const s = await redCentre(page);
    const p = await personAt(page, t);
    expect(Math.abs(s.x - (p.x + gap.x)), `x at ${t}s`).toBeLessThan(0.012);
    expect(Math.abs(s.y - (p.y + gap.y)), `y at ${t}s`).toBeLessThan(0.012);
  }
  const movedBy = Math.abs((await personAt(page, 3.2)).x - (await personAt(page, 0.6)).x);
  expect(movedBy, 'the person really walks (so the check means something)').toBeGreaterThan(0.05);

  // One Undo: back where it was, no keyframes.
  await page.locator('#timeline-undo-btn').click();
  expect(await page.evaluate((x) => (window.__appState.shapeLayers.find((s) => s.id === x).keyframes || []).length, id)).toBe(0);

  // Position and size: it grows as they come closer (or shrinks as they go).
  await seek(page, 1);
  await page.locator('#stick-follow-size').click();
  await page.locator('#stick-apply').click();
  const scales = await page.evaluate((x) => window.__appState.shapeLayers.find((s) => s.id === x).keyframes.map((k) => k.values.scale).filter((v) => v != null), id);
  expect(scales.length).toBeGreaterThan(1);
  const pa = await personAt(page, 0.6);
  const pb = await personAt(page, 3.2);
  await seek(page, 0.6); const aa = (await redCentre(page)).area;
  await seek(page, 3.2); const ab = (await redCentre(page)).area;
  expect(Math.sign(ab - aa), 'the shape grows or shrinks the way the person does').toBe(Math.sign(pb.size - pa.size));
  expect(errs).toEqual([]);
});

test('a text sticks the same way', async ({ page }) => {
  await openDemo(page);
  await trackOlive(page);
  await seek(page, 1);
  const id = await page.evaluate(() => window.__textElements.addTextElement({ text: 'HELLO', start: 0.5 }).id);
  await page.evaluate((x) => window.__textElements.updateTextElement(x, { end: 3.5 }), id);
  await seek(page, 1);
  await expect(page.locator('#stick-to-card')).toBeVisible();
  await page.locator('#stick-apply').click();
  await expect(page.locator('#stick-status')).toContainText('Stuck to Person');
  const keys = await page.evaluate((x) => window.__appState.textElements.find((e) => e.id === x).keyframes, id);
  expect(keys.length).toBeGreaterThan(1);
  // A text's keyframe times are timeline times: the first is inside its span.
  expect(keys[0].t).toBeGreaterThanOrEqual(0.5 - 1e-6);
  const xs = keys.map((k) => k.values.positionX);
  expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(5);
});
