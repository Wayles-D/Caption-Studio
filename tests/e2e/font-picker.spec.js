import { test, expect } from '@playwright/test';
import { openTool } from './helpers/dock.js';
import { listFontGroups, listFontOptions } from '../../shared/fontRegistry.js';

// The fonts on offer come from the registry, in groups; a project that used a
// font taken out (V2.9.141) shows, and is drawn in, the one that replaced it.
const APP_URL = process.env.APP_URL || 'http://localhost:5173';

test('every font is offered once, in its group, and an older project names its replacement', async ({ page }) => {
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await expect.poll(() => page.evaluate(() => document.getElementById('preview-video')?.duration > 0), { timeout: 20000 }).toBe(true);
  await page.evaluate(() => {
    const words = ['hello', 'there'].map((word, i) => ({ word, wordIndex: i, start: 0, end: 9, isKeyword: i === 1 }));
    window.__updateState({ words, phrases: [{ start: 0, end: 9, words }], currentPreset: 'wayles-pen' }, { recordHistory: false });
  });
  await openTool(page, 'Text');
  const select = page.locator('#font-family-select');
  await expect(select).toBeAttached({ timeout: 20000 });
  const offered = await select.evaluate((s) => ({ fonts: [...s.options].map((o) => o.value), groups: [...s.querySelectorAll('optgroup')].map((g) => g.label) }));
  expect(offered.fonts).toEqual(listFontOptions().map((o) => o.value));
  expect(offered.groups).toEqual(listFontGroups().map((g) => g.label));

  await page.evaluate(() => window.__updateState({ fontFamily: 'Druk Wide' }, { recordHistory: false }));
  await expect(select).toHaveValue('Anton');
  const drawn = () => page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/"/g, '')));
  await expect.poll(async () => (await drawn()).includes('Anton')).toBe(true);
});
