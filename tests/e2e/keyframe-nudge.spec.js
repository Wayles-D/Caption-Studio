// MOVE THE KEYFRAME (V2.9.19): with the playhead on a keyframe, two arrows
// beside Keyframe (and Alt + left/right) retime it a frame at a time, the
// playhead going with it — no catching a small diamond. One Undo per press;
// it never jumps onto the next keyframe. The arrows are a touch screen's: on
// a computer with a mouse or trackpad (so a keyboard) Alt + arrows and
// dragging the diamond do it, and the arrows stay hidden.
//
// Hits :5173 explicitly (see shape-layers.spec.js). Requires `npm run dev:all`.
import { test, expect } from '@playwright/test';

const APP_URL = 'http://localhost:5173/?splash=0';
const FRAME = 1 / 30;

const seek = (page, t) => page.evaluate((time) => new Promise((resolve) => {
  const v = document.getElementById('preview-video');
  v.pause();
  const done = () => setTimeout(resolve, 250);
  if (Math.abs(v.currentTime - time) < 1e-9) return done();
  v.addEventListener('seeked', done, { once: true });
  v.currentTime = time;
}), t);

async function openDemo(page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
}

// A touch screen, where the arrows are shown.
test.use({ hasTouch: true });

const shapeKeyTimes = (page) => page.evaluate(() => (window.__appState.shapeLayers[0].keyframes || []).map((k) => k.t).sort((a, b) => a - b));
const now = (page) => page.evaluate(() => document.getElementById('preview-video').currentTime);

test('a shape keyframe: the arrows move it a frame per tap, the playhead with it; one Undo per tap', async ({ page }) => {
  await openDemo(page);
  await seek(page, 1);
  await page.locator('#timeline-add-shape-btn').click();
  await page.locator('#timeline-shape-menu [data-shape-kind="rectangle"]').click();
  await page.waitForFunction(() => (window.__appState.shapeLayers || []).length === 1);
  await seek(page, 2);
  await expect(page.locator('#timeline-keyframe-later')).toBeHidden();
  await page.locator('#timeline-add-keyframe-btn').click();
  await expect(page.locator('#timeline-keyframe-later')).toBeVisible();
  await expect(page.locator('#timeline-keyframe-earlier')).toBeVisible();
  const [before] = await shapeKeyTimes(page);

  for (let i = 0; i < 3; i++) await page.locator('#timeline-keyframe-later').click();
  await page.waitForTimeout(300);
  const [after] = await shapeKeyTimes(page);
  expect(after - before).toBeCloseTo(3 * FRAME, 3);
  // The playhead went along: the arrows are still showing (it is still on the keyframe).
  expect(await now(page)).toBeCloseTo(2 + 3 * FRAME, 2);
  await expect(page.locator('#timeline-keyframe-later')).toBeVisible();

  await page.locator('#timeline-keyframe-earlier').click();
  await page.waitForTimeout(300);
  expect((await shapeKeyTimes(page))[0] - before).toBeCloseTo(2 * FRAME, 3);

  // One Undo per tap.
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);
  expect((await shapeKeyTimes(page))[0] - before).toBeCloseTo(3 * FRAME, 3);

  // Off the keyframe: no arrows.
  await seek(page, 2.6);
  await expect(page.locator('#timeline-keyframe-later')).toBeHidden();
});

test('it stops a frame short of the next keyframe, never jumping onto it', async ({ page }) => {
  await openDemo(page);
  await seek(page, 1);
  await page.locator('#timeline-add-shape-btn').click();
  await page.locator('#timeline-shape-menu [data-shape-kind="rectangle"]').click();
  await page.waitForFunction(() => (window.__appState.shapeLayers || []).length === 1);
  await seek(page, 2);
  await page.locator('#timeline-add-keyframe-btn').click();
  await seek(page, 2 + 3 * FRAME);
  await page.locator('#timeline-add-keyframe-btn').click();
  await seek(page, 2);
  for (let i = 0; i < 5; i++) await page.locator('#timeline-keyframe-later').click();
  await page.waitForTimeout(300);
  const times = await shapeKeyTimes(page);
  expect(times).toHaveLength(2);
  expect(times[1] - times[0]).toBeCloseTo(FRAME, 3);
});

test('a caption keyframe: Alt + right / left move it (on the speech\'s clock)', async ({ page }) => {
  await openDemo(page);
  await page.evaluate(() => {
    const words = ['FIRST', 'CAPTION'].map((w, i) => ({ word: w, start: 1 + i * 0.5, end: 1.45 + i * 0.5, wordIndex: i }));
    const ph = { start: 1, end: 3, words, breakAfterIndices: [] };
    window.__updateState({ words, phrases: [ph], captionTransforms: {} }, { recordHistory: false });
    window.__captionEvents.captureCaptionEventsFromPhrases([ph], { force: true });
  });
  await seek(page, 1.5);
  const frame = await page.locator('#preview-video').boundingBox();
  const box = await page.evaluate(() => window.__debugCaptionBoxRect());
  await page.mouse.click(frame.x + box.centerX, frame.y + box.centerY);
  await page.locator('#timeline-add-keyframe-btn').click();
  await expect(page.locator('#timeline-keyframe-later')).toBeVisible();
  const keyTimes = () => page.evaluate(() => Object.values(window.__appState.captionTransforms).flatMap((e) => (e.keyframes || []).map((k) => k.t)));
  const [before] = await keyTimes();
  await page.keyboard.press('Alt+ArrowRight');
  await page.keyboard.press('Alt+ArrowRight');
  await page.waitForTimeout(300);
  const [after] = await keyTimes();
  expect(after - before).toBeCloseTo(2 * FRAME, 3);
  await page.keyboard.press('Alt+ArrowLeft');
  await page.waitForTimeout(300);
  expect((await keyTimes())[0] - before).toBeCloseTo(FRAME, 3);
});

test('after the Video chip, tapping a shape strip makes Keyframe (and its arrows) act on the shape, not the video', async ({ page }) => {
  await openDemo(page);
  await seek(page, 1);
  await page.locator('#timeline-add-shape-btn').click();
  await page.locator('#timeline-shape-menu [data-shape-kind="rectangle"]').click();
  await page.waitForFunction(() => (window.__appState.shapeLayers || []).length === 1);
  // The video picked as the keyframe target first (as on the phone, earlier in the edit).
  await page.locator('#timeline-video-chip').click();
  await seek(page, 2);
  // Then the shape's strip.
  await page.locator('#timeline-shapes-track .timeline-text-clip').first().click();
  await page.waitForTimeout(300);
  await page.locator('#timeline-add-keyframe-btn').click();
  await page.waitForTimeout(300);
  const state = await page.evaluate(() => ({
    shapeKeys: (window.__appState.shapeLayers[0].keyframes || []).length,
    videoKeys: (window.__appState.videoTransform?.keyframes || []).length
  }));
  expect(state.shapeKeys).toBe(1);
  expect(state.videoKeys).toBe(0);
  await expect(page.locator('#timeline-keyframe-later')).toBeVisible();
  await page.locator('#timeline-keyframe-later').click();
  await page.waitForTimeout(300);
  expect((await shapeKeyTimes(page))).toHaveLength(1);
});

test.describe('on a computer with a mouse or trackpad', () => {
  test.use({ hasTouch: false });
  test('the arrows stay hidden; Alt + right moves the keyframe instead', async ({ page }) => {
    await openDemo(page);
    await seek(page, 1);
    await page.locator('#timeline-add-shape-btn').click();
    await page.locator('#timeline-shape-menu [data-shape-kind="rectangle"]').click();
    await page.waitForFunction(() => (window.__appState.shapeLayers || []).length === 1);
    await seek(page, 2);
    await page.locator('#timeline-add-keyframe-btn').click();
    const [before] = await shapeKeyTimes(page);
    await expect(page.locator('#timeline-keyframe-later')).toBeHidden();
    await expect(page.locator('#timeline-keyframe-earlier')).toBeHidden();
    await page.keyboard.press('Alt+ArrowRight');
    await page.waitForTimeout(300);
    expect((await shapeKeyTimes(page))[0] - before).toBeCloseTo(FRAME, 3);
  });
});
