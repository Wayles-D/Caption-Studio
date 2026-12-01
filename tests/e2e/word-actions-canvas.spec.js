// A WORD TAPPED ON THE VIDEO (V2.9.13): its Word panel opens with the same
// options the transcript shows above a word — Make keyword, Sound, Case,
// Hide — so a word never has to be searched for in the transcript. On a
// phone the panel is the sheet, and the options are in view at its top.
import { test, expect } from '@playwright/test';

const APP_URL = 'http://localhost:5173/?splash=0';

async function captions(page) {
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.videoWidth > 0);
  await page.evaluate(() => {
    const list = ['DM', 'ME', 'FOR', 'VALUE'];
    const words = list.map((w, i) => ({ word: w, start: 1 + i * 0.5, end: 1 + i * 0.5 + 0.45, wordIndex: i }));
    const phrase = { start: 1, end: words.at(-1).end, words, breakAfterIndices: [] };
    window.__updateState({ words, phrases: [phrase], captionTransforms: {} }, { recordHistory: false });
    window.__captionEvents.captureCaptionEventsFromPhrases([phrase], { force: true });
  });
  await page.evaluate(() => new Promise((r) => { const v = document.getElementById('preview-video'); v.pause(); v.addEventListener('seeked', () => setTimeout(r, 400), { once: true }); v.currentTime = 2.7; }));
}

/** Where word `i` of the caption on screen is, in page px. */
async function wordPoint(page, i) {
  const f = await page.locator('#preview-video').boundingBox();
  return page.evaluate(({ i, fx, fy }) => {
    const w = window.__debugCaptionWords?.().find((x) => x.wordIndex === i);
    return w ? { x: fx + w.centerX, y: fy + w.centerY } : null;
  }, { i, fx: f.x, fy: f.y });
}

const isKeyword = (page, i) => page.evaluate((x) => !!window.__appState.words[x].isKeyword, i);

test('on a computer: click a caption, then a word — its options open; Make keyword makes it one and back', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(APP_URL);
  await captions(page);
  const p = await wordPoint(page, 3);
  expect(p).not.toBeNull();
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(250);
  await page.mouse.click(p.x, p.y);
  const actions = page.locator('#word-panel-actions');
  await expect(actions).toBeVisible();
  await expect(page.getByText('“VALUE”').first()).toBeVisible();
  expect(await isKeyword(page, 3)).toBe(false);
  await actions.locator('[data-word-panel-action="keyword"]').click();
  await expect.poll(() => isKeyword(page, 3)).toBe(true);
  await expect(actions.locator('[data-word-panel-action="keyword"]')).toHaveAttribute('aria-pressed', 'true');
  await actions.locator('[data-word-panel-action="keyword"]').click();
  await expect.poll(() => isKeyword(page, 3)).toBe(false);
  expect(errs).toEqual([]);
});

test('on a phone: tap the caption, then the word — the sheet opens with the options in view', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, storageState: 'tests/e2e/auth-state/signed-in.json' });
  const page = await ctx.newPage();
  await page.goto(APP_URL);
  await captions(page);
  const p = await wordPoint(page, 3);
  await page.touchscreen.tap(p.x, p.y);
  await page.waitForTimeout(300);
  await page.touchscreen.tap(p.x, p.y);
  const keyword = page.locator('#word-panel-actions [data-word-panel-action="keyword"]');
  await expect(keyword).toBeVisible();
  await expect(keyword).toBeInViewport({ ratio: 1 });
  await keyword.tap();
  await expect.poll(() => isKeyword(page, 3)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('phone-word-sheet.png') });
  await ctx.close();
});
