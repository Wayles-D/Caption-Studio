// V2.5.0 stage 2 — playing an edited video straight through its cuts.
//
// The demo video is cut (3–6s removed) through the edit list, then played
// across the cut in the real editor. A <video> seeking from 3s to 6s freezes
// and falls silent while it decodes (the demo's keyframes are 10s apart, so
// this seek is slow); src/js/cutPlayback.js covers it with the stand-in
// player. Checked here, on every frame the browser paints:
//   - the playhead (timeline time) runs on smoothly — no freeze, no jump;
//   - the picture never shows a moment that was cut away;
//   - the stand-in really was on screen, exactly over #preview-video, while
//     #preview-video jumped — and handed back afterwards;
//   - the preview loops from the end of the last piece to the first;
//   - an uncut video gives the stand-in nothing to decode.
import { test, expect } from '@playwright/test';

const APP_URL = 'http://localhost:5173/?splash=0';
const CUT_FROM = 3;
const CUT_TO = 6;

async function loadDemo(page) {
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => {
    const v = document.getElementById('preview-video');
    return v && v.duration > 0 && v.readyState >= 2;
  }, null, { timeout: 20000 });
  await page.evaluate(() => { document.getElementById('preview-video').muted = true; });
}

/** Cuts CUT_FROM–CUT_TO out of the demo and waits for the stand-in to be parked on the next piece. */
async function cutDemo(page) {
  await page.evaluate(({ a, b }) => {
    const d = document.getElementById('preview-video').duration;
    window.__updateState({ videoEdits: { segments: [{ id: 's1', sourceIn: 0, sourceOut: a }, { id: 's2', sourceIn: b, sourceOut: d }] } }, { recordHistory: false });
  }, { a: CUT_FROM, b: CUT_TO });
  await page.waitForFunction((b) => {
    const s = document.getElementById('preview-video-standby');
    return s && s.getAttribute('src') && s.readyState >= 2 && Math.abs(s.currentTime - b) < 0.01;
  }, CUT_TO, { timeout: 15000 });
}

/** Plays from timeline time `from` for `ms`, sampling the clock and both players on every painted frame. */
function playAndSample(page, from, ms) {
  return page.evaluate(async ({ from, ms }) => {
    const clock = window.__timelineClock;
    const v = document.getElementById('preview-video');
    const s = document.getElementById('preview-video-standby');
    clock.seekTimeline(from);
    await new Promise((r) => v.addEventListener('seeked', r, { once: true }));
    const samples = [];
    await v.play();
    const t0 = performance.now();
    await new Promise((done) => {
      const tick = () => {
        const shown = getComputedStyle(s).visibility === 'visible';
        const rv = v.getBoundingClientRect();
        const rs = s.getBoundingClientRect();
        samples.push({
          wall: (performance.now() - t0) / 1000,
          timeline: clock.getTimelineTime(),
          source: clock.getSourceTime(),
          mainSource: v.currentTime,
          standIn: shown,
          visibleIsStandIn: clock.getVisiblePlayer() === s,
          sameBox: Math.abs(rv.left - rs.left) < 0.5 && Math.abs(rv.top - rs.top) < 0.5 && Math.abs(rv.width - rs.width) < 0.5 && Math.abs(rv.height - rs.height) < 0.5
        });
        if (performance.now() - t0 < ms) requestAnimationFrame(tick); else done();
      };
      requestAnimationFrame(tick);
    });
    v.pause();
    return samples;
  }, { from, ms });
}

test('across a cut the playhead runs on, the cut moments never show, and the stand-in covers the jump', async ({ page }) => {
  await loadDemo(page);
  await cutDemo(page);

  // 5.5s: past the cut at 1s in, plus the longest a hand-back may take on a
  // starved machine (cutPlayback.js: two rounds of GIVE_UP_MS, 2s each).
  const samples = await playAndSample(page, 2.0, 5500);
  const covered = samples.filter((x) => x.standIn);
  console.log(`samples ${samples.length}, stand-in frames ${covered.length}, timeline ${samples[0].timeline.toFixed(3)} → ${samples.at(-1).timeline.toFixed(3)} in ${samples.at(-1).wall.toFixed(2)}s`);

  // The stand-in was on screen for the jump, and only for the jump.
  expect(covered.length).toBeGreaterThan(0);
  expect(covered.every((x) => x.visibleIsStandIn && x.sameBox), JSON.stringify(covered)).toBe(true);
  expect(samples.at(-1).standIn).toBe(false);
  // While it covered, #preview-video was the one away seeking (somewhere in the next piece).
  expect(covered.some((x) => Math.abs(x.mainSource - x.source) > 0.02)).toBe(true);

  // The picture never shows a moment that was cut away.
  const inCut = samples.filter((x) => x.source > CUT_FROM + 0.045 && x.source < CUT_TO - 0.01);
  expect(inCut, JSON.stringify(inCut.slice(0, 3))).toHaveLength(0);
  // It really did play past the cut, into the next piece.
  expect(samples.at(-1).source).toBeGreaterThan(CUT_TO + 0.5);

  // The playhead runs on: never backwards, never a jump, never a freeze
  // longer than a few frames (it is read every painted frame). A jump is
  // measured against the time that passed between two readings — a busy
  // machine paints less often, so a reading can legitimately come 150ms+
  // after the last one; the playhead moving that far then is no jump.
  let longestStill = 0;
  let stillSince = samples[0].wall;
  for (let i = 1; i < samples.length; i++) {
    const step = samples[i].timeline - samples[i - 1].timeline;
    const elapsed = samples[i].wall - samples[i - 1].wall;
    expect(step, `step at ${samples[i].timeline.toFixed(3)}`).toBeGreaterThan(-0.045);
    expect(step - elapsed, `jump ahead at ${samples[i].timeline.toFixed(3)}`).toBeLessThan(0.1);
    if (step > 0.001) stillSince = samples[i].wall;
    longestStill = Math.max(longestStill, samples[i].wall - stillSince);
  }
  console.log(`longest frozen stretch ${(longestStill * 1000).toFixed(0)}ms`);
  expect(longestStill).toBeLessThan(0.15);
  // And it keeps pace with the wall clock across the cut.
  const ran = samples.at(-1).timeline - samples[0].timeline;
  expect(Math.abs(ran - samples.at(-1).wall)).toBeLessThan(0.3);
});

test('the preview loops from the end of the last piece back to the first', async ({ page }) => {
  await loadDemo(page);
  await cutDemo(page);
  const length = await page.evaluate(async () => (window.__timelineClock).getTimelineDuration());
  expect(length).toBeCloseTo(12 - (CUT_TO - CUT_FROM), 1);
  const samples = await playAndSample(page, length - 0.8, 1800);
  const wrap = samples.findIndex((x, i) => i > 0 && x.timeline < samples[i - 1].timeline - 1);
  expect(wrap).toBeGreaterThan(0);
  // After the wrap: the first piece, from its start.
  const after = samples.slice(wrap);
  expect(after.every((x) => x.source < CUT_FROM + 0.05)).toBe(true);
  expect(after.at(-1).timeline).toBeGreaterThan(0.4);
});

test('pausing while the stand-in covers a cut stops on the frame that was showing', async ({ page }) => {
  await loadDemo(page);
  await cutDemo(page);
  const result = await page.evaluate(async ({ a }) => {
    const clock = window.__timelineClock;
    const v = document.getElementById('preview-video');
    const s = document.getElementById('preview-video-standby');
    clock.seekTimeline(a - 0.3);
    await new Promise((r) => v.addEventListener('seeked', r, { once: true }));
    await v.play();
    // Pause on the first frame the stand-in is on screen.
    const shownAt = await new Promise((resolve) => {
      const tick = () => (s.classList.contains('is-standing-in') ? resolve(clock.getTimelineTime()) : requestAnimationFrame(tick));
      requestAnimationFrame(tick);
    });
    v.pause();
    await new Promise((r) => setTimeout(r, 1200));
    return { shownAt, timeline: clock.getTimelineTime(), source: v.currentTime, standIn: s.classList.contains('is-standing-in') };
  }, { a: CUT_FROM });
  console.log(JSON.stringify(result));
  expect(result.standIn).toBe(false);
  expect(result.source).toBeGreaterThanOrEqual(CUT_TO);
  expect(Math.abs(result.timeline - result.shownAt)).toBeLessThan(0.12);
});

test('an uncut video gives the stand-in nothing to decode', async ({ page }) => {
  await loadDemo(page);
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => document.getElementById('preview-video-standby').getAttribute('src'))).toBeNull();
  await cutDemo(page);
  await page.evaluate(() => window.__updateState({ videoEdits: null }, { recordHistory: false }));
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => document.getElementById('preview-video-standby').getAttribute('src'))).toBeNull();
});

test('the sound crosses each cut with the export\'s 10ms fade (Web Audio), not the element\'s ~50ms ramp', async ({ page }) => {
  await loadDemo(page);
  await cutDemo(page);
  // A real click: the editor's audio context starts inside a user gesture.
  await page.locator('#preview-video').click({ force: true });
  await page.evaluate(() => { const v = document.getElementById('preview-video'); if (!v.paused) v.pause(); });
  await playAndSample(page, CUT_FROM - 0.5, 2000);
  const crossings = await page.evaluate(() => window.__cutCrossings);
  console.log('crossings:', JSON.stringify(crossings));
  expect(crossings.length).toBeGreaterThan(0);
  expect(crossings.at(-1).fades).toBe(true);
});

test('on a starved machine the hand-back never jumps: the picture holds on the right frame instead', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'CPU throttling is a Chromium DevTools feature');
  await loadDemo(page);
  // A 0.6s piece between two cuts: the stand-in reaches its end long before a
  // starved #preview-video can catch it up — the case that used to jump.
  await page.evaluate(({ a, b }) => {
    const d = document.getElementById('preview-video').duration;
    window.__updateState({ videoEdits: { segments: [{ id: 's1', sourceIn: 0, sourceOut: a }, { id: 's2', sourceIn: b, sourceOut: b + 0.6 }, { id: 's3', sourceIn: 9, sourceOut: d }] } }, { recordHistory: false });
  }, { a: CUT_FROM, b: CUT_TO });
  await page.waitForFunction((b) => {
    const s = document.getElementById('preview-video-standby');
    return s && s.readyState >= 2 && Math.abs(s.currentTime - b) < 0.01;
  }, CUT_TO, { timeout: 15000 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.BHYND_THROTTLE || 4) });
  // 2.0 → about 6.2 of the 6.6s timeline: through both cuts, short of the loop.
  const samples = await playAndSample(page, 2.0, 4200);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  const crossings = await page.evaluate(() => window.__cutCrossings);
  let worst = 1;
  for (let i = 1; i < samples.length; i++) {
    const over = (samples[i].timeline - samples[i - 1].timeline) - (samples[i].wall - samples[i - 1].wall);
    if (over > (samples[worst].timeline - samples[worst - 1].timeline) - (samples[worst].wall - samples[worst - 1].wall)) worst = i;
  }
  console.log('around the biggest step:', JSON.stringify(samples.slice(Math.max(0, worst - 3), worst + 3).map((x) => [x.wall, x.timeline, x.source, x.mainSource, x.standIn].map((n) => (typeof n === 'number' ? +n.toFixed(3) : n)))));
  console.log(`throttled: ${samples.length} samples, crossings ${JSON.stringify(crossings)}, timeline ${samples[0].timeline.toFixed(3)} → ${samples.at(-1).timeline.toFixed(3)}`);
  // Never backwards. Ahead of the time that passed by at most what a starved
  // machine drops anyway — one reading (cutPlayback.js's lookAhead, ≤0.4s;
  // here the browser reads every 100–200ms) — never the half-second jump back
  // or forth of a hand-back to the wrong frame.
  for (let i = 1; i < samples.length; i++) {
    const step = samples[i].timeline - samples[i - 1].timeline;
    const elapsed = samples[i].wall - samples[i - 1].wall;
    expect(step, `step back at ${samples[i].timeline.toFixed(3)}`).toBeGreaterThan(-0.045);
    expect(step - elapsed, `jump ahead at ${samples[i].timeline.toFixed(3)}`).toBeLessThan(0.3);
  }
  // No cut-away moment shown (3–6 and 6.6–9); played on into the last piece; handed back on the frame the clock shows.
  const cutAway = samples.filter((x) => (x.source > CUT_FROM + 0.045 && x.source < CUT_TO - 0.01) || (x.source > CUT_TO + 0.645 && x.source < 9 - 0.01));
  expect(cutAway, JSON.stringify(cutAway.slice(0, 3))).toHaveLength(0);
  expect(samples.at(-1).source).toBeGreaterThan(9.3);
  expect(samples.at(-1).standIn).toBe(false);
  expect(Math.abs(samples.at(-1).mainSource - samples.at(-1).source)).toBeLessThan(0.05);
});
