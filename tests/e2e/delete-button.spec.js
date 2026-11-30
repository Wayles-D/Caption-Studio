// THE DELETE BUTTON (V2.8.7): on a phone there is no Delete key, so the
// timeline has a Delete button beside Split. It is greyed out until something
// deletable is selected, says what it would delete, removes exactly what the
// Delete key would (deleteSelection.js), and each removal is one Undo.
// Driven at phone size with touch.
import { test, expect } from '@playwright/test';

const APP_URL = 'http://localhost:5173/?splash=0';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

async function setup(page) {
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.videoWidth > 0);
  await page.evaluate(() => {
    const words = ['ONE', 'TWO', 'THREE', 'FOUR'].map((w, i) => ({ word: w, start: i * 0.6, end: i * 0.6 + 0.55, wordIndex: i }));
    const phrases = [{ start: 0, end: words.at(-1).end, words, breakAfterIndices: [] }];
    window.__updateState({ words, phrases, captionTransforms: {} }, { recordHistory: false });
    window.__captionEvents.captureCaptionEventsFromPhrases(phrases, { force: true });
  });
}

test('a caption, a text and a shape are each deleted with the button; greyed out with nothing selected; one Undo each', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await setup(page);
  const del = page.locator('#timeline-delete-btn');
  await expect(del).toBeVisible();
  await expect(del).toBeDisabled();
  await expect(del).toHaveAttribute('aria-label', 'Select something to delete it');

  // A caption added by mistake: tap it, tap Delete — that caption only.
  const before = await page.evaluate(() => window.__appState.captionEvents.length);
  const id = await page.evaluate(() => window.__appState.captionEvents[0].id);
  await page.locator(`.timeline-text-clip.is-transcript[data-clip-id="${id}"]`).tap();
  await expect(del).toBeEnabled();
  await expect(del).toHaveAttribute('aria-label', 'Delete the selected caption');
  await del.tap();
  await expect.poll(() => page.evaluate(() => window.__appState.captionEvents.length)).toBe(before - 1);
  await expect(del).toBeDisabled();
  await page.locator('#timeline-undo-btn').tap();
  await expect.poll(() => page.evaluate(() => window.__appState.captionEvents.length)).toBe(before);

  // A text overlay.
  await page.evaluate(() => window.__textElements.addTextElement({ text: 'HELLO', start: 0 }));
  await expect.poll(() => page.evaluate(() => (window.__appState.textElements || []).length)).toBe(1);
  await page.evaluate(() => window.__textElements.selectTextElement?.(window.__appState.textElements[0].id) ?? window.__updateState({ selectedTextElementId: window.__appState.textElements[0].id }, { recordHistory: false }));
  await expect(del).toHaveAttribute('aria-label', 'Delete the selected text');
  await del.tap();
  await expect.poll(() => page.evaluate(() => (window.__appState.textElements || []).length)).toBe(0);

  // A shape.
  await page.evaluate(() => window.__shapeLayers.addShapeLayer('ellipse', { start: 0 }));
  await expect(del).toHaveAttribute('aria-label', 'Delete the selected shape');
  await del.tap();
  await expect.poll(() => page.evaluate(() => (window.__appState.shapeLayers || []).length)).toBe(0);
  await page.locator('#timeline-undo-btn').tap();
  await expect.poll(() => page.evaluate(() => (window.__appState.shapeLayers || []).length)).toBe(1);
  expect(errs).toEqual([]);
});

test('the Delete key still deletes exactly what the button would', async ({ page }) => {
  await setup(page);
  const id = await page.evaluate(() => window.__appState.captionEvents[0].id);
  await page.locator(`.timeline-text-clip.is-transcript[data-clip-id="${id}"]`).click();
  await page.keyboard.press('Backspace');
  await expect.poll(() => page.evaluate((i) => window.__appState.captionEvents.some((e) => e.id === i), id)).toBe(false);
});
