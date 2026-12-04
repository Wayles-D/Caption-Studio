// THE VIDEO'S SOUND IS ITS OWN (V2.9.24): the video strip cuts the PICTURE.
// Delete takes a piece's picture out and leaves a gap the voice plays on
// through (+ Scene fills it); moving a piece moves its picture over the same
// voice; Shift+Delete still removes picture and voice together.
//
// Hits :5173 explicitly (see interlude.spec.js). Requires `npm run dev:all`.
import { test, expect } from '@playwright/test';
import { showTool } from './helpers/dock.js';

const APP_URL = 'http://localhost:5173/?splash=0';
const PIECES = { segments: [{ id: 'A', sourceIn: 0, sourceOut: 4 }, { id: 'B', sourceIn: 4, sourceOut: 8 }, { id: 'C', sourceIn: 8, sourceOut: 12 }] };

async function setup(page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate((edits) => window.__updateState({ videoEdits: edits }, { recordHistory: false }), PIECES);
  await expect(page.locator('#timeline-video-pieces .timeline-video-piece')).toHaveCount(3);
}

async function seek(page, t) {
  await page.evaluate((time) => new Promise((resolve) => {
    document.getElementById('preview-video').pause();
    window.__timelineClock.seekTimeline(time);
    const v = document.getElementById('preview-video');
    const done = () => requestAnimationFrame(() => requestAnimationFrame(resolve));
    if (v.seeking) v.addEventListener('seeked', done, { once: true }); else done();
  }), t);
  await page.waitForTimeout(400);
}

const state = (page) => page.evaluate(() => ({ video: window.__appState.videoEdits, picture: window.__appState.pictureEdits, length: window.__timelineClock.getTimelineDuration() }));

test('Delete takes the picture out and leaves a gap the voice plays through; + Scene fills it; one Undo', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await setup(page);
  await page.evaluate(() => window.__videoEditing.selectVideoSegment('B'));
  await page.keyboard.press('Delete');
  const after = await state(page);
  // The SOUND's list is untouched; the picture's has the gap.
  expect(after.video.segments.some((s) => s.blank)).toBe(false);
  expect(after.picture.segments.find((s) => s.id === 'B').blank).toBe(true);
  expect(after.length).toBeCloseTo(12, 1);

  await seek(page, 6);
  // The voice plays on: the player is not muted, the picture is black.
  expect(await page.evaluate(() => document.getElementById('preview-video').muted)).toBe(false);
  await expect(page.locator('#state-video')).toHaveClass(/is-picture-blank/);
  await seek(page, 2);
  await expect(page.locator('#state-video')).not.toHaveClass(/is-picture-blank/);

  // The gap offers a scene, exactly its length.
  const fill = page.locator('.timeline-video-piece.is-blank .timeline-video-piece-fill');
  await expect(fill).toBeVisible();
  await fill.click();
  const scene = await page.evaluate(() => window.__appState.textElements.find((e) => e.kind === 'interlude'));
  expect(scene.start).toBeCloseTo(4, 2);
  expect(scene.end).toBeCloseTo(8, 2);

  // Undo the scene, then the delete: the picture follows the sound again.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);
  expect((await state(page)).picture).toBeNull();
  expect(errs).toEqual([]);
});

test('moving a piece moves its PICTURE over the same voice: the picture player shows the moved footage', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => window.__videoEditing.moveVideoSegment('C', 1));
  const after = await state(page);
  expect(after.picture.segments.map((s) => s.id)).toEqual(['A', 'C', 'B']);
  expect(after.video.segments.map((s) => s.id)).toEqual(['A', 'B', 'C']);
  // In the first piece picture and voice are still in step: the main player shows it.
  await seek(page, 1);
  expect(await page.evaluate(() => window.__pictureLayer().shown)).toBe(false);
  // In the second the voice is the source's 5s, the picture the moved piece's 9s.
  await seek(page, 5);
  const v = await page.evaluate(() => document.getElementById('preview-video').currentTime);
  expect(v).toBeCloseTo(5, 1);
  await page.waitForFunction(() => window.__pictureLayer().shown, null, { timeout: 5000 });
  expect(await page.evaluate(() => window.__pictureLayer().time)).toBeCloseTo(9, 1);
});

test('Shift+Delete removes a piece, picture and voice together; both lists stay the same length', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => window.__videoEditing.moveVideoSegment('C', 0));
  await page.evaluate(() => window.__videoEditing.selectVideoSegment('A'));
  await page.keyboard.press('Shift+Delete');
  const after = await state(page);
  const len = (list) => list.segments.reduce((sum, s) => sum + (s.sourceOut - s.sourceIn) / (s.speed || 1), 0);
  expect(len(after.video)).toBeCloseTo(8, 2);
  expect(len(after.picture)).toBeCloseTo(8, 2);
  expect(after.length).toBeCloseTo(8, 1);
});

// --- V2.9.25: the Video sound lane ---------------------------------------------------

test('the Video sound lane: split, Delete silences a part (the player goes quiet there), its level and fades in the Audio panel, one Undo', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await setup(page);
  const lane = page.locator('.timeline-audio-lane[data-lane="videosound"] .timeline-video-sound-clip');
  await expect(lane).toHaveCount(1);
  // Select it, split at 6s: two parts, nothing moved.
  await page.evaluate(() => window.__videoSound.selectVideoSound(window.__videoSound.getVideoSoundClips()[0].id));
  await seek(page, 6);
  await page.keyboard.press('s');
  await expect(lane).toHaveCount(2);
  expect((await state(page)).length).toBeCloseTo(12, 1);
  // Select the second part and Delete: it is silenced, not removed.
  await lane.nth(1).click({ position: { x: 20, y: 10 } });
  await expect(page.locator('#video-sound-part')).toBeVisible();
  await page.keyboard.press('Delete');
  const parts = await page.evaluate(() => window.__videoSound.getVideoSoundClips().map((p) => [p.start, p.end, p.muted]));
  expect(parts).toEqual([[0, 6, false], [6, 12, true]]);
  await expect(lane.nth(1)).toHaveClass(/is-muted/);
  // The voice's player is quiet there and heard before it.
  await seek(page, 8);
  await page.evaluate(() => document.getElementById('preview-video').dispatchEvent(new Event('seeked')));
  expect(await page.evaluate(() => document.getElementById('preview-video').muted)).toBe(true);
  await seek(page, 3);
  await page.evaluate(() => document.getElementById('preview-video').dispatchEvent(new Event('seeked')));
  expect(await page.evaluate(() => document.getElementById('preview-video').muted)).toBe(false);
  // Bring it back, and fade it in over a second from the panel.
  await page.locator('#video-sound-part-mute').click();
  await page.locator('#video-sound-fade-in').fill('1');
  const second = await page.evaluate(() => window.__videoSound.getVideoSoundClips()[1]);
  expect(second.muted).toBe(false);
  expect(second.fadeIn).toBeCloseTo(1, 2);
  // Undo the fade, the un-silencing, the silencing, the split.
  for (let i = 0; i < 4; i++) await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.__appState.videoSoundClips)).toBeNull();
  expect(errs).toEqual([]);
});

test('a part of the video sound takes volume keyframes like an audio clip; Shift+Delete cuts its stretch, picture and voice', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => window.__videoSound.selectVideoSound(window.__videoSound.getVideoSoundClips()[0].id));
  await seek(page, 4);
  await page.keyboard.press('s');
  await page.evaluate(() => window.__videoSound.selectVideoSound(window.__videoSound.getVideoSoundClips()[1].id));
  // Keyframe at 5s, then a lower level at 7s: the part's level is a curve.
  await seek(page, 5);
  await page.locator('#timeline-add-keyframe-btn').click();
  await seek(page, 7);
  await page.evaluate(() => {
    const p = window.__videoSound.getVideoSoundClips()[1];
    window.__videoSound.updateVideoSoundClip(p.id, { volume: 0.4 });
  });
  const part = await page.evaluate(() => window.__videoSound.getVideoSoundClips()[1]);
  expect(part.keyframes.map((k) => +k.t.toFixed(2))).toEqual([1, 3]);
  // Shift+Delete removes 4–12 from the timeline: picture and voice.
  await page.keyboard.press('Shift+Delete');
  await expect.poll(async () => (await state(page)).length).toBeCloseTo(4, 1);
});

test('ONE volume: the part under the playhead, with nothing picked; once keyed, each change is a keyframe where the playhead is', async ({ page }) => {
  await setup(page);
  await showTool(page, 'Audio');
  // The old whole-video level is gone from a new project; one Volume, the part's.
  await expect(page.locator('#video-volume-legacy')).toHaveCount(0);
  await expect(page.locator('#video-sound-part input[aria-label="Volume"]')).toHaveCount(1);
  await seek(page, 2);
  // Nothing picked yet: touching the slider picks the part (so Keyframe acts on it) and keys it.
  await page.evaluate(() => window.__videoSound.selectVideoSound(null));
  const slider = page.locator('#video-sound-part input[aria-label="Volume"]');
  await slider.dispatchEvent('pointerdown');
  expect(await page.evaluate(() => window.__videoSound.getSelectedVideoSound())).toBeTruthy();
  await page.locator('#timeline-add-keyframe-btn').click();
  await seek(page, 6);
  await slider.fill('30');
  await slider.dispatchEvent('pointerup');
  const part = await page.evaluate(() => window.__videoSound.getVideoSoundClips()[0]);
  expect(part.keyframes.map((k) => [+k.t.toFixed(2), +(k.values?.volume ?? k.volume).toFixed(2)])).toEqual([[2, 1], [6, 0.3]]);
  // An older project that changed the whole level still shows it, to put back.
  await page.evaluate(() => window.__audioTimeline.setVideoVolume(0.5));
  await expect(page.locator('#video-volume-legacy')).toBeVisible();
});
