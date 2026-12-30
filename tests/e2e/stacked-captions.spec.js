// STACKED WORDS (V2.9.132), in the real editor: one tap on the template turns
// the transcript into tight piles of words that arrive as they are said, the
// ones that matter huge in two colours. They stay ordinary captions: one can
// have a layout of its own, the second colour can go, one Undo takes it all back.
import { test, expect } from '@playwright/test';
import { showTool } from './helpers/dock.js';

const state = (page, ...keys) => page.evaluate((k) => k.map((key) => window.__appState[key]), keys);
/** How tall the caption's ink is with the video at `t`. */
const height = (page, t) => page.evaluate((time) => new Promise((resolve) => {
  const v = document.getElementById('preview-video');
  v.pause();
  const read = () => requestAnimationFrame(() => requestAnimationFrame(() => {
    const c = document.getElementById('captions-canvas');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let top = Infinity; let bottom = -1;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 40) { const y = Math.floor(i / 4 / c.width); top = Math.min(top, y); bottom = Math.max(bottom, y); }
    resolve(bottom < 0 ? 0 : (bottom - top) / c.height);
  }));
  if (Math.abs(v.currentTime - time) < 1e-6) read(); else { v.addEventListener('seeked', () => setTimeout(read, 250), { once: true }); v.currentTime = time; }
}), t);

test('one tap from the transcript to stacked words, then changed like any caption', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('http://localhost:5173/?splash=0');
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.readyState >= 2);
  await page.evaluate(() => {
    const words = 'I am constantly aware of my habits'.split(' ').map((word, wordIndex) => ({ word, start: 1 + wordIndex * 0.3, end: wordIndex === 6 ? 4.5 : 1.25 + wordIndex * 0.3, wordIndex, isKeyword: ['aware', 'habits'].includes(word) }));
    const phrases = [{ start: 1, end: 4.5, words, breakAfterIndices: [] }];
    window.__updateState({ words, phrases, captionEvents: [] }, { recordHistory: false });
    window.__captionEvents.captureCaptionEventsFromPhrases(phrases, { force: true });
  });
  const before = await state(page, 'captionLayout', 'keywordColor2', 'textMotion');
  await showTool(page, 'Templates');
  await page.locator('[data-template="stacked"]').click();
  expect(await state(page, 'captionLayout', 'keywordColor2', 'textMotion', 'textMotionExit', 'animationMode')).toEqual(['stacked', '#A8FFE9', 'shoot', 'blink-out', 'typewriter']);
  // It builds: a word at first, the whole pile once all of it is said.
  const [one, all] = [await height(page, 1.28), await height(page, 3.9)];
  expect(one).toBeGreaterThan(0);
  expect(all, `${one} → ${all}`).toBeGreaterThan(one * 3);

  await showTool(page, 'Position');
  await expect(page.locator('#stack-align')).toBeVisible();
  await page.locator('label', { has: page.locator('input[name="stack-align"][value="left"]') }).click();
  expect(await state(page, 'stackAlign')).toEqual(['left']);

  // One caption's own layout, and back to the others'.
  const id = await page.evaluate(() => window.__appState.captionEvents[0].id);
  const frame = await page.locator('#preview-video').boundingBox();
  const box = await page.evaluate(() => window.__debugCaptionBoxRect());
  await page.mouse.click(frame.x + box.centerX, frame.y + box.centerY);
  await page.locator('#caption-own-captionlayout-flow').click();
  const own = () => page.evaluate((c) => window.__appState.captionTransforms[`event:${c}`]?.captionLayout, id);
  expect(await own()).toBe('flow');
  expect(await state(page, 'captionLayout')).toEqual(['stacked']);
  expect(await height(page, 3.9)).toBeLessThan(all * 0.6);
  await page.locator('#caption-own-layout-clear').click();
  expect(await own()).toBeUndefined();

  // One colour instead of two.
  await showTool(page, 'Keywords');
  await page.locator('label:has(#toggle-keyword-gradient)').click();
  expect(await state(page, 'keywordColor2')).toEqual([null]);

  await page.evaluate(() => document.activeElement?.blur());
  for (let i = 0; i < 5; i++) await page.keyboard.press('Control+z');
  expect(await state(page, 'captionLayout', 'keywordColor2', 'textMotion')).toEqual(before);
  expect(errors).toEqual([]);
});
