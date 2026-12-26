// EDITING ON A PHONE (V2.8.8), with real touch input (Chrome's touch events):
//  - the page never scrolls: a finger on the timeline moves the timeline,
//    never the whole editor;
//  - a swipe across a clip scrolls, it does not move or select the clip;
//  - a LONG PRESS picks a clip up, and it then follows the finger exactly;
//    a tap selects it;
//  - a caption selected on the video has its options in a sheet opened from
//    "Options" — not floating over the video.
import { test, expect } from '@playwright/test';

const APP_URL = 'http://localhost:5173/?splash=0';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

async function setup(page) {
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.videoWidth > 0);
  await page.evaluate(() => {
    const words = ['ONE', 'TWO', 'THREE', 'FOUR'].map((w, i) => ({ word: w, start: 1 + i * 0.6, end: 1 + i * 0.6 + 0.55, wordIndex: i }));
    const phrases = [{ start: 1, end: words.at(-1).end, words, breakAfterIndices: [] }];
    window.__updateState({ words, phrases, captionTransforms: {} }, { recordHistory: false });
    window.__captionEvents.captureCaptionEventsFromPhrases(phrases, { force: true });
  });
  await page.waitForTimeout(400);
}

/** Real touches, through Chrome itself. */
async function finger(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  return {
    async swipe(x, y, dx, dy, steps = 8) {
      await send('touchStart', x, y);
      for (let i = 1; i <= steps; i++) { await send('touchMove', x + (dx * i) / steps, y + (dy * i) / steps); await page.waitForTimeout(16); }
      await send('touchEnd');
    },
    async holdAndDrag(x, y, dx, steps = 12) {
      await send('touchStart', x, y);
      await page.waitForTimeout(500);
      const lifted = await page.evaluate(() => document.querySelectorAll('.is-lifted').length);
      for (let i = 1; i <= steps; i++) { await send('touchMove', x + (dx * i) / steps, y); await page.waitForTimeout(16); }
      await send('touchEnd');
      return lifted;
    }
  };
}

const captionClip = (page) => page.evaluate(() => {
  const ev = window.__appState.captionEvents[0];
  const r = document.querySelector(`.timeline-text-clip.is-transcript[data-clip-id="${ev.id}"]`).getBoundingClientRect();
  return { start: ev.start, x: r.x, cx: r.x + r.width / 2, cy: r.y + r.height / 2, selected: window.__appState.selectedCaptionEventId === ev.id };
});
const pageScroll = (page) => page.evaluate(() => [window.scrollY, document.scrollingElement.scrollTop, document.documentElement.getBoundingClientRect().top]);

test('a swipe scrolls and the page stays put; a long press picks a clip up and it follows the finger; a tap selects', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await setup(page);
  const touch = await finger(page);
  const before = await captionClip(page);

  // Swipes across the clip, sideways and up: nothing moves, nothing is selected, the page never scrolls.
  await touch.swipe(before.cx, before.cy, 60, 0);
  await touch.swipe(before.cx, before.cy, 0, -200);
  await page.waitForTimeout(250);
  const swiped = await captionClip(page);
  expect(swiped.start).toBe(before.start);
  expect(swiped.selected).toBe(false);
  expect(await pageScroll(page)).toEqual([0, 0, 0]);

  // Hold, then drag 60px right: the clip lifts and lands 60px to the right — with the finger, never against it.
  const lifted = await touch.holdAndDrag(swiped.cx, swiped.cy, 60);
  await page.waitForTimeout(250);
  const dragged = await captionClip(page);
  expect(lifted).toBe(1);
  expect(dragged.start).toBeGreaterThan(before.start);
  expect(Math.abs(dragged.x - swiped.x - 60)).toBeLessThan(3);
  expect(dragged.selected).toBe(true);
  await expect(page.locator('.is-lifted')).toHaveCount(0);
  expect(await pageScroll(page)).toEqual([0, 0, 0]);

  // One Undo puts it back.
  await page.locator('#timeline-undo-btn').tap();
  await expect.poll(async () => (await captionClip(page)).start).toBe(before.start);

  // A tap selects (and the Delete button is ready for it).
  await page.locator('body').tap({ position: { x: 5, y: 70 } }).catch(() => {});
  const c = await captionClip(page);
  await page.touchscreen.tap(c.cx, c.cy);
  await expect.poll(async () => (await captionClip(page)).selected).toBe(true);
  await expect(page.locator('#timeline-delete-btn')).toBeEnabled();
  expect(errs).toEqual([]);
});

test('a caption tapped on the video: its options open in a sheet from "Options", never floating over the video', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => new Promise((r) => { const v = document.getElementById('preview-video'); v.addEventListener('seeked', () => setTimeout(r, 300), { once: true }); v.currentTime = 1.5; }));
  await page.waitForFunction(() => window.__debugCaptionBoxRect?.() != null);
  const frame = await page.locator('#state-video').boundingBox();
  const box = await page.evaluate(() => window.__debugCaptionBoxRect());
  await page.touchscreen.tap(frame.x + box.centerX, frame.y + box.centerY);

  // The options are not on the video…
  const toolbar = page.locator('#caption-transform-toolbar');
  await expect(page.locator('#mobile-selection-options-btn')).toBeVisible();
  expect(await toolbar.evaluate((el) => !!el.closest('#mobile-selection-options'))).toBe(true);
  await expect(page.locator('#mobile-selection-options')).toBeHidden();

  // …they open in the sheet, headed, and close again.
  await page.locator('#mobile-selection-options-btn').tap();
  await expect(page.locator('#mobile-selection-options')).toBeVisible();
  await expect(page.locator('#caption-transform-move-label')).toHaveText('Moving and resizing applies to');
  await expect(page.locator('#btn-transform-scope-all')).toBeVisible();
  await page.locator('#btn-transform-scope-all').tap();
  await expect(page.locator('#btn-transform-scope-all')).toHaveClass(/active/);
  await page.getByRole('button', { name: 'Close options' }).tap();
  await expect(page.locator('#mobile-selection-options')).toBeHidden();
  await expect(page.locator('#mobile-selection-options-btn')).toBeVisible();
});

test('on a phone the Export button is the download arrow alone', async ({ page }) => {
  await setup(page);
  const exportBtn = page.locator('#btn-toolbar-export');
  await expect(exportBtn).toBeVisible();
  await expect(exportBtn).toHaveAccessibleName('Export video');
  await expect(exportBtn.getByText('Export', { exact: true })).toBeHidden();
});

test('on a phone the lane names fold to icons by default; the corner button opens them, remembered', async ({ page }) => {
  await setup(page);
  const gutter = () => page.evaluate(() => getComputedStyle(document.getElementById('timeline-scroll')).getPropertyValue('--tl-gutter').trim());
  const toggle = page.locator('#timeline-labels-toggle');
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-label', 'Show lane names');
  expect(await gutter()).toBe('68px');
  await toggle.tap();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  expect(await gutter()).toBe('100px');
  await page.reload();
  await expect(page.locator('#timeline-labels-toggle')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#projects-home, #preview-video').first().waitFor();
  if (await page.locator('#projects-home').isVisible()) await page.getByText('Try Demo Video').click();
  await page.locator('#timeline-labels-toggle').tap();
  expect(await gutter()).toBe('68px');
});

// V2.9.76: on a phone the playhead stays in the MIDDLE and the timeline
// slides under it (timeline-touch-swipe.spec.js): a swipe anywhere — the
// ruler or a lane — scrubs the video, and a tap brings that moment to the
// middle. (V2.9.75 and before: the ruler scrubbed and only the lower lanes
// scrolled.) The page itself never scrolls or bounces.
test('a finger on the ruler or a lane: a swipe scrubs under the fixed playhead, a tap brings that moment to the middle; no bounce', async ({ page }) => {
  await setup(page);
  // Zoomed in, so the timeline is wider than the screen and can scroll.
  for (let i = 0; i < 3; i++) await page.locator('#timeline-zoom-in').tap();
  const touch = await finger(page);
  const now = () => page.evaluate(() => document.getElementById('preview-video').currentTime);
  const scrollX = () => page.evaluate(() => document.getElementById('timeline-scroll').scrollLeft);
  const playheadX = () => page.evaluate(() => document.getElementById('timeline-playhead').getBoundingClientRect().left);
  expect(await page.evaluate(() => getComputedStyle(document.getElementById('timeline-scroll')).overscrollBehaviorX)).toBe('none');
  const middle = await playheadX();

  // A swipe along the ruler: the timeline slides, the video follows, the playhead stays put.
  const ruler = await page.locator('#timeline-ruler').boundingBox();
  const t0 = await now();
  const s0 = await scrollX();
  await touch.swipe(300, ruler.y + ruler.height / 2, -150, 0);
  await page.waitForTimeout(600);
  expect(await scrollX()).toBeGreaterThan(s0 + 50);
  expect(await now()).toBeGreaterThan(t0 + 0.2);
  expect(Math.abs((await playheadX()) - middle)).toBeLessThan(3);

  // The same on a lane.
  const t1 = await now();
  const lane = await page.locator('#timeline-text-track').boundingBox();
  await touch.swipe(300, lane.y + lane.height / 2, -150, 0);
  await page.waitForTimeout(600);
  expect(await now()).toBeGreaterThan(t1 + 0.2);
  expect(Math.abs((await playheadX()) - middle)).toBeLessThan(3);

  // A tap to the left of the playhead goes back to that moment, brought to the middle.
  const t2 = await now();
  await page.touchscreen.tap(middle - 60, lane.y + lane.height / 2);
  await page.waitForTimeout(400);
  expect(await now()).toBeLessThan(t2 - 0.1);
  expect(Math.abs((await playheadX()) - middle)).toBeLessThan(3);
  expect(await pageScroll(page)).toEqual([0, 0, 0]);
});
