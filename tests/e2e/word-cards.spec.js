import { test, expect } from '@playwright/test';

// WORD CARDS (V2.9.48): a caption becomes a full-screen card, from the
// caption's own menu or from a word's panel — just that caption, or every
// caption selected with it (V2.9.74: it used to take the whole sentence). Cut
// or trimmed, every spoken word is shown once: by the card or by the captions
// (shared/cardWords.js). One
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

test('the middle caption of a sentence makes a card of just that caption; one Undo puts it back', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await setup(page);
  const before = await captions(page);
  await fromMenu(page, 1);
  const [card] = await cards(page);
  expect(card.kind).toBe('interlude');
  expect(card.text).toBe('right before it');
  expect(card.start).toBeCloseTo(3.2, 3);
  // Each word keeps the moment it is said.
  expect(card.timing.map((t) => +t.offset.toFixed(2))).toEqual([0, 0.4, 0.8]);
  // The other captions stay captions; the card is on screen.
  expect(await captions(page)).toEqual([before[0], before[2], before[3]]);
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
  await fromMenu(page, 1);
  const [card] = await cards(page);
  expect(card.text).toBe('right before');
  expect(card.start).toBeCloseTo(2.2, 1);
  expect(card.end).toBeCloseTo(2.97, 1);
  // A short card (the next caption follows soon): its way in and out leave the
  // corners for a moment, so look at the middle of the frame, mid-card.
  await page.evaluate((t) => window.__timelineClock.seekTimeline(t), (card.start + card.end) / 2);
  await expect.poll(() => page.evaluate(() => {
    const c = document.getElementById('text-elements-canvas');
    return c.getContext('2d').getImageData(Math.round(c.width / 2), Math.round(c.height * 0.15), 1, 1).data[3];
  })).toBe(255);
});

test('from a word: its panel offers the sentence', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => window.__timelineClock.seekTimeline(3.4));
  await page.waitForFunction(() => window.__debugWordScreenRect?.(4) != null);
  const frame = await page.locator('#preview-video').boundingBox();
  const r = await page.evaluate(() => window.__debugWordScreenRect(4));
  await page.mouse.click(frame.x + r.centerX, frame.y + r.centerY);
  await page.mouse.click(frame.x + r.centerX, frame.y + r.centerY);
  await expect(page.locator('#word-card-make')).toContainText('right before it');
  await expect(page.locator('#word-card-make')).not.toContainText('most people');
  await page.locator('#word-to-card').click();
  await expect.poll(async () => (await cards(page)).length).toBe(1);
  expect((await cards(page))[0].text).toBe('right before it');
});

test('captions selected together make one card of all of them', async ({ page }) => {
  await setup(page);
  const before = await captions(page);
  const capsules = page.locator('#timeline-captions-track .timeline-text-clip.is-transcript');
  await capsules.nth(0).click({ modifiers: ['Shift'] });
  await capsules.nth(1).click({ modifiers: ['Shift'] });
  await fromMenu(page, 1);
  const [card] = await cards(page);
  expect(card.text).toBe('most people quit right before it');
  expect(await captions(page)).toEqual([before[2], before[3]]);
});

const said = (page) => page.evaluate(() => {
  const s = window.__appState;
  const inCards = s.textElements.flatMap((el) => (el.timing || []).map((t) => t.wordIndex));
  const inCaptions = s.captionEvents.flatMap((e) => e.wordIndices);
  return { inCards, inCaptions, all: [...inCards, ...inCaptions].sort((a, b) => a - b) };
});

test('cutting a card in two: the second half starts where it was cut, no word twice', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await setup(page);
  const capsules = page.locator('#timeline-captions-track .timeline-text-clip.is-transcript');
  await capsules.nth(0).click({ modifiers: ['Shift'] });
  await capsules.nth(1).click({ modifiers: ['Shift'] });
  await capsules.nth(2).click({ modifiers: ['Shift'] });
  await fromMenu(page, 0);
  // Cut at "right" (3.2 s), then the second half at "finally" (4.4 s).
  for (const at of [3.15, 4.35]) {
    await page.evaluate((t) => {
      window.__timelineClock.seekTimeline(t);
      window.__textElements.selectTextElement(window.__appState.textElements.at(-1).id);
    }, at);
    await page.locator('#timeline-split-btn').click();
  }
  await expect.poll(async () => (await cards(page)).map((c) => c.text)).toEqual(['most people quit', 'right before it', 'finally starts working.']);
  const { all } = await said(page);
  expect(all).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  expect(errs).toEqual([]);
});

test('trimming a card gives its words back to the captions; lengthening takes them back', async ({ page }) => {
  await setup(page);
  await fromMenu(page, 1); // "right before it", 3.2–4.15
  const id = (await cards(page))[0].id;
  await page.evaluate((i) => window.__textElements.trimTextElement(i, 'end', 3.55), id);
  await expect.poll(async () => (await cards(page))[0].text).toBe('right');
  let words = await said(page);
  expect(words.all).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  expect(words.inCaptions).toEqual(expect.arrayContaining([4, 5]));
  // The captions carry on right where the card stops.
  await expect(page.locator('#timeline-captions-track .timeline-text-clip.is-transcript')).toHaveCount(4);
  await page.evaluate((i) => window.__textElements.trimTextElement(i, 'end', 4.2), id);
  await expect.poll(async () => (await cards(page))[0].text).toBe('right before it');
  words = await said(page);
  expect(words.all).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  // One Undo is one trim.
  await page.getByRole('button', { name: 'Undo (Ctrl+Z)' }).click();
  await expect.poll(async () => (await cards(page))[0].text).toBe('right');
  // Back to caption: only what it holds comes back; nothing doubled.
  await page.locator('#textel-back-to-caption').click();
  await expect.poll(async () => (await cards(page)).length).toBe(0);
  expect((await said(page)).all).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
});

test('dragging a card\'s end edge on the timeline: the captions carry on where it stops', async ({ page }) => {
  await setup(page);
  await fromMenu(page, 1); // "right before it", 3.2–4.4
  const id = (await cards(page))[0].id;
  const clip = page.locator(`[data-clip-id="${id}"]`);
  await clip.scrollIntoViewIfNeeded();
  const box = await clip.boundingBox();
  const handle = await clip.locator('.timeline-text-clip-handle.end').boundingBox();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  // Back to about a third of its length: only "right" is left on the card.
  await page.mouse.move(box.x + box.width * 0.3, handle.y + handle.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await cards(page))[0].text).toBe('right');
  expect((await said(page)).all).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  await expect(page.locator('#timeline-captions-track .timeline-text-clip.is-transcript')).toHaveCount(4);
});

test('Add the caption after / before: the card takes in the caption next to it, one Undo each', async ({ page }) => {
  await setup(page);
  await fromMenu(page, 1); // "right before it"
  const after = page.locator('#textel-add-caption-after');
  await expect(after).toContainText('finally starts working.');
  await after.click();
  await expect.poll(async () => (await cards(page))[0].text).toBe('right before it finally starts working.');
  await page.locator('#textel-add-caption-before').click();
  await expect.poll(async () => (await cards(page))[0].text).toBe('most people quit right before it finally starts working.');
  expect((await said(page)).all).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  // Every word still shows when it is said.
  const card = (await cards(page))[0];
  const origin = Number.isFinite(card.timeOrigin) ? card.timeOrigin : card.start;
  expect(card.timing.map((t) => +(origin + t.offset).toFixed(2))).toEqual([2, 2.4, 2.8, 3.2, 3.6, 4, 4.4, 4.8, 5.2]);
  await page.getByRole('button', { name: 'Undo (Ctrl+Z)' }).click();
  await expect.poll(async () => (await cards(page))[0].text).toBe('right before it finally starts working.');
});

test('moving a card moves its words with it, as moving a caption does', async ({ page }) => {
  await setup(page);
  await fromMenu(page, 1); // "right before it", said at 3.2
  const id = (await cards(page))[0].id;
  await page.evaluate((i) => window.__textElements.moveTextElement(i, 6.2), id);
  const moved = await page.evaluate(() => window.__appState.words.slice(3, 6).map((w) => +w.start.toFixed(2)));
  expect(moved).toEqual([6.2, 6.6, 7]);
  // One Undo puts the card AND its words back (it used to leave the words moved).
  await page.getByRole('button', { name: 'Undo (Ctrl+Z)' }).click();
  await expect.poll(() => page.evaluate(() => window.__appState.words.slice(3, 6).map((w) => +w.start.toFixed(2)))).toEqual([3.2, 3.6, 4]);
  await page.getByRole('button', { name: 'Redo (Ctrl+Y)' }).click();
  await expect.poll(() => page.evaluate(() => window.__appState.words.slice(3, 6).map((w) => +w.start.toFixed(2)))).toEqual([6.2, 6.6, 7]);
  // Trimmed after the move, it keeps the words now said inside it.
  await page.evaluate((i) => window.__textElements.trimTextElement(i, 'end', 6.9), id);
  await expect.poll(async () => (await cards(page))[0].text).toBe('right before');
  expect((await said(page)).all).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
});
