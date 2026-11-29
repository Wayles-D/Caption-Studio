/**
 * SOUNDS WITH MOTION (V2.6.9): the planner (shared/motion/motionSounds.js)
 * and the 'motion' sound source.
 *
 *   node backend/test_motion_sounds.js
 */
import assert from 'assert';
import { planMotionSounds, chosenGentleSounds, GENTLE_SOUNDS, DEFAULT_GENTLE_SOUNDS, MIN_SOUND_GAP } from '../shared/motion/motionSounds.js';
import { normalizeSoundEvent, createSoundEvent } from '../shared/audioTimeline.js';
import { getSoundDefinition } from '../shared/soundRegistry.js';

let t = 0;
const caption = (text, keywords, id) => {
  const words = text.split(' ').map((word, i) => { const w = { word, start: t, end: t + 0.25, wordIndex: Math.round(t * 10), isKeyword: keywords.includes(word) }; t += 0.3; return w; });
  return { start: words[0].start, end: words.at(-1).end, words, captionEventId: id };
};
const phrases = [
  caption("It's a software I made", ['software'], 'a'),
  caption('and it saves hours', ['saves', 'hours'], 'b'), // two keywords 0.3s apart: the second is too close
  caption('Way too long!', [], 'c'),
  caption('So I built this', ['built'], 'd')
];
const motions = [{ keywordMark: 'underline' }, { keywordMark: 'none' }, { keywordMark: 'none' }, { keywordMark: 'circle' }];

// The default: Sharp Tick, on every keyword moment and the exclamation.
const plain = planMotionSounds(phrases, motions, undefined);
console.log('default plan:', JSON.stringify(plain.map((s) => [s.soundId, +s.sourceTime.toFixed(2)])));
assert.ok(plain.every((s) => DEFAULT_GENTLE_SOUNDS.includes(s.soundId)), 'only the default gentle sound');
assert.strictEqual(plain[0].sourceTime, phrases[0].words[2].start, 'on "software" as it is said');
assert.ok(plain.some((s) => s.sourceTime === phrases[2].words[0].start), 'the exclamation gets a soft accent');
for (let i = 1; i < plain.length; i++) assert.ok(plain[i].sourceTime - plain[i - 1].sourceTime >= MIN_SOUND_GAP - 1e-9, 'never crowded');
assert.ok(!plain.some((s) => s.sourceTime === phrases[1].words[3].start), '"hours", 0.3s after "saves", is left silent');

// A chosen set rotates; a marker stroke goes with an underline or circle.
const set = ['pop-soft', 'micro-pluck', 'writing-marker-underline', 'writing-marker-circle'];
const chosen = planMotionSounds(phrases, motions, set);
console.log('chosen plan:', JSON.stringify(chosen.map((s) => s.soundId)));
assert.strictEqual(chosen[0].soundId, 'writing-marker-underline', 'underlined keyword: the marker underline stroke');
assert.strictEqual(chosen.at(-1).soundId, 'writing-marker-circle', 'circled keyword: the marker circle stroke');
const plainOnes = chosen.slice(1, -1).map((s) => s.soundId);
assert.ok(plainOnes.every((id) => ['pop-soft', 'micro-pluck'].includes(id)), 'other moments rotate the non-stroke sounds');
assert.ok(new Set(plainOnes).size === 2, 'and rotate');

// Only gentle sounds; never empty.
assert.deepStrictEqual(chosenGentleSounds(['impact-hard', 'comedy-bonk']), DEFAULT_GENTLE_SOUNDS, 'loud sounds are not accepted');
assert.deepStrictEqual(chosenGentleSounds(['micro-tick-soft', 'impact-hard']), ['micro-tick-soft']);
assert.ok(GENTLE_SOUNDS.every((id) => !/click|knock|tap|impact|hit|bonk/.test(id)), 'no clicks, knocks, taps or hits on offer');
assert.ok(GENTLE_SOUNDS.length >= 30);

// The 'motion' source survives saving; others are unchanged.
const ev = createSoundEvent('micro-tick-sharp', 1.2, { source: 'motion', eventKey: 'kw:3' });
assert.strictEqual(normalizeSoundEvent(JSON.parse(JSON.stringify(ev))).source, 'motion');
assert.strictEqual(normalizeSoundEvent({ ...ev, source: 'weird' }).source, 'manual');
assert.strictEqual(normalizeSoundEvent({ ...ev, source: 'ai' }).source, 'ai');
assert.ok(getSoundDefinition('micro-tick-sharp').defaultVolume > 0);
console.log('✓ keyword moments, exclamations, no crowding; chosen set rotates; marker strokes match marks; gentle only; motion source saved');

console.log('\nAll motion sound checks passed.');
