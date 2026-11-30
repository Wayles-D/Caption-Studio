// STACKING ONE CAPTION ON ANOTHER (V2.9.2) — "let's start working together",
// with "working" broken out and dragged on the timeline onto "together" (the
// user's own case, from Ins-27). Captions are drawn one at a time, so the one
// underneath used to vanish; dropped over another caption, the dragged one
// becomes free text instead — shown WITH the caption under it, placed just
// above it, held until it ends — and one Undo puts it back.
import { test, expect } from '@playwright/test';

const APP_URL = 'http://localhost:5173/?splash=0';

async function setup(page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.videoWidth > 0);
  await page.evaluate(() => {
    const list = ['LETS', 'START', 'WORKING', 'TOGETHER'];
    const words = list.map((w, i) => ({ word: w, start: 1 + i * 0.6, end: 1 + i * 0.6 + 0.55, wordIndex: i }));
    const phrases = [{ start: 1, end: 3.35, words: words.slice(0, 3), breakAfterIndices: [] }, { start: 2.8, end: 3.35, words: [words[3]], breakAfterIndices: [] }];
    window.__updateState({ words, phrases: [{ start: 1, end: words.at(-1).end, words, breakAfterIndices: [] }], captionTransforms: {} }, { recordHistory: false });
    window.__captionEvents.captureCaptionEventsFromPhrases([{ start: 1, end: words.at(-1).end, words, breakAfterIndices: [] }], { force: true });
    window.__captionEvents.splitCaptionEventAt(window.__appState.captionEvents[0].id, 2); // "LETS START WORKING" | "TOGETHER"
    window.__captionEvents.breakWordOutOfCaption(2); // "LETS START" | "WORKING" | "TOGETHER"
  });
  for (let i = 0; i < 4; i++) await page.locator('#timeline-zoom-in').click();
  await page.evaluate(() => new Promise((r) => { const v = document.getElementById('preview-video'); v.addEventListener('seeked', () => setTimeout(r, 300), { once: true }); v.currentTime = 2.2; }));
  await page.waitForTimeout(300);
}

const clipBox = (page, wordIndex) => page.evaluate((wi) => {
  const ev = window.__appState.captionEvents.find((e) => e.wordIndices.includes(wi));
  const r = document.querySelector(`.timeline-text-clip.is-transcript[data-clip-id="${ev.id}"]`).getBoundingClientRect();
  return { id: ev.id, x: r.x, y: r.y, width: r.width, height: r.height, start: ev.start, end: ev.end };
}, wordIndex);

test('a caption dragged onto another becomes free text above it, held until it ends; one Undo', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await setup(page);
  const working = await clipBox(page, 2);
  const together = await clipBox(page, 3);
  // Grab "working" in its middle and drop its start onto "together"'s.
  const grabX = working.x + working.width / 2;
  await page.mouse.move(grabX, working.y + working.height / 2);
  await page.mouse.down();
  await page.mouse.move(grabX + (together.x - working.x), working.y + working.height / 2, { steps: 8 });
  await page.mouse.up();

  await expect.poll(() => page.evaluate(() => window.__appState.textElements.length)).toBe(1);
  const freed = await page.evaluate(() => window.__appState.textElements[0]);
  expect(freed.text.trim()).toBe('WORKING');
  expect(freed.start).toBeCloseTo(together.start, 1);
  expect(freed.end).toBeCloseTo(together.end, 1);
  expect(await page.evaluate(() => window.__appState.captionEvents.some((e) => e.wordIndices.includes(2)))).toBe(false);
  const under = await page.evaluate(() => window.__appState.captionEvents.find((e) => e.wordIndices.includes(3)));
  expect(under.start).toBeCloseTo(together.start, 2);
  // Above the captions (the default caption sits low in the frame).
  expect(freed.style.customPosY).toBeLessThan(90);
  await expect(page.locator('#toast, [role="status"]').filter({ hasText: 'is now free text' }).first()).toBeVisible();

  // Both on screen at once.
  await page.evaluate((t) => new Promise((r) => { const v = document.getElementById('preview-video'); v.addEventListener('seeked', () => setTimeout(r, 300), { once: true }); v.currentTime = t; }), together.start + 0.2);
  expect(await page.evaluate(() => (window.__debugTextElementRects?.() || []).length)).toBe(1);

  // One Undo: "working" is a caption again, where it was.
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => window.__appState.textElements.length)).toBe(0);
  const back = await page.evaluate(() => window.__appState.captionEvents.find((e) => e.wordIndices.includes(2)));
  expect(back.start).toBeCloseTo(working.start, 2);
  expect(errs).toEqual([]);
});

test('a caption moved to empty time stays a caption', async ({ page }) => {
  await setup(page);
  // "TOGETHER" moved later, into empty time: nothing under it.
  const together = await clipBox(page, 3);
  const grabX = together.x + together.width / 2;
  await page.mouse.move(grabX, together.y + together.height / 2);
  await page.mouse.down();
  await page.mouse.move(grabX + 60, together.y + together.height / 2, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.__appState.textElements.length)).toBe(0);
  expect((await clipBox(page, 3)).start).toBeGreaterThan(together.start + 0.05);
});
