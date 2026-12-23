// EDIT STYLES AND CAMERA MOVES (V2.9.46), in the real editor: one click sets
// captions, camera and cuts; the <video> itself is reframed on a caption with
// a keyword; one Undo puts everything back; the camera has its own controls.
import { test, expect } from '@playwright/test';
import { showTool } from './helpers/dock.js';

async function setup(page) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('http://localhost:5173/?splash=0');
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.readyState >= 2);
  await page.evaluate(async () => {
    document.getElementById('preview-video').muted = true;
    const say = [['this', 1], ['is', 1.3], ['money', 1.6, true], ['now.', 1.9], ['Keep', 5], ['going', 5.3], ['please.', 5.6]];
    const words = say.map(([word, start, isKeyword], wordIndex) => ({ word, start, end: start + 0.25, wordIndex, isKeyword: !!isKeyword }));
    const { groupWordsToPhrases } = await import('/shared/phraseGrouper.js');
    const phrases = groupWordsToPhrases({ words });
    window.__updateState({ words, phrases }, { recordHistory: false });
    window.__captionEvents.captureCaptionEventsFromPhrases(phrases, { force: true });
  });
}
const look = (page) => page.evaluate(() => {
  const s = window.__appState;
  return { style: s.editStyle, template: s.captionTemplate, position: s.position, move: s.cameraMove, strength: s.cameraStrength, cuts: s.cutEffects?.all?.type || null, own: s.cutEffects?.bySegment?.mine?.type || null };
});
/** How far the <video> is scaled on screen at `t`. */
const scaleAt = (page, t) => page.evaluate((time) => new Promise((resolve) => {
  const v = document.getElementById('preview-video');
  v.pause();
  const read = () => requestAnimationFrame(() => requestAnimationFrame(() => resolve(Number(/scale\(([\d.]+)\)/.exec(v.style.transform)?.[1] ?? 1))));
  if (Math.abs(v.currentTime - time) < 1e-9) { read(); return; }
  v.addEventListener('seeked', read, { once: true });
  v.currentTime = time;
}), t);

test('Creator: captions, camera and cuts in one click and one Undo; the camera is changed after', async ({ page }) => {
  test.setTimeout(60000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  // A cut the creator dressed on its own.
  await page.evaluate(() => window.__updateState({ cutEffects: { all: null, bySegment: { mine: { type: 'glitch', duration: 0.3 } } } }, { recordHistory: false }));
  const before = await look(page);
  await showTool(page, 'Templates');
  await expect(page.locator('[data-edit-style]')).toHaveCount(4);
  await expect(page.locator('#camera-moves')).toHaveCount(0);
  expect(await scaleAt(page, 1.7)).toBe(1);

  await page.locator('[data-edit-style="creator"]').click();
  expect(await look(page)).toEqual({ style: 'creator', template: 'editorial', position: 'center', move: 'punch', strength: 'medium', cuts: 'flash', own: 'glitch' });
  await expect(page.locator('[data-edit-style="creator"]')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('[data-template="editorial"]')).toHaveAttribute('aria-checked', 'false');
  expect(await scaleAt(page, 1.7), 'closer on the keyword\'s caption').toBeCloseTo(1.18, 3);
  expect(await scaleAt(page, 5.4), 'no keyword: as framed').toBe(1);
  expect(await page.evaluate(() => window.__appState.videoTransform?.scale ?? 1), 'the video\'s own size is not touched').toBe(1);

  await page.keyboard.press('Control+z');
  await expect.poll(() => look(page)).toEqual(before);
  expect(await scaleAt(page, 1.71)).toBe(1);

  // Its camera, changed after; a plain template then is no longer the style.
  await page.locator('[data-edit-style="cinematic"]').click();
  await page.locator('#camera-moves').getByText('Punch in', { exact: true }).click();
  await page.locator('#camera-moves').getByText('Strong', { exact: true }).click();
  expect(await scaleAt(page, 1.72)).toBeCloseTo(1.28, 3);
  await page.locator('[data-template="stack"]').click();
  expect((await look(page)).style).toBe(null);
  await expect(page.locator('#camera-moves')).toHaveCount(0);

  // The camera on its own, in Motion.
  await showTool(page, 'Motion');
  await page.locator('#camera-moves').getByText('None', { exact: true }).click();
  expect(await scaleAt(page, 1.73)).toBe(1);
  expect(errors).toEqual([]);
});
