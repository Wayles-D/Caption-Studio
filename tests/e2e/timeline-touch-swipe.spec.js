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
