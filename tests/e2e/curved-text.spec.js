// CURVED TEXT (V2.9.19, shared/textCurve.js): captions (all, or one) and texts
// on an arc, a circle or a wave, moving along it if chosen — from the Curve
// card's live cards; one Undo; the selection follows the curve.
//
// Hits :5173 explicitly (caption fonts come from the backend, whose CORS
// allows that port). Requires `npm run dev:all`.
import { test, expect } from '@playwright/test';
import { showTool, openTool } from './helpers/dock.js';

const APP_URL = 'http://localhost:5173/?splash=0';

async function setup(page) {
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => {
    const words = 'TEXT THAT FOLLOWS A CURVE SECOND ONE'.split(' ').map((w, i) => ({ word: w, start: i * 0.4, end: i * 0.4 + 0.38, wordIndex: i }));
    const a = { start: 0, end: 1.98, words: words.slice(0, 5), breakAfterIndices: [] };
    const b = { start: 2, end: 2.8, words: words.slice(5), breakAfterIndices: [] };
    window.__updateState({ words, phrases: [a, b], captionTransforms: {}, textCurve: null, textCurveAmount: null }, { recordHistory: false });
    window.__captionEvents.captureCaptionEventsFromPhrases([a, b], { force: true });
  });
  await seek(page, 1.9);
  await page.waitForFunction(() => window.__debugCaptionBoxRect?.() != null);
}

const seek = (page, t) => page.evaluate((x) => new Promise((r) => {
  const v = document.getElementById('preview-video');
  v.pause();
  v.addEventListener('seeked', () => setTimeout(r, 300), { once: true });
  v.currentTime = x;
}), t);

/** Height of the inked area on a canvas, and a hash of it (to compare frames). */
const ink = (page, id = 'captions-canvas') => page.evaluate((cid) => {
  const c = document.getElementById(cid);
  const { width, height } = c;
  const d = c.getContext('2d').getImageData(0, 0, width, height).data;
  let top = -1, bottom = -1, hash = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const a = d[(y * width + x) * 4 + 3];
      if (a > 60) { if (top < 0) top = y; bottom = y; hash = (hash * 31 + x * 7 + y) % 1000000007; }
    }
  }
  return { height: bottom - top, hash };
}, id);

async function setSlider(page, id, value) {
  await page.locator(`#${id}`).evaluate((el, v) => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(el, String(v));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
  await page.waitForTimeout(350);
}

test('every caption on an arc from the Position tool: curved on the video, the box follows, Bend goes up or down, one Undo', async ({ page }) => {
  await setup(page);
  await showTool(page, 'Position');
  const flat = await ink(page);
  const flatBox = await page.evaluate(() => window.__debugCaptionBoxRect());
  // The cards play: a live sample on each curve.
  await expect(page.locator('#caption-curve-shape-arc canvas[data-motion-thumb="arc"]')).toBeVisible();

  await page.locator('#caption-curve-shape-arc').click();
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => ({ shape: window.__appState.textCurve?.shape, amount: window.__appState.textCurveAmount }))).toEqual({ shape: 'arc', amount: 50 });
  const arched = await ink(page);
  expect(arched.height).toBeGreaterThan(flat.height * 1.5);
  // The selection box grew with it.
  expect((await page.evaluate(() => window.__debugCaptionBoxRect())).height).toBeGreaterThan(flatBox.height * 1.5);

  await setSlider(page, 'caption-curve-bend', -80);
  expect(await page.evaluate(() => window.__appState.textCurveAmount)).toBe(-80);
  expect((await ink(page)).hash).not.toBe(arched.hash);

  await page.keyboard.press('Control+z');
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => window.__appState.textCurveAmount)).toBe(50);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => window.__appState.textCurve?.shape ?? 'none')).toBe('none');
  expect((await ink(page)).height).toBeLessThan(flat.height * 1.2);
});

test('one caption on a circle: the other stays straight', async ({ page }) => {
  await setup(page);
  const flat = await ink(page);
  const frame = await page.locator('#preview-video').boundingBox();
  const box = await page.evaluate(() => window.__debugCaptionBoxRect());
  await page.mouse.click(frame.x + box.centerX, frame.y + box.centerY);
  await showTool(page, 'Position');
  await expect(page.locator('#caption-curve-scope [data-caption-scope="this"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#caption-curve-shape-circle').click();
  await page.waitForTimeout(400);
  const own = await page.evaluate(() => Object.values(window.__appState.captionTransforms).filter((e) => e.textCurve?.shape === 'circle').length);
  expect(own).toBe(1);
  expect(await page.evaluate(() => window.__appState.textCurve)).toBeNull();
  expect((await ink(page)).height).toBeGreaterThan(flat.height * 2);
  await seek(page, 2.6);
  expect((await ink(page)).height).toBeLessThan(flat.height * 1.2);
});

test('Flow along moves the text along its curve as the caption plays; a still curve does not move', async ({ page }) => {
  await setup(page);
  await showTool(page, 'Position');
  await page.locator('#caption-curve-shape-circle').click();
  await seek(page, 1.2);
  const stillA = await ink(page);
  await seek(page, 1.6);
  const stillB = await ink(page);
  await seek(page, 1.9);
  await page.locator('#caption-curve-motion-flow').click();
  expect(await page.evaluate(() => window.__appState.textCurve.motion)).toBe('flow');
  await seek(page, 1.2);
  const flowA = await ink(page);
  await seek(page, 1.6);
  const flowB = await ink(page);
  expect(flowB.hash).not.toBe(flowA.hash);
  // Without a motion, only the karaoke highlight differs between the two — the curve's shape is the same height.
  expect(Math.abs(stillA.height - stillB.height)).toBeLessThan(3);
});

test('a text on a wave from the Text & Cinematic panel; its curve keyframes', async ({ page }) => {
  await setup(page);
  await page.locator('#timeline-add-text-btn').click();
  await page.evaluate(() => {
    const el = window.__appState.textElements[0];
    window.__textElements.updateTextElement(el.id, { text: 'WAVY WORDS HERE' });
  });
  if (!(await page.locator('#textel-curve-card').count())) await openTool(page, 'Overlay');
  await page.locator('#textel-curve-card').scrollIntoViewIfNeeded();
  const flat = await ink(page, 'text-elements-canvas');
  await page.locator('#textel-curve-shape-wave').click();
  await page.waitForTimeout(400);
  const style = await page.evaluate(() => window.__appState.textElements[0].style);
  expect(style.textCurve.shape).toBe('wave');
  expect(style.textCurveAmount).toBe(40);
  expect((await ink(page, 'text-elements-canvas')).hash).not.toBe(flat.hash);
  // The captions did not take the text's curve.
  expect(await page.evaluate(() => window.__appState.textCurve)).toBeNull();

  // Keyframed: ◆ holds the curve, and a change elsewhere becomes a second keyframe.
  await page.locator('#timeline-add-keyframe-btn').click();
  await page.waitForTimeout(300);
  const kf = await page.evaluate(() => window.__appState.textElements[0].keyframes || []);
  expect(kf.some((k) => 'curve' in (k.values || {}))).toBe(true);
});

test('Keyframe on a curved caption holds its curve (it does not go flat)', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => window.__updateState({ textCurve: { shape: 'arc' }, textCurveAmount: 60 }, { recordHistory: false }));
  await page.waitForTimeout(400);
  const arched = await ink(page);
  const frame = await page.locator('#preview-video').boundingBox();
  const box = await page.evaluate(() => window.__debugCaptionBoxRect());
  await page.mouse.click(frame.x + box.centerX, frame.y + box.centerY);
  await page.locator('#timeline-add-keyframe-btn').click();
  await page.waitForTimeout(400);
  const keyed = await page.evaluate(() => Object.values(window.__appState.captionTransforms).flatMap((e) => (e.keyframes || []).map((k) => k.values.curve)).filter((v) => v != null));
  expect(keyed).toEqual([60]);
  expect(Math.abs((await ink(page)).height - arched.height)).toBeLessThan(4);
});
