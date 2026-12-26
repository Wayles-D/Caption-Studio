// A FINGER ON THE TIMELINE, at phone size with real touch input.
//
// V2.9.75: a sideways swipe scrolls the timeline wherever it starts — ruler,
// video strip, video sound, captions, text, sound effects — and moves no clip
// and selects nothing (only the lower lanes used to scroll).
// V2.9.76: the playhead stays in the MIDDLE, as in phone editors: the timeline
// slides under it, so a swipe scrubs the video to the moment now under the
// playhead, playing slides the timeline along, and a tap brings the tapped
// moment to the middle. The Select button picks several clips by tapping.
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
    window.__textElements.selectTextElement(null);
  });
  for (let i = 0; i < 2; i += 1) await page.locator('#timeline-zoom-in').tap();
  await page.waitForTimeout(300);
}

async function touch(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  return {
    async swipe(x, y, dx) {
      await send('touchStart', x, y);
      for (let k = 1; k <= 12; k += 1) { await send('touchMove', x + (dx * k) / 12, y + k * 0.3); await page.waitForTimeout(16); }
      await send('touchEnd');
      await page.waitForTimeout(900);
    },
    async tap(x, y) { await send('touchStart', x, y); await page.waitForTimeout(40); await send('touchEnd'); await page.waitForTimeout(400); }
  };
}

const view = (page) => page.evaluate(() => {
  const scroll = document.querySelector('.timeline-scroll');
  const ph = document.getElementById('timeline-playhead').getBoundingClientRect();
  return {
    left: scroll.scrollLeft,
    playheadX: ph.left - scroll.getBoundingClientRect().left,
    time: window.__timelineClock.getTimelineTime(),
    text: window.__appState.textElements.map((e) => e.start).join(),
    captions: window.__appState.captionEvents.map((e) => e.start).join(),
    selected: [window.__appState.selectedTextElementId, window.__appState.selectedCaptionEventId, window.__appState.selectedVideoSoundId].join()
  };
});
const middleOf = async (page, selector) => {
  const b = await page.locator(selector).first().boundingBox();
  return b.y + b.height / 2;
};

test('a swipe from any lane slides the timeline under a fixed playhead and scrubs the video; nothing else moves', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await setup(page);
  await expect(page.locator('.timeline-scroll')).toHaveClass(/is-centred/);
  const finger = await touch(page);
  const lanes = {
    ruler: '.timeline-ruler',
    'video strip': '#timeline-filmstrip-track',
    'video sound': '#timeline-videosound-track',
    captions: '#timeline-captions-track',
    text: '#timeline-text-track',
    'sound effects': '#timeline-sfx-track'
  };
  const first = await view(page);
  for (const [name, selector] of Object.entries(lanes)) {
    await page.evaluate(() => window.__timelineClock.seekTimeline(1));
    await page.waitForTimeout(500);
    const y = await middleOf(page, selector);
    const before = await view(page);
    await finger.swipe(320, y, -160);
    const after = await view(page);
    expect(after.left - before.left, `${name}: the timeline slides`).toBeGreaterThan(120);
    expect(after.time, `${name}: the video goes to the moment under the playhead`).toBeGreaterThan(before.time + 0.5);
    expect(Math.abs(after.playheadX - first.playheadX), `${name}: the playhead stays in the middle`).toBeLessThan(3);
    expect(after.text, `${name}: no text moved`).toBe(before.text);
    expect(after.captions, `${name}: no caption moved`).toBe(before.captions);
    expect(after.selected, `${name}: nothing got selected`).toBe(before.selected);
  }
  // Playing slides the timeline along; the playhead stays put.
  await page.evaluate(() => window.__timelineClock.seekTimeline(1));
  await page.waitForTimeout(400);
  const still = await view(page);
  await page.evaluate(() => document.getElementById('preview-video').play());
  await page.waitForTimeout(1200);
  await page.evaluate(() => document.getElementById('preview-video').pause());
  const played = await view(page);
  expect(played.left).toBeGreaterThan(still.left + 20);
  expect(Math.abs(played.playheadX - still.playheadX)).toBeLessThan(3);
  // The start and the end both reach the middle.
  await page.evaluate(() => window.__timelineClock.seekTimeline(0));
  await page.waitForTimeout(400);
  expect((await view(page)).left).toBeLessThan(2);
  expect(errs).toEqual([]);
});

test('a tap on the ruler or the video strip brings that moment to the middle', async ({ page }) => {
  await setup(page);
  const finger = await touch(page);
  await page.evaluate(() => window.__timelineClock.seekTimeline(2));
  await page.waitForTimeout(500);
  const before = await view(page);
  const ruler = await page.locator('.timeline-ruler').boundingBox();
  await finger.tap(before.playheadX + 10 + 80, ruler.y + ruler.height / 2);
  const afterRuler = await view(page);
  expect(afterRuler.time).toBeGreaterThan(before.time + 0.3);
  expect(Math.abs(afterRuler.playheadX - before.playheadX)).toBeLessThan(3);

  const strip = await page.locator('#timeline-filmstrip-track').boundingBox();
  await finger.tap(afterRuler.playheadX + 10 - 80, strip.y + strip.height / 2);
  const afterStrip = await view(page);
  expect(afterStrip.time).toBeLessThan(afterRuler.time - 0.3);
  expect(await page.evaluate(() => window.__appState.selectedVideoSegmentId)).toBeTruthy();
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
  await clip.scrollIntoViewIfNeeded();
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
  await expect(page.locator('.timeline-scroll')).not.toHaveClass(/is-centred/);
  await expect(page.locator('#timeline-select-btn')).toBeHidden();
  });
});
