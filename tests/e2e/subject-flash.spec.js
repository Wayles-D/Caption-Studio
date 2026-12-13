// SUBJECT FLASH (V2.9.37): at a cut, the tracked object flashes on its own
// against a covered frame, then the whole shot shows — chosen in Transitions
// like any other choice, with its flashes, look, colours and sound.
//
// Real detection and tracking on the crossing fixture; the cut is made by
// the edit list. Needs `npm run dev:all` (hits :5173).
import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';
import { truth } from '../fixtures/objects/make-crossing.mjs';
import { serveVideo } from './serveVideo.js';
import { openTool, showTool } from './helpers/dock.js';

test.describe.configure({ mode: 'default', timeout: 240000 });

const here = path.dirname(fileURLToPath(import.meta.url));
const CROSSING = path.join(here, '..', 'fixtures', 'objects', 'crossing.mp4');

async function open(page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await serveVideo(page, CROSSING);
  await page.goto('/?splash=0');
  await page.evaluate(() => new Promise((r) => { const q = indexedDB.deleteDatabase('bhynd'); q.onsuccess = q.onerror = q.onblocked = () => r(); }));
  await page.reload();
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.videoWidth > 0);
}

async function seek(page, t) {
  await page.evaluate((time) => new Promise((resolve) => {
    document.getElementById('preview-video').pause();
    window.__timelineClock.seekTimeline(time);
    const v = document.getElementById('preview-video');
    const done = () => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    if (v.seeking) v.addEventListener('seeked', done, { once: true });
    else done();
  }), t);
  await page.waitForTimeout(200);
}

async function trackPerson(page, name) {
  await seek(page, 0.5);
  await openTool(page, 'Objects');
  await page.waitForFunction(() => window.__objects.getDetectionsAt(0.5)?.detections.length > 0, null, { timeout: 60000 });
  await page.evaluate((gt) => {
    const dets = window.__objects.getDetectionsAt(0.5).detections.filter((d) => d.class === 'person');
    const c = (b) => b.x + b.width / 2;
    dets.sort((a, b) => Math.abs(c(a.box) - c(gt)) - Math.abs(c(b.box) - c(gt)));
    window.__objects.selectObject(dets[0]);
  }, truth(name, 0.5));
  await page.locator('#objects-track-start').click();
  await page.waitForFunction(() => !window.__tracking.isTracking() && window.__tracking.getSelectedTrack(), null, { timeout: 120000 });
  return page.evaluate(() => window.__tracking.getSelectedTrackKey());
}

/** The effects canvas at a point given as fractions of the tracked box (or the canvas): its alpha. */
const alphaAt = (page, fx, fy) => page.evaluate(([x, y]) => {
  const c = document.getElementById('object-effects-canvas');
  if (!c.classList.contains('active')) return 0;
  return c.getContext('2d').getImageData(Math.round(x * c.width), Math.round(y * c.height), 1, 1).data[3];
}, [fx, fy]);

/** The effects canvas's colour at canvas fractions: [r, g, b, a]. */
const colourAt = (page, fx, fy) => page.evaluate(([x, y]) => {
  const c = document.getElementById('object-effects-canvas');
  return Array.from(c.getContext('2d').getImageData(Math.round(x * c.width), Math.round(y * c.height), 1, 1).data);
}, [fx, fy]);

/** Where the tracked object is drawn now, as fractions of the effects canvas. */
const objectCentre = (page) => page.evaluate(() => {
  const r = window.__objectEffects?.debugEffectRegions?.(window.__timelineClock.getTimelineTime()) || [];
  const c = document.getElementById('object-effects-canvas');
  const g = r.find((x) => x.type === 'flash')?.geometry;
  return g ? [g.cx / c.width, g.cy / c.height] : null;
});

test('a tracked person flashes at the cut, then the whole shot shows; settings, sound and Undo', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await open(page);
  const key = await trackPerson(page, 'white');
  expect(key).toBeTruthy();
  // One cut at 2 s on the timeline.
  await page.evaluate(() => window.__updateState({ videoEdits: { segments: [{ id: 'P1', sourceIn: 0, sourceOut: 2 }, { id: 'P2', sourceIn: 2.5, sourceOut: 4 }] } }, { recordHistory: false }));
  await expect(page.locator('.timeline-cut-join')).toHaveCount(1);

  await page.locator('[data-cut-join="P2"]').click();
  const card = page.locator('#cut-effect-this-card');
  await card.locator('[data-cut-effect="this:subject-flash"]').click();
  const settings = page.locator('#cut-effect-this-flash');
  await expect(settings).toBeVisible();
  await expect(settings.locator(`[data-flash-object="${key}"]`)).toBeVisible();
  await expect(settings).toContainText('None picked: every tracked object flashes.');
  // It has no exact shape yet: it says how to get one.
  await expect(page.locator('#cut-effect-this-flash-box-only')).toContainText('Segment object');

  // The flicker sound is placed at the cut, one Undo with the choice.
  let sounds = await page.evaluate(() => window.__appState.soundEvents.filter((e) => e.source === 'cut-flash'));
  expect(sounds).toHaveLength(1);
  expect(sounds[0].soundId).toBe('flicker-1');
  expect(Math.abs(sounds[0].startTime - 2)).toBeLessThan(0.01);

  // ON beat (0-0.1 s after the cut, 3 flashes over 0.6 s): the frame covered black, the person solid white.
  await seek(page, 2.04);
  const centre = await objectCentre(page);
  expect(centre).not.toBeNull();
  expect(await alphaAt(page, 0.02, 0.04)).toBe(255);
  const lit = await colourAt(page, centre[0], centre[1]);
  expect(lit[3]).toBe(255);
  expect(Math.min(lit[0], lit[1], lit[2])).toBeGreaterThan(240);
  // OFF beat: all covered, the person too (black, not white).
  await seek(page, 2.15);
  const off = await colourAt(page, centre[0], centre[1]);
  expect(off[3]).toBe(255);
  expect(Math.max(off[0], off[1], off[2])).toBeLessThan(30);
  // After it: the whole shot.
  await seek(page, 2.8);
  expect(await alphaAt(page, 0.02, 0.04)).toBe(0);

  // Settings: a silhouette in red, 5 flashes, no sound.
  await page.locator('#cut-effect-this-flash-look-silhouette').click();
  await page.locator('#cut-effect-this-flash-count').fill('5');
  await page.locator('#cut-effect-this-flash-sound').selectOption('none');
  const fx = await page.evaluate(() => window.__appState.cutEffects.bySegment.P2);
  expect(fx.type).toBe('subject-flash');
  expect(fx.flash).toMatchObject({ look: 'silhouette', flashes: 5, sound: 'none' });
  sounds = await page.evaluate(() => window.__appState.soundEvents.filter((e) => e.source === 'cut-flash'));
  expect(sounds).toHaveLength(0);
  // The silhouette: the person a solid white shape on an ON beat.
  await seek(page, 2.03);
  expect(await alphaAt(page, centre[0], centre[1])).toBeGreaterThan(200);

  // Undo puts the sound back.
  await page.locator('#timeline-undo-btn').click();
  sounds = await page.evaluate(() => window.__appState.soundEvents.filter((e) => e.source === 'cut-flash'));
  expect(sounds).toHaveLength(1);

  // The cut moves: its sound follows it.
  await page.evaluate(() => window.__updateState({ videoEdits: { segments: [{ id: 'P1', sourceIn: 0, sourceOut: 1.5 }, { id: 'P2', sourceIn: 2.5, sourceOut: 4 }] } }));
  await page.waitForTimeout(200);
  sounds = await page.evaluate(() => window.__appState.soundEvents.filter((e) => e.source === 'cut-flash'));
  expect(Math.abs(sounds[0].startTime - 1.5)).toBeLessThan(0.01);
  expect(errs).toEqual([]);
});

test('nothing tracked: Subject flash says how to track something', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/?splash=0');
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => window.__updateState({ videoEdits: { segments: [{ id: 'A', sourceIn: 0, sourceOut: 3 }, { id: 'B', sourceIn: 4, sourceOut: 8 }] } }, { recordHistory: false }));
  await showTool(page, 'Transitions');
  await page.locator('#cut-effect-every-card [data-cut-effect="every:subject-flash"]').click();
  await expect(page.locator('#cut-effect-every-flash-no-objects')).toContainText('Track object');
  await page.locator('#cut-effect-every-flash-no-objects').getByRole('button', { name: 'Open Objects' }).click();
  await expect(page.locator('#objects-editor')).toBeVisible();
});
