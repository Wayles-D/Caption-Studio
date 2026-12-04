// V2.5.0 — speed and reordering of the video's pieces, in the real editor.
//
// The demo video is 12s long. It is split at 4s and 8s (pieces A 0–4, B 4–8,
// C 8–12). Speech is seeded at 1–2s ("ONE"), 5–6s ("TWO") and 9–10s
// ("THREE"); a shape is placed at 9–10s on the timeline.
//   - Speed: B at 2× is 2s long, C slides up 2s; the player plays B at 2 while
//     the timeline (and its sounds) run at 1; the voice keeps its pitch unless
//     switched; a slider drag is one Undo step.
//   - Transcript sounds on a sped-up piece land on their word, and stay on it
//     as the speed changes (back to 1× included).
//   - Reorder: C dragged before A; the timeline keeps its length, the shape
//     stays where it was, "THREE" goes with its footage.
import { test, expect } from '@playwright/test';
import { showTool } from './helpers/dock.js';
import { SOUND_IDS } from '../../shared/soundRegistry.js';

const APP_URL = 'http://localhost:5173/?splash=0';

async function setup(page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => {
    const v = document.getElementById('preview-video');
    return v && v.duration > 0 && v.readyState >= 2;
  }, null, { timeout: 20000 });
  await page.evaluate(() => {
    document.getElementById('preview-video').muted = true;
    const said = [['ONE', 1.0, 2.0], ['TWO', 5.0, 6.0], ['THREE', 9.0, 10.0]];
    const words = said.map(([word, start, end], wordIndex) => ({ word, start, end, wordIndex }));
    const phrases = words.map((w) => ({ start: w.start, end: w.end, breakAfterIndices: [], words: [w] }));
    window.__updateState({ words, phrases }, { recordHistory: false });
    window.__captionEvents.captureCaptionEventsFromPhrases(phrases, { force: true });
    const shape = window.__shapeLayers.addShapeLayer('rectangle', { start: 0 });
    window.__shapeLayers.updateShapeLayer(shape.id, { start: 9, end: 10 });
    window.__updateState({
      selectedShapeLayerId: null,
      videoEdits: { segments: [{ id: 'A', sourceIn: 0, sourceOut: 4 }, { id: 'B', sourceIn: 4, sourceOut: 8 }, { id: 'C', sourceIn: 8, sourceOut: 12 }] }
    }, { recordHistory: false });
  });
  await expect(page.locator('#timeline-video-pieces .timeline-video-piece')).toHaveCount(3);
}

const state = (page) => page.evaluate(() => {
  const clock = window.__timelineClock;
  return {
    length: +clock.getTimelineDuration().toFixed(3),
    pieces: clock.getSegments().map((s) => [s.id, +s.timelineStart.toFixed(3), +s.timelineEnd.toFixed(3), s.speed, s.keepPitch]),
    // The strip's pieces: the PICTURE's (V2.9.24).
    picture: clock.getPictureSegments().map((s) => s.id),
    shape: window.__appState.shapeLayers.map((s) => [s.start, s.end].map((x) => +x.toFixed(3)))[0],
    three: clock.timelineTimeAt(9)
  };
});

/** Clicks the filmstrip at timeline time t (selecting the piece there). */
async function clickStripAt(page, t) {
  const box = await page.locator('#timeline-filmstrip-track').boundingBox();
  const { length } = await state(page);
  await page.mouse.click(box.x + (t / length) * box.width, box.y + box.height / 2);
}

test('speed: 2× halves the piece, what follows slides up, the timeline keeps its own pace; pitch and undo', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  await showTool(page, 'Speed');
  await expect(page.locator('#speed-empty')).toBeVisible();
  await clickStripAt(page, 6);
  await expect(page.locator('#speed-slider')).toBeVisible();
  await expect(page.locator('#speed-value')).toHaveText('1×');

  await page.locator('#speed-preset-2').click();
  let s = await state(page);
  expect(s.length).toBe(10);
  expect(s.pieces).toEqual([['A', 0, 4, 1, true], ['B', 4, 6, 2, true], ['C', 6, 10, 1, true]]);
  expect(s.shape, 'the shape after B slides up with C').toEqual([7, 8]);
  expect(s.three, '"THREE" is where its footage now plays').toBeCloseTo(7, 3);
  await expect(page.locator('#speed-preset-2')).toHaveAttribute('aria-pressed', 'true');

  // Playing through B: the player at 2, the voice's pitch kept, the timeline at 1.
  const played = await page.evaluate(() => new Promise((resolve) => {
    const clock = window.__timelineClock;
    const v = document.getElementById('preview-video');
    clock.seekTimeline(4.2);
    v.addEventListener('seeked', async () => {
      await v.play();
      const t0 = performance.now();
      const from = clock.getTimelineTime();
      const src = clock.getSourceTime();
      setTimeout(() => {
        const out = {
          wall: (performance.now() - t0) / 1000,
          timeline: clock.getTimelineTime() - from,
          source: clock.getSourceTime() - src,
          rate: v.playbackRate,
          pitch: v.preservesPitch,
          timelineRate: clock.getTimelineRate()
        };
        v.pause();
        resolve(out);
      }, 1000);
    }, { once: true });
  }));
  console.log('through B at 2×:', JSON.stringify(played));
  expect(played.rate).toBe(2);
  expect(played.pitch).toBe(true);
  expect(played.timelineRate).toBe(1);
  expect(Math.abs(played.timeline - played.wall)).toBeLessThan(0.2);
  expect(Math.abs(played.source - 2 * played.wall)).toBeLessThan(0.3);

  // Keep voice pitch off: the player lets the pitch follow.
  await page.locator('#speed-keep-pitch-off').click();
  expect((await state(page)).pieces[1][4]).toBe(false);
  await page.evaluate(() => window.__timelineClock.seekTimeline(4.5));
  await expect.poll(() => page.evaluate(() => document.getElementById('preview-video').preservesPitch)).toBe(false);

  // A slider drag is ONE undo step back to where the drag began.
  const slider = page.locator('#speed-slider');
  const box = await slider.boundingBox();
  await page.mouse.move(box.x + box.width * 0.45, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2, { steps: 8 });
  await page.mouse.move(box.x + box.width * 0.1, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  s = await state(page);
  console.log('after the drag:', JSON.stringify(s.pieces[1]), 'length', s.length);
  expect(s.pieces[1][3]).toBeLessThan(1);
  expect(s.length).toBeGreaterThan(12);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await state(page)).pieces[1][3]).toBe(2);
  expect((await state(page)).shape).toEqual([7, 8]);
  expect(errors).toEqual([]);
});

test('reorder: drag the selected piece to the front; its PICTURE moves, the voice and its words stay, the shape stays, one undo', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  // Select C, then press on it and drag it to before A.
  await clickStripAt(page, 10);
  await expect(page.locator('.timeline-video-piece[data-segment-id="C"]')).toHaveClass(/selected/);
  const strip = await page.locator('#timeline-filmstrip-track').boundingBox();
  const y = strip.y + strip.height / 2;
  await page.mouse.move(strip.x + strip.width * (10 / 12), y);
  await page.mouse.down();
  await page.mouse.move(strip.x + strip.width * (7 / 12), y, { steps: 6 });
  await expect(page.locator('.timeline-video-drop-marker')).toBeVisible();
  await expect(page.locator('.timeline-video-piece.is-moving')).toHaveCount(1);
  await page.mouse.move(strip.x + strip.width * (1 / 12), y, { steps: 10 });
  await page.mouse.up();

  const s = await state(page);
  // V2.9.24: the picture moves (b-roll from the same footage); the voice does not.
  expect(s.picture).toEqual(['C', 'A', 'B']);
  expect(s.pieces.map((p) => p[0])).toEqual(['A', 'B', 'C']);
  expect(s.length).toBe(12);
  expect(s.shape, 'placed on the timeline: stays where it was').toEqual([9, 10]);
  expect(s.three, '"THREE" (source 9) still plays where it was said').toBeCloseTo(9, 3);
  await expect(page.locator('.timeline-video-drop-marker')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await state(page)).picture).toEqual(['A', 'B', 'C']);
  expect(await page.evaluate(() => window.__appState.pictureEdits)).toBeNull();
  expect(errors).toEqual([]);
});

test('a plain drag on a piece that is not selected still scrubs', async ({ page }) => {
  await setup(page);
  await page.keyboard.press('Escape');
  const strip = await page.locator('#timeline-filmstrip-track').boundingBox();
  const y = strip.y + strip.height / 2;
  await page.mouse.move(strip.x + strip.width * (2 / 12), y);
  await page.mouse.down();
  await page.mouse.move(strip.x + strip.width * (5 / 12), y, { steps: 6 });
  await page.mouse.up();
  const s = await state(page);
  expect(s.pieces.map((p) => p[0])).toEqual(['A', 'B', 'C']);
  const t = await page.evaluate(() => window.__timelineClock.getTimelineTime());
  expect(t).toBeGreaterThan(4.5);
});

test('a sound added from the transcript lands on its word on a sped-up piece, and stays on it as the speed changes', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  await showTool(page, 'Speed');
  await clickStripAt(page, 6);
  await page.locator('#speed-preset-2').click();
  expect((await state(page)).pieces[1]).toEqual(['B', 4, 6, 2, true]);

  // "TWO" (source 5, in B) and "THREE" (source 9, in C after it), each by its ♪.
  // (A new sound is selected, which opens its own panel: back to the transcript each time.)
  for (const index of [1, 2]) {
    await showTool(page, 'Transcript');
    await page.locator(`#transcript-words-container .word-chip[data-index="${index}"]`).click();
    await page.locator('#word-actions [data-word-action="sound"]').click();
    await expect(page.locator('#sound-library-panel')).toBeVisible();
    await page.locator(`[data-sound-add="${SOUND_IDS[0]}"]`).first().click();
    await expect(page.locator('#sound-library-panel')).toHaveCount(0);
  }
  const sounds = () => page.evaluate(() => window.__appState.soundEvents.map((e) => +e.startTime.toFixed(3)).sort((a, b) => a - b));
  expect(await sounds(), 'on the words where they play now: 4 + 1/2, and 6 + 1').toEqual([4.5, 7]);
  await showTool(page, 'Transcript');
  await expect(page.locator('.word-chip.has-sound')).toHaveCount(2);

  // Back to 1×: both go back with their words; and 2× again.
  await showTool(page, 'Speed');
  await clickStripAt(page, 5);
  await page.locator('#speed-preset-1').click();
  expect(await sounds()).toEqual([5, 9]);
  await page.locator('#speed-preset-0_5').click();
  expect(await sounds()).toEqual([6, 13]);
  await page.locator('#speed-preset-2').click();
  expect(await sounds()).toEqual([4.5, 7]);
  await page.keyboard.press('Control+z');
  await expect.poll(sounds).toEqual([6, 13]);
  await showTool(page, 'Transcript');
  await expect(page.locator('.word-chip.has-sound')).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('after pauses are removed, a transcript sound goes where its word plays now, even when the pause took the word\'s first moment', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  // Many removed pauses, as the Pauses tool leaves them: 0.22s kept, 0.08s
  // gone. "THREE" (9.0) starts where a pause ends; "SOFT" (5.65) inside a
  // removed one — only its rest still plays.
  await page.evaluate(() => {
    const words = [['ONE', 1.0, 1.5], ['SOFT', 5.65, 6.1], ['THREE', 9.0, 9.6]].map(([word, start, end], wordIndex) => ({ word, start, end, wordIndex }));
    const phrases = words.map((w) => ({ start: w.start, end: w.end, breakAfterIndices: [], words: [w] }));
    window.__updateState({ words, phrases, soundEvents: [] }, { recordHistory: false });
    window.__captionEvents.captureCaptionEventsFromPhrases(phrases, { force: true });
    const segments = [];
    for (let s = 0, i = 0; s < 11.9; s += 0.3, i++) segments.push({ id: `p${i}`, sourceIn: +s.toFixed(3), sourceOut: +Math.min(12, s + 0.22).toFixed(3) });
    window.__updateState({ videoEdits: { segments } }, { recordHistory: false });
  });
  const where = (s, e) => page.evaluate(([a, b]) => window.__timelineClock.timelineSpanAt(a, b).start, [s, e]);
  const expected = [await where(5.65, 6.1), await where(9.0, 9.6)];
  expect(await page.evaluate(() => window.__timelineClock.timelineTimeAt(5.65)), 'SOFT\'s first moment was removed').toBeNull();
  expect(expected[0]).toBeCloseTo(19 * 0.22, 3); // the next kept piece (5.7) is the 20th
  expect(expected[1]).toBeCloseTo(30 * 0.22, 3);

  for (const index of [1, 2]) {
    await showTool(page, 'Transcript');
    await page.evaluate(() => window.__timelineClock.seekTimeline(0));
    await page.locator(`#transcript-words-container .word-chip[data-index="${index}"]`).click();
    await page.locator('#word-actions [data-word-action="sound"]').click();
    const playhead = await page.evaluate(() => window.__timelineClock.getTimelineTime());
    expect(playhead, 'the playhead goes to the word').toBeGreaterThan(expected[index - 1]);
    await page.locator(`[data-sound-add="${SOUND_IDS[0]}"]`).first().click();
    await expect(page.locator('#sound-library-panel')).toHaveCount(0);
  }
  const sounds = await page.evaluate(() => window.__appState.soundEvents.map((e) => e.startTime).sort((a, b) => a - b));
  expect(sounds[0]).toBeCloseTo(expected[0], 3);
  expect(sounds[1]).toBeCloseTo(expected[1], 3);
  await showTool(page, 'Transcript');
  await expect(page.locator('.word-chip.has-sound')).toHaveCount(2);
  expect(errors).toEqual([]);
});
