import { test, expect } from '@playwright/test';
import { resolveCaptionTransformsAtTime } from '../../shared/captionTransform.js';
import { showTool } from './helpers/dock.js';

// KEYFRAMES ON EVERYTHING A WORD LOOKS LIKE (V2.9.15) — the user's "matter":
// key the word (or its caption) once, then at later moments change its font
// and colour, as often as wanted before it leaves the screen. Each change is
// a keyframe at the playhead: a font switches there, a colour blends between
// two colours. No separate "Change font here" control any more.
//
// Hits :5173 for the same reason per-word-style.spec.js does: caption fonts
// come from the backend, whose CORS allowlist covers that port only. Requires
// `npm run dev:all`.
const APP_URL = 'http://localhost:5173/?splash=0';

async function pickOption(page, selector, value) {
  await page.locator(selector).click();
  await page.locator(`[data-hover-option="${value}"]`).click();
}

async function setupTwoWordCaption(page) {
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.evaluate(() => new Promise((resolve) => {
    const v = document.getElementById('preview-video');
    if (v.duration && !Number.isNaN(v.duration) && v.duration > 0) return resolve(v.duration);
    v.addEventListener('loadedmetadata', () => resolve(v.duration), { once: true });
  }));
  await page.evaluate(() => {
    const words = [
      { word: 'MATTER', start: 0, end: 3, wordIndex: 0 },
      { word: 'TWO', start: 3, end: 4, wordIndex: 1 },
    ];
    window.__updateState({ words, phrases: [{ start: 0, end: 4, words, breakAfterIndices: [] }] }, { recordHistory: false });
  });
  await page.evaluate(() => { document.getElementById('preview-video').currentTime = 0; });
  await page.waitForFunction(() => window.__debugCaptionBoxRect?.() != null);
}

async function seekTo(page, t) {
  await page.evaluate((time) => {
    const v = document.getElementById('preview-video');
    v.pause();
    v.currentTime = time;
  }, t);
  await page.waitForTimeout(350);
}

/** Click the caption, then its first word; its Word panel is open. */
async function selectWordZero(page) {
  const frameBox = await page.locator('#preview-video').boundingBox();
  const rect = await page.evaluate(() => window.__debugWordScreenRect(0));
  const pt = { x: frameBox.x + rect.centerX, y: frameBox.y + rect.centerY };
  await page.mouse.click(pt.x, pt.y);
  await page.mouse.click(pt.x, pt.y);
  expect((await page.evaluate(() => window.__debugGroupState())).selectedWordIndex).toBe(0);
  await showTool(page, 'Word');
  await page.waitForTimeout(300);
}

const keyframeBtn = (page) => page.locator('#timeline-add-keyframe-btn');
const track = (page, property) => page.evaluate((p) =>
  (window.__appState.captionTransforms?.w0?.keyframes || []).map((k) => [k.t, k.values[p]]).filter((e) => e[1] != null), property);
const lookAt = async (page, t) => {
  const transforms = await page.evaluate(() => window.__appState.captionTransforms);
  return resolveCaptionTransformsAtTime({ captionTransforms: transforms }, t).captionTransforms.w0?.style || {};
};

test('◆ on the word, then at later moments a new font and new colours: each lands where it was made', async ({ page }) => {
  await setupTwoWordCaption(page);
  await selectWordZero(page);
  // The stopwatch: ◆ at 0.5 s.
  await seekTo(page, 0.5);
  await keyframeBtn(page).click();
  await expect.poll(async () => (await page.evaluate(() => window.__appState.captionTransforms?.w0?.keyframes?.length || 0))).toBe(1);

  // At 1.5 s a new font — no other button needed.
  await seekTo(page, 1.5);
  await pickOption(page, '#word-font-select', 'Anton');
  await expect.poll(() => track(page, 'fontFamily')).toEqual([[0, 'inherit'], [1.5, 'Anton']]);
  expect((await lookAt(page, 1.49)).fontFamily).toBeUndefined();
  expect((await lookAt(page, 1.5)).fontFamily).toBe('Anton');

  // At 2.0 s red, at 2.6 s blue: the colour blends between them.
  const setColour = (c) => page.evaluate(async (colour) => {
    const m = await import('/src/js/components/canvasTransform.js');
    m.applyWordStyleFields(0, { color: colour });
  }, c);
  await seekTo(page, 2.0);
  await setColour('#FF0000');
  await seekTo(page, 2.6);
  await setColour('#0000FF');
  await expect.poll(() => track(page, 'color')).toEqual([[0, 'inherit'], [2, '#FF0000'], [2.6, '#0000FF']]);
  expect((await lookAt(page, 1.9)).color).toBeUndefined();
  expect((await lookAt(page, 2.0)).color?.toUpperCase()).toBe('#FF0000');
  const mid = (await lookAt(page, 2.3)).color?.toUpperCase();
  expect(mid).not.toBe('#FF0000');
  expect(mid).not.toBe('#0000FF');
  expect((await lookAt(page, 2.9)).color?.toUpperCase()).toBe('#0000FF');
  // The font still switches where it did.
  expect((await lookAt(page, 2.9)).fontFamily).toBe('Anton');

  // The panel shows what is drawn AT the playhead.
  await expect(page.locator('#word-font-select')).toContainText('Anton');
});

test('keying the CAPTION is enough: a word of it restyled later is keyed there too', async ({ page }) => {
  await setupTwoWordCaption(page);
  // The whole caption selected, ◆ at 0.5 s.
  const frameBox = await page.locator('#preview-video').boundingBox();
  const rect = await page.evaluate(() => window.__debugWordScreenRect(0));
  await page.mouse.click(frameBox.x + rect.centerX, frameBox.y + rect.centerY);
  await seekTo(page, 0.5);
  await keyframeBtn(page).click();
  // Now the word, at 1.8 s, in Anton.
  await page.mouse.click(frameBox.x + rect.centerX, frameBox.y + rect.centerY);
  await showTool(page, 'Word');
  await seekTo(page, 1.8);
  await pickOption(page, '#word-font-select', 'Anton');
  await expect.poll(() => track(page, 'fontFamily')).toEqual([[0, 'inherit'], [1.8, 'Anton']]);
  // No "Change font here" row any more.
  await expect(page.locator('#word-fontFamily-kf')).toHaveCount(0);
});

test('a word that is not animated is restyled for its whole time, as before', async ({ page }) => {
  await setupTwoWordCaption(page);
  await selectWordZero(page);
  await seekTo(page, 1.5);
  await pickOption(page, '#word-font-select', 'Anton');
  await expect.poll(() => page.evaluate(() => window.__appState.captionTransforms?.w0?.style?.fontFamily)).toBe('Anton');
  expect(await track(page, 'fontFamily')).toEqual([]);
});

// Pixels, against GROUND TRUTH: the keyed word must paint exactly what a
// statically styled word paints — a silently missing font face fails here.
test('the keyframed word paints exactly what a statically styled word paints', async ({ page }) => {
  await setupTwoWordCaption(page);
  await selectWordZero(page);
  const ink = () => page.evaluate(() => {
    const c = document.getElementById('captions-canvas');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 40) n++;
    return n;
  });

  await seekTo(page, 0.5);
  await keyframeBtn(page).click();
  await seekTo(page, 1.5);
  await pickOption(page, '#word-font-select', 'Anton');
  await page.waitForFunction(() => document.fonts.check('40px Anton'));
  await page.waitForTimeout(900);
  await seekTo(page, 2.2);
  const keyframed = await ink();

  await page.evaluate(() => window.__updateState({ captionTransforms: {} }, { recordHistory: false }));
  await page.waitForTimeout(600);
  await seekTo(page, 2.2);
  const inherited = await ink();

  await page.evaluate(() => window.__updateState(
    { captionTransforms: { w0: { style: { fontFamily: 'Anton' } } } }, { recordHistory: false }));
  await page.waitForFunction(() => document.fonts.check('40px Anton'));
  await page.waitForTimeout(900);
  await seekTo(page, 2.2);
  const staticAnton = await ink();

  expect(inherited).toBeGreaterThan(50);
  expect(Math.abs(staticAnton - inherited)).toBeGreaterThan(5);
  expect(keyframed).toBe(staticAnton);
});

