/**
 * AUTO-MOTION (V2.6.5): the planner, and the export honouring each caption's
 * own motion.
 *
 *  1. Every caption gets motion that fits it — the hook, keywords (with a
 *     mark), numbers, questions, exclamations, a pause after a sentence — at
 *     every energy; never the same entrance twice in a row; the same plan
 *     every time.
 *  2. A caption's own motion (captionTransforms['event:<id>']) replaces the
 *     project-wide one for it alone, in the export's renderer and sampling.
 *
 *   node backend/test_auto_motion.js
 */
import assert from 'assert';
import os from 'os';
import path from 'path';
import fs from 'fs';
import { planAutoMotion, AUTO_MOTION_ENERGIES } from '../shared/motion/autoMotion.js';
import { resolvePhraseParams } from '../shared/captionTransform.js';
import { buildFullTimelineSegments } from './utils/graphicsFrameGenerator.js';
import { isTextMotionStyle, TEXT_MOTION_EXITS, TEXT_MOTION_LOOPS } from '../shared/motion/textMotion.js';
import { KEYWORD_MARKS } from '../shared/motion/keywordMarks.js';

const lines = [
  "So there's this thing", "I've been working on", "and it's a very good app.", "It's a software I created for myself.",
  'Recently or previously,', 'when I create 3 videos a week,', 'do you know how long it takes?', 'Way too long!', 'So I built this.'
];
let t = 0;
const phrases = lines.map((line, i) => {
  const words = line.split(' ').map((word) => { const w = { word, start: t, end: t + 0.25, isKeyword: /software|app|built/.test(word) }; t += 0.3; return w; });
  const p = { start: words[0].start, end: words.at(-1).end, words, captionEventId: `c${i}` };
  if (i === 3 || i === 7) t += 0.6; // pauses after these
  return p;
});

// 1. The plan.
const ids = (list) => new Set(list.map((x) => x.id));
for (const { id: energy } of AUTO_MOTION_ENERGIES) {
  const plan = planAutoMotion(phrases, { energy });
  assert.strictEqual(plan.length, phrases.length, `${energy}: one entry per caption`);
  plan.forEach((m, i) => {
    assert.ok(isTextMotionStyle(m.textMotion) && m.textMotion !== 'none', `${energy}: caption ${i} gets an entrance`);
    assert.ok(ids(TEXT_MOTION_EXITS).has(m.textMotionExit) && ids(TEXT_MOTION_LOOPS).has(m.textMotionLoop) && ids(KEYWORD_MARKS).has(m.keywordMark));
    // A caption whose entrance comes from the rotation (not the hook, a
    // number, a question or an exclamation: 0, 5, 6, 7 here) never repeats
    // the caption before it.
    if (i && ![5, 6, 7].includes(i)) assert.notStrictEqual(m.textMotion, plan[i - 1].textMotion, `${energy}: caption ${i} repeats the one before`);
  });
  assert.deepStrictEqual(planAutoMotion(phrases, { energy }), plan, `${energy}: the same plan every time`);
  assert.ok(plan[2].keywordMark !== 'none', `${energy}: the first keyword caption gets a mark`);
  assert.strictEqual(plan[0].keywordMark, 'none', 'no keyword, no mark');
  assert.ok(['decode', 'cascade'].includes(plan[5].textMotion), `${energy}: "3 videos" counts in`);
  assert.notStrictEqual(plan[3].textMotionExit, 'none', `${energy}: a sentence before a pause leaves with an exit`);
  assert.strictEqual(plan[4].textMotionExit, 'none', 'mid-sentence: no exit');
  console.log(`✓ ${energy}: ${plan.map((m) => m.textMotion).join(', ')}`);
}
const energetic = planAutoMotion(phrases, { energy: 'energetic' });
const calm = planAutoMotion(phrases, { energy: 'calm' });
assert.strictEqual(energetic[7].textMotionLoop, 'shake', 'energetic: "Way too long!" shakes');
assert.strictEqual(calm[7].textMotionLoop, 'none', 'calm: it does not');
assert.ok(energetic.filter((m) => m.keywordMark !== 'none').length > calm.filter((m) => m.keywordMark !== 'none').length, 'energetic marks more keywords than calm');
assert.strictEqual(planAutoMotion([], {}).length, 0);
console.log('✓ the plan fits each caption, varies, and follows the energy');

// 2. A caption's own motion, in the export.
const params = { preset: 'bold-yellow', textMotion: 'none', captionTransforms: { 'event:c1': { textMotion: 'pop', keywordMark: 'circle' } } };
assert.strictEqual(resolvePhraseParams(params, phrases[1]).textMotion, 'pop', 'its own motion for that caption');
assert.strictEqual(resolvePhraseParams(params, phrases[1]).keywordMark, 'circle');
assert.strictEqual(resolvePhraseParams(params, phrases[0]).textMotion, 'none', 'the others keep the project-wide one');
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'bhynd-auto-'));
const build = (p, dir) => buildFullTimelineSegments(phrases.slice(0, 2), p, 540, 960, 3, path.join(out, dir), { frameRate: '30' });
const plain = (await build({ preset: 'bold-yellow' }, 'a')).captions.length;
const own = (await build(params, 'b')).captions.length;
assert.ok(own > plain + 3, `the export samples that caption's own motion (${own} vs ${plain} frames)`);
fs.rmSync(out, { recursive: true, force: true });
console.log('✓ a caption\'s own motion replaces the project-wide one, in the export too');

console.log('\nAll auto-motion checks passed.');
