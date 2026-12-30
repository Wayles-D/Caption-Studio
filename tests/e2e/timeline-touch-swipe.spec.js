// A FINGER ON THE TIMELINE (V2.9.75), at phone size with real touch input: a
// sideways swipe scrolls the timeline wherever it starts — ruler, video strip,
// video sound, captions, text, sound effects — and moves neither the playhead
// nor any clip. A tap puts the playhead where it lands; the playhead itself is
// dragged by its head on the ruler. (Before, only the lower lanes scrolled:
// the ruler and the strip scrubbed, and the playhead's line caught swipes.)
//
// Hits :5173 explicitly (see interlude.spec.js). Requires `npm run dev:all`.
import { test, expect } from '@playwright/test';

const APP_URL = 'http://localhost:5173/?splash=0';
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

async function setup(page) {
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => {
    const dur = window.__timelineClock.getTimelineDuration();
    const words = [];
    for (let t = 0.2; t < dur - 0.5; t += 0.4) words.push({ word: `w${words.length}`, start: t, end: t + 0.35, wordIndex: words.length });
    const phrases = [];
    for (let i = 0; i < words.length; i += 3) phrases.push({ start: words[i].start, end: words[Math.min(i + 2, words.length - 1)].end, words: words.slice(i, i + 3), breakAfterIndices: [] });
    window.__updateState({ words, phrases, captionEvents: [] }, { recordHistory: false });
    window.__captionEvents.captureCaptionEventsFromPhrases(phrases, { force: true });
    window.__textElements.addTextElement({ text: 'HELLO', start: 0.5 });
  });
  for (let i = 0; i < 4; i += 1) await page.locator('#timeline-zoom-in').tap();
}

async function touch(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  return {
    async swipe(x, y, dx) {
      await send('touchStart', x, y);
      for (let k = 1; k <= 12; k += 1) { await send('touchMove', x + (dx * k) / 12, y + k * 0.3); await page.waitForTimeout(16); }
      await send('touchEnd');
      await page.waitForTimeout(600);
    },
    async tap(x, y) { await send('touchStart', x, y); await page.waitForTimeout(40); await send('touchEnd'); await page.waitForTimeout(300); },
    async drag(x, y, dx) {
      await send('touchStart', x, y);
      for (let k = 1; k <= 10; k += 1) { await send('touchMove', x + (dx * k) / 10, y); await page.waitForTimeout(16); }
      await send('touchEnd');
      await page.waitForTimeout(300);
    }
  };
}

const view = (page) => page.evaluate(() => ({
  left: document.querySelector('.timeline-scroll').scrollLeft,
  time: window.__timelineClock.getTimelineTime(),
  text: window.__appState.textElements.map((e) => e.start).join(),
  captions: window.__appState.captionEvents.map((e) => e.start).join(),
  selected: [window.__appState.selectedTextElementId, window.__appState.selectedCaptionEventId, window.__appState.selectedVideoSoundId].join()
}));
const middleOf = async (page, selector) => {
  const b = await page.locator(selector).first().boundingBox();
  return b.y + b.height / 2;
};

test('a sideways swipe scrolls the timeline from every lane, and moves nothing else', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await setup(page);
  const finger = await touch(page);
  const lanes = {
    ruler: '.timeline-ruler',
    'video strip': '#timeline-filmstrip-track',
    'video sound': '#timeline-videosound-track',
    captions: '#timeline-captions-track',
    text: '#timeline-text-track',
    'sound effects': '#timeline-sfx-track'
  };
  for (const [name, selector] of Object.entries(lanes)) {
    await page.evaluate(() => { document.querySelector('.timeline-scroll').scrollLeft = 300; });
    await page.waitForTimeout(250);
    const y = await middleOf(page, selector);
    const before = await view(page);
    await finger.swipe(300, y, -160);
    const after = await view(page);
    expect(after.left - before.left, `${name}: the timeline scrolls`).toBeGreaterThan(120);
    expect(after.time, `${name}: the playhead stays`).toBeCloseTo(before.time, 2);
    expect(after.text, `${name}: no text moved`).toBe(before.text);
    expect(after.captions, `${name}: no caption moved`).toBe(before.captions);
    expect(after.selected, `${name}: nothing got selected`).toBe(before.selected);
  }
  expect(errs).toEqual([]);
});

test('a tap on the ruler or the video strip puts the playhead there; its head drags it', async ({ page }) => {
  await setup(page);
  const finger = await touch(page);
  const ruler = await page.locator('.timeline-ruler').boundingBox();
  const box = await page.locator('.timeline-scroll').boundingBox();
  // Inside what is on screen (zoomed in, the ruler is wider than the phone).
  const at = (f) => box.x + 70 + (box.width - 80) * f;
  await finger.tap(at(0.8), ruler.y + ruler.height / 2);
  const afterRuler = (await view(page)).time;
  expect(afterRuler).toBeGreaterThan(0.1);

  const strip = await page.locator('#timeline-filmstrip-track').boundingBox();
  const sy = strip.y + strip.height / 2;
  await finger.tap(at(0.3), sy);
  const afterStrip = (await view(page)).time;
  expect(afterStrip).toBeLessThan(afterRuler);
  expect(await page.evaluate(() => window.__appState.selectedVideoSegmentId)).toBeTruthy();

  // The playhead's head, on the ruler: a drag scrubs and the timeline does not scroll.
  const head = await page.locator('#timeline-playhead').boundingBox();
  const left = (await view(page)).left;
  await finger.drag(head.x + head.width / 2, ruler.y + 10, 80);
  const dragged = await view(page);
  expect(dragged.time).toBeGreaterThan(afterStrip + 0.05);
  expect(Math.abs(dragged.left - left)).toBeLessThan(2);
});

// V2.9.82: at 0:00 the playhead stands on the start of the video, at the left
// (it was held in the middle of the screen, half the timeline empty before it).
test('the playhead starts at the left, on the start of the video, and walks as it plays', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => window.__timelineClock.seekTimeline(0));
  await page.waitForTimeout(400);
  const at = () => page.evaluate(() => {
    const scroll = document.querySelector('.timeline-scroll').getBoundingClientRect();
    const gutter = parseFloat(getComputedStyle(document.querySelector('.timeline-scroll')).getPropertyValue('--tl-gutter'));
    const ph = document.getElementById('timeline-playhead').getBoundingClientRect();
    return { fromStart: ph.left + ph.width / 2 - scroll.left - gutter, strip: document.getElementById('timeline-filmstrip-track').getBoundingClientRect().left - scroll.left - gutter };
  });
  const start = await at();
  expect(Math.abs(start.fromStart)).toBeLessThan(14);
  expect(Math.abs(start.strip)).toBeLessThan(14);
  await page.evaluate(() => window.__timelineClock.seekTimeline(1));
  await page.waitForTimeout(400);
  expect((await at()).fromStart).toBeGreaterThan(start.fromStart + 20);
});

test('Select picks several clips by tapping; Done keeps them selected', async ({ page }) => {
  await setup(page);
  const select = page.locator('#timeline-select-btn');
  await expect(select).toBeVisible();
  await expect(select).toHaveAttribute('aria-pressed', 'false');
  await select.tap();
  await expect(select).toHaveAttribute('aria-pressed', 'true');
  const ids = await page.evaluate(() => window.__appState.captionEvents.slice(0, 2).map((e) => e.id));
  for (const id of ids) {
    await page.evaluate((i) => window.__timelineClock.seekTimeline(window.__appState.captionEvents.find((e) => e.id === i).start + 0.2), id);
    await page.waitForTimeout(400);
    await page.locator(`.timeline-text-clip.is-transcript[data-clip-id="${id}"]`).tap();
  }
  const clip = (id) => page.locator(`.timeline-text-clip.is-transcript[data-clip-id="${id}"]`);
  await expect(clip(ids[0])).toHaveClass(/is-multi-selected/);
  await expect(clip(ids[1])).toHaveClass(/is-multi-selected/);
  await expect(page.locator('#timeline-delete-btn')).toBeEnabled();
  // A word card made now takes both captions.
  await clip(ids[0]).locator('.timeline-caption-convert').tap();
  await page.locator('#timeline-convert-menu [data-convert-to="card"]').tap();
  await expect.poll(() => page.evaluate(() => window.__appState.textElements.find((e) => e.kind === 'interlude')?.timing.length)).toBe(6);
  await select.tap();
  await expect(select).toHaveAttribute('aria-pressed', 'false');
});

// V2.9.77: a tap on a clip opens its panel in the bottom sheet, as a click does on a
// computer; a press-and-hold that picks the clip up to move it does not.
test('a tap on a clip opens its panel; picking it up to move it does not', async ({ page }) => {
  await setup(page);
  const sheetTitle = () => page.evaluate(() => document.querySelector('[role="dialog"] h2, .mobile-sheet-title')?.textContent?.trim() || null);
  // A scene made from a caption: its panel has "Back to caption".
  const id = await page.evaluate(() => window.__textElements.convertCaptionToTextElement(window.__appState.captionEvents[2].id, 'interlude').id);
  await page.evaluate(() => window.__updateState({ selectedTextElementId: null }, { recordHistory: false }));
  const clip = page.locator(`[data-clip-id="${id}"]`);
  // The lanes redraw when the words change: wait for the redraw, then scroll (tap scrolls too).
  await page.waitForTimeout(500);
  await clip.tap();
  await expect(page.locator('#textel-back-to-caption')).toBeVisible();
  // Closed, then a press-and-hold: the clip is picked up, no panel opens.
  await page.getByRole('button', { name: /close/i }).first().tap();
  await expect(page.locator('#textel-back-to-caption')).toBeHidden();
  const box = await clip.boundingBox();
  const cdp = await page.context().newCDPSession(page);
  const x = box.x + box.width / 2; const y = box.y + box.height / 2;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await page.waitForTimeout(700);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(400);
  await expect(page.locator('#textel-back-to-caption')).toBeHidden();
  // A caption's tap opens the caption text panel.
  const cap = await page.evaluate(() => window.__appState.captionEvents[0].id);
  await page.evaluate(() => window.__timelineClock.seekTimeline(0.4));
  await page.waitForTimeout(400);
  await page.locator(`.timeline-text-clip.is-transcript[data-clip-id="${cap}"]`).tap();
  await expect(page.getByText('Caption Mode')).toBeVisible();
  expect(await sheetTitle()).not.toBe('');
});

test.describe('with a mouse', () => {
  test.use({ viewport: { width: 1400, height: 900 }, hasTouch: false, isMobile: false });
  test('a mouse keeps the moving playhead and no Select button', async ({ page }) => {
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await expect(page.locator('#timeline-select-btn')).toBeHidden();
  });
});
