// ADJUST AND FADES (V2.9.27): the video's and a picture's colour on an
// Adjust card (keyframed like everything else), and a Fades card on every
// object — the video, a picture, a shape, a text, a caption (this one or all).
// The export side is measured on real frames in backend/test_adjust_export.js.
//
// Hits :5173 explicitly (see interlude.spec.js). Requires `npm run dev:all`.
import { test, expect } from '@playwright/test';
import { showTool } from './helpers/dock.js';

const APP_URL = 'http://localhost:5173/?splash=0';

async function setup(page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => document.getElementById('preview-video').pause());
}

async function setRange(page, selector, value) {
  await page.locator(selector).evaluate((el, v) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(el, String(v));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}
const seek = async (page, t) => { await page.evaluate((x) => window.__timelineClock.seekTimeline(x), t); await page.waitForTimeout(250); };

test('the video: Adjust colours it in the preview, keyframed it changes over time, Reset puts it back; its fade in dims its start', async ({ page }) => {
  await setup(page);
  await showTool(page, 'Canvas');
  await expect(page.locator('#video-adjust-basic')).toBeVisible();
  await seek(page, 2);
  await setRange(page, '#video-saturation', -100);
  expect(await page.evaluate(() => window.__appState.videoTransform.saturation)).toBe(-100);
  await expect.poll(() => page.evaluate(() => document.getElementById('preview-video').style.filter)).toContain('bhynd-video-adjust');
  // Keyframed: a new value at another moment is a keyframe there.
  await page.locator('#timeline-video-chip').click();
  await page.locator('#timeline-add-keyframe-btn').click();
  await seek(page, 6);
  await setRange(page, '#video-saturation', 50);
  const keyed = await page.evaluate(() => window.__appState.videoTransform.keyframes.map((k) => k.values.saturation));
  expect(keyed).toEqual([-100, 50]);
  // Reset: as shot, colour keyframes gone, the filter off.
  await page.locator('#video-adjust-reset').click();
  expect(await page.evaluate(() => (window.__appState.videoTransform.keyframes || []).some((k) => k.values.saturation != null))).toBe(false);
  await expect.poll(() => page.evaluate(() => document.getElementById('preview-video').style.filter)).not.toContain('bhynd-video-adjust');
  // A 2 s fade in: half seen at 1 s.
  await setRange(page, '#video-fade-in', 2);
  await seek(page, 1);
  await expect.poll(() => page.evaluate(() => Number(document.getElementById('preview-video').style.opacity))).toBeCloseTo(0.5, 1);
});

test('a shape and a text: their Fades cards fade them; a split keeps the fade in on the left half and the fade out on the right', async ({ page }) => {
  await setup(page);
  const shape = await page.evaluate(() => window.__shapeLayers.addShapeLayer('rectangle', { start: 1 }).id);
  await showTool(page, 'Shape');
  await expect(page.locator('#shape-fades')).toBeVisible();
  await setRange(page, '#shape-fade-in', 1);
  await setRange(page, '#shape-fade-out', 1);
  expect(await page.evaluate((id) => { const s = window.__appState.shapeLayers.find((x) => x.id === id); return [s.fadeIn, s.fadeOut]; }, shape)).toEqual([1, 1]);
  // Split in the middle: left keeps the fade in, right the fade out.
  await seek(page, 2.5);
  await page.keyboard.press('s');
  const halves = await page.evaluate(() => window.__appState.shapeLayers.map((s) => [s.fadeIn ?? 0, s.fadeOut ?? 0]));
  expect(halves).toEqual([[1, 0], [0, 1]]);

  await page.evaluate(() => window.__textElements.addTextElement({ text: 'HELLO', start: 5 }));
  await showTool(page, 'Overlay');
  // Picked from its row in the panel, as a person would.
  await page.getByRole('button', { name: /HELLO/ }).first().click();
  await expect(page.locator('#textel-fades')).toBeVisible();
  await setRange(page, '#textel-fade-in', 0.8);
  expect(await page.evaluate(() => window.__appState.textElements[0].fadeIn)).toBeCloseTo(0.8, 2);
});

test('captions: every caption\'s fade, or one caption\'s own', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => {
    const words = ['ONE', 'TWO'].map((w, i) => ({ word: w, start: 1 + i * 0.6, end: 1.55 + i * 0.6, wordIndex: i }));
    const phrases = [{ start: 1, end: 2.15, words, breakAfterIndices: [] }];
    window.__updateState({ words, phrases, captionTransforms: {} }, { recordHistory: false });
    window.__captionEvents.captureCaptionEventsFromPhrases(phrases, { force: true });
  });
  await showTool(page, 'Position');
  await expect(page.locator('#caption-fades')).toBeVisible();
  await setRange(page, '#caption-fade-in', 0.5);
  expect(await page.evaluate(() => window.__appState.captionFadeIn)).toBeCloseTo(0.5, 2);
});

test('the video\'s colour reaches what the preview paints from it — an object\'s blur, a cut-out subject, a speaker scene', async ({ page }) => {
  await setup(page);
  await page.waitForFunction(() => document.getElementById('preview-video')?.readyState >= 2);
  await page.waitForTimeout(600);
  const result = await page.evaluate(async () => {
    const mod = await import('/src/js/components/videoAdjustDraw.js');
    const video = document.getElementById('preview-video');
    // How colourful the opaque pixels are: mean |R-G| + |G-B|.
    const colourful = (cv) => { const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; let s = 0, n = 0; for (let i = 0; i < d.length; i += 16) { if (d[i + 3] > 200) { s += Math.abs(d[i] - d[i + 1]) + Math.abs(d[i + 1] - d[i + 2]); n++; } } return n ? s / n : -1; };
    const onCanvas = (src) => { const cv = document.createElement('canvas'); cv.width = 160; cv.height = 284; cv.getContext('2d').drawImage(src, 0, 0, 160, 284); return cv; };
    // The blur and the cut-out draw through drawVideoAdjusted; the speaker scene through videoAdjustedCopy.
    const drawn = () => { const cv = document.createElement('canvas'); cv.width = 160; cv.height = 284; mod.drawVideoAdjusted(cv.getContext('2d'), video, [0, 0, 160, 284]); return colourful(cv); };
    drawn();
    const asShot = drawn();
    window.__updateState({ videoTransform: { ...(window.__appState.videoTransform || {}), saturation: -100 } });
    await new Promise((r) => setTimeout(r, 200));
    return { asShot, drawn: drawn(), copy: colourful(onCanvas(mod.videoAdjustedCopy(video))) };
  });
  expect(result.asShot).toBeGreaterThan(50);
  expect(result.drawn).toBeLessThan(3);
  expect(result.copy).toBeLessThan(3);
});
