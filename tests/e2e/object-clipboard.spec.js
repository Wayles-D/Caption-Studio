// DUPLICATE, COPY EDITS, PASTE EDITS (V2.9.25, objectClipboard.js): on every
// object, from the timeline's buttons (so a phone has them) and the keyboard.
// A duplicate is STACKED on its original — the same moment, the row just
// under it — and a caption's is a free text.
// Copied edits go onto other objects — only what they share — with keyframes
// at the same distance from each object's start. One Undo each.
//
// Hits :5173 explicitly (see interlude.spec.js). Requires `npm run dev:all`.
import { test, expect } from '@playwright/test';

const APP_URL = 'http://localhost:5173/?splash=0';

async function setup(page, viewport = { width: 1400, height: 900 }) {
  await page.setViewportSize(viewport);
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => document.getElementById('preview-video').pause());
}

const shapes = (page) => page.evaluate(() => window.__appState.shapeLayers.map((s) => ({ id: s.id, start: s.start, end: s.end, x: s.transform.x, keyframes: s.keyframes || [] })));
const texts = (page) => page.evaluate(() => window.__appState.textElements);

test('Duplicate on a shape: the copy is stacked under it — same moment, the row below, same place; one Undo', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => {
    const s = window.__shapeLayers.addShapeLayer('rectangle', { start: 1 });
    window.__shapeLayers.patchShapeLayer(s.id, 'transform', { x: 30 });
  });
  await page.locator('#timeline-duplicate-btn').click();
  const [a, b] = await shapes(page);
  expect(b.start).toBeCloseTo(a.start, 3);
  expect(b.end).toBeCloseTo(a.end, 3);
  // On the timeline: the row just under the original's.
  const row = (id) => page.locator(`.timeline-text-clip.is-shape[data-clip-id="${id}"]`).getAttribute('data-stack-row');
  await expect.poll(async () => Number(await row(b.id))).toBe(Number(await row(a.id)) + 1);
  expect(b.x).toBe(30);
  // The copy is the one selected.
  expect(await page.evaluate(() => window.__appState.selectedShapeLayerId)).toBe(b.id);
  await page.keyboard.press('Control+z');
  expect((await shapes(page)).length).toBe(1);
});

test('Duplicate on a text carries its keyframes along; on a caption it makes a free text and the caption stays', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => {
    window.__timelineClock.seekTimeline(2);
    const el = window.__textElements.addTextElement({ text: 'HELLO', start: 2 });
    window.__textElements.updateTextElement(el.id, { end: 3, keyframes: [{ t: 2.5, easing: 'linear', values: { opacity: 20 } }] });
  });
  await page.keyboard.press('Control+d');
  const [orig, copy] = await texts(page);
  expect(copy.start).toBeCloseTo(2, 3);
  expect(copy.keyframes[0].t).toBeCloseTo(2.5, 3);
  expect(orig.keyframes[0].t).toBeCloseTo(2.5, 3);

  // A caption.
  await page.evaluate(() => {
    const words = ['ONE', 'TWO'].map((w, i) => ({ word: w, start: 5 + i * 0.5, end: 5.45 + i * 0.5, wordIndex: i }));
    const phrases = [{ start: 5, end: 5.95, words, breakAfterIndices: [] }];
    window.__updateState({ words, phrases, captionTransforms: {} }, { recordHistory: false });
    window.__captionEvents.captureCaptionEventsFromPhrases(phrases, { force: true });
  });
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__captionEvents.selectCaptionEvent(window.__appState.captionEvents[0].id));
  await page.locator('#timeline-duplicate-btn').click();
  expect(await page.evaluate(() => window.__appState.captionEvents.length)).toBe(1);
  const made = (await texts(page)).find((t) => t.text === 'ONE TWO');
  expect(made).toBeTruthy();
  expect(made.start).toBeCloseTo(5, 2);
});

test('Copy edits from a flickering text, Paste edits onto a shape: only what they share, keyframes from its own start; one Undo', async ({ page }) => {
  await setup(page);
  const shapeId = await page.evaluate(() => {
    const el = window.__textElements.addTextElement({ text: 'NEON', start: 1 });
    window.__textElements.updateTextElement(el.id, { end: 3, keyframes: [{ t: 1.2, easing: 'linear', values: { opacity: 100 } }, { t: 1.25, easing: 'linear', values: { opacity: 10 } }] });
    window.__textElements.updateTextElementStyle(el.id, { textColor: '#FF0000' });
    window.__textElements.selectTextElement(el.id);
    return window.__shapeLayers.addShapeLayer('ellipse', { start: 6 }).id;
  });
  // Copy from the text (tapping elsewhere first, as a person would: nothing else stays picked).
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__textElements.selectTextElement(window.__appState.textElements[0].id));
  await page.locator('#timeline-copy-edits-btn').click();
  // Paste onto the shape.
  await page.keyboard.press('Escape');
  await page.evaluate((id) => window.__shapeLayers.selectShapeLayer(id), shapeId);
  await expect(page.locator('#timeline-paste-edits-btn')).toBeEnabled();
  await page.locator('#timeline-paste-edits-btn').click();
  const sheet = page.locator('#paste-edits');
  await expect(sheet).toBeVisible();
  // A text's look means nothing to a shape: not offered.
  await expect(sheet.locator('#paste-edits-textLook')).toHaveCount(0);
  await expect(sheet.locator('#paste-edits-keyframes')).toBeChecked();
  // Only the keyframes this time.
  for (const id of ['position', 'opacity', 'motion']) {
    const box = sheet.locator(`#paste-edits-${id}`);
    if (await box.count()) await box.uncheck();
  }
  await page.locator('#paste-edits-confirm').click();
  await expect(sheet).toHaveCount(0);
  const shape = (await shapes(page)).find((s) => s.id === shapeId);
  // Same distance from its start: 0.2 s and 0.25 s in.
  expect(shape.keyframes.map((k) => [+k.t.toFixed(2), k.values.opacity])).toEqual([[0.2, 100], [0.25, 10]]);
  await page.keyboard.press('Control+z');
  expect((await shapes(page)).find((s) => s.id === shapeId).keyframes.length).toBe(0);
});

test('Paste edits onto several objects at once', async ({ page }) => {
  await setup(page);
  const [a, b, c] = await page.evaluate(() => {
    const s1 = window.__shapeLayers.addShapeLayer('rectangle', { start: 1 });
    window.__shapeLayers.patchShapeLayer(s1.id, 'transform', { opacity: 40, rotation: 15 });
    const s2 = window.__shapeLayers.addShapeLayer('ellipse', { start: 4 });
    const s3 = window.__shapeLayers.addShapeLayer('rectangle', { start: 7 });
    return [s1.id, s2.id, s3.id];
  });
  await page.evaluate((id) => window.__shapeLayers.selectShapeLayer(id), a);
  await page.keyboard.press('Control+Alt+c');
  await page.keyboard.press('Escape');
  const clip = (id) => page.locator(`.timeline-text-clip.is-shape[data-clip-id="${id}"]`);
  await clip(b).click();
  await clip(c).click({ modifiers: ['Shift'] });
  await page.keyboard.press('Control+Alt+v');
  await page.locator('#paste-edits-confirm').click();
  const got = await page.evaluate(() => window.__appState.shapeLayers.map((s) => [s.transform.opacity, s.transform.rotation]));
  expect(got).toEqual([[40, 15], [40, 15], [40, 15]]);
});

test('Ctrl+C then Ctrl+V puts a copy at the playhead', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => window.__shapeLayers.addShapeLayer('rectangle', { start: 1 }));
  await page.keyboard.press('Control+c');
  await page.evaluate(() => window.__timelineClock.seekTimeline(6));
  await page.waitForTimeout(200);
  await page.keyboard.press('Control+v');
  const list = await shapes(page);
  expect(list.length).toBe(2);
  expect(list[1].start).toBeCloseTo(6, 2);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('Duplicate, Copy edits and Paste edits are on the timeline bar', async ({ page }) => {
    await setup(page, { width: 390, height: 844 });
    await page.evaluate(() => window.__shapeLayers.addShapeLayer('rectangle', { start: 1 }));
    for (const id of ['timeline-duplicate-btn', 'timeline-copy-edits-btn', 'timeline-paste-edits-btn']) {
      await page.locator(`#${id}`).scrollIntoViewIfNeeded();
      await expect(page.locator(`#${id}`)).toBeVisible();
    }
    await page.locator('#timeline-duplicate-btn').tap();
    expect((await shapes(page)).length).toBe(2);
  });
});
