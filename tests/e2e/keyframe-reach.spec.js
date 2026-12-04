// KEYFRAMES STAY WITHIN REACH (V2.9.26): whatever has keyframes shows them,
// and once picked, they are its editable diamonds — after a reload too. The
// Keyframe button works on what was picked LAST: picking the video's chip
// after an object, then that object again, hands the target back to it (it
// used to stay with the video: the object's diamonds vanished and Keyframe
// keyed the video instead).
//
// Hits :5173 explicitly (see interlude.spec.js). Requires `npm run dev:all`.
import { test, expect } from '@playwright/test';

const APP_URL = 'http://localhost:5173/?splash=0';

async function setup(page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => document.getElementById('preview-video').pause());
}

const seek = async (page, t) => { await page.evaluate((x) => window.__timelineClock.seekTimeline(x), t); await page.waitForTimeout(250); };
const diamonds = (page, clip) => page.evaluate((sel) => {
  const el = document.querySelector(sel);
  return el ? { editable: el.querySelectorAll('.timeline-marker:not(.is-passive)').length, passive: el.querySelectorAll('.timeline-marker.is-passive').length } : null;
}, clip);

test('the video sound: the Video chip, then the part again — the part is the target and its diamonds are there', async ({ page }) => {
  await setup(page);
  const part = page.locator('.timeline-video-sound-clip').first();
  await seek(page, 2);
  await part.click({ position: { x: 30, y: 10 } });
  await page.locator('#timeline-add-keyframe-btn').click();
  await seek(page, 5);
  await page.locator('#timeline-add-keyframe-btn').click();
  await page.locator('#timeline-video-chip').click();
  // The video picked: the part's diamonds stay, dim.
  expect(await diamonds(page, '.timeline-video-sound-clip')).toEqual({ editable: 0, passive: 2 });
  await part.click({ position: { x: 300, y: 10 } });
  await expect(page.locator('#timeline-target-label')).toContainText('Video sound');
  expect(await diamonds(page, '.timeline-video-sound-clip')).toEqual({ editable: 2, passive: 0 });
  // Keyframe now keys the part, never the video.
  await seek(page, 8);
  await page.locator('#timeline-add-keyframe-btn').click();
  expect(await page.evaluate(() => window.__videoSound.getVideoSoundClips()[0].keyframes.length)).toBe(3);
  expect(await page.evaluate(() => (window.__appState.videoTransform?.keyframes || []).length)).toBe(0);
});

test('after a reload, a text, a picture-free shape and a caption: picked, their diamonds are editable — click one, drag it, Alt+arrow it', async ({ page }) => {
  await setup(page);
  const ids = await page.evaluate(() => {
    const words = ['ONE', 'TWO', 'THREE'].map((w, i) => ({ word: w, start: 6 + i * 0.6, end: 6.55 + i * 0.6, wordIndex: i }));
    const phrases = [{ start: 6, end: words.at(-1).end, words, breakAfterIndices: [] }];
    window.__updateState({ words, phrases, captionTransforms: {} }, { recordHistory: false });
    window.__captionEvents.captureCaptionEventsFromPhrases(phrases, { force: true });
    const text = window.__textElements.addTextElement({ text: 'HELLO', start: 1 });
    window.__textElements.updateTextElement(text.id, { end: 4, keyframes: [{ t: 1.5, easing: 'linear', values: { opacity: 100 } }, { t: 3, easing: 'linear', values: { opacity: 20 } }] });
    const shape = window.__shapeLayers.addShapeLayer('rectangle', { start: 4 });
    window.__shapeLayers.updateShapeLayer(shape.id, { keyframes: [{ t: 0.5, easing: 'linear', values: { opacity: 100 } }, { t: 1.5, easing: 'linear', values: { opacity: 30 } }] });
    const caption = window.__appState.captionEvents[0].id;
    const key = `event:${caption}`;
    window.__updateState({ captionTransforms: { [key]: { keyframes: [{ t: 6.2, easing: 'linear', values: { opacity: 100 } }, { t: 7, easing: 'linear', values: { opacity: 40 } }] } } });
    return { text: text.id, shape: shape.id, caption };
  });
  await page.waitForTimeout(1500);
  await page.reload();
  await page.waitForFunction(() => (window.__appState?.shapeLayers || []).length > 0 && (window.__appState?.textElements || []).length > 0, null, { timeout: 20000 });
  await page.waitForTimeout(1200);
  for (const [name, sel] of [
    ['text', `.timeline-text-clip[data-clip-id="${ids.text}"]`],
    ['shape', `.timeline-text-clip.is-shape[data-clip-id="${ids.shape}"]`],
    ['caption', `[data-clip-id="${ids.caption}"]`]
  ]) {
    // Not picked: dim diamonds say it has keyframes.
    expect(await diamonds(page, sel), `${name} before`).toEqual({ editable: 0, passive: 2 });
    // The video picked first, then this: it is the target, its diamonds editable.
    await page.locator('#timeline-video-chip').click();
    await page.locator(sel).click({ position: { x: 6, y: 6 } });
    await expect.poll(() => diamonds(page, sel), { message: `${name} picked` }).toEqual({ editable: 2, passive: 0 });
    // Click the first diamond: the playhead goes there and Keyframe offers to remove it.
    const first = page.locator(`${sel} .timeline-marker:not(.is-passive)`).first();
    await first.click();
    await expect(page.locator('#timeline-add-keyframe-btn')).toHaveAttribute('aria-label', 'Remove the keyframe');
    // Alt + right moves it a frame later.
    const before = Number(await first.getAttribute('data-time'));
    await page.keyboard.press('Alt+ArrowRight');
    await expect.poll(async () => Number(await page.locator(`${sel} .timeline-marker:not(.is-passive)`).first().getAttribute('data-time'))).toBeGreaterThan(before + 0.01);
    await page.keyboard.press('Escape');
  }
});
