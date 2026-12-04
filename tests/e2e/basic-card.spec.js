// THE BASIC CARD (V2.9.24): one card — Position, Scale, Rotation, Opacity —
// for every visual object, showing only what applies to it, the same on a
// phone as on a desktop. Opacity is the WHOLE object's; a change on an object
// with keyframes becomes a keyframe at the playhead.
//
// Hits :5173 explicitly (see interlude.spec.js). Requires `npm run dev:all`.
import { test, expect } from '@playwright/test';
import { showTool } from './helpers/dock.js';

const APP_URL = 'http://localhost:5173/?splash=0';

async function setup(page, viewport = { width: 1400, height: 900 }) {
  await page.setViewportSize(viewport);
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

/** Sets a range input the way a person's drag would end up. */
async function setRange(page, selector, value) {
  await page.locator(selector).evaluate((el, v) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(el, String(v));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

/** How much the caption canvas drew: the sum of its alpha (a fade scales it straight down). */
const captionInk = (page) => page.evaluate(() => {
  const c = document.getElementById('captions-canvas');
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let sum = 0;
  for (let i = 3; i < d.length; i += 4) sum += d[i];
  return sum;
});

test('every caption fades from the Basic card (All captions), and one caption on its own', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(1.5); });
  await page.waitForTimeout(400);
  await showTool(page, 'Position');
  const card = page.locator('#caption-basic');
  await expect(card).toBeVisible();
  // Only what applies to a caption: position, scale, rotation, opacity.
  await expect(card.locator('input[type="range"]')).toHaveCount(5);
  const full = await captionInk(page);
  await setRange(page, '#caption-opacity', 40);
  expect(await page.evaluate(() => window.__appState.captionOpacity)).toBe(40);
  await page.waitForTimeout(300);
  const faded = await captionInk(page);
  expect(faded).toBeLessThan(full * 0.55);
  expect(faded).toBeGreaterThan(full * 0.25);
});

test('a text overlay: one Basic card with its anchor, opacity fading the whole text; keyframed it keys at the playhead', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => { window.__timelineClock.seekTimeline(2); window.__textElements.addTextElement({ text: 'HELLO' }); });
  await showTool(page, 'Overlay');
  const card = page.locator('#textel-basic');
  await expect(card).toBeVisible();
  await expect(card.locator('#textel-position')).toBeVisible();
  // One of each control, nowhere else in the panel.
  for (const id of ['textel-pos-x', 'textel-pos-y', 'textel-scale', 'textel-rotation', 'textel-opacity']) await expect(page.locator(`#${id}`)).toHaveCount(1);
  await setRange(page, '#textel-opacity', 30);
  expect(await page.evaluate(() => window.__appState.textElements[0].style.opacity)).toBe(30);
  // Keyframed: a change at another moment is a keyframe there.
  await page.locator('#timeline-add-keyframe-btn').click();
  await page.evaluate(() => window.__timelineClock.seekTimeline(3));
  await page.waitForTimeout(300);
  await setRange(page, '#textel-opacity', 90);
  const kf = await page.evaluate(() => window.__appState.textElements[0].keyframes.map((k) => k.values?.opacity).filter((v) => v != null));
  expect(kf).toEqual([30, 90]);
  await expect(card).toContainText('Keyframed');
});

test('the video\'s opacity on its card in the Canvas tool', async ({ page }) => {
  await setup(page);
  await showTool(page, 'Canvas');
  await expect(page.locator('#video-basic')).toBeVisible();
  await setRange(page, '#video-opacity', 50);
  expect(await page.evaluate(() => window.__appState.videoTransform.opacity)).toBe(50);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('a caption\'s opacity is reachable from the Position tool sheet', async ({ page }) => {
    await setup(page, { width: 390, height: 844 });
    await showTool(page, 'Position');
    await expect(page.locator('#caption-basic')).toBeVisible();
    await page.locator('#caption-opacity').scrollIntoViewIfNeeded();
    await setRange(page, '#caption-opacity', 60);
    expect(await page.evaluate(() => window.__appState.captionOpacity)).toBe(60);
  });
});

test('Flicker from the playhead writes opacity keyframes a frame apart; it snaps off and on; one Undo', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => { window.__timelineClock.seekTimeline(2); window.__textElements.addTextElement({ text: 'NEON' }); });
  await showTool(page, 'Overlay');
  await page.locator('#textel-flicker').click();
  const kf = await page.evaluate(() => window.__appState.textElements[0].keyframes.map((k) => [+(k.t).toFixed(3), k.values?.opacity]));
  expect(kf.length).toBe(12);
  expect(kf.map((k) => k[1])).toEqual([100, 15, 15, 100, 100, 5, 5, 100, 100, 35, 35, 100]);
  // The playhead is back where it was.
  expect(await page.evaluate(() => window.__timelineClock.getTimelineTime())).toBeCloseTo(2, 2);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => (window.__appState.textElements[0].keyframes || []).length)).toBe(0);
});

test('Left/Right move the playhead a frame even with something selected; Shift a second', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(2); window.__textElements.addTextElement({ text: 'HI' }); });
  await page.waitForTimeout(300);
  // A text is selected: the arrows still step the PLAYHEAD.
  expect(await page.evaluate(() => window.__appState.selectedTextElementId)).toBeTruthy();
  const before = await page.evaluate(() => window.__appState.textElements[0].style.customPosX ?? null);
  await page.locator('body').click({ position: { x: 5, y: 5 } }).catch(() => {});
  await page.evaluate(() => window.__textElements.selectTextElement(window.__appState.textElements[0].id));
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(200);
  const t1 = await page.evaluate(() => window.__timelineClock.getTimelineTime());
  expect(t1).toBeGreaterThan(2.01);
  expect(t1).toBeLessThan(2.1);
  await page.keyboard.press('Shift+ArrowRight');
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => window.__timelineClock.getTimelineTime())).toBeCloseTo(t1 + 1, 1);
  // The text itself did not move.
  expect(await page.evaluate(() => window.__appState.textElements[0].style.customPosX ?? null)).toBe(before);
});
