/**
 * V2.9.137 — CLEANING UP THE TALKING (shared/repeats.js, cleanUp.js,
 * smoothJoin.js, backend/utils/joinFrames.js):
 *  - what was said twice is found, what is repeated on purpose is not;
 *  - pauses and repeats become joins that never cut a kept word and leave
 *    some silence;
 *  - the pair of pictures most alike is chosen, a moved shape is bent back
 *    onto itself, and something that appears from nowhere is said to show;
 *  - a smooth cut keeps its bend, only for the cut it was made for;
 *  - against a real file, the cut lands where the picture matches.
 *
 *   node backend/test_clean_up.js
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { createCanvas } from '@napi-rs/canvas';
import { findRepeats } from '../shared/repeats.js';
import { findCleanUps, planJoins, KEEP } from '../shared/cleanUp.js';
import { chooseJoin, joinWarp, normalizeWarp, drawJoinWarp, joinLook, JOIN_SHOWS, JOIN_LEAD } from '../shared/smoothJoin.js';
import { cutsWithEffects, cutEffectScenes, normalizeCutEffect } from '../shared/cutEffects.js';
import { normalizeTextElement } from '../shared/textElement.js';
import { matchJoins, safeJoin } from './utils/joinFrames.js';

let passed = 0;
const ok = (cond, what) => { assert.ok(cond, what); passed += 1; console.log(`  ✓ ${what}`); };
/** Words a quarter second long; `gaps` = { wordIndex: silence before it }. */
const say = (text, gaps = {}) => {
  let t = 0;
  return text.split(' ').map((word, i) => { t += gaps[i] ?? 0.03; const w = { word, start: +t.toFixed(3), end: +(t + 0.25).toFixed(3) }; t += 0.25; return w; });
};
const gone = (text, gaps) => findRepeats(say(text, gaps)).map((r) => `${r.kind}: ${r.text}`);

console.log('Said twice');
const cases = [
  ['the first try goes, the last stays', 'The trip was really a very long one. My trip was really a very long one.', {}, ['retake: The trip was really a very long one.']],
  ['a restart inside the first try goes with it', 'This week, this week was really a very long one. Monday was really a very long one.', {}, ['retake: This week, this week was really a very long one.']],
  ['words said straight over again', 'Today I want to show you Today I want to show you how to cook', {}, ['restart: Today I want to show you']],
  ['a start given up on', 'I went to the, I went home yesterday.', { 4: 0.6 }, ['unfinished: I went to the,']],
  ['slips and fillers', 'I I think the the best way is um to try.', {}, ['restart: I', 'restart: the', 'filler: um']],
  ['a word left hanging in silence', 'It worked. And I started again.', { 2: 1, 3: 2 }, ['hanging: And']]
];
cases.forEach(([what, text, gaps, want]) => { assert.deepStrictEqual(gone(text, gaps), want, what); ok(true, what); });
['looking for money, looking for ways to do better', 'pay me for the skill, and also pay me for the product people use.',
  "I'll share more videos on that, and I'll shed more light on that.", 'It was very very good, really really good.', 'We want peace. We want freedom. We want love.',
  'That is what I said. That is what I meant. That is what I need.', 'The first thing you need is a phone. The second thing you need is a light.', 'No no no, not like that.'
].forEach((text) => { assert.deepStrictEqual(gone(text), [], text); ok(true, `kept: "${text}"`); });
assert.deepStrictEqual(findRepeats(null), []);

console.log('The joins');
const words = say('We made it. We kept it. And we go on now.', { 0: 1, 3: 2, 6: 0.5, 9: 0.9 });
const end = words.at(-1).end + 2;
const items = findCleanUps(words, end);
const pauses = items.filter((i) => i.type === 'pause');
ok(pauses[0].kind === 'start' && pauses.at(-1).kind === 'end', 'the silence before the first word and after the last is offered');
ok(pauses.length === 4 && !pauses.some((p) => Math.abs(p.start - words[5].end) < 1e-6), 'long pauses are offered, a breath after a sentence is not');
const joins = planJoins(words, items, new Set(items.map((i) => i.id)), { duration: end });
ok(joins.length === 4, 'one join for each');
const kept = words;
const mid = joins.filter((j) => j.kind === 'join');
ok(mid.every((j) => kept.every((w) => w.end <= j.out[0] + 1e-6 || w.start >= j.in[1] - 1e-6)), 'a join lies between words, never in one');
ok(mid[0].target === KEEP.sentence && mid[1].target === KEEP.inside, 'more silence stays after a sentence than inside one');
ok(planJoins(words, items, new Set(), { duration: end }).length === 0, 'nothing chosen, nothing cut');
const twice = say('The trip was really a very long one. My trip was really a very long one. Bye now.', { 8: 1 });
const both = findCleanUps(twice, twice.at(-1).end);
const merged = planJoins(twice, both, new Set(both.map((i) => i.id)), { duration: twice.at(-1).end });
ok(merged.length === 1 && merged[0].kind === 'start' && merged[0].words.length === 8 && merged[0].in[0] < twice[8].start, 'a repeat and the pause after it are one cut');
// A word whose sound runs on past its time is not clipped.
const energy = { windowSeconds: 0.02, db: Array.from({ length: Math.ceil(end / 0.02) }, (_, i) => (words.some((w) => i * 0.02 >= w.start && i * 0.02 < w.end + 0.1) ? -20 : -70)) };
const heard = planJoins(words, items, new Set(items.map((i) => i.id)), { duration: end, energy }).find((j) => j.kind === 'join');
ok(heard.endsAt > words[2].end + 0.07, 'the sound of a word is waited for, not only its time');

console.log('The picture');
const W = 64; const H = 112;
const picture = (cx, cy, hand = null) => {
  const c = createCanvas(W, H); const x = c.getContext('2d');
  x.fillStyle = '#8a8a8a'; x.fillRect(0, 0, W, H);
  x.fillStyle = '#555'; x.fillRect(0, 0, 6, H);
  x.fillStyle = '#3a3a3a'; x.beginPath(); x.ellipse(cx, cy, 13, 18, 0, 0, 7); x.fill();
  x.fillStyle = '#d0d0d0'; x.fillRect(cx - 7, cy - 4, 4, 3); x.fillRect(cx + 3, cy - 4, 4, 3); x.fillRect(cx - 4, cy + 7, 8, 3);
  if (hand) { x.fillStyle = '#fff'; x.beginPath(); x.ellipse(...hand, 12, 16, 0, 0, 7); x.fill(); }
  const { data } = x.getImageData(0, 0, W, H);
  return { data: Uint8Array.from({ length: W * H }, (_, i) => data[i * 4]), w: W, h: H, canvas: c };
};
const at = (t, ...p) => ({ t, frame: picture(...p) });
const pick = chooseJoin([at(1, 30, 50), at(1.1, 36, 50)], [at(2, 25, 60), at(2.1, 36, 51)], { keeps: () => 0.3, target: 0.3 });
ok(pick.out === 1.1 && pick.in === 2.1, 'the two pictures most alike are joined');
const a = picture(29, 50); const b = picture(35, 54);
const warp = joinWarp(a, b);
const straight = joinWarp(a, a);
ok(straight.shows === 0 && straight.d.every((v) => v === 0), 'the same picture needs no bend');
const i = (Math.round((54 / H) * (warp.rows - 1)) * warp.cols + Math.round((35 / W) * (warp.cols - 1))) * 2;
ok(warp.d[i] < -50 && warp.d[i + 1] < -15, `the head is followed back to where it was (${warp.d[i]}, ${warp.d[i + 1]})`);
const appears = joinWarp(a, picture(35, 54, [48, 92]));
ok(warp.shows < JOIN_SHOWS && appears.shows > JOIN_SHOWS, `a moved head can be hidden (${warp.shows}), a hand from nowhere is said to show (${appears.shows})`);
const bent = createCanvas(W, H); drawJoinWarp(bent.getContext('2d'), a.canvas, warp, 1, W, H);
const bd = bent.getContext('2d').getImageData(0, 0, W, H).data;
const far = (get) => { let s = 0; for (let k = 0; k < W * H; k += 1) s += Math.abs(get(k) - b.data[k]); return s / (W * H); };
const beforeDiff = far((k) => a.data[k]); const afterDiff = far((k) => bd[k * 4]);
ok(afterDiff < beforeDiff * 0.6, `drawn bent, it is closer to the next picture (${beforeDiff.toFixed(1)} → ${afterDiff.toFixed(1)})`);
let holes = 0; for (let k = 3; k < bd.length; k += 4) if (bd[k] < 255) holes += 1;
ok(holes === 0, 'no holes or seams in it');
ok(joinLook(0).shown === 1 && joinLook(0).bend === 0 && joinLook(1).shown === 0, 'it starts as the old picture and ends gone');
ok(!normalizeWarp({ cols: 3, rows: 3, d: [1, 2] }) && !normalizeWarp({ cols: 2, rows: 2, d: Array(8).fill(NaN) }) && !normalizeWarp(null), 'a broken bend is dropped');

console.log('In the project');
const { shows, ...grid } = warp;
const seg = (id, sourceIn, sourceOut, timelineStart) => ({ id, sourceIn, sourceOut, speed: 1, timelineStart, timelineEnd: timelineStart + sourceOut - sourceIn });
const fx = { all: null, bySegment: { b: { type: 'tr-smooth', duration: 0.24, warp: { ...grid, out: 3, in: 5 } } } };
const [cut] = cutsWithEffects([seg('a', 0, 3, 0), seg('b', 5, 9, 3)], fx);
ok(cut.outgoing.speed === 0 && cut.outgoing.from < 3 && cut.outgoing.from > 2.9 && cut.warp, 'the last picture before the cut is held, with its bend');
ok(Math.abs(cut.at - (3 - JOIN_LEAD)) < 1e-9, 'it begins just before the cut, so the new shot never flashes');
ok(!cutsWithEffects([seg('a', 0, 2.5, 0), seg('b', 5, 9, 2.5)], fx)[0].warp, 'trimmed since, it only fades');
ok(normalizeTextElement(cutEffectScenes([cut])[0]).warp?.d.length === grid.d.length, 'the bend reaches the renderer');
ok(normalizeCutEffect({ type: 'tr-fade', warp: grid }).warp === undefined, 'only a smooth cut carries one');

console.log('A real file');
ok(!safeJoin({ out: [1, 0], in: [2, 3], endsAt: 1, startsAt: 3, target: 0.4 }) && !safeJoin({ out: [0, 50], in: [51, 60], endsAt: 0, startsAt: 60, target: 0.4 }) && !safeJoin(null), 'a join that makes no sense is refused');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cleanup-'));
const file = path.join(dir, 'a.mp4');
// A box that swings across: at 1.0 s and 3.0 s it is at the same place.
const made = spawnSync(ffmpegPath, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=gray:s=180x320:r=30:d=5', '-f', 'lavfi', '-i', 'color=c=white:s=60x60:r=30:d=5', '-filter_complex', "[0][1]overlay=x='60+50*sin(PI*t)':y=120", '-c:v', 'libx264', '-pix_fmt', 'yuv420p', file]);
assert.strictEqual(made.status, 0, made.stderr?.toString());
const [real] = await matchJoins(file, [{ id: 'j', out: [1, 1.5], in: [2.4, 3.2], endsAt: 0.9, startsAt: 3.3, target: 0.6 }]);
const place = (t) => 60 + 50 * Math.sin(Math.PI * t);
ok(Math.abs(place(real.out - 1 / 30) - place(real.in + 0.06)) < 14 && real.shows < JOIN_SHOWS, `cut from ${real.out} to ${real.in}, where the box is in the same place`);
ok((await matchJoins(file, [])).length === 0, 'no joins, no work');
fs.rmSync(dir, { recursive: true, force: true });

console.log(`\n${passed} checks passed`);
