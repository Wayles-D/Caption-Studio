import { test, expect } from '@playwright/test';
import fs from 'fs';
import { showTool } from './helpers/dock.js';

// EVERY AUTOMATIC SOUND FOLLOWS "SOUNDS FROM" (V2.9.58): a caption template's
// sounds, a list's card pops and a flash's sound are BHYND's or their free
// stand-ins; any sound can be changed by hand, to a free one in Media too, and
// stays as changed; a new project starts with this device's default. The
// server's choice and the free library's files are stood in for; everything
// BHYND does with them is the real thing.
const APP_URL = '/?splash=0';
const TICK = fs.readFileSync(new URL('../../public/sounds/bh-camera-shutter.wav', import.meta.url));
const cors = { 'access-control-allow-origin': '*' };
const free = (id, name) => ({ id, name, by: 'someone', seconds: 0.4, file: `https://cdn.freesound.org/previews/${id}.mp3`, page: null, tags: [] });
const SCRIPT = 'If the prospects have to meet you. You know content matters. Being on camera stresses you out.';

async function open(page) {
  const asked = [];
  await page.route('**/api/sounds/choose', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ headers: { ...cors, 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'POST' } });
    const body = route.request().postDataJSON();
    asked.push(body);
    // A free stand-in for every BHYND sound but the whoosh: nothing fits that.
    return route.fulfill({
      json: { picks: body.moments.map((m) => (m.soundId === 'whoosh-airy' ? { key: m.key, kind: 'none' } : { key: m.key, kind: 'free', sound: free(`f-${m.soundId}`, `Free ${m.wanted}`) })) },
      headers: cors
    });
  });
  await page.route('**/api/sounds/file?**', (route) => route.fulfill({ body: TICK, contentType: 'audio/wav', headers: cors }));
  let uploads = 0;
  await page.route('**/api/upload/audio', (route) => route.fulfill({ json: { assetId: `free-asset-${++uploads}`, duration: 0.5 }, headers: cors }));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 5);
  await page.evaluate(async (text) => {
    document.getElementById('preview-video').muted = true;
    let t = 0.3;
    const words = text.split(' ').map((word, wordIndex) => { const w = { word, start: +t.toFixed(2), end: +(t + 0.22).toFixed(2), wordIndex, isKeyword: /prospects|content|camera/i.test(word) }; t += 0.28; return w; });
    const { groupWordsToPhrases } = await import('/shared/phraseGrouper.js');
    const phrases = groupWordsToPhrases({ words });
    window.__updateState({ words, phrases, soundEvents: [] }, { recordHistory: false });
    window.__captionEvents.captureCaptionEventsFromPhrases(phrases, { force: true });
  }, SCRIPT);
  return asked;
}

const sounds = (page, source) => page.evaluate((s) => window.__appState.soundEvents.filter((e) => e.source === s)
  .map((e) => ({ id: e.id, s: e.soundId, based: e.basedOn || null, name: e.userSound?.name || null, mine: e.userModified })), source);
const pickSource = async (page, id) => {
  await showTool(page, 'Audio');
  await page.locator(`#auto-sound-source-${id}`).click();
};

test('the free library: a template\'s sounds and a list\'s pops are free stand-ins, one per sound, and BHYND\'s again when switched back', async ({ page }) => {
  test.setTimeout(60000);
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  const asked = await open(page);
  await pickSource(page, 'free');
  await expect(page.locator('#auto-sound-source')).toContainText('caption templates, edit styles, list cards and flashes');

  await showTool(page, 'Templates');
  await page.locator('[data-template="spotlight"]').click();
  // The ticks arrive as free recordings; the whoosh has none that fits, so there is none.
  await expect.poll(async () => (await sounds(page, 'motion')).map((e) => e.name), { timeout: 15000 }).toEqual(['Free sharp tick', 'Free sharp tick', 'Free sharp tick']);
  const motion = await sounds(page, 'motion');
  expect(motion.every((e) => e.s.startsWith('user:') && e.based === 'micro-tick-sharp')).toBe(true);
  expect(new Set(motion.map((e) => e.s)).size).toBe(1); // one stand-in for every tick
  expect(asked).toHaveLength(1);
  expect(asked[0].moments.map((m) => [m.key, m.kind]).sort()).toEqual([['sound:micro-tick-sharp', true], ['sound:whoosh-airy', true]]);

  // A list's card pops use the same tick: the same stand-in, nothing asked again.
  await page.evaluate(() => window.__listCards.addListAtPlayhead(3));
  await expect.poll(async () => (await sounds(page, 'list')).length).toBe(3);
  expect((await sounds(page, 'list')).every((e) => e.s === motion[0].s)).toBe(true);
  expect(asked).toHaveLength(1);

  // BHYND again: its own ticks, and the whoosh is back.
  await pickSource(page, 'bhynd');
  await expect.poll(async () => [...new Set((await sounds(page, 'motion')).map((e) => e.s))].sort()).toEqual(['micro-tick-sharp', 'whoosh-airy']);
  expect((await sounds(page, 'list')).every((e) => e.s === 'micro-tick-sharp')).toBe(true);

  // One changed by hand stays as changed, whatever the source.
  const first = (await sounds(page, 'motion')).find((e) => e.s === 'micro-tick-sharp');
  await page.evaluate((id) => window.__audioTimeline.setSoundEventSound(id, 'pop-soft'), first.id);
  await pickSource(page, 'free');
  await expect.poll(async () => (await sounds(page, 'motion')).filter((e) => e.s.startsWith('user:')).length).toBe(2);
  const mixed = await sounds(page, 'motion');
  expect(mixed.find((e) => e.id === first.id)).toMatchObject({ s: 'pop-soft', mine: true });
  expect(mixed).toHaveLength(3); // nothing placed on top of it

  // One Undo puts BHYND back, with its sounds.
  await page.locator('#timeline-undo-btn').click();
  await expect.poll(() => page.evaluate(() => window.__appState.soundSource)).toBe('bhynd');
  await expect.poll(async () => (await sounds(page, 'motion')).some((e) => e.s.startsWith('user:'))).toBe(false);
  expect(errs).toEqual([]);
});

test('any sound can become a free one already in Media, and every sound offers Try a free one', async ({ page }) => {
  test.setTimeout(60000);
  await open(page);
  await pickSource(page, 'free');
  await showTool(page, 'Templates');
  await page.locator('[data-template="spotlight"]').click();
  await expect.poll(async () => (await sounds(page, 'motion')).length, { timeout: 15000 }).toBe(3);
  await pickSource(page, 'bhynd');
  await expect.poll(async () => (await sounds(page, 'motion')).every((e) => !e.s.startsWith('user:'))).toBe(true);

  const tick = (await sounds(page, 'motion')).find((e) => e.s === 'micro-tick-sharp');
  const row = page.locator(`[data-sfx-row="${tick.id}"]`);
  await row.scrollIntoViewIfNeeded();
  await expect(row.locator(`[data-sfx-find-free="${tick.id}"]`)).toHaveText('Try a free one');
  await expect(row.locator(`[data-sfx-origin="${tick.id}"]`)).toContainText('Sounds with motion');
  // The free sound brought into Media for the template is in its list.
  const select = row.locator('select[aria-label="Sound"]');
  await expect(select.locator('optgroup[label="Free sounds"] option')).toHaveText(['Free sharp tick']);
  const value = await select.locator('optgroup[label="Free sounds"] option').getAttribute('value');
  await select.selectOption(value);
  await expect.poll(async () => (await sounds(page, 'motion')).find((e) => e.id === tick.id)).toMatchObject({ s: value, mine: true, name: 'Free sharp tick' });
  await expect(row.locator(`[data-sfx-find-free="${tick.id}"]`)).toHaveText('Try another free one');

  // "Try a free one" opens the free library, searching for what it is.
  await row.locator(`[data-sfx-find-free="${tick.id}"]`).click();
  await expect(page.locator('#free-sound-search')).toHaveValue('sharp tick');
});

test('new projects start with the source this device was told to use', async ({ page }) => {
  await open(page);
  await pickSource(page, 'free');
  await expect(page.locator('#auto-sound-source-default')).toContainText('New projects start with BHYND.');
  await page.locator('#auto-sound-source-make-default').click();
  await expect(page.locator('#auto-sound-source-default')).toHaveText('New projects start with this too.');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('bhynd-default-sound-source')).state.source)).toBe('free');

  // This project goes back to BHYND; a new one starts with the free library.
  await page.locator('#auto-sound-source-bhynd').click();
  await expect(page.locator('#auto-sound-source-default')).toContainText('New projects start with Free library.');
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 5);
  await expect.poll(() => page.evaluate(() => window.__appState.soundSource)).toBe('free');
});
