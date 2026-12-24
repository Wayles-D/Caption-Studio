/** Automatic sounds from the free library, alone or with BHYND's (V2.9.57): services/soundChoiceService.js and its route. */
import assert from 'assert';
import { chooseFromSource, wordingsFor } from './services/soundChoiceService.js';
import { chooseSounds } from './controllers/soundChoiceController.js';
import { pickRequestMoment, momentPickKey, isUsablePick, soundSourceOf } from '../shared/soundSource.js';

const sound = (id, name, seconds = 0.8, tags = []) => ({ id, name, by: 'x', seconds, file: `https://cdn.freesound.org/${id}.mp3`, page: null, tags });
const library = {
  'cash register opening': [sound('c1', 'Cash Register', 1.2, ['cash', 'register']), sound('c2', 'Till drawer', 0.9), sound('c3', 'Shop ambience', 14)],
  'short soft click': [sound('k1', 'Soft click', 0.1), sound('k2', 'Long click loop', 9), sound('k3', 'Mouse click', 0.2)],
  'deep cinematic hit': []
};
const search = async (q) => library[q] || [];
const moment = (over) => ({ key: 'reveal@1200', type: 'reveal', wanted: 'cash register opening', spoken: 'money', line: 'every [dollar] you make', category: 'impact', ...over });

// What the model is shown, and what comes back of its answer.
{
  let shown = '';
  const ask = async (text) => {
    shown = text;
    return { choices: [{ moment: 0, sound: 'free-1', fit: 'exact' }, { moment: 1, sound: 'free-1', fit: 'suits' }, { moment: 1, sound: 'free-2', fit: 'exact' }] };
  };
  const { picks } = await chooseFromSource('free', [moment(), moment({ key: 'list-beats', list: true, type: 'list beats', wanted: '', spoken: 'one, two', line: 'one, two' }), moment({ key: 'x@1', wanted: 'deep cinematic hit' })], { search, ask });
  assert.ok(shown.includes('every [dollar] you make'), 'The spoken line is shown');
  assert.ok(shown.includes('free-1 | Cash Register, 1.2s: a free recording; tagged cash, register'), 'A free sound is described by its name, length and tags');
  assert.ok(!shown.includes('Shop ambience'), 'A long recording is not offered when shorter ones were found');
  assert.ok(shown.includes('LIST BEATS') && shown.includes('Soft click') && !shown.includes('Long click loop'), 'List beats are asked for short sounds');
  assert.ok(shown.split('\n').filter((l) => l.startsWith('   ')).every((l) => l.startsWith('   free-')), 'The free library alone offers no BHYND sound');
  const byKey = Object.fromEntries(picks.map((p) => [p.key, p]));
  assert.deepStrictEqual([byKey['reveal@1200'].kind, byKey['reveal@1200'].sound.id], ['free', 'c1']);
  assert.deepStrictEqual([byKey['list-beats'].kind, byKey['list-beats'].sound.id], ['free', 'k1'], 'The first answer for a moment is the one kept');
  assert.strictEqual(byKey['x@1'].kind, 'none', 'A moment with nothing found is silent, and not even asked about');
  assert.strictEqual(shown.split('\n').filter((l) => /^\d+\./.test(l)).length, 2);
}

// A wording the library has nothing for: shorter runs of the same words are tried.
{
  assert.deepStrictEqual(wordingsFor('sharp cinematic hit'), ['sharp cinematic hit', 'cinematic hit', 'hit', 'sharp cinematic']);
  assert.deepStrictEqual(wordingsFor('whoosh'), ['whoosh']);
  assert.deepStrictEqual(wordingsFor('a hit'), ['a hit', 'hit'], 'A word too short to name a sound is not searched alone');
  const searched = [];
  const narrow = async (q) => { searched.push(q); return q === 'cinematic hit' ? [sound('h1', 'Low impact'), sound('h2', 'Hit'), sound('h3', 'Boom')] : []; };
  let shown = '';
  const { picks } = await chooseFromSource('free', [moment({ wanted: 'sharp cinematic hit' })], { search: narrow, ask: async (t) => { shown = t; return { choices: [{ moment: 0, sound: 'free-1', fit: 'exact' }] }; } });
  assert.deepStrictEqual(searched, ['sharp cinematic hit', 'cinematic hit'], 'The words that name the sound first; stops once enough is found');
  assert.ok(shown.includes('Low impact') && shown.includes('asked for: sharp cinematic hit'));
  assert.strictEqual(picks[0].sound.id, 'h1');
  // The asked-for wording's own finds come first.
  const mixed = async (q) => (q === 'cash register' ? [sound('r1', 'Register')] : q === 'cash register opening' ? [sound('c1', 'Cash Register')] : []);
  const seen = [];
  await chooseFromSource('free', [moment()], { search: mixed, ask: async (t) => { seen.push(t); return { choices: [] }; } });
  assert.ok(seen[0].indexOf('Cash Register') < seen[0].indexOf('| Register'));
}

// "none", and an id it made up, both mean nothing fits.
{
  const ask = async () => ({ choices: [{ moment: 0, sound: 'free-1', fit: 'none' }, { moment: 1, sound: 'free-9', fit: 'exact' }] });
  const { picks } = await chooseFromSource('free', [moment(), moment({ key: 'b@2' })], { search, ask });
  assert.deepStrictEqual(picks.map((p) => p.kind), ['none', 'none']);
}

// Both: BHYND's closest sounds beside the free ones, either may be taken.
{
  let shown = '';
  const ask = async (text) => { shown = text; return { choices: [{ moment: 0, sound: shown.match(/^ {3}([a-z0-9-]+) \| /m)[1], fit: 'exact' }, { moment: 1, sound: 'free-2', fit: 'suits' }] }; };
  const { picks } = await chooseFromSource('both', [moment(), moment({ key: 'b@2' })], { search, ask });
  const offered = shown.split('\n').filter((l) => l.startsWith('   '));
  assert.ok(offered.some((l) => l.startsWith('   free-')) && offered.some((l) => !l.startsWith('   free-')), 'Both libraries are offered');
  assert.strictEqual(offered.filter((l) => l.startsWith('   free-')).length, 4, 'Up to three free sounds a moment: here the two short ones found');
  assert.strictEqual(picks[0].kind, 'bhynd');
  assert.ok(!picks[0].soundId.startsWith('free-'));
  assert.deepStrictEqual([picks[1].kind, picks[1].sound.id], ['free', 'c2']);
}

// No key: said plainly, instead of every moment silently going quiet.
{
  const noKey = async () => { throw Object.assign(new Error('no key'), { code: 'no_key' }); };
  await assert.rejects(chooseFromSource('free', [moment()], { search: noKey, ask: async () => assert.fail('not asked') }), (err) => err.code === 'no_key');
  // With both, BHYND's sounds are still there to choose from.
  const { picks } = await chooseFromSource('both', [moment()], { search: noKey, ask: async (t) => ({ choices: [{ moment: 0, sound: t.match(/^ {3}([a-z0-9-]+) \| /m)[1], fit: 'suits' }] }) });
  assert.strictEqual(picks[0].kind, 'bhynd');
}

// What arrives from a page is cut to size.
{
  const m = pickRequestMoment({ key: 'k', wanted: 'A'.repeat(200), line: 'x\u0000y', list: 'yes' });
  assert.strictEqual(m.wanted.length, 60);
  assert.strictEqual(m.line, 'x y');
  assert.strictEqual(m.list, false);
  assert.strictEqual(pickRequestMoment({ wanted: 'no key' }), null);
  assert.strictEqual(pickRequestMoment({ key: 'l', list: true }).wanted, 'short soft click');
  assert.strictEqual(momentPickKey({ type: 'reveal', timestamp: 1.2004 }), 'reveal@1200');
  assert.strictEqual(momentPickKey({ type: 'reveal' }), null);
  assert.ok(isUsablePick({ kind: 'none' }) && isUsablePick({ kind: 'free', soundId: 'user:a' }) && !isUsablePick({ kind: 'free' }));
  assert.deepStrictEqual([soundSourceOf('free'), soundSourceOf('both'), soundSourceOf('nonsense'), soundSourceOf(undefined)], ['free', 'both', 'bhynd', 'bhynd']);
}

// The route: plain words for every failure.
{
  const call = async (body, choose) => {
    const out = { status: 200 };
    await chooseSounds({ body, ip: `ip-${Math.random()}` }, { status(s) { out.status = s; return this; }, json(b) { out.body = b; return this; } }, null, choose);
    return out;
  };
  assert.strictEqual((await call({ source: 'bhynd', moments: [] })).status, 400);
  assert.strictEqual((await call({ source: 'free' })).status, 400);
  assert.deepStrictEqual((await call({ source: 'free', moments: [] }, async () => ({ picks: [] }))).body, { picks: [] });
  const failing = (code) => async () => { throw Object.assign(new Error('Groq API returned status 500: {"error"}'), { code }); };
  const noKey = await call({ source: 'free', moments: [] }, failing('no_key'));
  assert.strictEqual(noKey.status, 503);
  assert.ok(/free library is not set up/.test(noKey.body.message));
  const broken = await call({ source: 'free', moments: [] }, failing(undefined));
  assert.strictEqual(broken.status, 502);
  assert.ok(!/Groq|status|error"/.test(broken.body.message), 'No server wording reaches the page');
}

console.log('✓ Sound choice: free library alone or with BHYND, silent when nothing fits, plain errors');
