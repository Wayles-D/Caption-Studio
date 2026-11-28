/**
 * V2.5.0 — SILENCE DETECTION (shared/silence.js, utils/audioEnergy.js).
 *
 * A recording made to a known layout — "speech" (tones) over a room's noise
 * floor, separated by a gap between words, a breath, a pause and dead air,
 * plus a stretch of very quiet speech — measured the way the editor's request
 * measures it, then analysed:
 *  - the pause and the dead air are proposed and ticked; the breath is listed
 *    but not ticked; the gap between words is never proposed;
 *  - margins are kept before and after speech, so no word is clipped;
 *  - quiet speech under the threshold is protected by its words (and would
 *    have been proposed without them);
 *  - sensitivity and the minimum length change what is found, predictably.
 * Then, if a real video is given, its pauses are found and listed.
 *
 *   node backend/test_silence.js [video]
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { measureEnergy } from './utils/audioEnergy.js';
import { findSilences, measureRoom } from '../shared/silence.js';

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'bhynd-silence-'));
const wav = path.join(work, 'layout.wav');

// "Speech" at about -26 dBFS; quiet speech at about -72, under the threshold; the room near -79.
const SPEECH = [[0, 2], [2.2, 4], [4.5, 6], [7, 9], [15, 16]];
const QUIET = [12, 13];
const between = (a, b) => `between(t\\,${a}\\,${b - 0.001})`;
const loud = SPEECH.map(([a, b]) => between(a, b)).join('+');
const expr = `(${loud})*0.07*sin(2*PI*220*t)+${between(...QUIET)}*0.00035*sin(2*PI*220*t)`;
const r = spawnSync(ffmpegPath, ['-y', '-v', 'error',
  '-f', 'lavfi', '-i', `aevalsrc=${expr}:s=16000:d=16`,
  '-f', 'lavfi', '-i', 'anoisesrc=color=pink:amplitude=0.0007:sample_rate=16000:duration=16:seed=7',
  '-filter_complex', '[0:a][1:a]amix=inputs=2:normalize=0', '-ac', '1', wav]);
if (r.status !== 0) { console.error(r.stderr.toString()); process.exit(1); }

const energy = await measureEnergy(wav);
assert.strictEqual(energy.windowSeconds, 0.02);
assert.ok(Math.abs(energy.db.length * 0.02 - 16) < 0.05, 'one value per 20 ms across the recording');
const room = measureRoom(energy.db);
console.log(`  room: floor ${room.floor} dB, speech ${room.speech} dB, threshold ${room.threshold.toFixed(1)} dB`);
assert.ok(room.floor < -55 && room.speech > -35, 'floor and speech measured from the recording itself');

const words = [...SPEECH, QUIET].map(([a, b], i) => ({ word: `w${i}`, start: a + 0.05, end: b - 0.05 }));
const near = (a, b, tol = 0.06) => Math.abs(a - b) <= tol;
const show = (list) => list.map((p) => `${p.kind} ${p.start.toFixed(2)}–${p.end.toFixed(2)}${p.ticked ? ' ✓' : ''}`).join(' | ');

// Defaults (0.6s minimum): the pause, and the two stretches of dead air either side of the quiet speech.
{
  const { proposals } = findSilences(energy.db, { windowSeconds: 0.02, words });
  console.log(`  defaults: ${show(proposals)}`);
  const kinds = proposals.map((p) => p.kind);
  assert.deepStrictEqual(kinds, ['pause', 'dead-air', 'dead-air'], 'pause and dead air proposed; no breath or word gap at a 0.6s minimum');
  const [pause, air1, air2] = proposals;
  assert.ok(pause.ticked && air1.ticked && air2.ticked, 'pauses and dead air are ticked to remove');
  // Margins: the cut starts after the last word plus 0.18s, ends 0.12s before the next word.
  assert.ok(near(pause.start, 5.95 + 0.18) && near(pause.end, 7.05 - 0.12), `the pause keeps its margins (${pause.start}–${pause.end})`);
  assert.ok(near(air1.start, 8.95 + 0.18) && near(air1.end, 12.05 - 0.12), 'dead air up to the quiet speech, which is kept');
  assert.ok(near(air2.start, 12.95 + 0.18) && near(air2.end, 15.05 - 0.12), 'dead air after the quiet speech');
  words.forEach((w) => proposals.forEach((p) => assert.ok(p.end <= w.start || p.start >= w.end, `no proposal touches a word (${w.word})`)));
  console.log('✓ pause and dead air proposed with margins; no word touched');
}

// A shorter minimum lists the breath — unticked; the gap between words never.
{
  const { proposals } = findSilences(energy.db, { windowSeconds: 0.02, words, minSilence: 0.2 });
  console.log(`  0.2s minimum: ${show(proposals)}`);
  const breath = proposals.find((p) => p.kind === 'breath');
  assert.ok(breath && !breath.ticked && breath.gapStart > 3.9 && breath.gapEnd < 4.6, 'the breath is listed, not ticked');
  assert.ok(!proposals.some((p) => p.gapStart > 1.9 && p.gapEnd < 2.3), 'the gap between words is never proposed');
  console.log('✓ breaths listed but kept by default; gaps between words never proposed');
}

// Quiet speech: protected by its words; without a transcript it would read as silence.
{
  const { proposals } = findSilences(energy.db, { windowSeconds: 0.02, words: [] });
  console.log(`  no transcript: ${show(proposals)}`);
  assert.ok(proposals.some((p) => p.start < 12.5 && p.end > 12.5), 'without words, the quiet speech falls inside a silence');
  console.log('✓ quiet speech is kept by its words (without them, it would have been proposed)');
}

// Sensitivity: lower finds less (it needs quieter room tone).
{
  const low = findSilences(energy.db, { windowSeconds: 0.02, words: [], sensitivity: 0 });
  const high = findSilences(energy.db, { windowSeconds: 0.02, words: [], sensitivity: 1 });
  assert.ok(low.room.threshold < high.room.threshold, 'sensitivity moves the threshold');
  console.log(`✓ sensitivity: threshold ${low.room.threshold.toFixed(1)} dB at 0, ${high.room.threshold.toFixed(1)} dB at 1`);
}

// A real video, if given: its pauses, as the editor would list them (no transcript here).
const [, , video] = process.argv;
if (video && fs.existsSync(video)) {
  const t0 = Date.now();
  const real = await measureEnergy(video);
  const { proposals, room: realRoom } = findSilences(real.db, { windowSeconds: real.windowSeconds });
  console.log(`  real video: ${(real.db.length * real.windowSeconds).toFixed(1)}s measured in ${Date.now() - t0}ms; floor ${realRoom.floor} dB, speech ${realRoom.speech} dB`);
  console.log(`  ${proposals.length} proposals, ${proposals.filter((p) => p.ticked).length} ticked, ${proposals.reduce((s, p) => s + (p.ticked ? p.length : 0), 0).toFixed(1)}s would go: ${show(proposals.slice(0, 8))}${proposals.length > 8 ? ' …' : ''}`);
}

fs.rmSync(work, { recursive: true, force: true });
console.log('\nAll silence checks passed.');
