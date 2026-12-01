// KEYFRAMES ON EVERYTHING (V2.9.15) — the rule, proved per kind of object:
// press ◆ at one moment, change it at a later one, and the moment in between
// is IN BETWEEN — moving, sizing, turning, fading and colours, for the video,
// a picture, a shape, a caption, one word of it, and a text overlay. Every
// change goes through the same writer its panel or its handles use.
import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';
import { layerAtTime } from '../../shared/layerKeyframes.js';
import { resolveVideoTransformAtTime } from '../../shared/videoTransform.js';
import { resolvePhraseParams, resolveWordOverrideAtTime } from '../../shared/captionTransform.js';
import { resolveTextElementParams } from '../../shared/textElement.js';

const APP_URL = 'http://localhost:5173/?splash=0';
const PICTURE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'test-image.png');

async function open(page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.readyState >= 2);
}
const seek = (page, t) => page.evaluate((x) => new Promise((r) => {
  const v = document.getElementById('preview-video');
  v.pause();
  if (Math.abs(v.currentTime - x) < 1e-6) return setTimeout(r, 200);
  v.addEventListener('seeked', () => setTimeout(r, 250), { once: true });
  v.currentTime = x;
}), t);
const diamond = (page) => page.locator('#timeline-add-keyframe-btn').click();
const between = (a, b, v) => v > Math.min(a, b) + 1e-6 && v < Math.max(a, b) - 1e-6;
const hexChannel = (hex, i) => parseInt(String(hex).slice(1 + i * 2, 3 + i * 2), 16);

test('the VIDEO: ◆, then moved and zoomed later — in between, it is in between', async ({ page }) => {
  await open(page);
  await page.locator('#timeline-video-chip').click();
  await seek(page, 1);
  await diamond(page);
  await seek(page, 3);
  await page.evaluate(() => window.__composition.setVideoValues({ positionX: 20, scale: 1.6 }, { recordHistory: true }));
  const vt = await page.evaluate(() => window.__appState.videoTransform);
  const at1 = resolveVideoTransformAtTime(vt, 1); const at2 = resolveVideoTransformAtTime(vt, 2); const at3 = resolveVideoTransformAtTime(vt, 3);
  expect(at3.scale).toBeCloseTo(1.6, 3);
  expect(between(at1.scale, at3.scale, at2.scale)).toBe(true);
  expect(between(at1.offsetXPct, at3.offsetXPct, at2.offsetXPct)).toBe(true);
});

test('a PICTURE and a SHAPE: ◆, then moved, sized, faded and recoloured later — in between, in between', async ({ page }) => {
  await open(page);
  await seek(page, 1);
  const chooser = page.waitForEvent('filechooser');
  await page.locator('#timeline-add-image-btn').click();
  await (await chooser).setFiles(PICTURE);
  await page.waitForFunction(() => (window.__appState.imageLayers || []).length === 1);
  const img = await page.evaluate(() => window.__appState.imageLayers[0].id);
  await page.evaluate((id) => window.__imageLayers.selectImageLayer(id), img);
  await seek(page, 1.2);
  await diamond(page);
  await seek(page, 2.8);
  await page.evaluate((id) => window.__imageLayers.patchImageLayer(id, 'transform', { x: 70, scale: 1.8, opacity: 30 }, { recordHistory: true }), img);
  const layer = await page.evaluate(() => window.__appState.imageLayers[0]);
  const a = layerAtTime(layer, 1.2).transform; const m = layerAtTime(layer, 2).transform; const b = layerAtTime(layer, 2.8).transform;
  for (const f of ['x', 'scale', 'opacity']) expect(between(a[f], b[f], m[f]), `picture ${f}`).toBe(true);

  // A shape's fill colour blends; its opacity fades.
  const shape = await page.evaluate(() => {
    const s = window.__shapeLayers.addShapeLayer('rectangle', { start: 0 });
    window.__shapeLayers.patchShapeLayer(s.id, 'appearance', { fill: { enabled: true, color: '#FF0000' } }, { recordHistory: false });
    window.__shapeLayers.selectShapeLayer(s.id);
    return s.id;
  });
  await seek(page, 0.5);
  await diamond(page);
  await seek(page, 2.5);
  await page.evaluate((id) => {
    const s = window.__shapeLayers.getShapeLayer(id);
    window.__shapeLayers.patchShapeLayer(id, 'appearance', { fill: { ...s.appearance.fill, color: '#0000FF' } }, { recordHistory: true });
    window.__shapeLayers.patchShapeLayer(id, 'transform', { opacity: 20 }, { recordHistory: true });
  }, shape);
  const sl = await page.evaluate((id) => window.__shapeLayers.getShapeLayer(id), shape);
  const fillMid = layerAtTime(sl, 1.5).appearance.fill.color;
  expect(hexChannel(fillMid, 0)).toBeGreaterThan(0);
  expect(hexChannel(fillMid, 2)).toBeGreaterThan(0);
  expect(between(layerAtTime(sl, 0.5).transform.opacity, 20, layerAtTime(sl, 1.5).transform.opacity)).toBe(true);
});

test('a CAPTION: ◆ keeps it where it is; sized, turned and faded later — in between, in between', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const words = [{ word: 'KEEP', start: 0.5, end: 2, wordIndex: 0 }, { word: 'MOVING', start: 2, end: 4, wordIndex: 1 }];
    const phrase = { start: 0.5, end: 4, words, breakAfterIndices: [] };
    window.__updateState({ words, phrases: [phrase], captionTransforms: {} }, { recordHistory: false });
    window.__captionEvents.captureCaptionEventsFromPhrases([phrase], { force: true });
  });
  await seek(page, 1);
  const f = await page.locator('#preview-video').boundingBox();
  const before = await page.evaluate(() => window.__debugCaptionBoxRect());
  await page.mouse.click(f.x + before.centerX, f.y + before.centerY);
  await diamond(page);
  await page.waitForTimeout(300);
  // Still where it was — no jump to the corner.
  const after = await page.evaluate(() => window.__debugCaptionBoxRect());
  expect(Math.abs(after.centerX - before.centerX)).toBeLessThan(2);
  expect(Math.abs(after.centerY - before.centerY)).toBeLessThan(2);

  await seek(page, 3);
  const phrase = await page.evaluate(() => window.__appState.phrases[0]);
  // The caption's own fields through its writer, as the handles and Position tool write them.
  await page.evaluate(async (p) => {
    const key = `event:${p.captionEventId}`;
    const ct = window.__appState.captionTransforms[key];
    const kf = ct.keyframes.concat([{ t: 3, values: { ...ct.keyframes[0].values, scale: 1.6, rotation: 20, opacity: 40 } }]);
    window.__updateState({ captionTransforms: { ...window.__appState.captionTransforms, [key]: { ...ct, keyframes: kf } } }, { recordHistory: true });
  }, phrase);
  const params = await page.evaluate(() => window.__getStyleParams());
  const at = (t) => resolvePhraseParams(params, phrase, t);
  expect(between(at(1).captionScaleMultiplier, at(3).captionScaleMultiplier, at(2).captionScaleMultiplier)).toBe(true);
  expect(between(at(1).rotation ?? 0, at(3).rotation, at(2).rotation)).toBe(true);
  expect(between(at(1).opacity, at(3).opacity, at(2).opacity)).toBe(true);
});

test('one WORD: ◆, then moved and faded later — in between, in between', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const words = [{ word: 'ONE', start: 0.2, end: 4, wordIndex: 0 }, { word: 'TWO', start: 0.4, end: 4, wordIndex: 1 }];
    window.__updateState({ words, phrases: [{ start: 0.2, end: 4, words, breakAfterIndices: [] }], captionTransforms: {} }, { recordHistory: false });
  });
  await seek(page, 1);
  const f = await page.locator('#preview-video').boundingBox();
  const r = await page.evaluate(() => window.__debugWordScreenRect(0));
  await page.mouse.click(f.x + r.centerX, f.y + r.centerY);
  await page.mouse.click(f.x + r.centerX, f.y + r.centerY);
  expect((await page.evaluate(() => window.__debugGroupState())).selectedWordIndex).toBe(0);
  await diamond(page);
  await seek(page, 3);
  // Through the timeline's own value fields (the Advanced lanes), as a person types them.
  await page.getByRole('button', { name: 'Advanced' }).click();
  await page.waitForSelector('.timeline-lane-input[data-property="opacity"]', { state: 'attached' });
  await page.evaluate(() => {
    for (const [prop, v] of [['opacity', '20'], ['positionX', '40']]) {
      const input = document.querySelector(`.timeline-lane-input[data-property="${prop}"]`);
      input.value = v;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
  const params = await page.evaluate(() => window.__getStyleParams());
  const at = (t) => resolveWordOverrideAtTime(params, 0, t);
  expect(between(at(1).opacity, at(3).opacity, at(2).opacity)).toBe(true);
  expect(between(at(1).offsetXPx, at(3).offsetXPx, at(2).offsetXPx)).toBe(true);
});

test('a TEXT overlay: ◆, then a new colour and font later — the colour blends, the font switches', async ({ page }) => {
  await open(page);
  const id = await page.evaluate(() => {
    const el = window.__textElements.addTextElement({ text: 'LOOK', start: 0 });
    window.__textElements.updateTextElement(el.id, { end: 5 }, { recordHistory: false });
    window.__textElements.updateTextElementStyle(el.id, { textColor: '#FF0000' }, { recordHistory: false });
    return el.id;
  });
  await seek(page, 1);
  await diamond(page);
  await seek(page, 3);
  // Through the Text panel's own writer.
  await page.evaluate((i) => window.__textElements.updateTextElementStyle(i, { textColor: '#0000FF', fontFamily: 'Anton' }), id);
  const el = await page.evaluate((i) => window.__textElements.getTextElement(i), id);
  // The resting style is untouched: the change lives in the keyframes.
  expect(el.style.textColor).toBe('#FF0000');
  const params = await page.evaluate(() => window.__getStyleParams());
  const at = (t) => resolveTextElementParams(params, el, t);
  expect(at(1).textColor.toUpperCase()).toBe('#FF0000');
  const mid = at(2).textColor.toUpperCase();
  expect(hexChannel(mid, 0)).toBeGreaterThan(0);
  expect(hexChannel(mid, 2)).toBeGreaterThan(0);
  expect(at(3).textColor.toUpperCase()).toBe('#0000FF');
  expect(at(2.99).fontFamily).not.toBe('Anton');
  expect(at(3).fontFamily).toBe('Anton');
});
