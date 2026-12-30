// ELEVENLABS (V2.9.88) in the real editor. ElevenLabs itself is stood in for
// (it costs credits); the key, Media, placing, Undo and saving are real.
// The rules: backend/test_elevenlabs.js. Needs the backend for its uploads.
import { test, expect } from '@playwright/test';
import fs from 'fs';
import { showTool } from './helpers/dock.js';

const SOUND = fs.readFileSync(new URL('../../public/sounds/bh-camera-shutter.wav', import.meta.url));
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
const KEY = 'sk_test_only_1234';

async function open(page, { make = null, history = [], expressive = false, size = { width: 1440, height: 1000 } } = {}) {
  const sent = []; let used = 1500;
  await page.route('https://api.elevenlabs.io/**', async (route) => {
    const req = route.request(); const { pathname } = new URL(req.url());
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: cors });
    const json = (body, status = 200) => route.fulfill({ status, json: body, headers: cors });
    if (req.headers()['xi-api-key'] !== KEY) return json({ detail: { status: 'invalid_api_key', message: 'Invalid API key' } }, 401);
    if (pathname === '/v2/voices') return json({ has_more: false, voices: [{ voice_id: 'v-ada', name: 'Ada', labels: { accent: 'nigerian', gender: 'female' }, preview_url: 'https://samples.test/a.mp3' }, { voice_id: 'v-ben', name: 'Ben', labels: {} }] });
    if (pathname === '/v1/models') return json([{ model_id: 'eleven_multilingual_v2', name: 'Multilingual', can_do_text_to_speech: true, model_rates: { character_cost_multiplier: 1 } }, { model_id: 'fast', name: 'Fast', can_do_text_to_speech: true, model_rates: { character_cost_multiplier: 0.5 } }, ...(expressive ? [{ model_id: 'eleven_v4', name: 'Eleven v4', can_do_text_to_speech: true, model_rates: { character_cost_multiplier: 1 } }] : [])]);
    if (pathname === '/v1/user/subscription') return json({ tier: 'starter', character_limit: 40000, character_count: used });
    if (pathname === '/v1/history') return json({ history });
    const body = req.postDataJSON(); sent.push({ pathname, body });
    if (make) { const out = await make(sent.length); if (out) return json(out.body, out.status).catch(() => {}); }
    used += 40;
    if (pathname.startsWith('/v1/text-to-speech/')) {
      const letters = [...body.text];
      return json({ audio_base64: SOUND.toString('base64'), alignment: { characters: letters, character_start_times_seconds: letters.map((_, i) => i / 20), character_end_times_seconds: letters.map((_, i) => (i + 1) / 20) } });
    }
    return route.fulfill({ body: SOUND, contentType: 'audio/mpeg', headers: cors });
  });
  const ours = []; // everything sent to BHYND's own server
  page.on('request', (r) => { if (!r.url().includes('elevenlabs.io')) ours.push(`${r.url()} ${JSON.stringify(r.headers())} ${r.postDataBuffer()?.toString('latin1') || ''}`); });
  await page.setViewportSize(size);
  await page.goto('/?splash=0');
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 5);
  await page.evaluate(() => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(2); });
  return { sent, ours };
}
async function connect(page, prefix = 'eleven') {
  await page.locator(`#${prefix}-key`).fill(KEY);
  await page.locator(`#${prefix}-connect-go`).click();
  await expect(page.locator(`#${prefix}-credits`)).toHaveText('38,500 credits left');
}
const app = (page, key) => page.evaluate((k) => window.__appState[k], key);
const saved = (page) => page.evaluate(() => JSON.stringify({ ...localStorage }));

test('a key once, then a voice: placed, in Media with its word times, one Undo, and the key stays private', async ({ page }) => {
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  const { sent, ours } = await open(page);
  await showTool(page, 'Audio');
  // Nothing typed, then a wrong key: said in plain words, by the box.
  await page.locator('#eleven-connect-go').click();
  await expect(page.locator('#eleven-problem')).toHaveText('Paste your ElevenLabs key.');
  await page.locator('#eleven-key').fill('sk_wrong');
  await page.locator('#eleven-connect-go').click();
  await expect(page.locator('#eleven-problem')).toContainText('does not accept this key');
  await connect(page);
  await expect(page.locator('#eleven-voice option').first()).toHaveText('Ada (nigerian, female)');
  await page.locator('#eleven-go').click();
  await expect(page.locator('#eleven-problem')).toHaveText('Type what the voice should say.');
  await page.locator('#eleven-text').fill('He set up twelve cameras.');
  await expect(page.locator('#eleven-cost')).toHaveText('About 25 credits at the listed price. It can be less.');
  await page.locator('#eleven-model').selectOption('fast');
  await expect(page.locator('#eleven-cost')).toHaveText('About 13 credits at the listed price. It can be less.');
  await page.locator('#eleven-voice').selectOption('v-ben');
  const before = (await app(page, 'audioTracks')).length;
  await page.locator('#eleven-go').click();
  await expect(page.locator('#eleven-status')).toHaveText('On your video at 0:02, and in Media. It used about 13 credits.');
  expect(sent).toEqual([{ pathname: '/v1/text-to-speech/v-ben/with-timestamps', body: { text: 'He set up twelve cameras.', model_id: 'fast' } }]);
  const [track] = (await app(page, 'audioTracks')).slice(-1);
  expect(track.startTime).toBeCloseTo(2, 1);
  expect(track.assetId).toBeTruthy();
  expect(track.volume, 'a voice plays in full').toBe(1);
  await expect(page.locator('#eleven-status')).toBeInViewport();
  const [item] = await app(page, 'mediaLibrary');
  expect(item).toMatchObject({ kind: 'audio', role: 'music', madeWith: 'elevenlabs', assetId: track.assetId });
  expect(item.voiceWords.map((w) => w.word)).toEqual(['He', 'set', 'up', 'twelve', 'cameras.']);
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await app(page, 'audioTracks')).length).toBe(before);
  // Paid for, so Undo does not throw it away.
  expect((await app(page, 'mediaLibrary')).length).toBe(1);
  // The key: not in the project, not on this device, not sent to our server.
  expect(await page.evaluate(() => JSON.stringify(window.__appState))).not.toContain(KEY);
  expect(await saved(page)).not.toContain(KEY);
  expect(ours.filter((r) => r.includes(KEY))).toEqual([]);
  expect(errs).toEqual([]);
});

test('a script with notes in brackets goes to a voice that follows them, never one that reads them out', async ({ page }) => {
  const { sent } = await open(page, { expressive: true });
  await showTool(page, 'Audio');
  await connect(page);
  await expect(page.locator('#eleven-model')).toHaveValue('eleven_v4');
  await page.locator('[data-voice-note="thoughtful"]').click();
  await page.keyboard.type('Nobody knew.');
  await page.locator('[data-voice-note="brief pause"]').click();
  await page.keyboard.type('Then, in 1878, one man did.');
  const script = '[thoughtful] Nobody knew. [brief pause] Then, in 1878, one man did.';
  await expect(page.locator('#eleven-text')).toHaveValue(script);
  await expect(page.locator('#eleven-switched')).toHaveCount(0);
  await page.locator('#eleven-model').selectOption('fast');
  await expect(page.locator('#eleven-switched')).toHaveText('Fast would read your [notes] out loud, so Eleven v4 reads this one.');
  await page.locator('#eleven-go').click();
  await expect(page.locator('#eleven-status')).toContainText('On your video');
  expect(sent[0].body).toEqual({ text: script, model_id: 'eleven_v4' });
  const [item] = await app(page, 'mediaLibrary');
  expect(item.name).toBe('Voice - Nobody knew. Then, in 1878, one man….mp3');
  expect(item.voiceWords.map((w) => w.word).join(' ')).toBe('Nobody knew. Then, in 1878, one man did.');
});

test('what it really costs, and a name said another way than it is written', async ({ page }) => {
  const history = [{ model_id: 'eleven_v4', source: 'TTS', text: null, dialogue: [{ text: 'x'.repeat(1105) }], character_count_change_from: 1219, character_count_change_to: 1661 }];
  const { sent } = await open(page, { expressive: true, history });
  await showTool(page, 'Audio');
  await connect(page);
  await page.locator('#eleven-text').fill('Siobhan made this with bhYnd.');
  await expect(page.locator('#eleven-say-used')).toHaveText('“bhYnd” is said “behind”.');
  await expect(page.locator('#eleven-cost')).toHaveText('About 12 credits, at what your account has been paying.');
  await page.locator('#eleven-say-toggle').click();
  await page.locator('#eleven-say-add').click();
  const row = page.locator('[data-say-row="1"]');
  await row.getByLabel('Written').fill('Siobhan');
  await row.getByLabel('Said like').fill('shi-vawn');
  await page.locator('#eleven-say-toggle').click();
  await expect(page.locator('#eleven-say-used')).toContainText('“Siobhan” is said “shi-vawn”');
  await page.locator('#eleven-go').click();
  await expect(page.locator('#eleven-status')).toContainText('On your video');
  expect(sent[0].body.text).toBe('shi-vawn made this with behind.');
  const [item] = await app(page, 'mediaLibrary');
  expect(item.voiceWords.map((w) => w.word)).toEqual(['Siobhan', 'made', 'this', 'with', 'bhYnd.']);
  expect(item.name).toContain('Siobhan made this with bhYnd');
  expect(await saved(page), 'kept for the next video').toContain('shi-vawn');
});

test('remembered on this device only when asked, and Disconnect forgets it', async ({ page }) => {
  await open(page);
  await showTool(page, 'Audio');
  await page.locator('#eleven-remember').check();
  await connect(page);
  expect(await saved(page)).toContain(KEY);
  await page.reload();
  // Autosaved already or not: the project is back by itself, or the demo is opened again.
  const demo = page.getByText('Try Demo Video');
  await expect.poll(async () => (await demo.isVisible()) || page.evaluate(() => document.getElementById('preview-video')?.duration > 5)).toBe(true);
  if (await demo.isVisible()) await demo.click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 5);
  await showTool(page, 'Audio');
  await expect(page.locator('#eleven-credits')).toHaveText('38,500 credits left');
  await page.locator('#eleven-disconnect').click();
  await expect(page.locator('#eleven-key')).toHaveValue('');
  expect(await saved(page)).not.toContain(KEY);
});

test('a refusal keeps what was typed, Stop stops, and music is placed on the Audio lane', async ({ page }) => {
  let release; const held = new Promise((r) => { release = r; });
  const { sent } = await open(page, { make: async (n) => (n === 1 ? { status: 401, body: { detail: { status: 'quota_exceeded', message: 'x' } } } : n === 2 ? held : null) });
  await showTool(page, 'Audio');
  await connect(page);
  await page.locator('#eleven-kind-music').click();
  await page.locator('#eleven-text').fill('Quiet piano');
  await page.locator('#eleven-seconds').selectOption('45');
  await page.locator('#eleven-go').click();
  await expect(page.locator('#eleven-problem')).toContainText('does not have enough credits');
  await expect(page.locator('#eleven-text')).toHaveValue('Quiet piano');
  await page.locator('#eleven-go').click();
  await page.locator('#eleven-stop').click();
  await expect(page.locator('#eleven-status')).toContainText('Stopped.');
  expect(sent.length, 'Stop does not start another one').toBe(2);
  release(null);
  expect((await app(page, 'mediaLibrary') || []).length).toBe(0);
  await page.locator('#eleven-go').click();
  await expect(page.locator('#eleven-status')).toContainText('On your video at 0:02');
  expect(sent[2]).toEqual({ pathname: '/v1/music', body: { prompt: 'Quiet piano', music_length_ms: 45000, force_instrumental: true } });
  const [music] = await app(page, 'audioTracks');
  expect(music.volume, 'music goes under a voice').toBe(0.5);
});

test('the sound library makes one too, and it goes where the panel was opened for', async ({ page }) => {
  const { sent } = await open(page);
  await page.locator('#timeline-add-sfx-btn').click();
  await page.locator('#sound-source-make').click();
  await connect(page, 'eleven-lib');
  await page.locator('#eleven-lib-text').fill('Old camera shutter');
  await page.locator('#eleven-lib-seconds').selectOption('1');
  const before = (await app(page, 'soundEvents')).length;
  await page.locator('#eleven-lib-go').click();
  await expect.poll(async () => (await app(page, 'soundEvents')).length).toBe(before + 1);
  await expect(page.locator('#sound-library-close')).toHaveCount(0);
  expect(sent[0]).toEqual({ pathname: '/v1/sound-generation', body: { text: 'Old camera shutter', duration_seconds: 1 } });
  const sound = (await app(page, 'soundEvents')).find((e) => /Old camera/.test(e.userSound?.name || ''));
  expect(sound.startTime).toBeCloseTo(2, 1);
  expect((await app(page, 'mediaLibrary'))[0].role).toBe('sfx');
});

test.describe('on a phone', () => {
  test.use({ hasTouch: true, isMobile: true });
  test('it fits, and a voice can be made', async ({ page }) => {
    await open(page, { size: { width: 390, height: 844 } });
    await showTool(page, 'Audio');
    await connect(page);
    await page.locator('#eleven-text').fill('Hello there.');
    await page.locator('#eleven-go').click();
    await expect(page.locator('#eleven-status')).toContainText('On your video');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
