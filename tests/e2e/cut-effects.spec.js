// EFFECTS AT THE VIDEO'S OWN CUTS (Scenes part 2, shared/cutEffects.js):
// chosen from live cards for every cut (Pauses tool) or for one cut (Speed
// tool, a piece selected), drawn over the video under everything else; the
// zoom punch on the video itself.
//
// Hits :5173 explicitly (see interlude.spec.js). Requires `npm run dev:all`.
import { test, expect } from '@playwright/test';
import { showTool } from './helpers/dock.js';

const APP_URL = 'http://localhost:5173/?splash=0';
const CUT_AT = 4;

async function setup(page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  // One cut: source 4–6 s removed, so the join is at 4 s on the timeline.
  await page.evaluate(() => {
    window.__updateState({ videoEdits: { segments: [{ id: 'A', sourceIn: 0, sourceOut: 4 }, { id: 'B', sourceIn: 6, sourceOut: 12 }] } }, { recordHistory: false });
  });
  await expect(page.locator('#timeline-video-pieces .timeline-video-piece')).toHaveCount(2);
}

async function seek(page, t) {
  await page.evaluate((time) => new Promise((resolve) => {
    document.getElementById('preview-video').pause();
    window.__timelineClock.seekTimeline(time);
    const v = document.getElementById('preview-video');
    const done = () => requestAnimationFrame(() => requestAnimationFrame(resolve));
    if (v.seeking) v.addEventListener('seeked', done, { once: true });
    else done();
  }), t);
  await page.waitForTimeout(250);
}

const cutEffects = (page) => page.evaluate(() => window.__appState.cutEffects);

/** The share of near-white pixels on the layer straight over the video. */
const whiteShare = (page) => page.evaluate(() => {
  const c = document.getElementById('images-under-canvas');
  if (!c.classList.contains('active')) return 0;
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 16) if (d[i + 3] > 200 && d[i] > 230 && d[i + 1] > 230 && d[i + 2] > 230) n++;
  return n / (d.length / 16);
});

test('a flash at every cut: picked from live cards in the Pauses tool, white at the cut, gone after; one Undo', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await setup(page);
  await showTool(page, 'Pauses');
  const card = page.locator('#cut-effect-every-card');
  await expect(card).toBeVisible();
  await expect(card).toContainText('1 cut now');
  // Every choice is a card playing it: 6 effects (Subject flash, V2.9.37) and 15 transitions.
  await expect(card.locator('[data-cut-thumb]')).toHaveCount(21);
  await card.locator('[data-cut-effect="every:flash"]').click();
  expect((await cutEffects(page)).all.type).toBe('flash');
  await expect(page.locator('#cut-effect-every-duration')).toBeVisible();

  await seek(page, CUT_AT + 0.02);
  expect(await whiteShare(page)).toBeGreaterThan(0.6);
  await seek(page, CUT_AT + 0.8);
  expect(await whiteShare(page)).toBeLessThan(0.05);
  // Before the cut, untouched.
  await seek(page, CUT_AT - 0.3);
  expect(await whiteShare(page)).toBeLessThan(0.05);

  await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);
  expect(await cutEffects(page)).toBeNull();
  expect(errs).toEqual([]);
});

test('a zoom punch scales the video itself at the cut, then settles back', async ({ page }) => {
  await setup(page);
  await showTool(page, 'Pauses');
  await page.locator('[data-cut-effect="every:zoom-punch"]').click();
  const videoScale = () => page.evaluate(() => {
    const m = new DOMMatrixReadOnly(getComputedStyle(document.getElementById('preview-video')).transform);
    return Math.hypot(m.a, m.b);
  });
  await seek(page, CUT_AT + 0.03);
  expect(await videoScale()).toBeGreaterThan(1.08);
  await seek(page, CUT_AT + 0.9);
  expect(await videoScale()).toBeCloseTo(1, 3);
});

test('one cut of its own from the Speed tool: glitch there, then back to the same as every cut', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => window.__updateState({ selectedVideoSegmentId: 'B' }, { recordHistory: false }));
  await showTool(page, 'Speed');
  const card = page.locator('#cut-effect-this-card');
  await expect(card).toBeVisible();
  await card.locator('[data-cut-effect="this:glitch"]').click();
  expect((await cutEffects(page)).bySegment.B.type).toBe('glitch');
  // The glitch tears the new shot in: something is drawn over the video at the cut.
  await seek(page, CUT_AT + 0.05);
  expect(await page.evaluate(() => document.getElementById('images-under-canvas').classList.contains('active'))).toBe(true);
  await page.locator('#cut-effect-follow-every').click();
  expect(await cutEffects(page)).toBeNull();
  // The first piece has no cut before it: no card for it.
  await page.evaluate(() => window.__updateState({ selectedVideoSegmentId: 'A' }, { recordHistory: false }));
  await expect(page.locator('#cut-effect-this-card')).toHaveCount(0);
});

/** The layer straight over the video at (fx, fy), fractions of its size: its alpha. */
const underAlpha = (page, fx, fy) => page.evaluate(([x, y]) => {
  const c = document.getElementById('images-under-canvas');
  if (!c.classList.contains('active')) return 0;
  return c.getContext('2d').getImageData(Math.floor(c.width * x), Math.floor(c.height * y), 1, 1).data[3];
}, [fx, fy]);

test('a page peel BETWEEN the two shots (V2.9.35): the outgoing shot plays on and peels away over the incoming one; one Undo', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await setup(page);
  await showTool(page, 'Pauses');
  const card = page.locator('#cut-effect-every-card');
  await expect(card.locator('#cut-effect-every-transitions [data-cut-thumb="tr-peel"]')).toBeVisible();
  await card.locator('[data-cut-effect="every:tr-peel"]').click();
  const fx = await cutEffects(page);
  expect(fx.all.type).toBe('tr-peel');
  // A transition starts at its own length (not the effect's 0.3 s), up to 1.5 s.
  expect(fx.all.duration).toBe(0.5);
  await expect(page.locator('#cut-effect-every-duration')).toBeVisible();
  // A full second, set on its Length slider.
  await page.locator('#cut-effect-every-duration').fill('1');
  await expect.poll(async () => (await cutEffects(page)).all.duration).toBe(1);

  // 0.6 s in: the laid part (top-left) is the outgoing shot, drawn over the
  // video; the lifted corner (bottom-right) shows the incoming video itself.
  await seek(page, CUT_AT + 0.6);
  await expect.poll(() => underAlpha(page, 0.03, 0.03)).toBe(255);
  expect(await underAlpha(page, 0.98, 0.98)).toBe(0);
  // It is the outgoing shot playing ON past its cut point (source 4 s + 0.6 s), not a held frame.
  await expect.poll(() => page.evaluate(() => window.__cutOutgoingPlayer?.currentTime ?? -1)).toBeGreaterThan(4.5);
  expect(await page.evaluate(() => window.__cutOutgoingPlayer.currentTime)).toBeLessThan(4.7);
  // Before the cut and after the transition: nothing over the video.
  await seek(page, CUT_AT - 0.3);
  expect(await underAlpha(page, 0.03, 0.03)).toBe(0);
  await seek(page, CUT_AT + 1.2);
  expect(await underAlpha(page, 0.03, 0.03)).toBe(0);

  // Played through: the outgoing player plays during the transition and stops after it.
  await seek(page, CUT_AT - 1);
  await page.evaluate(() => document.getElementById('preview-video').play());
  await expect.poll(() => page.evaluate(() => window.__timelineClock.getTimelineTime()), { timeout: 8000 }).toBeGreaterThan(CUT_AT + 1.6);
  await page.evaluate(() => document.getElementById('preview-video').pause());
  await expect.poll(() => page.evaluate(() => window.__cutOutgoingPlayer.paused)).toBe(true);

  // Undo: the length, then the choice — back to a plain cut.
  for (let i = 0; i < 3 && (await cutEffects(page))?.all?.type === 'tr-peel'; i++) {
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(300);
  }
  expect((await cutEffects(page))?.all?.type ?? 'none').not.toBe('tr-peel');
  expect(errs).toEqual([]);
});
