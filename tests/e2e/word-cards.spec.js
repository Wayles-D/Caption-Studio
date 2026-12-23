import { test, expect } from '@playwright/test';

// WORD CARDS (V2.9.48): the sentence a caption belongs to becomes one
// full-screen card, from the caption's own menu or from a word's panel. One
// Undo puts the captions back; a look changes the whole card; on a cut video
// it sits where the words are said NOW.
//
// Hits :5173 explicitly (see interlude.spec.js). Requires `npm run dev:all`.
const APP_URL = 'http://localhost:5173/?splash=0';

// Three captions, one sentence; then another sentence.
const TEXT = 'most people quit right before it finally starts working. so keep going'.split(' ');

async function setup(page, edits = null) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(([list, cut]) => {
    const words = list.map((w, i) => ({ word: w, start: 2 + i * 0.4, end: 2 + i * 0.4 + 0.35, wordIndex: i, isKeyword: w === 'quit' || w === 'working.' }));
    const phrases = [[0, 3], [3, 6], [6, 9], [9, 12]].map(([a, b]) => ({ start: words[a].start, end: words[b - 1].end, words: words.slice(a, b), breakAfterIndices: [] }));
    window.__updateState({ words, phrases, captionEvents: [], animationMode: 'karaoke', ...(cut ? { videoEdits: cut } : {}) }, { recordHistory: false });
    window.__captionEvents.captureCaptionEventsFromPhrases(phrases, { force: true });
  }, [TEXT, edits]);
  await expect(page.locator('#timeline-captions-track .timeline-text-clip.is-transcript')).toHaveCount(4);
}
const captions = (page) => page.evaluate(() => window.__appState.captionEvents.map((e) => e.wordIndices));
const cards = (page) => page.evaluate(() => window.__appState.textElements);
const corner = (page) => page.evaluate(() => Array.from(document.getElementById('text-elements-canvas').getContext('2d').getImageData(3, 3, 1, 1).data));

async function fromMenu(page, index) {
  const capsule = page.locator('#timeline-captions-track .timeline-text-clip.is-transcript').nth(index);
  await capsule.scrollIntoViewIfNeeded();
  await capsule.hover();
  await capsule.locator('.timeline-caption-convert').click();
  await page.locator('#timeline-convert-menu [data-convert-to="card"]').click();
  await expect.poll(async () => (await cards(page)).length).toBe(1);
}

test('the middle caption of a sentence makes a card of the whole sentence; one Undo puts it back', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await setup(page);
  const before = await captions(page);
  await fromMenu(page, 1);
  const [card] = await cards(page);
  expect(card.kind).toBe('interlude');
  expect(card.text).toBe('most people quit right before it finally starts working.');
  expect(card.start).toBeCloseTo(2, 3);
  expect(card.end).toBeCloseTo(5.55, 2);
  // Each word keeps the moment it is said.
  expect(card.timing.map((t) => +t.offset.toFixed(2))).toEqual([0, 0.4, 0.8, 1.2, 1.6, 2, 2.4, 2.8, 3.2]);
  // The next sentence stays a caption; the card is on screen.
  expect(await captions(page)).toEqual([before[3]]);
  await expect.poll(() => corner(page)).toEqual([255, 255, 255, 255]);

  await page.getByRole('button', { name: 'Undo (Ctrl+Z)' }).click();
  await expect.poll(() => captions(page)).toEqual(before);
  expect(await cards(page)).toEqual([]);
  expect(errs).toEqual([]);
});

test('a look dresses the whole card in one step, and the next card wears it too', async ({ page }) => {
  await setup(page);
  await fromMenu(page, 0);
  await expect(page.locator('[data-card-look="clean"]')).toHaveAttribute('aria-pressed', 'true');
  for (const [look, colour] of [['night', [0, 0, 0, 255]], ['loud', [255, 212, 0, 255]], ['editorial', [244, 239, 230, 255]]]) {
    await page.locator(`[data-card-look="${look}"]`).click();
    await expect(page.locator(`[data-card-look="${look}"]`)).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => corner(page), look).toEqual(colour);
  }
  // One Undo is one look back.
  await page.getByRole('button', { name: 'Undo (Ctrl+Z)' }).click();
  await expect(page.locator('[data-card-look="loud"]')).toHaveAttribute('aria-pressed', 'true');
  // Back to caption: every caption it was made of.
  await page.locator('#textel-back-to-caption').click();
  await expect.poll(async () => (await captions(page)).length).toBe(4);
  await fromMenu(page, 3);
  const [card] = await cards(page);
  expect(card.text).toBe('so keep going');
  expect(card.style.fontFamily).toBe('PP Editorial New');
});

test('on a cut video the card is where the words play now, without the ones cut away', async ({ page }) => {
  // The first second is gone, and so is "it finally" (4.0–4.8).
  await setup(page, { segments: [{ id: 'A', sourceIn: 1, sourceOut: 3.98 }, { id: 'B', sourceIn: 4.78, sourceOut: 12 }] });
  await fromMenu(page, 0);
  const [card] = await cards(page);
  expect(card.text).toBe('most people quit right before starts working.');
  expect(card.start).toBeCloseTo(1, 1);
  expect(card.end).toBeCloseTo(5.55 - 1.8, 1);
  await expect.poll(() => corner(page)).toEqual([255, 255, 255, 255]);
});

test('from a word: its panel offers the sentence', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => window.__timelineClock.seekTimeline(3.4));
  await page.waitForFunction(() => window.__debugWordScreenRect?.(4) != null);
  const frame = await page.locator('#preview-video').boundingBox();
  const r = await page.evaluate(() => window.__debugWordScreenRect(4));
  await page.mouse.click(frame.x + r.centerX, frame.y + r.centerY);
  await page.mouse.click(frame.x + r.centerX, frame.y + r.centerY);
  await expect(page.locator('#word-card-make')).toContainText('most people quit right before it finally starts working.');
  await page.locator('#word-to-card').click();
  await expect.poll(async () => (await cards(page)).length).toBe(1);
});
