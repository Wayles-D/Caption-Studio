import { test, expect } from '@playwright/test';

// TYPEWRITER (build-up captions): each word appears when it is said and stays
// until the caption ends; the sentence's layout is fixed from the start, so
// nothing moves as words arrive. For every look — the keyword-driven ones
// (Poppins + Editorial, WAYLES) used to ignore it and show the whole line.
// Read from the captions canvas, which the export draws with the same code.
import { showTool } from './helpers/dock.js';

const APP_URL = 'http://localhost:5173/?splash=0';
const WORDS = "it's a software I created".split(' ');
const START = 1;
const STEP = 0.5;
// Moments: inside each word in turn, then after the last word (caption still up).
const MOMENTS = [...WORDS.map((_, i) => START + i * STEP + 0.1), START + WORDS.length * STEP + 0.2];

async function setup(page, look) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(({ list, look, START, STEP }) => {
    const words = list.map((w, i) => ({ word: w, start: START + i * STEP, end: START + i * STEP + 0.4, wordIndex: i, isKeyword: w === 'software' }));
    const end = START + list.length * STEP + 0.6;
    window.__updateState({
      words, phrases: [{ start: START, end, words, breakAfterIndices: [] }], captionEvents: [],
      currentPreset: look, enableKeywordHighlighting: true, animationMode: 'typewriter'
    }, { recordHistory: false });
  }, { list: WORDS, look, START, STEP });
  await expect(page.locator('#timeline-captions-track .timeline-text-clip.is-transcript')).toHaveCount(1);
}

/** Paints at `t`, then: how many caption pixels, and the leftmost painted column. */
const at = (page, t) => page.evaluate((time) => new Promise((resolve) => {
  const v = document.getElementById('preview-video');
  v.pause();
  v.addEventListener('seeked', () => requestAnimationFrame(() => requestAnimationFrame(() => {
    let count = 0, minX = Infinity;
    // The captions canvas and any blend layer canvases (V2.9.20).
    for (const c of [document.getElementById('captions-canvas'), ...document.querySelectorAll('.captions-blend-layer')]) {
      if (!c?.width) continue;
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      for (let i = 3; i < d.length; i += 4) {
        if (d[i] > 40) { count++; minX = Math.min(minX, ((i - 3) / 4) % c.width); }
      }
    }
    resolve({ count, minX });
  })), { once: true });
  v.currentTime = time;
}), t);

test('choosing Build up in the Animate tool regroups the captions into whole sentences that build up; one Undo; back to Karaoke restores short captions', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  // A real opening, as the server groups it (3-word captions), at speaking pace.
  const said = "It's a software I created for myself. Recently or previously, when I create my videos,";
  await page.evaluate(async (text) => {
    let t = 0.5;
    const words = text.split(' ').map((word, wordIndex) => { const w = { word, start: +t.toFixed(2), end: +(t + 0.22).toFixed(2), wordIndex }; t += 0.27; return w; });
    const { groupWordsToPhrases } = await import('/shared/phraseGrouper.js');
    const phrases = groupWordsToPhrases({ words });
    window.__updateState({ words, phrases, currentPreset: 'poppins-editorial', animationMode: 'karaoke' }, { recordHistory: false });
    window.__captionEvents.captureCaptionEventsFromPhrases(phrases, { force: true });
  }, said);
  const captions = () => page.evaluate(() => window.__appState.phrases.map((p) => p.words.map((w) => w.word).join(' ')));
  const short = await captions();
  console.log('short:', JSON.stringify(short));
  expect(short.every((c) => c.split(' ').length <= 3)).toBe(true);

  await showTool(page, 'Animate');
  const buildUp = page.locator('label', { has: page.locator('input[name="anim-mode"][value="typewriter"]') });
  await expect(buildUp).toHaveText('Build up');
  await buildUp.click();
  const long = await captions();
  console.log('build up:', JSON.stringify(long));
  expect(await page.evaluate(() => window.__appState.animationMode)).toBe('typewriter');
  expect(long).toEqual(["It's a software I created for myself.", 'Recently or previously,', 'when I create my videos,']);
  expect(await page.evaluate(() => window.__appState.captionEvents.length)).toBe(3);
  // Two lines at most (the default), split evenly.
  const lineCount = () => page.evaluate(() => window.__appState.phrases.map((p) => (p.breakAfterIndices || []).length + 1));
  expect(Math.max(...await lineCount())).toBeLessThanOrEqual(2);
  expect(await page.evaluate(() => window.__appState.phrases[0].breakAfterIndices)).toEqual([3]); // "It's a software I / created for myself."

  // Lines: 1 — shorter captions, one line each; 3 — longer ones. One Undo each.
  await expect(page.locator('#build-up-lines')).toBeVisible();
  await page.locator('label', { has: page.locator('input[name="build-up-lines"][value="1"]') }).click();
  const one = await captions();
  console.log('1 line:', JSON.stringify(one));
  expect(Math.max(...await lineCount())).toBe(1);
  expect(one.length).toBeGreaterThan(long.length);
  expect(Math.max(...one.map((c) => c.length))).toBeLessThanOrEqual(24);
  await page.keyboard.press('Control+z');
  await expect.poll(captions).toEqual(long);
  expect(await page.evaluate(() => window.__appState.buildUpLines)).toBe(2);

  // The first sentence builds up across its ~2s, word by word, and holds.
  const first = await page.evaluate(() => window.__appState.phrases[0].words.map((w) => w.start));
  const seen = [];
  for (const t of [...first.map((s) => s + 0.05), first.at(-1) + 0.2]) seen.push((await at(page, t)).count);
  console.log('build up ink:', JSON.stringify(seen));
  for (let i = 1; i < first.length; i++) expect(seen[i]).toBeGreaterThan(seen[i - 1]);

  // One Undo: short captions and the previous mode, together.
  await page.keyboard.press('Control+z');
  await expect.poll(captions).toEqual(short);
  expect(await page.evaluate(() => window.__appState.animationMode)).toBe('karaoke');
  await page.keyboard.press('Control+y');
  await expect.poll(captions).toEqual(long);

  // Leaving Build up brings the short captions back; the Lines choice hides.
  await page.locator('label', { has: page.locator('input[name="anim-mode"][value="karaoke"]') }).click();
  await expect.poll(captions).toEqual(short);
  await expect(page.locator('#build-up-lines')).toHaveCount(0);
  expect(errors).toEqual([]);
});

for (const look of ['poppins-editorial', 'bold-yellow']) {
  test(`typewriter on ${look}: words appear as they are said, stay, and never move`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await setup(page, look);
    const seen = [];
    for (const t of MOMENTS) seen.push(await at(page, t));
    console.log(look, JSON.stringify(seen));
    // Each new word adds ink; none is taken away (the last moment is after
    // every word: all of them still showing).
    for (let i = 1; i < WORDS.length; i++) expect(seen[i].count, `word ${i} "${WORDS[i]}" appears`).toBeGreaterThan(seen[i - 1].count * 1.02);
    expect(seen.at(-1).count, 'after the last word, the whole caption stays').toBeGreaterThanOrEqual(seen.at(-2).count * 0.98);
    // The first word is where it will be in the finished line from the start.
    // (A few px while it is the word being said: its highlight style. A
    // re-centred line would move by half the unsaid words' width — ~40px here.)
    seen.forEach((s, i) => expect(Math.abs(s.minX - seen.at(-1).minX), `moment ${i}: the line did not re-centre`).toBeLessThanOrEqual(i === 0 ? 6 : 1));

    // Karaoke (unchanged): the whole line from the first word.
    await page.evaluate(() => window.__updateState({ animationMode: 'karaoke' }, { recordHistory: false }));
    const first = await at(page, MOMENTS[0]);
    expect(first.count, 'karaoke shows the whole line at once').toBeGreaterThan(seen[0].count * 2);
    expect(errors).toEqual([]);
  });
}

test('Position → Alignment: left, right and justify move the lines within the caption, in the preview', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  // A long first line over a short second one, so alignment shows.
  await page.evaluate(() => {
    const words = 'creating videos takes ages every day'.split(' ').map((word, wordIndex) => ({ word, start: 1 + wordIndex * 0.2, end: 1.15 + wordIndex * 0.2, wordIndex }));
    window.__updateState({ words, phrases: [{ start: 1, end: 3, words, breakAfterIndices: [3] }], captionEvents: [], currentPreset: 'bold-yellow', animationMode: 'karaoke' }, { recordHistory: false });
  });
  await showTool(page, 'Position');
  /** The leftmost and rightmost ink of the caption's LAST (short) line. */
  const lastLine = () => page.evaluate(() => new Promise((resolve) => {
    const v = document.getElementById('preview-video');
    v.pause();
    const read = () => requestAnimationFrame(() => requestAnimationFrame(() => {
      const c = document.getElementById('captions-canvas');
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      const rows = [];
      for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3] > 40) { rows.push(y); break; }
      const bottom = Math.max(...rows);
      let minX = Infinity, maxX = -1, firstMin = Infinity, firstMax = -1;
      const top = Math.min(...rows);
      for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
        if (d[(y * c.width + x) * 4 + 3] <= 40) continue;
        if (y > bottom - (bottom - top) * 0.35) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); }
        if (y < top + (bottom - top) * 0.35) { firstMin = Math.min(firstMin, x); firstMax = Math.max(firstMax, x); }
      }
      resolve({ minX, maxX, firstMin, firstMax });
    }));
    if (Math.abs(v.currentTime - 2.8) < 1e-6) read(); else { v.addEventListener('seeked', read, { once: true }); v.currentTime = 2.8; }
  }));
  const pick = async (value) => {
    await page.locator('label', { has: page.locator(`input[name="caption-align"][value="${value}"]`) }).click();
    expect(await page.evaluate(() => window.__appState.textAlign)).toBe(value);
    return lastLine();
  };
  const center = await pick('center');
  const left = await pick('left');
  const right = await pick('right');
  const justify = await pick('justify');
  console.log(JSON.stringify({ center, left, right, justify }));
  expect(Math.abs(left.minX - left.firstMin), 'left: the short line starts where the long one does').toBeLessThanOrEqual(3);
  expect(Math.abs(right.maxX - right.firstMax), 'right: it ends where the long one does').toBeLessThanOrEqual(3);
  expect(center.minX).toBeGreaterThan(left.minX + 5);
  expect(center.maxX).toBeLessThan(right.maxX - 5);
  // Justify: the first line keeps its width; the last sits on the left.
  expect(Math.abs(justify.minX - left.minX)).toBeLessThanOrEqual(3);
  // The caption block itself stays where it was placed.
  expect(Math.abs((left.firstMin + left.firstMax) - (right.firstMin + right.firstMax))).toBeLessThanOrEqual(4);
  // Undo puts the previous alignment back.
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => window.__appState.textAlign)).toBe('right');
  expect(errors).toEqual([]);
});
