/** The free sound library's rules (shared/freeSounds.js) and the file relay (controllers/freeSoundController.js). */
import assert from 'assert';
import { freeSoundSearchUrl, readFreeSounds, isFreeSoundFile, soundWords, fitFreeSound } from '../shared/freeSounds.js';
import { serveFreeSound } from './controllers/freeSoundController.js';

const url = new URL(freeSoundSearchUrl('  camera & shutter '));
assert.strictEqual(url.searchParams.get('q'), 'camera & shutter');
assert.strictEqual(url.searchParams.get('license'), 'cc0,pdm', 'Only sounds that need no credit are asked for');

const row = (over) => ({ id: 'a', title: 'Camera_Shutter.wav', creator: 'x', license: 'cc0', url: 'https://cdn.freesound.org/previews/1/1-hq.mp3', duration: 850, foreign_landing_url: 'https://freesound.org/s/1', ...over });
const read = readFreeSounds({ results: [row(), row({ id: 'dup' }), row({ id: 'by', license: 'by', url: 'https://cdn.freesound.org/2.mp3' }), row({ id: 'long', duration: 60000, url: 'https://cdn.freesound.org/3.mp3' }), row({ id: 'host', url: 'https://example.com/a.mp3' }), null] });
assert.deepStrictEqual(read.map((s) => s.id), ['a'], 'Credit-needed, long, repeated and unknown-host sounds are left out');
assert.strictEqual(read[0].name, 'Camera Shutter');
assert.strictEqual(read[0].seconds, 0.85);
assert.deepStrictEqual(readFreeSounds({}), []);

for (const bad of ['http://cdn.freesound.org/a.mp3', 'https://cdn.freesound.org.evil.com/a', 'https://evil.com/?cdn.freesound.org', 'https://cdn.freesound.org@evil.com/a', 'https://cdn.freesound.org:8443/a', 'file:///etc/passwd', '']) {
  assert.ok(!isFreeSoundFile(bad), `not fetched: ${bad}`);
}

assert.deepStrictEqual(soundWords(['So', 'the', 'camera,', "it's", '5', 'Camera', 'money!']), ['camera', 'money'], 'Only words that could make a noise');

const rate = 1000;
const loud = new Float32Array(1000).fill(0).map((_, i) => (i < 400 ? 0 : (i % 2 ? 0.9 : -0.9)));
const quiet = loud.map((v) => v * 0.1);
const fitLoud = fitFreeSound(loud, rate);
const fitQuiet = fitFreeSound(quiet, rate);
assert.ok(Math.abs(fitLoud.trimStart - 0.395) < 0.002, 'Silence before the sound is skipped');
assert.ok(Math.abs(fitLoud.volume - 0.07) < 0.011 && fitQuiet.volume > fitLoud.volume * 5, 'A loud recording is turned down, a quiet one is not');
assert.deepStrictEqual(fitFreeSound(new Float32Array(10), rate), { trimStart: 0, volume: 0.5 });

const call = async (address, answer) => {
  const out = { status: 200, body: null };
  const res = { status(s) { out.status = s; return this; }, json(b) { out.body = b; return this; }, set() { return this; }, send(b) { out.body = b; return this; } };
  let asked = 0;
  await serveFreeSound({ query: { url: address }, ip: 't' }, res, null, async (_, opts) => { asked++; assert.strictEqual(opts.redirect, 'manual'); return answer(); });
  return { ...out, asked };
};
const good = 'https://cdn.freesound.org/a.mp3';
const mp3 = { headers: { 'content-type': 'audio/mpeg' } };
assert.strictEqual((await call(good, () => new Response('abc', mp3))).body.toString(), 'abc');
const refused = await call('https://evil.com/a.mp3', () => new Response('x'));
assert.deepStrictEqual([refused.status, refused.asked], [400, 0], 'Another host is never contacted');
assert.strictEqual((await call(good, () => new Response('<html>', { headers: { 'content-type': 'text/html' } }))).status, 502);
assert.strictEqual((await call(good, () => new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/' } }))).status, 502, 'A redirect is not followed');
assert.strictEqual((await call(good, () => new Response(new Uint8Array(13 * 1024 * 1024), mp3))).status, 502, 'Too large is refused');
console.log('✓ Free sounds: no-credit licences only, safe hosts only, silence skipped, level matched');
