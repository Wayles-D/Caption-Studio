import { test, expect } from '@playwright/test';
import fs from 'fs';
import { showTool } from './helpers/dock.js';

// Where automatic sounds come from (V2.9.57): BHYND's own, the free library
// alone, or both. The server's choice (POST /api/sounds/choose) and the free
// library's file host are stood in for; everything BHYND does with their
// answers (bringing files into Media, levelling, placing, keeping the picks,
// switching back and forth) is the real thing.
const APP_URL = '/?splash=0';
const TICK = fs.readFileSync(new URL('../../public/sounds/bh-camera-shutter.wav', import.meta.url));
const cors = { 'access-control-allow-origin': '*' };
const free = (id, name) => ({ id, name, by: 'someone', seconds: 0.4, file: `https://cdn.freesound.org/previews/${id}.mp3`, page: null, tags: [] });

// Two accents and a list of two items, on the demo video.
const MOMENTS = [
  { type: 'reveal', timestamp: 0.3, intensity: 0.95, soundCategory: 'impact', soundWanted: 'cash register opening', line: 'every [dollar] you make', words: [{ wordIndex: 2, word: 'dollar', timestamp: 0.3 }] },
  { type: 'punchline', timestamp: 4.6, intensity: 0.95, soundCategory: 'impact', soundWanted: 'deep cinematic hit', line: 'and it [worked]', words: [{ wordIndex: 8, word: 'worked', timestamp: 4.6 }] },
  { type: 'list_item', timestamp: 2.0, index: 1, intensity: 0.8, words: [{ wordIndex: 4, word: 'first', timestamp: 2.0 }] },
  { type: 'list_item', timestamp: 3.0, index: 2, intensity: 0.8, words: [{ wordIndex: 6, word: 'second', timestamp: 3.0 }] }
];

async function open(page, answer) {
  const asked = [];
  await page.route('**/api/sounds/choose', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ headers: { ...cors, 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'POST' } });
    const body = route.request().postDataJSON();
    asked.push(body);
    const out = answer(body);
    return route.fulfill(typeof out === 'number' ? { status: out, json: { message: 'The free library is not set up on this server yet, so it cannot choose free sounds.' }, headers: cors } : { json: out, headers: cors });
  });
  await page.route('**/api/sounds/file?**', (route) => route.fulfill({ body: TICK, contentType: 'audio/wav', headers: cors }));
  // Bringing it into Media keeps a copy on the server: stood in for too.
  let uploads = 0;
  await page.route('**/api/upload/audio', (route) => route.fulfill({ json: { assetId: `free-asset-${++uploads}`, duration: 0.5 }, headers: cors }));
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 5);
  await page.evaluate((moments) => {
    window.__updateState({ soundEvents: [], autoSoundEffects: true }, { recordHistory: false });
    window.__audioTimeline.applySemanticEvents(moments);
  }, MOMENTS);
  await showTool(page, 'Audio');
  await expect(page.locator('#auto-sound-source')).toBeVisible();
  return asked;
}

const placed = (page) => page.evaluate(() => window.__appState.soundEvents
  .filter((e) => e.source === 'ai')
  .map((e) => ({ t: Math.round(e.startTime * 10) / 10, s: e.soundId, name: e.userSound?.name || null, trim: e.trimStart, v: e.volume })));
const by = (body, wanted) => body.moments.find((m) => m.wanted === wanted);

test('the free library alone: its sounds where they fit, silence where nothing does, kept when switching back and forth', async ({ page }) => {
  // Many steps (three switches, an Undo, downloads into Media): more than the default 30 s under load.
  test.setTimeout(60000);
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  const asked = await open(page, (body) => ({
    picks: [
      { key: by(body, 'cash register opening').key, kind: 'free', sound: free('f-cash', 'Cash Register') },
      { key: by(body, 'deep cinematic hit').key, kind: 'none' },
      { key: 'list-beats', kind: 'free', sound: free('f-click', 'Soft click') }
    ]
  }));
  const bhynd = await placed(page);
  expect(bhynd.map((e) => e.t)).toEqual([0.3, 2, 3, 4.6]);
  expect(bhynd.every((e) => !e.s.startsWith('user:'))).toBe(true);

  await page.locator('#auto-sound-source-free').click();
  await expect(page.locator('#auto-sound-source')).toContainText('Where nothing there fits, there is no sound.');
  await expect.poll(async () => (await placed(page)).length, { timeout: 15000 }).toBe(3);

  // One request, with what each moment needs and nothing more.
  expect(asked).toHaveLength(1);
  expect(asked[0].source).toBe('free');
  expect(asked[0].moments).toHaveLength(3);
  expect(by(asked[0], 'cash register opening')).toMatchObject({ key: 'reveal@300', line: 'every [dollar] you make', spoken: 'dollar', type: 'reveal' });
  expect(asked[0].moments.find((m) => m.list)).toMatchObject({ key: 'list-beats', wanted: 'short soft click', spoken: 'first, second' });

  const fromFree = await placed(page);
  expect(fromFree.map((e) => [e.t, e.name])).toEqual([[0.3, 'Cash Register'], [2, 'Soft click'], [3, 'Soft click']]);
  expect(fromFree.every((e) => e.s.startsWith('user:') && e.v > 0 && e.v <= 2)).toBe(true);
  expect(fromFree[1].s).toBe(fromFree[2].s); // every list beat the same sound
  // Brought into Media once each, as sound effects.
  expect(await page.evaluate(() => window.__appState.mediaLibrary.map((i) => [i.role, i.freeSoundId]).sort())).toEqual([['sfx', 'f-cash'], ['sfx', 'f-click']]);
  await expect(page.locator('#auto-sound-source-progress')).toHaveCount(0);

  // Back to BHYND's, and to the free library again: nothing asked twice.
  await page.locator('#auto-sound-source-bhynd').click();
  await expect.poll(async () => (await placed(page)).map((e) => e.s.startsWith('user:'))).toEqual([false, false, false, false]);
  await page.locator('#auto-sound-source-free').click();
  await expect.poll(async () => (await placed(page)).map((e) => e.name)).toEqual(['Cash Register', 'Soft click', 'Soft click']);
  expect(asked).toHaveLength(1);

  // Undo puts the source back with its sounds.
  await page.locator('#timeline-undo-btn').click();
  await expect.poll(() => page.evaluate(() => window.__appState.soundSource)).toBe('bhynd');
  await expect.poll(async () => (await placed(page)).some((e) => e.s.startsWith('user:'))).toBe(false);
  await expect(page.locator('#auto-sound-source-bhynd')).toHaveAttribute('aria-selected', 'true');

  // The picks are kept (with the project), nothing-fits included.
  expect(await page.evaluate(() => Object.entries(window.__appState.soundPicks.free).map(([k, p]) => [k, p.kind]).sort()))
    .toEqual([['list-beats', 'free'], ['punchline@4600', 'none'], ['reveal@300', 'free']]);
  expect(errs).toEqual([]);
});

test('both: a BHYND or a free sound, whichever fits, and the plain accent where neither does', async ({ page }) => {
  const asked = await open(page, (body) => ({
    picks: [
      { key: by(body, 'cash register opening').key, kind: 'free', sound: free('f-cash', 'Cash Register') },
      { key: by(body, 'deep cinematic hit').key, kind: 'none' }
    ]
  }));
  const bhynd = await placed(page);
  await page.locator('#auto-sound-source-both').click();
  await expect.poll(async () => (await placed(page)).find((e) => e.t === 0.3)?.name, { timeout: 15000 }).toBe('Cash Register');
  expect(asked[0].source).toBe('both');
  expect(asked[0].moments.map((m) => m.key).sort()).toEqual(['punchline@4600', 'reveal@300']); // list beats keep the profile's sound
  const mixed = await placed(page);
  expect(mixed.map((e) => e.t)).toEqual([0.3, 2, 3, 4.6]);
  expect(mixed.filter((e) => e.t !== 0.3)).toEqual(bhynd.filter((e) => e.t !== 0.3)); // nothing fits: BHYND's, as before
});

test('a problem is said plainly, nothing wrong is placed, and Try again asks again', async ({ page }) => {
  let broken = true;
  const asked = await open(page, (body) => (broken ? 503 : { picks: body.moments.map((m) => ({ key: m.key, kind: 'free', sound: free(`f-${m.key}`, `Sound ${m.key}`) })) }));
  await page.locator('#auto-sound-source-free').click();
  await expect(page.locator('#auto-sound-source-problem')).toContainText('The free library is not set up on this server yet');
  expect(await placed(page)).toEqual([]); // silent, never BHYND's sounds by the back door
  expect(asked).toHaveLength(1);
  // Not asked again by itself, however often placing runs.
  await page.evaluate(() => window.__audioTimeline.regenerateAutoSoundEffects());
  await page.waitForTimeout(800);
  expect(asked).toHaveLength(1);

  broken = false;
  await page.locator('#auto-sound-source-retry').click();
  await expect.poll(async () => (await placed(page)).length, { timeout: 15000 }).toBe(4);
  await expect(page.locator('#auto-sound-source-problem')).toHaveCount(0);
  expect(asked).toHaveLength(2);
});
