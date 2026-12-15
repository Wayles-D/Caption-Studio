/**
 * SOUND AT A TRANSITION (V2.9.40, shared/cutEffects.js, backend/utils/editedSource.js):
 *   - a transition's sound is a plain cut unless it asks for a crossfade;
 *   - only where there is sound after the cut point (not a held last frame)
 *     and the sound is cut too (not a picture-only cut);
 *   - the export's sound join lengthens the outgoing piece by the
 *     crossfade and overlaps it by exactly that much, so the length holds;
 *   - a REAL ffmpeg run on a file of two tones: through the crossfade the
 *     outgoing tone is heard fading out under the incoming one; with a plain
 *     cut it stops at the cut.
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { normalizeCutEffect, cutsWithEffects, cutSoundCrossfades, CUT_SOUNDS } from '../shared/cutEffects.js';
import { resolveSegments, sourcePiecesForRange } from '../shared/timelineMap.js';
import { audioJoinStages, crossfadeJoins } from './utils/editedSource.js';

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;

// 1. The choice.
ok(CUT_SOUNDS.map((s) => s.id).join() === 'cut,crossfade', 'two choices: Cut and Crossfade');
ok(normalizeCutEffect({ type: 'tr-fade' }).sound === undefined, 'a transition cuts its sound unless asked');
ok(normalizeCutEffect({ type: 'tr-fade', sound: 'crossfade' }).sound === 'crossfade', 'a crossfade is kept');
ok(normalizeCutEffect({ type: 'tr-fade', sound: 'boom' }).sound === undefined, 'anything else is a plain cut');

// 2. Which cuts crossfade.
const segs = resolveSegments({ segments: [{ id: 'a', sourceIn: 0, sourceOut: 1.5 }, { id: 'b', sourceIn: 2.5, sourceOut: 4 }, { id: 'c', sourceIn: 4, sourceOut: 5 }, { id: 'd', sourceIn: 6, sourceOut: 7 }] }, 7);
const cuts = cutsWithEffects(segs, { all: { type: 'tr-fade', duration: 0.5, sound: 'crossfade' } }, 7);
ok(cuts[0].sound === 'crossfade', 'a cut over removed footage crossfades');
ok(cuts[1].sound === undefined, 'a plain split (its last frame held) has no sound after the cut: no crossfade');
ok(cuts[2].sound === 'crossfade', 'the next real jump crossfades too');
const flashCuts = cutsWithEffects(segs, { all: { type: 'flash', duration: 0.3, sound: 'crossfade' } }, 7);
ok(flashCuts.every((c) => c.sound === undefined), 'an effect (not a transition) never crossfades');
const list = cutSoundCrossfades(cuts, segs);
ok(list.length === 2 && near(list[0].at, 1.5) && near(list[0].duration, 0.5), 'cutSoundCrossfades: where and how long');
const uncutSound = resolveSegments(null, 7);
ok(cutSoundCrossfades(cuts, uncutSound).length === 0, 'a picture-only cut (the sound runs on) has nothing to crossfade');
ok(cutSoundCrossfades(cuts).length === 2, 'without the sound\'s pieces, every crossfading cut');

// 3. The join.
const pieces = sourcePiecesForRange(segs, 0, segs[segs.length - 1].timelineEnd);
const joins = crossfadeJoins(pieces, list);
ok(Object.keys(joins).join() === '1,2' && near(joins[1], 0.5), 'the pieces that start at those cuts crossfade in');
const shortJoin = crossfadeJoins(pieces, [{ at: 1.5, duration: 1.4 }]);
ok(shortJoin[1] < 1.5 && shortJoin[1] > 1.3, 'a crossfade longer than its piece is cut short to fit');
const blankPieces = sourcePiecesForRange(resolveSegments({ segments: [{ id: 'a', sourceIn: 0, sourceOut: 1 }, { id: 'b', sourceIn: 1, sourceOut: 2, blank: true }, { id: 'c', sourceIn: 3, sourceOut: 4 }] }, 4), 0, 3);
ok(!Object.keys(crossfadeJoins(blankPieces, [{ at: 1, duration: 0.5 }, { at: 2, duration: 0.5 }])).length, 'a gap never crossfades');
const graph = audioJoinStages(pieces, 0, '[a]', list).join(';');
ok((graph.match(/acrossfade=d=0\.500000:c1=qsin:c2=qsin/g) || []).length === 2, 'two equal-power crossfades in the graph');
ok(graph.includes('atrim=start=0.000000:end=2.000000'), 'the outgoing piece plays on 0.5 s past its cut, on the cut-out sound');
ok(!audioJoinStages(pieces, 0, '[a]').join(';').includes('acrossfade'), 'no crossfades asked: the graph is as before');

// 4. The real thing: a file of two tones (440 Hz, then 1000 Hz from 3 s).
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bhynd-xfade-'));
const src = path.join(dir, 'tones.wav');
const made = spawnSync(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y',
  '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3:sample_rate=48000',
  '-f', 'lavfi', '-i', 'sine=frequency=1000:duration=3:sample_rate=48000',
  '-filter_complex', '[0:a][1:a]concat=n=2:v=0:a=1[a]', '-map', '[a]', src]);
ok(made.status === 0, 'the two-tone file is made');
const RATE = 48000;
// Kept: 0–1.5 s (440 Hz), then 4.5–6 s (1000 Hz): 3 s on the timeline, one cut at 1.5 s.
const twoSegs = resolveSegments({ segments: [{ id: 'a', sourceIn: 0, sourceOut: 1.5 }, { id: 'b', sourceIn: 4.5, sourceOut: 6 }] }, 6);
const twoPieces = sourcePiecesForRange(twoSegs, 0, 3);
function render(crossfades) {
  const out = spawnSync(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-i', src,
    '-filter_complex', audioJoinStages(twoPieces, 0, '[a]', crossfades).join(';'),
    '-map', '[a]', '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 64 * 1024 * 1024 });
  assert.strictEqual(out.status, 0, String(out.stderr));
  const buf = out.stdout;
  return new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4);
}
// How loud one frequency is over [from, to) seconds (Goertzel).
function toneLevel(samples, freq, from, to) {
  const a = Math.floor(from * RATE);
  const b = Math.floor(to * RATE);
  const k = 2 * Math.cos((2 * Math.PI * freq) / RATE);
  let s1 = 0; let s2 = 0;
  for (let i = a; i < b; i++) { const s = samples[i] + k * s1 - s2; s2 = s1; s1 = s; }
  return Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - k * s1 * s2)) / ((b - a) / 2);
}
const plain = render([]);
const faded = render([{ at: 1.5, duration: 0.5 }]);
ok(Math.abs(plain.length - 3 * RATE) <= 2, `a plain cut: 3 s of sound (${plain.length} samples)`);
ok(Math.abs(faded.length - plain.length) <= 2, `a crossfade keeps the length exactly (${faded.length} vs ${plain.length})`);
const before = toneLevel(faded, 440, 1.0, 1.4);
ok(before > 0.05, 'before the cut: the first tone');
ok(toneLevel(plain, 440, 1.55, 1.75) < before * 0.05, 'a plain cut: the first tone stops at the cut');
const earlyOut = toneLevel(faded, 440, 1.52, 1.62);
const lateOut = toneLevel(faded, 440, 1.85, 1.95);
ok(earlyOut > before * 0.6, `the crossfade: the first tone plays on past the cut (${(earlyOut / before).toFixed(2)})`);
ok(lateOut < earlyOut * 0.5 && lateOut > 0, 'and fades out over the transition');
const earlyIn = toneLevel(faded, 1000, 1.52, 1.62);
const lateIn = toneLevel(faded, 1000, 1.85, 1.95);
ok(lateIn > earlyIn * 1.5, 'while the second tone fades in');
ok(toneLevel(faded, 440, 2.1, 2.5) < before * 0.02 && toneLevel(faded, 1000, 2.1, 2.5) > before * 0.9, 'after it: the second tone alone, at full level');
ok(Math.abs(toneLevel(faded, 1000, 2.1, 2.5) - toneLevel(plain, 1000, 2.1, 2.5)) < 0.02, 'and in step with the plain cut (nothing shifted)');
fs.rmSync(dir, { recursive: true, force: true });

console.log(`test_transition_sound: ${checks} checks passed`);
