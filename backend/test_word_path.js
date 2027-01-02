/**
 * A CAPTION WORD MOVED BY HAND (shared/wordPath.js):
 *   - the drag becomes the word's own journey: same line, same time, steadied;
 *     a press that goes nowhere is no journey; dropped back near its place it
 *     lands exactly there; dragged off the picture it is gone;
 *   - timing: it starts as the word is said, fits inside its caption, slower
 *     and faster; the same in every way captions are shown;
 *   - behind: passes behind and comes out, never vanishing where it stands;
 *   - REAL EXPORTS against segment.mp4's ground truth: the word is where the
 *     path says, hidden by the person while it passes behind them and over
 *     them when it does not, and nothing else in the picture changes.
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import ffmpegPath from 'ffmpeg-static';
import {
  buildWordPath, normalizeWordPath, wordPathAt, wordPathWindow, wordPathTimes, behindSpans, wordsGoBehind, movedWords, wordContainer, wordPathRelations, lineSpan
} from '../shared/wordPath.js';
import { withCaptionSpans, CAPTIONS_BEHIND_ID, normalizeOcclusion } from '../shared/objects/occlusion.js';
import { resolveLayerStack, withCaptionsBehind, layerRuns } from '../shared/visualLayers.js';
import { buildTrack, normalizeTrack } from '../shared/objects/tracking.js';
import { buildSegmentation, encodeRLE, maskFrame, DEFAULT_SEGMENTATION_CONFIG } from '../shared/objects/segmentation.js';
import { prepareVideoComposition } from './utils/videoDecoration.js';
import { buildFullTimelineSegments } from './utils/graphicsFrameGenerator.js';
import { compositeGraphicsCaptionTrack } from './utils/graphicsCompositor.js';
import { truth, visibleMask, W as FW, H as FH } from '../tests/fixtures/objects/make-crossing.mjs';

console.log('--- A caption word moved by hand ---');
const HOME = { x: 165, y: 450, width: 60, height: 24 };
/** A finger going from a to b in `secs`, held still before and after, with a shake. */
const finger = (points, secs, { shake = 0, hold = 0 } = {}) => {
  const out = [];
  const n = Math.round(secs * 60);
  for (let i = 0; i <= n + hold * 120; i++) {
    const u = Math.min(1, Math.max(0, (i - hold * 60) / n)) * (points.length - 1);
    const k = Math.min(points.length - 2, Math.floor(u));
    const f = u - k;
    out.push({ t: i / 60, x: points[k][0] + (points[k + 1][0] - points[k][0]) * f + (i % 2 ? shake : -shake), y: points[k][1] + (points[k + 1][1] - points[k][1]) * f });
  }
  return out;
};

console.log('\n[Test 1] The drag becomes the journey');
{
  const p = normalizeWordPath(buildWordPath(finger([[165, 450], [265, 250]], 0.6, { shake: 1.5, hold: 0.4 }), HOME, 586));
  const end = p.pts.at(-1);
  assert.ok(Math.hypot(end[0] - 100, end[1] + 200) < 3, `it ends where the finger let go (${end})`);
  assert.ok(p.dur > 0.5 && p.dur < 1.3, `in the time the hand took, its waiting left out (${p.dur})`);
  for (let i = 2; i < p.pts.length; i++) {
    const bend = Math.abs(p.pts[i][0] - 2 * p.pts[i - 1][0] + p.pts[i - 2][0]);
    assert.ok(bend < 4, `no shake left (${bend})`);
  }
  assert.strictEqual(buildWordPath(finger([[165, 450], [167, 451]], 0.3), HOME, 586), null, 'a press is not a journey');
  const round = buildWordPath(finger([[165, 450], [265, 250], [168, 453]], 1), HOME, 586);
  assert.deepStrictEqual(round.pts.at(-1), [0, 0], 'let go near its own place: exactly there');
  const off = buildWordPath(finger([[165, 450], [329, 450]], 0.5), HOME, 586);
  assert.ok(off.leaves && off.pts.at(-1)[0] >= 165 + 30, 'let go at the edge: right off the picture');
  const from = buildWordPath(finger([[70, 100], [165, 450]], 0.7), HOME, 586);
  assert.ok(from.enters && Math.hypot(...from.pts[0].map((v, i) => v - [-95, -350][i])) < 20, 'started elsewhere: it comes from there');
  assert.strictEqual(normalizeWordPath({ pts: [[1, 'x']] }), null, 'junk is no path');
  console.log('  ✓ same line, same time, steady; home, off the picture, from elsewhere; a press is nothing');
}

const word = { word: 'FLY', start: 1, end: 1.4, wordIndex: 1 };
const phrase = { start: 0.2, end: 2.8, words: [{ word: 'make', start: 0.2, end: 1, wordIndex: 0 }, word, { word: 'now', start: 2.4, end: 2.8, wordIndex: 2 }], breakAfterIndices: [] };
const drawn = (fields = {}) => ({ ...buildWordPath(finger([[165, 450], [265, 250]], 0.6), HOME, 586), behind: 'auto', trackKey: null, spans: [], rest: false, ...fields });
const withPath = (p) => ({ w1: { path: p } });

console.log('\n[Test 2] When it goes');
{
  const params = (f) => ({ captionTransforms: withPath(drawn(f)) });
  const at = (t, f) => wordPathAt(params(f), word, phrase, t);
  assert.ok(!at(0.9).moving && at(0.9).x === 0, 'at home until it is said');
  assert.ok(at(1.2).moving && at(1.2).y < 0);
  assert.ok(!at(2.7).moving && Math.abs(at(2.7).x - 100) < 3, 'then it stays where it was put');
  const span = (f, c = phrase) => { const w = wordPathWindow(normalizeWordPath(drawn(f)), word, c); return w.end - w.start; };
  assert.ok(span({ speed: 0.5 }) > span() * 1.5 && span({ speed: 2 }) < span() * 0.6, 'slower, faster');
  const tight = wordContainer('word', phrase, word);
  const w = wordPathWindow(normalizeWordPath(drawn({ speed: 0.5 })), word, tight);
  assert.ok(w.start >= tight.start - 1e-9 && w.end <= tight.end + 1e-9, 'one word at a time: all of it while the word is up');
  assert.deepStrictEqual(wordContainer('rolling-stack', phrase, word, () => phrase.words), lineSpan(phrase.words));
  assert.strictEqual(at(0.9, { enters: true }).shown, false, 'coming from elsewhere: not there before it sets off');
  console.log('  ✓ as it is said, inside its caption, slower and faster, in every caption mode');
}

console.log('\n[Test 3] Behind, and out again');
{
  const over = (a, b) => (u) => u >= a && u <= b;
  const once = behindSpans('auto', over(0.4, 0.6));
  assert.ok(once.spans.length === 1 && !once.rest && Math.abs(once.spans[0][0] - 0.4) < 0.03 && Math.abs(once.spans[0][1] - 0.6) < 0.03);
  assert.deepStrictEqual(behindSpans('auto', over(0, 0.3)).spans, [], 'sets off from on top of them: in front, it does not vanish');
  assert.deepStrictEqual(behindSpans('auto', over(0.7, 1)), { spans: [], rest: false }, 'stops on them: in front, to be read');
  assert.deepStrictEqual(behindSpans('all', () => false), { spans: [[0, 1]], rest: true });
  assert.deepStrictEqual(behindSpans('none', () => true), { spans: [], rest: false });
  const t = withPath(drawn({ trackKey: 'k', spans: once.spans }));
  assert.ok(wordsGoBehind(t) && !wordsGoBehind(withPath(drawn())));
  const moved = movedWords(t, [phrase]);
  // On a video with its first second cut off, the timeline is a second behind the original.
  const [rel] = wordPathRelations(t, moved, (a, b) => [[a - 1, b - 1]]);
  const { start, end } = wordPathWindow(moved[0].path, word, phrase);
  assert.ok(Math.abs(rel.start - (start + once.spans[0][0] * (end - start) - 1)) < 1e-6, 'the person is in front on the timeline\'s clock');
  assert.ok(normalizeOcclusion(rel).spans.length === 1 && normalizeOcclusion(rel).trackKey === 'k');
  assert.ok(wordPathTimes(moved[0].path, word, phrase).cuts.length === 4);
  const stack = withCaptionsBehind(resolveLayerStack({ textElements: [], imageLayers: [], shapeLayers: [] }));
  assert.ok(stack.findIndex((e) => e.id === CAPTIONS_BEHIND_ID) < stack.findIndex((e) => e.id === 'captions') && layerRuns(stack).some((r) => r.kind === CAPTIONS_BEHIND_ID), 'a run of its own, under the captions');
  // Whole captions behind someone, on an edited video: the same clock.
  const caps = normalizeOcclusion({ trackKey: 'k', layerIds: ['captions'], which: 'picked', captionIds: ['a'], start: 0, end: 9 });
  const [onTimeline] = withCaptionSpans([caps], [{ captionEventId: 'a', start: 5, end: 6 }], (a, b) => [[a - 2, b - 2]]);
  assert.deepStrictEqual(onTimeline.spans, [[3, 4]]);
  console.log('  ✓ passes behind and comes out; on the timeline\'s clock; its own run');
}

console.log('\n[Test 4] Real exports: where the path says, and the person over it');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-wordpath-'));
const SEGMENT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'tests', 'fixtures', 'objects', 'segment.mp4');
const run = (args) => new Promise((resolve, reject) => {
  const proc = spawn(ffmpegPath, args); let err = '';
  proc.stderr.on('data', (d) => { err += d; }); proc.on('error', reject);
  proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err.slice(-2000)))));
});
{
  const DURATION = 3; const FPS = 15; const KEYS = [0.4, 0.8, 1.2, 1.6, 2];
  const samples = []; for (let t = 0; t <= DURATION + 1e-9; t += 0.2) samples.push({ time: +t.toFixed(3), box: truth('olive', +t.toFixed(3), 'segment'), confidence: 0.95, state: 'tracked' });
  const track = normalizeTrack({ ...buildTrack({ detection: { id: 'd', class: 'person', label: 'Person', confidence: 0.95, box: samples[0].box, time: 0 }, config: {}, samples, ends: { forward: { reason: 'video-end', time: DURATION }, backward: { reason: 'video-start', time: 0 } } }), source: { videoKey: 'v', detectionCacheKey: 'd' } });
  let grid; const masks = [];
  for (const t of KEYS) {
    const full = await visibleMask('olive', t, 'segment'); const frame = maskFrame(truth('olive', t, 'segment'), DEFAULT_SEGMENTATION_CONFIG.margin);
    const gw = 96; const gh = Math.round((gw * frame.height * FH) / (frame.width * FW)); grid = { width: gw, height: gh };
    const alpha = new Uint8Array(gw * gh);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { const vx = Math.round((frame.x + ((x + 0.5) / gw) * frame.width) * FW); const vy = Math.round((frame.y + ((y + 0.5) / gh) * frame.height) * FH); if (vx >= 0 && vy >= 0 && vx < FW && vy < FH) alpha[y * gw + x] = full[vy * FW + vx]; }
    masks.push(Buffer.from(encodeRLE(alpha)).toString('base64'));
  }
  const record = buildSegmentation({ track, trackKey: 'k', config: { ...DEFAULT_SEGMENTATION_CONFIG, step: 0.4 }, grid, keyframes: KEYS.map((time) => ({ time, confidence: 0.95, level: 'high', state: 'tracked' })) });

  const comp0 = prepareVideoComposition({ composition: null, videoStyle: null, sourceWidth: FW, sourceHeight: FH, outDir: path.join(work, 'c') });
  const W = comp0.width; const H = comp0.height; const unit = 330 / W;
  const placed = ([x, y]) => [((W - comp0.boxWidth) / 2 + x * comp0.boxWidth) * unit, ((H - comp0.boxHeight) / 2 + y * comp0.boxHeight) * unit];
  // Straight through the man's middle, from one side of the picture to the other.
  const him = truth('olive', 1.2, 'segment');
  const mid = placed([him.x + him.width / 2, him.y + him.height * 0.4]);
  const said = { word: 'WAHALA', start: 0.5, end: 1, wordIndex: 0 };
  const caption = { start: 0.5, end: 2.5, words: [said], breakAfterIndices: [] };
  const base = { preset: 'caps-white', captionMode: 'sentence', fontSize: 30, textColor: '#FF00FF', position: 'custom', customPosX: 50, customPosY: 90 };
  let home = null; // where the caption puts it, seen in an export where nobody moved it
  // Slow, straight, and stopped over him for the middle of it, so a whole frame can be looked at.
  const go = (b) => {
    const pts = []; for (let i = 0; i <= 45; i++) { const u = Math.min(1, i / 15); pts.push([(mid[0] - home.x) * u, (mid[1] - home.y) * u]); }
    return { pts, dur: 1.5, speed: 1, enters: false, leaves: false, behind: 'auto', trackKey: 'k', spans: b ? [[0.4, 0.95]] : [], rest: false };
  };
  const render = async (name, p, mode = 'sentence') => {
    const dir = path.join(work, name); fs.mkdirSync(dir, { recursive: true });
    const comp = prepareVideoComposition({ composition: null, videoStyle: null, sourceWidth: FW, sourceHeight: FH, outDir: path.join(dir, 'comp') });
    const transforms = p ? { w0: { path: p } } : {};
    const moved = movedWords(transforms, [caption], (ph, w) => wordContainer(mode, ph, w, () => ph.words));
    const params = { ...base, captionMode: mode, captionTransforms: transforms, occlusions: JSON.stringify(wordPathRelations(transforms, moved)), occlusionTracks: JSON.stringify({ k: track }), occlusionSegmentations: JSON.stringify({ k: { record, masks: masks.join(' ') } }) };
    const built = await buildFullTimelineSegments([caption], params, comp.width, comp.height, DURATION, dir, { frameRate: String(FPS), videoBox: { boxWidth: comp.boxWidth, boxHeight: comp.boxHeight } });
    const out = path.join(work, `${name}.mp4`);
    await compositeGraphicsCaptionTrack(SEGMENT, built.captions, out, { duration: DURATION, canvasWidth: W, canvasHeight: H, frameRate: String(FPS), composition: comp, layerRuns: built.runs });
    return { out, built };
  };
  const frameAt = async (file, t) => { const raw = `${file}-${Math.round(t * 1000)}.rgb`; await run(['-y', '-ss', String(t - 0.004), '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', raw]); return fs.readFileSync(raw); };
  /** Where a render is not the plain video: the word. */
  const written = (b, plain, i) => Math.abs(b[i] - plain[i]) + Math.abs(b[i + 1] - plain[i + 1]) + Math.abs(b[i + 2] - plain[i + 2]) > 150;
  const centre = (b, plain) => { const box = [W, H, 0, 0]; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (written(b, plain, (y * W + x) * 3)) { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); } return { x: ((box[0] + box[2]) / 2) * unit, y: ((box[1] + box[3]) / 2) * unit }; };
  const nothing = path.join(work, 'plain.mp4');
  await run(['-y', '-i', SEGMENT, '-vf', `scale=${W}:${H}`, '-crf', '12', nothing]);


  for (const mode of ['sentence', 'rolling-stack']) {
    const still = await render(`still-${mode}`, null, mode);
    // Stopped over him, in the middle of its time back there. A stacked line is over when its last word is.
    const LOOK = mode === 'sentence' ? 1.6 : 0.8;
    const plain = await frameAt(nothing, LOOK);
    const SAID = 0.9; home = centre(await frameAt(still.out, SAID), await frameAt(nothing, SAID));
    const [front, back] = await Promise.all([render(`front-${mode}`, go(false), mode), render(`back-${mode}`, go(true), mode)]);
    assert.ok(back.built.runs.some((r) => r.kind === CAPTIONS_BEHIND_ID) && back.built.runs.some((r) => r.kind === 'subject'), 'the word\'s own run, with the person over it');
    assert.ok(!front.built.runs.some((r) => r.kind === CAPTIONS_BEHIND_ID), 'never behind: no extra work');
    const [a, b] = await Promise.all([frameAt(front.out, LOOK), frameAt(back.out, LOOK)]);
    const c = centre(a, plain);
    assert.ok(Math.abs(c.x - mid[0]) < 6 && Math.abs(c.y - mid[1]) < 8, `the word is where it was dragged (${c.x.toFixed(0)}, ${c.y.toFixed(0)} for ${mid.map((v) => v.toFixed(0))})`);
    const full = await visibleMask('olive', LOOK, 'segment');
    let on = 0; let hidden = 0; let beside = 0; let kept = 0;
    for (let y = 2; y < H - 2; y += 1) for (let x = 2; x < W - 2; x += 1) {
      const i = (y * W + x) * 3; if (!written(a, plain, i)) continue;
      const vx = Math.round(((x - (W - comp0.boxWidth) / 2) / comp0.boxWidth) * FW); const vy = Math.round(((y - (H - comp0.boxHeight) / 2) / comp0.boxHeight) * FH);
      if (vx < 3 || vy < 3 || vx >= FW - 3 || vy >= FH - 3) continue;
      const near = [full[vy * FW + vx], full[(vy - 3) * FW + vx], full[(vy + 3) * FW + vx], full[vy * FW + vx - 3], full[vy * FW + vx + 3]];
      if (near.every((v) => v > 250)) { on++; if (!written(b, plain, i)) hidden++; } else if (near.every((v) => v === 0)) { beside++; if (written(b, plain, i)) kept++; }
    }
    assert.ok(on > 100 && hidden / on > 0.9, `hidden where he is (${hidden} of ${on})`);
    assert.ok(beside > 50 && kept / beside > 0.9, `still there beside him (${kept} of ${beside})`);
    // Out again: after its time back there, exactly the picture it would have been.
    const after = await Promise.all([front.out, back.out].map((f) => frameAt(f, 2.3)));
    let differs = 0; for (let i = 0; i < after[0].length; i += 3) if (Math.abs(after[0][i] - after[1][i]) > 24) differs++;
    assert.ok(differs < W * H * 0.002, `in front again afterwards (${differs} pixels differ)`);
    console.log(`  ✓ ${mode}: dragged place, hidden by him while behind, back in front after`);
  }
}
fs.rmSync(work, { recursive: true, force: true });
console.log('\nAll moved-word tests passed.');
