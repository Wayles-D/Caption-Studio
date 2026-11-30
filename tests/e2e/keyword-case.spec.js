// KEYWORD CASE (V2.6.7): keywords' letter case chosen in the Keywords tool,
// for every caption look — over the look's own default (Poppins + Editorial
// writes keywords lowercase). Read from the drawn caption.
import { test, expect } from '@playwright/test';
import { showTool } from './helpers/dock.js';

const APP_URL = 'http://localhost:5173/?splash=0';

async function setup(page, preset) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.readyState >= 2);
  await page.evaluate((look) => {
    const words = "It's a Software".split(' ').map((word, wordIndex) => ({ word, start: 1 + wordIndex * 0.3, end: 1.25 + wordIndex * 0.3, wordIndex, isKeyword: word === 'Software' }));
    window.__updateState({ words, phrases: [{ start: 1, end: 2.5, words, breakAfterIndices: [] }], captionEvents: [], currentPreset: look, textCase: 'normal', enableKeywordHighlighting: true }, { recordHistory: false });
  }, preset);
  await page.evaluate(() => new Promise((r) => { const v = document.getElementById('preview-video'); v.pause(); v.addEventListener('seeked', () => requestAnimationFrame(() => requestAnimationFrame(r)), { once: true }); v.currentTime = 2.3; }));
}

/**
 * The keyword as the preview draws it: its on-screen width — read until it
 * holds steady, since the keyword's own font loads on first use and a
 * fallback face is measured until it arrives.
 */
const keywordWidth = (page) => page.evaluate(() => new Promise((resolve) => {
  let last = -1;
  let steady = 0;
  const read = () => requestAnimationFrame(() => requestAnimationFrame(() => {
    const w = window.__debugWordScreenRect(2)?.width || 0;
    steady = Math.abs(w - last) < 0.01 ? steady + 1 : 0;
    last = w;
    if (steady >= 3) resolve(w); else setTimeout(read, 150);
  }));
  document.fonts.ready.then(read);
}));

test('Keyword Case: uppercase, lowercase, as typed — in a look that forces lowercase too; one Undo', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setup(page, 'poppins-editorial');
  await showTool(page, 'Keywords');
  await expect(page.locator('#keyword-case')).toBeVisible();
  await expect(page.locator('input[name="keyword-case"][value="auto"]')).toBeChecked();

  const pick = async (value) => {
    await page.locator('label', { has: page.locator(`input[name="keyword-case"][value="${value}"]`) }).click();
    expect(await page.evaluate(() => window.__appState.keywordCase)).toBe(value);
    return keywordWidth(page);
  };
  const upper = await pick('uppercase');
  const typed = await pick('none');
  const lowerAgain = await pick('lowercase');
  // The look's default (Poppins + Editorial: lowercase) — measured last, once its keyword font is in.
  const lower = await pick('auto');
  console.log('keyword width — look default:', lower, ' UPPER:', upper, ' as typed:', typed, ' lower:', lowerAgain);
  expect(upper, 'SOFTWARE is wider than software').toBeGreaterThan(lower * 1.1);
  expect(typed, '"Software" as typed sits between').toBeGreaterThan(lower);
  expect(typed).toBeLessThan(upper);
  expect(Math.abs(lowerAgain - lower)).toBeLessThan(1);

  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => window.__appState.keywordCase)).toBe('lowercase');
  expect(errors).toEqual([]);
});

test('Keyword Case reaches the export: the fallback writer and the renderer read the same choice', async ({ page }) => {
  await setup(page, 'bold-yellow');
  const out = await page.evaluate(async () => {
    const { getASSStyleFromConfig, getCSSPreviewFromConfig } = await import('/shared/captionConfig.js');
    const base = { preset: 'bold-yellow', textCase: 'normal', enableKeywordHighlighting: true };
    return {
      ass: getASSStyleFromConfig({ ...base, keywordCase: 'uppercase' }).keywordTextCase,
      css: getCSSPreviewFromConfig({ ...base, keywordCase: 'uppercase' }).keywordTextCase,
      match: getCSSPreviewFromConfig({ ...base, keywordCase: 'match' }).keywordTextCase,
      editorialAuto: getCSSPreviewFromConfig({ ...base, preset: 'poppins-editorial' }).keywordTextCase,
      editorialUpper: getCSSPreviewFromConfig({ ...base, preset: 'poppins-editorial', keywordCase: 'uppercase' }).keywordTextCase
    };
  });
  expect(out).toEqual({ ass: 'uppercase', css: 'uppercase', match: null, editorialAuto: 'lowercase', editorialUpper: 'uppercase' });
});
