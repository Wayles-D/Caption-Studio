import { test, expect } from '@playwright/test';
import fs from 'fs';

// The sound panel's Free library tab (V2.9.56). The library itself and its
// file host are stood in for here: what is tested is everything BHYND does
// with their answers. Everything after that — bringing the file into Media,
// placing it, saving it — is the real thing.
const APP_URL = 'http://localhost:5173/?splash=0';
const TICK = fs.readFileSync(new URL('../../public/sounds/bh-camera-shutter.wav', import.meta.url));
const row = (id, title, over = {}) => ({ id, title, creator: 'someone', license: 'cc0', url: `https://cdn.freesound.org/previews/${id}.mp3`, duration: 900, foreign_landing_url: `https://freesound.org/s/${id}`, ...over });

async function open(page, answer = () => ({ results: [row('s1', 'Camera_Shutter.wav'), row('s2', 'Old camera'), row('s3', 'Needs credit', { license: 'by' })] })) {
  const asked = [];
  await page.route('https://api.openverse.org/**', (route) => {
    const q = new URL(route.request().url()).searchParams;
    asked.push(q.get('q'));
    const body = answer(q.get('q'));
    return route.fulfill(typeof body === 'number' ? { status: body, json: {} } : { json: body });
  });
  await page.route('**/api/sounds/search?**', (route) => route.fulfill({ json: { noKey: true }, headers: { 'access-control-allow-origin': '*' } }));
  await page.route('**/api/sounds/file?**', (route) => route.fulfill({ body: TICK, contentType: 'audio/wav', headers: { 'access-control-allow-origin': '*' } }));
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await page.evaluate(() => window.__updateState({
    words: [['So', 0.2], ['the', 0.5], ['camera', 0.9], ['makes', 1.4], ['money', 1.9]].map(([word, start]) => ({ word, start, end: start + 0.3 })),
    soundEvents: []
  }, { recordHistory: false }));
  return asked;
}
const placed = (page) => page.evaluate(() => window.__appState.soundEvents.map((e) => ({ id: e.id, s: e.soundId, t: e.startTime, v: e.volume, name: e.userSound?.name, source: e.source })));

test('from a word: searches for that word and puts the pick on it', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  const asked = await open(page);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('bhynd:add-sound-at', { detail: { word: window.__appState.words[2] } })));
  await page.locator('#sound-source-free').click();
  await expect(page.locator('[data-free-use]')).toHaveCount(2); // the one that needs a credit is left out
  expect(asked).toEqual(['camera']);
  await expect(page.locator('[data-free-use="s1"]')).toHaveText('Camera Shutter');
  await page.locator('[data-free-use="s1"]').click();
  await expect(page.locator('#sound-library-panel')).toBeHidden();
  const [sound] = await placed(page);
  expect(sound).toMatchObject({ t: 0.9, name: 'Camera Shutter', source: 'manual' });
  expect(sound.s).toMatch(/^user:/);
  expect(sound.v).toBeGreaterThan(0);
  expect(sound.v).toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => window.__appState.mediaLibrary.map((i) => [i.role, i.freeSoundId]))).toEqual([['sfx', 's1']]);

  // Used again, it is the same file, not a second copy.
  await page.locator('#timeline-add-sfx-btn').click();
  await page.locator('#sound-source-free').click();
  await page.locator('[data-free-word="camera"]').click();
  await page.locator('[data-free-use="s1"]').click();
  await expect.poll(async () => (await placed(page)).length).toBe(2);
  expect(await page.evaluate(() => window.__appState.mediaLibrary.length)).toBe(1);
  expect(asked).toEqual(['camera']); // and the search was remembered
  expect(errs).toEqual([]);
});

test('hearing one places nothing; the words said are offered; problems are said plainly', async ({ page }) => {
  await open(page, (q) => (q === 'money' ? { results: [] } : q === 'busy' ? 429 : { results: [row('s1', 'Camera')] }));
  await page.locator('#timeline-add-sfx-btn').click();
  await page.locator('#sound-source-free').click();
  await expect(page.locator('[data-free-word]')).toHaveText(['camera', 'makes', 'money']);
  await page.locator('[data-free-word="camera"]').click();
  await page.locator('[data-free-hear="s1"]').click();
  await expect(page.locator('[data-free-hear="s1"]')).toBeEnabled();
  await expect(page.locator('#free-sound-problem')).toHaveCount(0);
  expect(await placed(page)).toEqual([]);
  await page.locator('[data-free-word="money"]').click();
  await expect(page.locator('#free-sound-none')).toBeVisible();
  await page.locator('#free-sound-search').fill('busy');
  await page.locator('#free-sound-search').press('Enter');
  await expect(page.locator('#free-sound-problem')).toContainText('only a few searches a day');
});

test('an automatic sound with nothing like it in BHYND: one press searches for it and swaps it in', async ({ page }) => {
  const asked = await open(page);
  await page.evaluate(() => window.__audioTimeline.applySemanticEvents([
    { type: 'emphasis', timestamp: 0.9, intensity: 0.9, soundCategory: 'emphasis', soundWanted: 'car engine starting', nothingFits: true, words: [{ wordIndex: 2, word: 'camera', timestamp: 0.9 }] }
  ]));
  const [before] = await placed(page);
  expect(before.s).toBe('micro-tick-sharp'); // the plain accent meanwhile, never a wrong sound
  await page.evaluate((id) => window.__audioTimeline.selectClip(id), before.id);
  const find = page.locator(`[data-sfx-find-free="${before.id}"]`);
  if (!(await find.isVisible())) await page.locator('#dock-tab-audio, [data-tool="audio"], [data-tool-key="audio"]').first().click();
  await find.click();
  await expect(page.locator('[data-free-use]')).toHaveCount(2);
  expect(asked).toEqual(['car engine starting']);
  await page.locator('[data-free-use="s1"]').click();
  await expect.poll(async () => (await placed(page))[0].s).toMatch(/^user:/);
  expect(await placed(page)).toMatchObject([{ id: before.id, t: 0.9 }]);
});

test('replacing keeps the place; a search BHYND has little for offers the free library', async ({ page }) => {
  await open(page);
  const id = await page.evaluate(() => window.__audioTimeline.addSoundEvent('micro-tick-bright', 1.5).id);
  await page.evaluate(() => window.__audioTimeline.setSoundEventSound(window.__appState.soundEvents[0].id, 'pop-soft'));
  await page.locator('#timeline-add-sfx-btn').click();
  await page.locator('#sound-library-search').fill('zzz camera');
  await page.locator('#sound-library-try-free').click();
  await expect(page.locator('[data-free-use]')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await page.locator(`.timeline-sfx-clip[data-clip-id="${id}"], [data-sfx-id="${id}"], .timeline-sfx-clip`).first().click();
  const replace = page.getByRole('button', { name: /replace/i }).first();
  await replace.click();
  await page.locator('#sound-source-free').click();
  await page.locator('#free-sound-search').fill('camera');
  await page.locator('#free-sound-go').click();
  await page.locator('[data-free-use="s2"]').click();
  await expect.poll(async () => (await placed(page))[0].name).toBe('Old camera');
  expect(await placed(page)).toMatchObject([{ id, t: 1.5 }]);
});
