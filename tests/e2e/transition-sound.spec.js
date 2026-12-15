// SOUND AT A TRANSITION (V2.9.40): a transition's sound cuts by default; "Crossfade"
// fades the old shot's sound out as the new one fades in, over the transition.
// In the preview the outgoing shot's player is heard for that stretch (its
// volume falling) while the video's own volume rises from silence.
//
// Requires `npm run dev:all` (hits :5173).
import { test, expect } from '@playwright/test';
import { showTool } from './helpers/dock.js';

const APP_URL = 'http://localhost:5173/?splash=0';
// Playback timing: kept to one at a time (several players decoding in parallel stall at the cut).
test.describe.configure({ mode: 'serial' });

async function setup(page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  // One cut at 3 s on the timeline: A ends at 3 s of the file, B starts at 6 s.
  await page.evaluate(() => {
    window.__updateState({ videoEdits: { segments: [{ id: 'A', sourceIn: 0, sourceOut: 3 }, { id: 'B', sourceIn: 6, sourceOut: 12 }] } }, { recordHistory: false });
  });
  await expect(page.locator('#timeline-video-pieces .timeline-video-piece')).toHaveCount(2);
}

const cutEffects = (page) => page.evaluate(() => window.__appState.cutEffects);

test('the Sound choice: Cut by default, Crossfade on request, only for transitions', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await setup(page);
  await showTool(page, 'Transitions');
  const card = page.locator('#cut-effect-every-card');
  // An effect (not a transition) has no sound choice.
  await card.locator('[data-cut-effect="every:flash"]').click();
  await expect(page.locator('#cut-effect-every-sound')).toHaveCount(0);

  await card.locator('[data-cut-effect="every:tr-fade"]').click();
  await expect(page.locator('#cut-effect-every-sound')).toBeVisible();
  await expect(page.locator('#cut-effect-every-sound-cut')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#cut-effect-every-sound-hint')).toHaveText('The sound cuts straight to the new shot.');

  await page.locator('#cut-effect-every-sound-crossfade').click();
  await expect(page.locator('#cut-effect-every-sound-crossfade')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#cut-effect-every-sound-hint')).toHaveText("The old shot's sound fades out as the new one fades in.");
  expect((await cutEffects(page)).all).toMatchObject({ type: 'tr-fade', sound: 'crossfade' });

  // Kept while another transition is tried.
  await card.locator('[data-cut-effect="every:tr-peel"]').click();
  expect((await cutEffects(page)).all).toMatchObject({ type: 'tr-peel', sound: 'crossfade' });

  // One Undo puts the plain cut back.
  await page.locator('#cut-effect-every-sound-cut').click();
  expect((await cutEffects(page)).all.sound).toBeUndefined();
  await page.locator('#timeline-undo-btn').click();
  await expect.poll(async () => (await cutEffects(page)).all?.sound).toBe('crossfade');

  // A cut's own card has it too, and "Apply to every cut" carries it.
  await page.locator('[data-cut-join="B"]').click();
  await expect(page.locator('#cut-effect-this-sound-crossfade')).toHaveAttribute('aria-pressed', 'true');
  expect(errs).toEqual([]);
});

test('playing through a crossfading transition: the old shot fades out as the new one fades in', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => window.__updateState({ cutEffects: { all: { type: 'tr-fade', duration: 1, sound: 'crossfade' }, bySegment: {} } }, { recordHistory: false }));
  const samples = await page.evaluate(async () => {
    const v = document.getElementById('preview-video');
    v.currentTime = 2.4;
    await new Promise((r) => v.addEventListener('seeked', r, { once: true }));
    await v.play();
    const out = [];
    const start = performance.now();
    while (performance.now() - start < 8000) {
      await new Promise((r) => requestAnimationFrame(r));
      const s = window.__cutSoundCrossfade();
      out.push(s);
      if (s.t > 4.3) break;
    }
    v.pause();
    return out;
  });
  const timed = samples.filter((s) => Number.isFinite(s.t));
  expect(timed.length).toBeGreaterThan(10);
  const before = timed.filter((s) => s.t > 2.5 && s.t < 2.95);
  const early = timed.filter((s) => s.t > 3.1 && s.t < 3.35);
  const late = timed.filter((s) => s.t > 3.7 && s.t < 3.95);
  const after = timed.filter((s) => s.t > 4.1);
  expect([before.length, early.length, late.length, after.length].every((n) => n > 0), JSON.stringify({ counts: [before.length, early.length, late.length, after.length], ts: timed.map((x) => +x.t.toFixed(2)) })).toBe(true);
  // Before the cut: the outgoing player silent.
  expect(before.every((s) => !s.crossfading && s.outgoingMuted)).toBe(true);
  // Early in the transition: the old shot loud, the new one quiet.
  expect(early.every((s) => s.crossfading && !s.outgoingMuted)).toBe(true);
  const avg = (list, key) => list.reduce((a, s) => a + s[key], 0) / list.length;
  expect(avg(early, 'outgoingVolume')).toBeGreaterThan(0.75);
  expect(avg(early, 'incomingVolume')).toBeLessThan(0.6);
  // Late: the other way round.
  expect(avg(late, 'outgoingVolume')).toBeLessThan(0.35);
  expect(avg(late, 'incomingVolume')).toBeGreaterThan(0.9);
  // After it: the new shot alone, at its full level.
  expect(after.every((s) => !s.crossfading && s.outgoingMuted)).toBe(true);
  expect(avg(after, 'incomingVolume')).toBeGreaterThan(0.99);
});

test('a plain-cut transition keeps the outgoing shot silent', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => window.__updateState({ cutEffects: { all: { type: 'tr-fade', duration: 1 }, bySegment: {} } }, { recordHistory: false }));
  const heard = await page.evaluate(async () => {
    const v = document.getElementById('preview-video');
    v.currentTime = 2.6;
    await new Promise((r) => v.addEventListener('seeked', r, { once: true }));
    await v.play();
    let any = false;
    const start = performance.now();
    while (performance.now() - start < 1600) {
      await new Promise((r) => requestAnimationFrame(r));
      const s = window.__cutSoundCrossfade();
      if (s.crossfading || !s.outgoingMuted) any = true;
    }
    v.pause();
    return any;
  });
  expect(heard).toBe(false);
});
