/**
 * WHO TO FOLLOW, AND THROUGH WHICH FOOTAGE (shared/objects/follow.js, V2.9.54):
 * a layer's timeline span as stretches of the original, on cut, reordered,
 * sped-up and blanked videos; what a follow already covers and what it still
 * needs; the frames looked at; and who is talking, or that it must be asked.
 *
 * Run: node test_follow.js
 */
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import * as ort from 'onnxruntime-web';
import { spawnSync } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { resolveSegments } from '../shared/timelineMap.js';
import { buildTrack, getTrackAtTime, DEFAULT_TRACK_CONFIG } from '../shared/objects/tracking.js';
import { preprocess, postprocess } from '../shared/objects/yolox.js';
import { makeFrameDetections, visibleDetections } from '../shared/objects/detections.js';
import { footageRanges, followedRanges, missingRanges, followTimes, followGaps, nearestIn, joinRanges, speakerIn } from '../shared/objects/follow.js';

let passed = 0;
const near = (a, b) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a, (k, v) => (typeof v === 'number' ? +v.toFixed(3) : v))), b);
const check = (name, fn) => { fn(); passed++; console.log(`  ✓ ${name}`); };
const seg = (sourceIn, sourceOut, extra = {}) => ({ id: `${sourceIn}`, sourceIn, sourceOut, speed: 1, ...extra });
const edited = (...segments) => resolveSegments({ segments }, 60);

console.log('\n[1] The footage under a layer');
check('an uncut video: the layer’s own time', () => near(footageRanges(resolveSegments(null, 60), 2, 4), [{ start: 2, end: 4 }]));
check('ten seconds cut from the front: ten seconds later in the original', () => near(footageRanges(edited(seg(10, 60)), 2, 4), [{ start: 12, end: 14 }]));
check('across a cut: both sides, nothing of what was cut out', () => near(footageRanges(edited(seg(0, 3), seg(20, 60)), 2, 4), [{ start: 2, end: 3 }, { start: 20, end: 21 }]));
check('reordered pieces come out in the original’s order', () => near(footageRanges(edited(seg(30, 33), seg(5, 9)), 2, 4), [{ start: 5, end: 6 }, { start: 32, end: 33 }]));
check('double speed shows twice the footage', () => near(footageRanges(edited(seg(10, 30, { speed: 2 })), 1, 2), [{ start: 12, end: 14 }]));
check('a blank piece has nobody in it', () => near(footageRanges(edited(seg(0, 3), seg(3, 6, { blank: true }), seg(6, 9)), 2, 7), [{ start: 2, end: 3 }, { start: 6, end: 7 }]));
check('a breath trimmed out is no break', () => near(footageRanges(edited(seg(0, 3), seg(3.2, 9)), 2, 4), [{ start: 2, end: 4.2 }]));

console.log('\n[2] The frames looked at');
check('outward from the known frame, each stretch’s own ends included', () => {
  const { forward, backward } = followTimes([{ start: 1, end: 2 }, { start: 10, end: 10.7 }], 1.5, 4);
  near(forward, [1.5, 1.75, 2, 10, 10.25, 10.5, 10.7]);
  near(backward, [1.5, 1.25, 1]);
});
check('a known frame outside is still the first looked at', () => {
  const { forward, backward } = followTimes([{ start: 5, end: 5.5 }], 2, 4);
  near(forward, [2, 5, 5.25, 5.5]);
  near(backward, [2]);
});
check('the nearest moment inside', () => { assert.strictEqual(nearestIn([{ start: 1, end: 2 }, { start: 8, end: 9 }], 7), 8); });

console.log('\n[3] What is covered, and what is still needed');
const box = { x: 0.4, y: 0.2, width: 0.3, height: 0.7 };
const { forward } = followTimes([{ start: 1, end: 2 }, { start: 10, end: 11 }], 1, 6);
const track = buildTrack({
  detection: { id: 'a', class: 'person', label: 'Person', time: 1 }, config: DEFAULT_TRACK_CONFIG, ends: {},
  samples: forward.map((time) => ({ time, box, confidence: 0.9, state: 'tracked' })), gaps: followGaps(forward, 6)
});
check('the stepped-over footage is a gap: no person claimed there', () => {
  near(track.gaps.map(({ start, end }) => ({ start, end })), [{ start: 2, end: 10 }]);
  assert.strictEqual(getTrackAtTime(track, 5), null);
  assert.ok(getTrackAtTime(track, 1.5) && getTrackAtTime(track, 10.5));
});
check('followed stretches read back from the track', () => near(followedRanges(track), [{ start: 1, end: 2 }, { start: 10, end: 11 }]));
check('covered already: nothing to do', () => near(missingRanges([{ start: 1.2, end: 1.9 }], followedRanges(track), 0.12), []));
check('a layer inside the gap is missing, though between the track’s ends', () => near(missingRanges([{ start: 4, end: 5 }], followedRanges(track), 0.12), [{ start: 4, end: 5 }]));
check('only the new part of a stretched layer', () => near(missingRanges([{ start: 1, end: 3 }], followedRanges(track), 0.12), [{ start: 2, end: 3 }]));
check('a sliver is not worth a run', () => near(missingRanges([{ start: 1, end: 2.1 }], followedRanges(track), 0.12), []));
check('an ordinary follow has no gaps', () => { assert.strictEqual(followGaps(followTimes([{ start: 0, end: 3.05 }], 1, 6).forward, 6).length, 0); });
check('ranges join in order', () => near(joinRanges([{ start: 5, end: 6 }, { start: 1, end: 2 }, { start: 1.5, end: 3 }]), [{ start: 1, end: 3 }, { start: 5, end: 6 }]));

console.log('\n[4] Who is talking');
const person = (x, width, height, cls = 'person') => ({ class: cls, confidence: 0.9, box: { x, y: 1 - height, width, height } });
check('one person', () => { assert.strictEqual(speakerIn([person(0.2, 0.5, 0.8)]).person.box.x, 0.2); });
check('a passer-by in the background does not make it a question', () => { assert.strictEqual(speakerIn([person(0.8, 0.1, 0.3), person(0.2, 0.5, 0.8)]).person.box.x, 0.2); });
check('two people side by side: ask', () => near(speakerIn([person(0, 0.4, 0.8), person(0.5, 0.35, 0.8)]), { person: null, reason: 'several' }));
check('a larger thing is not a person', () => { assert.strictEqual(speakerIn([person(0, 1, 0.9, 'couch'), person(0.3, 0.3, 0.7)]).person.box.x, 0.3); });
check('nobody, or only someone tiny: ask', () => {
  assert.strictEqual(speakerIn([]).reason, 'none');
  assert.strictEqual(speakerIn([person(0.5, 0.05, 0.2)]).reason, 'none');
});

console.log('\n[5] The real detector: a real person alone, and a crowd');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fx = (f) => path.join(root, 'tests', 'fixtures', 'objects', f);
const session = await ort.InferenceSession.create(path.join(root, 'public', 'models', 'yolox_tiny.onnx'), { executionProviders: ['wasm'] });
async function look(args, w, h) {
  const r = spawnSync(ffmpegPath, ['-v', 'error', ...args, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 1 << 28 });
  assert.strictEqual(r.status, 0, String(r.stderr));
  const { input, scale } = preprocess({ data: new Uint8ClampedArray(r.stdout), width: w, height: h }, 416);
  const out = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, 416, 416]) });
  const raw = postprocess(out[session.outputNames[0]].data, { size: 416, scale, frameWidth: w, frameHeight: h, minScore: 0.25 });
  return speakerIn(visibleDetections({ detections: makeFrameDetections(0, raw) }));
}
assert.ok(fs.existsSync(fx('person-olive.png')));
const alone = await look(['-i', fx('street-bg.jpg'), '-i', fx('person-olive.png'), '-filter_complex', '[0]scale=360:640:force_original_aspect_ratio=increase,crop=360:640[b];[1]scale=-1:560[p];[b][p]overlay=(W-w)/2:H-h'], 360, 640);
check('one person in front of a street is found', () => assert.ok(alone.person, JSON.stringify(alone)));
const crowd = await look(['-i', fx('crowd-3s.mp4')], 270, 480);
check(`a crowd is a question (${crowd.reason})`, () => assert.strictEqual(crowd.person, null));

console.log(`\nAll ${passed} checks passed.`);
