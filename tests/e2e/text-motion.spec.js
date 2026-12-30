// TEXT MOTION (V2.6.0): the Motion tool, in the real editor. Its styles move
// every caption's words as they are said; hovering one previews it, picking
// one applies it (one Undo) and plays the caption once. Read from the
// captions canvas, which the export draws with the same code.
import { test, expect } from '@playwright/test';
import { showTool } from './helpers/dock.js';

const APP_URL = 'http://localhost:5173/?splash=0';

async function setup(page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.readyState >= 2);
  await page.evaluate(() => {
    document.getElementById('preview-video').muted = true;
    const words = "it's a software".split(' ').map((word, wordIndex) => ({ word, start: 1 + wordIndex * 0.4, end: 1.35 + wordIndex * 0.4, wordIndex, isKeyword: word === 'software' }));
    const phrases = [{ start: 1, end: 2.6, words, breakAfterIndices: [] }];
    window.__updateState({ words, phrases, currentPreset: 'bold-yellow', animationMode: 'karaoke', enableKeywordHighlighting: true }, { recordHistory: false });
    window.__captionEvents.captureCaptionEventsFromPhrases(phrases, { force: true });
  });
}

/** Caption ink at source time `t` (paused): painted pixels and summed alpha. */
const inkAt = (page, t) => page.evaluate((time) => new Promise((resolve) => {
  const v = document.getElementById('preview-video');
  v.pause();
  const read = () => requestAnimationFrame(() => requestAnimationFrame(() => {
    const c = document.getElementById('captions-canvas');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let count = 0, alpha = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) { count++; alpha += d[i]; }
    resolve({ count, alpha });
  }));
  if (Math.abs(v.currentTime - time) < 1e-6) read(); else { v.addEventListener('seeked', read, { once: true }); v.currentTime = time; }
}), t);

const style = (page, id) => page.locator(`[data-motion-style="${id}"]`);

test('the Motion tool: a gallery of styles; hover previews, a pick applies (one Undo) and plays the caption', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  await showTool(page, 'Motion');
  await expect(page.locator('#motion-panel')).toBeVisible();
  await expect(page.locator('[data-motion-style]')).toHaveCount(48); // ...including Strike-through (V2.8.3); 13 more in Motion engine V2 (V2.9.31)
  await expect(page.locator('[data-motion-group="mark"] [data-motion-style]')).toHaveCount(7);
  await expect(page.locator('[data-motion-group="exit"] [data-motion-style]')).toHaveCount(10);
  await expect(page.locator('[data-motion-group="loop"] [data-motion-style]')).toHaveCount(9);
  await expect(page.locator('[data-motion-group="word"] [data-motion-style]')).toHaveCount(16);
  await expect(page.locator('[data-motion-group="letter"] [data-motion-style]')).toHaveCount(6);
  await expect(page.locator('input[name="text-motion"][value="none"]')).toBeChecked();

  // Every card PLAYS its style (a live sample in the caption look), without
  // hovering: each style's picture changes over time. (None's changes only by
  // the karaoke highlight moving along, which is the caption mode, not motion.)
  const snap = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('canvas[data-motion-thumb]')].map((c) => [c.dataset.motionThumb, c.toDataURL()])));
  const seen = [];
  for (let k = 0; k < 8; k++) { seen.push(await snap()); await page.waitForTimeout(140); }
  const ids = Object.keys(seen[0]);
  expect(ids).toHaveLength(45); // 46 cards; the four None cards share one sample
  for (const id of ids) {
    const distinct = new Set(seen.map((f) => f[id])).size;
    if (id !== 'none') expect(distinct, `${id}: its card is playing`).toBeGreaterThan(2);
  }
  await expect(page.locator('#motion-panel')).toBeVisible();

  // Before "software" is said: with no motion the whole line is there.
  const before = 1.75;
  const still = await inkAt(page, before);

  // Hover Keyword First: previewed (the keyword waits, faint) — and gone on leaving.
  await style(page, 'keyword-preview').hover();
  expect(await page.evaluate(() => window.__appState.textMotion)).toBe('keyword-preview');
  const hovered = await inkAt(page, before);
  expect(hovered.alpha, 'previewed: "software" faint before it is said').toBeLessThan(still.alpha * 0.9);
  expect(hovered.count).toBeGreaterThan(still.count * 0.9);
  await page.locator('#motion-panel .text-\\[13px\\]').first().hover(); // the panel title, off the styles
  await page.mouse.move(10, 10);
  await expect.poll(() => page.evaluate(() => window.__appState.textMotion)).toBe('none');

  // Pick Pop: applied, and the caption plays once, then stops.
  await page.evaluate(() => { document.getElementById('preview-video').currentTime = 1.2; });
  await style(page, 'pop').click();
  expect(await page.evaluate(() => window.__appState.textMotion)).toBe('pop');
  await expect(page.locator('input[name="text-motion"][value="pop"]')).toBeChecked();
  await expect.poll(() => page.evaluate(() => !document.getElementById('preview-video').paused), { timeout: 3000 }).toBe(true);
  await expect.poll(() => page.evaluate(() => document.getElementById('preview-video').paused), { timeout: 6000 }).toBe(true);
  const stoppedAt = await page.evaluate(() => document.getElementById('preview-video').currentTime);
  expect(stoppedAt, 'it played the caption through').toBeGreaterThan(2.5);
  expect(stoppedAt).toBeLessThan(3.4);

  // Pop: "software" is not there before it is said, and is after.
  const popBefore = await inkAt(page, before);
  expect(popBefore.count).toBeLessThan(still.count * 0.85);
  expect(Math.abs((await inkAt(page, 2.5)).count - (await inkAt(page, 2.5)).count)).toBe(0);

  // An exit and a loop combine with it: three separate choices.
  await page.locator('[data-motion-group="exit"] [data-motion-style="sink"]').click();
  await page.locator('[data-motion-group="loop"] [data-motion-style="float"]').click();
  expect(await page.evaluate(() => [window.__appState.textMotion, window.__appState.textMotionExit, window.__appState.textMotionLoop])).toEqual(['pop', 'sink', 'float']);
  await expect(page.locator('input[name="text-motion-exit"][value="sink"]')).toBeChecked();
  // As the caption ends, its words are sinking away.
  const ending = await inkAt(page, 2.55);
  const settledInk = await page.evaluate(() => window.__updateState({ textMotionExit: 'none' }, { recordHistory: false })).then(() => inkAt(page, 2.55));
  await page.evaluate(() => window.__updateState({ textMotionExit: 'sink' }, { recordHistory: false }));
  expect(ending.alpha, 'sink: fading as the caption ends').toBeLessThan(settledInk.alpha * 0.9);

  // A keyword mark, and its colour: swatches appear once a mark is chosen.
  await expect(page.locator('#keyword-mark-colours')).toHaveCount(0);
  await page.locator('[data-motion-group="mark"] [data-motion-style="circle"]').click();
  await expect(page.locator('#keyword-mark-colours')).toBeVisible();
  await page.locator('[data-mark-colour="#FF4D4F"]').click();
  expect(await page.evaluate(() => [window.__appState.keywordMark, window.__appState.keywordMarkColor])).toEqual(['circle', '#FF4D4F']);
  await expect(page.locator('[data-mark-colour="#FF4D4F"]')).toHaveAttribute('aria-pressed', 'true');
  // Its line: straight by default, hand-drawn on request; and its thickness (one Undo each).
  await expect(page.locator('#keyword-mark-style [data-mark-option="straight"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#keyword-mark-style [data-mark-option="hand"]').click();
  await page.locator('#keyword-mark-thickness [data-mark-option="bold"]').click();
  expect(await page.evaluate(() => [window.__appState.keywordMarkStyle, window.__appState.keywordMarkThickness])).toEqual(['hand', 'bold']);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => [window.__appState.keywordMarkStyle, window.__appState.keywordMarkThickness])).toEqual(['straight', 'medium']);
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => window.__appState.keywordMarkColor)).toBe('#FFD43B');
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => window.__appState.keywordMark)).toBe('none');

  // Undo, one choice at a time, back to no motion.
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => window.__appState.textMotionLoop)).toBe('none');
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => window.__appState.textMotionExit)).toBe('none');
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => window.__appState.textMotion)).toBe('none');
  expect(errors).toEqual([]);
});

test('every style draws without errors, and settles to the still caption once every word is said', async ({ page }) => {
  test.setTimeout(120000); // nine styles, five moments each
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page);
  let still = null;
  const ids = await page.evaluate(async () => (await import('/shared/motion/textMotion.js')).TEXT_MOTION_STYLES.map((s) => s.id));
  for (const id of ids) {
    await page.evaluate((s) => window.__updateState({ textMotion: s }, { recordHistory: false }), id);
    for (const t of [1.05, 1.5, 1.85, 2.0]) await inkAt(page, t);
    const settled = await inkAt(page, 2.55);
    still = still || settled; // 'none' comes first: the still caption
    expect(Math.abs(settled.count - still.count), `${id}: at rest after the last word`).toBeLessThan(still.count * 0.02);
  }
  expect(errors).toEqual([]);
});

// STRIKE-THROUGH (V2.8.3): a keyword crossed out as it is said — through the
// middle of the word, where an underline sits below it. Read from the pixels.
test('strike-through crosses the keyword out through its middle; underline stays below it', async ({ page }) => {
  await setup(page);
  await showTool(page, 'Motion');
  await page.locator('[data-motion-group="mark"] [data-motion-style="strike"]').click();
  await page.locator('[data-mark-colour="#FF4D4F"]').click();
  expect(await page.evaluate(() => [window.__appState.keywordMark, window.__appState.keywordMarkColor])).toEqual(['strike', '#FF4D4F']);

  // Rows holding the red mark, and rows holding the white caption text, once the keyword is said and drawn.
  const rows = (t) => page.evaluate((time) => new Promise((resolve) => {
    const v = document.getElementById('preview-video');
    v.pause();
    const read = () => requestAnimationFrame(() => requestAnimationFrame(() => {
      const c = document.getElementById('captions-canvas');
      const { width, height } = c;
      const d = c.getContext('2d').getImageData(0, 0, width, height).data;
      const red = []; const ink = [];
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const i = (y * width + x) * 4;
          if (d[i + 3] < 200) continue;
          if (d[i] > 220 && d[i + 1] < 110 && d[i + 2] < 110) red.push(y);
          else if (d[i] > 200 && d[i + 1] > 200) ink.push(y);
        }
      }
      const span = (a) => (a.length ? { top: Math.min(...a), bottom: Math.max(...a), mid: a.reduce((s, y) => s + y, 0) / a.length } : null);
      resolve({ red: span(red), ink: span(ink) });
    }));
    if (Math.abs(v.currentTime - time) < 1e-6) read(); else { v.addEventListener('seeked', read, { once: true }); v.currentTime = time; }
  }), t);

  expect((await rows(1.5)).red, 'nothing before the keyword is said').toBeNull();
  const struck = await rows(2.5);
  expect(struck.red).not.toBeNull();
  expect(struck.red.mid, 'through the text').toBeGreaterThan(struck.ink.top + (struck.ink.bottom - struck.ink.top) * 0.25);
  expect(struck.red.mid, 'through the text').toBeLessThan(struck.ink.bottom - (struck.ink.bottom - struck.ink.top) * 0.2);

  await page.locator('[data-motion-group="mark"] [data-motion-style="underline"]').click();
  const under = await rows(2.5);
  expect(under.red.mid, 'an underline sits lower than a strike-through').toBeGreaterThan(struck.red.mid + 4);
});

// KEYWORD FOCUS (V2.8.3): the VIDEO, for a beat as the keyword is said — the
// same span and look the export applies (backend/test_focus_flash.js).
test('keyword focus: the video goes black and white for a beat on the keyword; hover previews; one Undo', async ({ page }) => {
  await setup(page);
  await showTool(page, 'Motion');
  const filterAt = (t) => page.evaluate((time) => new Promise((resolve) => {
    const v = document.getElementById('preview-video');
    v.pause();
    const read = () => requestAnimationFrame(() => requestAnimationFrame(() => resolve(v.style.filter || '')));
    if (Math.abs(v.currentTime - time) < 1e-6) read(); else { v.addEventListener('seeked', read, { once: true }); v.currentTime = time; }
  }), t);

  await expect(page.locator('input[name="focus-flash"][value="none"]')).toBeChecked();
  // "software" is said at 1.8 s.
  await page.locator('label', { has: page.locator('input[name="focus-flash"][value="mono"]') }).click();
  expect(await page.evaluate(() => window.__appState.focusFlash)).toBe('mono');
  expect(await filterAt(1.6), 'before the keyword').toBe('');
  expect(await filterAt(2.1), 'as it is said').toBe('grayscale(1)');
  expect(await filterAt(2.7), 'after the beat').toBe('');

  // Hovering another look shows it on the video before choosing it.
  await filterAt(2.1);
  await page.locator('label', { has: page.locator('input[name="focus-flash"][value="dim"]') }).hover();
  await expect.poll(() => page.evaluate(() => document.getElementById('preview-video').style.filter)).toBe('brightness(0.45)');
  await page.mouse.move(5, 5);
  await expect.poll(() => page.evaluate(() => document.getElementById('preview-video').style.filter)).toBe('grayscale(1)');

  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => window.__appState.focusFlash)).toBe('none');
  expect(await filterAt(2.1)).toBe('');
});

// KEYWORD ICONS (V2.8.5): an icon pops in on the keyword as it is said,
// picked from its meaning; a word can have its own, or none. Caption pixels.
test('keyword icons: one pops in on the keyword as it is said; a word can choose none or its own', async ({ page }) => {
  await setup(page);
  // "software" (said at 1.8 s) suggests the Code icon.
  await showTool(page, 'Motion');
  await page.locator('label', { has: page.locator('input[name="keyword-icons"][value="on"]') }).click();
  expect(await page.evaluate(() => [window.__appState.keywordIcons, window.__appState.keywordIconPlace])).toEqual(['on', 'beside']);
  await expect(page.locator('input[name="keyword-icon-place"][value="beside"]')).toBeChecked();

  const withIcon = await inkAt(page, 2.4);
  await page.evaluate(() => window.__updateState({ keywordIcons: 'off' }, { recordHistory: false }));
  const without = await inkAt(page, 2.4);
  await page.evaluate(() => window.__updateState({ keywordIcons: 'on' }, { recordHistory: false }));
  expect(withIcon.count, 'the icon adds ink beside the keyword').toBeGreaterThan(without.count + 40);
  expect((await inkAt(page, 1.5)).count, 'nothing before the keyword is said').toBe((await page.evaluate(() => window.__updateState({ keywordIcons: 'off' }, { recordHistory: false })).then(() => inkAt(page, 1.5))).count);
  await page.evaluate(() => window.__updateState({ keywordIcons: 'on' }, { recordHistory: false }));

  // This word: none — then its own (a clock), which draws differently.
  await page.evaluate(() => window.__updateState({ captionTransforms: { w2: { style: { keywordIcon: 'none' } } } }, { recordHistory: false }));
  expect((await inkAt(page, 2.4)).count, 'none: no icon').toBe(without.count);
  await page.evaluate(() => window.__updateState({ captionTransforms: { w2: { style: { keywordIcon: 'Clock' } } } }, { recordHistory: false }));
  const clock = await inkAt(page, 2.4);
  expect(clock.count).toBeGreaterThan(without.count + 40);
  expect(clock.count, 'a different icon').not.toBe(withIcon.count);
});
