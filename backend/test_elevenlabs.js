/**
 * ELEVENLABS (V2.9.88): the requests BHYND makes, what it reads from the
 * answers, and the words for every refusal (shared/elevenLabs.js).
 */
import assert from 'assert';
import * as el from '../shared/elevenLabs.js';

let checks = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); checks += 1; };
const ok = (c, m) => { assert.ok(c, m); checks += 1; };
console.log('--- ElevenLabs ---');

// Keys
eq(el.keyProblem('sk_0123456789abcdef'), null, 'a key');
eq(el.keyProblem('  sk_0123456789abcdef\n'), null, 'the space around a pasted key does not matter');
for (const bad of ['', '   ', null, undefined, 'sk_01 23', 'sk_“smart”', 'x'.repeat(301)]) ok(typeof el.keyProblem(bad) === 'string', `not a key: ${bad}`);

// Text
for (const kind of el.MAKE_KINDS) {
  ok(el.textProblem(kind, '  '), `${kind}: nothing typed`);
  eq(el.textProblem(kind, 'x'.repeat(el.LIMITS[kind].chars)), null, `${kind}: as long as it may be`);
  ok(/^That is 1 characters too long/.test(el.textProblem(kind, 'x'.repeat(el.LIMITS[kind].chars + 1))), `${kind}: one over`);
}
eq(el.textProblem('voice', 'x'.repeat(9000), 10000), null, 'a model that takes more');

// Requests
eq(el.makeRequest('voice', { text: ' Hello. ', voiceId: 'v1', modelId: 'm1', speed: 1 }),
  { path: '/v1/text-to-speech/v1/with-timestamps?output_format=mp3_44100_128', body: { text: 'Hello.', model_id: 'm1' } }, 'a voice');
eq(el.makeRequest('voice', { text: 'a', voiceId: 'v1', steady: true }).body.voice_settings, { stability: 0.72, similarity_boost: 0.8, style: 0, use_speaker_boost: true }, 'a steady voice');
eq(el.makeRequest('voice', { text: 'a', voiceId: 'v1', modelId: 'eleven_v3', speed: 1.1, steady: true }).body.voice_settings, { speed: 1.1, stability: 1 }, 'steady on a v3 model, with a speed');
eq(el.makeRequest('voice', { text: 'a', voiceId: 'v1', speed: 9 }).body, { text: 'a', model_id: 'eleven_multilingual_v2', voice_settings: { speed: 1.2 } }, 'the usual model, and speed inside its limits');
ok(!/\/\.\.\//.test(el.makeRequest('voice', { text: 'a', voiceId: '../../user' }).path), 'a voice id cannot reach another address');
eq(el.makeRequest('sfx', { text: 'pop', seconds: '' }).body, { text: 'pop' }, 'a sound whose length is left to them');
eq(el.makeRequest('sfx', { text: 'pop', seconds: 99 }).body.duration_seconds, 30, 'never longer than they make');
eq(el.makeRequest('music', { text: 'calm', seconds: 30 }).body, { prompt: 'calm', music_length_ms: 30000, force_instrumental: true }, 'music without singing');
eq(el.makeRequest('music', { text: 'calm', seconds: 1, singing: true }).body, { prompt: 'calm', music_length_ms: 10000, force_instrumental: false }, 'music that may have it');

// Answers
eq(el.readVoices({ voices: [{ voice_id: 'a', name: 'Ada', labels: { accent: 'nigerian', gender: 'female', age: 'middle_aged' }, preview_url: 'https://x/y.mp3' }, { voice_id: 'b', name: 'Ben', preview_url: 'javascript:1' }, { name: 'none' }, null] }),
  [{ id: 'a', name: 'Ada', about: 'nigerian, female, middle aged', sample: 'https://x/y.mp3' }, { id: 'b', name: 'Ben', about: '', sample: null }], 'voices');
const models = el.readModels([{ model_id: 'fast', name: 'Fast', can_do_text_to_speech: true, model_rates: { character_cost_multiplier: 0.5 }, maximum_text_length_per_request: 40000 },
  { model_id: 'sts', can_do_text_to_speech: false }, { model_id: 'eleven_multilingual_v2', name: 'Multilingual', can_do_text_to_speech: true, model_rates: { character_cost_multiplier: 1 } }]);
eq(models.map((m) => [m.id, m.cost, m.limit]), [['eleven_multilingual_v2', 1, 5000], ['fast', 0.5, 40000]], 'speaking models only, the usual one first');
eq(el.readModels(['eleven_multilingual_v2', 'x', 'eleven_v3', 'eleven_v4'].map((model_id) => ({ model_id, can_do_text_to_speech: true }))).map((m) => m.id), ['eleven_v4', 'eleven_v3', 'eleven_multilingual_v2', 'x'], 'the best first');

// Notes to the voice
const SCRIPT = '[thoughtful, intriguing]\n\nFor centuries… nobody knew.\n\n[brief pause]\n\nThen, in 1878.';
eq([el.hasNotes(SCRIPT), el.hasNotes('plain'), el.hasNotes('[ ]'), el.hasNotes('a ] b ['), el.hasNotes(null)], [true, false, false, false, false], 'which scripts have notes');
const [old, v3, v4t] = [{ id: 'eleven_multilingual_v2' }, { id: 'eleven_v3' }, { id: 'eleven_v4_turbo' }];
eq([el.modelFor(SCRIPT, old, [old, v3]), el.modelFor('plain', old, [old, v3]), el.modelFor(SCRIPT, v4t, [v3, v4t]), el.modelFor(SCRIPT, old, [old]), el.modelFor('a', undefined, [])], [v3, old, v4t, null, null], 'never read out loud');
eq(el.nameFor('voice', SCRIPT), 'Voice - For centuries… nobody knew. Then,…', 'not in its name');
eq([el.voiceCost(' abc ', models[1]), el.voiceCost('abc', { cost: null }), el.voiceCost('abc', undefined)], [2, null, null], 'about what it costs');
for (const junk of [null, {}, [], 'x', { voices: 'x' }]) { eq(el.readVoices(junk), [], 'no voices'); eq(el.readModels(junk), [], 'no models'); eq(el.readCredits(junk), null, 'no credits'); }
eq(el.readCredits({ character_limit: 40000, character_count: 1500, tier: 'starter' }), { left: 38500, total: 40000, free: false }, 'credits');
eq(el.readCredits({ character_limit: 10, character_count: 15, tier: 'free' }).left, 0, 'never less than none');

const has = (left) => ({ left, total: 40000, free: false });
eq(el.creditsAfter(has(40000), has(39057), 943), { credits: has(39057), spent: 943 }, 'counted at once');
eq(el.creditsAfter(has(40000), has(40000), 943), { credits: has(39057), spent: 943 }, 'counted late: the price is taken off');
eq(el.creditsAfter(has(39057), has(40000), 57), { credits: has(39000), spent: 57 }, 'twice, both late');
eq(el.creditsAfter(has(40000), has(39900), null), { credits: has(39900), spent: 100 }, 'no price known: what was counted');
eq(el.creditsAfter(has(40000), has(40000), null), { credits: has(40000), spent: null }, 'nor that: nothing is claimed');
eq(el.creditsAfter(null, null, 5), { credits: null, spent: 5 }, 'a key that may not read credits');
eq(el.creditsAfter(has(10), has(10), 50).credits.left, 0, 'never less than none');

// Words from letters
const said = 'He set\nup "12" cameras.'; const letters = [...said];
const words = el.wordsFromLetters({ characters: letters, character_start_times_seconds: letters.map((_, i) => i / 10), character_end_times_seconds: letters.map((_, i) => (i + 1) / 10) });
eq(words.map((w) => w.word), ['He', 'set', 'up', '"12"', 'cameras.'], 'words');
eq([words[0].start, words[0].end, words[4].start, words[4].end], [0, 0.2, 1.5, 2.3], 'and when');
const noted = [...SCRIPT]; const at = noted.map((_, i) => i);
eq(el.wordsFromLetters({ characters: noted, character_start_times_seconds: at, character_end_times_seconds: at.map((i) => i + 1) }).map((w) => w.word), ['For', 'centuries…', 'nobody', 'knew.', 'Then,', 'in', '1878.'], 'notes are not words');
const loose = [...'a [b c']; eq(el.wordsFromLetters({ characters: loose, character_start_times_seconds: loose.map(() => 0), character_end_times_seconds: loose.map(() => 1) }).map((w) => w.word), ['a', '[b', 'c'], 'a bracket left open is just typing');
for (const junk of [null, {}, { characters: ['a'] }]) eq(el.wordsFromLetters(junk), [], 'no times');

// What a letter really costs (V2.9.95): the account's own voices, not the listed price
const made = (model_id, letters, from, to, more = {}) => ({ model_id, source: 'TTS', text: null, dialogue: [{ text: 'x'.repeat(letters) }], character_count_change_from: from, character_count_change_to: to, ...more });
const history = { history: [made('eleven_v4', 1105, 1219, 1661), made('eleven_v4', 1103, 0, 1103), made('fast', 100, 0, 50, { text: 'y'.repeat(100), dialogue: null }), made('other', 10, 0, 90), made('sound', 100, 0, 200, { source: 'SFX' }), null] };
eq(el.readRates(history), { eleven_v4: 0.4, fast: 0.5 }, 'the newest voice of each model; nothing from a few letters, or a sound');
const priced = el.withRates([{ id: 'eleven_v4', cost: 1 }, { id: 'eleven_v3', cost: 1 }], el.readRates(history));
eq(priced, [{ id: 'eleven_v4', cost: 0.4, sure: true }, { id: 'eleven_v3', cost: 1 }], 'in place of the listed price, where known');
eq(el.voiceCost('x'.repeat(1105), priced[0]), 442, 'exactly what was charged');
eq([el.costOfNewest(history, { text: 'x'.repeat(1105), modelId: 'eleven_v4' }), el.costOfNewest(history, { text: 'x', modelId: 'eleven_v4' }), el.costOfNewest(null, { text: 'x', modelId: 'a' })], [442, null, null], 'the one just made, only if it is that one');
for (const junk of [null, {}, [], { history: 'x' }, { history: [{}] }]) eq(el.readRates(junk), {}, 'no rates');

// Names said another way (V2.9.95)
const names = [{ word: 'bhYnd', say: 'behind' }, { word: 'Siobhan', say: 'shi-vawn' }, { word: 'Siobhan Roy', say: 'shi vawn roy' }, { word: 'C++', say: 'see plus plus' }, { word: '', say: 'x' }, { word: 'y', say: '' }];
const say2 = (t) => el.asSaid(t, names).text;
eq(say2('We built BHYND. bhYnd’s here.'), 'We built behind. behind’s here.', 'however it is capitalised, and with an ending');
eq(say2('[like bhYnd] abhynd bhyndy'), '[like bhYnd] abhynd bhyndy', 'never in a note, or inside another word');
eq([say2('Siobhan Roy and Siobhan'), say2('C++ $& y')], ['shi vawn roy and shi-vawn', 'see plus plus $& y'], 'the longer name first, and any sign in one');
eq(el.asSaid(' plain ', []), { text: 'plain', spans: [] }, 'no names');
const back = (t) => { const { text, spans } = el.asSaid(t, names); const l = [...text]; return el.wordsFromLetters(el.asWritten({ characters: l, character_start_times_seconds: l.map((_, i) => i), character_end_times_seconds: l.map((_, i) => i + 1) }, spans)); };
const heard = back('[warm] Siobhan Roy, use BHYND. Now.');
eq(heard.map((w) => w.word), ['Siobhan', 'Roy,', 'use', 'BHYND.', 'Now.'], 'written back as typed');
eq([heard[0].start, heard[2].start, heard[3].start, Math.round(heard[3].end), heard[4].start], [7, 21, 25, 32, 33], 'each still when it is said');
eq(el.asWritten({ characters: ['a'] }, [{ from: 0, to: 1, was: 'b' }]), { characters: ['a'] }, 'no times: left alone');
eq(el.SAY_AS_FIRST[0].say, 'behind', 'the app itself, from the start');

// Names
eq(el.nameFor('voice', 'What / is: "this"?'), 'Voice - What is this', 'safe as a file name');
ok(el.nameFor('music', 'word '.repeat(50)).length < 50, 'and short');

// Refusals: each says something of its own, never code
const say = (status, code, message = 'x') => el.elevenError(status, { detail: { status: code, message } });
const all = [say(401, 'invalid_api_key'), say(401, 'missing_permissions'), say(401, 'quota_exceeded'), say(402, 'paid_plan_required'), say(404, 'voice_not_found'), say(401, 'detected_unusual_activity'), say(429, 'too_many_concurrent_requests'), say(503, '')];
eq(new Set(all).size, all.length, 'eight different refusals');
ok(all.every((m) => /^[A-Z].*\.$/.test(m) && !/_|undefined|\[object/.test(m)), 'in plain words');
eq(el.elevenError(400, { detail: { message: 'Text is empty' } }), 'ElevenLabs said: Text is empty', 'their own words when nothing else fits');
eq(el.elevenError(422, { detail: [{ msg: 'Too short' }] }), 'ElevenLabs said: Too short', 'or the first of a list');
ok(/could not make this/.test(el.elevenError(400, null)), 'nothing said at all');
console.log(`✅ ${checks} checks passed`);
