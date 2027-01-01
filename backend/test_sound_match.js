/** Matching sounds to what is said (shared/soundMatch.js) and the choosing request (keywordAnalysisService.js chooseSounds). */
import assert from 'assert';
import { searchSounds, shortlistSounds, fitsRun, SHORTLIST_SIZE } from '../shared/soundMatch.js';
import { chooseSounds, resolveEventTimestamps } from './services/keywordAnalysisService.js';

// What an editor would type, and a sound that must be the first answer.
const first = {
  'cash register opening': ['object-coin', 'success-cash'], 'camera shutter click': ['camera-shutter', 'camera-shutter-phone'],
  'keyboard typing': ['device-typing'], 'page turning': ['paper-page-turn'], 'sad trombone': ['comedy-fail'],
  'clock ticking fast': ['tension-tick', 'tension-countdown'], 'coins dropping': ['object-coin'], heartbeat: ['tension-heartbeat'], 'robot voice': ['scifi-robot'],
  'door unlocking': ['ui-unlock', 'success-unlock'], 'phone notification': ['ui-notification', 'device-phone-vibrate'], 'light switch': ['electric-switch-click', 'electric-switch']
};
for (const [asked, right] of Object.entries(first)) {
  const [best] = searchSounds(asked);
  assert.ok(right.includes(best?.sound.id), `"${asked}" finds ${right[0]} (got ${best?.sound.id})`);
}
assert.deepStrictEqual(searchSounds('the of a'), []);
for (const q of ['pop', 'soft pop', 'text appearing']) assert.ok(!searchSounds(q, { limit: 50 }).some(({ sound }) => sound.id === 'pop' || sound.family === 'pop'), `"${q}" never brings back a pop by itself`);
assert.ok(searchSounds('cinematic boom', { run: true, limit: 50 }).every(({ sound }) => fitsRun(sound)), 'Several words in a row get only short, dry sounds');

const words = 'So every dollar you make goes back into rain and new gear for the first shoot'.split(' ').map((word, i) => ({ word, start: i * 0.4, end: i * 0.4 + 0.3 }));
const events = resolveEventTimestamps([
  { type: 'keyword', words: [2], soundCategory: 'emphasis', sound: 'Cash register <b>opening</b>!', intensity: 0.9 },
  { type: 'emphasis', words: [8], soundCategory: 'tension', sound: 'rain falling', intensity: 0.8 },
  { type: 'entity', words: [11], soundCategory: 'ui', sound: 'camera shutter', intensity: 0.7 },
  { type: 'list_item', words: [14], soundCategory: 'ui', sound: 'dry tick', intensity: 0.7 }
], words, { allowSoundId: true });
assert.strictEqual(events[0].soundWanted, 'cash register b opening b', 'Its words are kept as words, never markup');
const options = shortlistSounds(events[0]);
assert.ok(options.length <= SHORTLIST_SIZE && options.some((s) => /coin|cash/.test(s.id)) && options.some((s) => s.id === 'micro-tick-sharp'), 'The literal sound and a plain accent are both offered');

let sent = '';
const chosen = await chooseSounds(events, words, async (text) => {
  sent = text;
  return { choices: [
    { moment: 0, sound: 'object-coin', fit: 'exact' }, { moment: 1, sound: 'tension-pulse', fit: 'none' },
    { moment: 2, sound: 'cinematic-title', fit: 'suits' }, { moment: 9, sound: 'object-coin', fit: 'exact' }, null
  ] };
});
assert.ok(sent.includes('So every [dollar] you make') && sent.includes('object-coin | '), 'It reads the line and what each sound is');
assert.ok(!sent.includes('dry tick; beat under each'), 'List beats are not up for choosing');
assert.ok(sent.length < 9000, `The request stays small (${sent.length} characters)`);
assert.strictEqual(chosen[0].soundId, 'object-coin');
assert.deepStrictEqual([chosen[1].soundId, chosen[1].nothingFits], [undefined, true], 'Nothing fits: no wrong sound, and it says so');
assert.strictEqual(chosen[2].soundId, undefined, 'A sound it was not offered is refused');
assert.strictEqual(chosen[3].soundId, undefined, 'List items keep the profile\'s sound');
assert.deepStrictEqual(await chooseSounds(events, words, async () => { throw new Error('rate limited'); }), events, 'If choosing fails, the moments are untouched');
console.log('✓ Sounds found by description; the choice is between real, described sounds; nothing invented; failure is harmless');
