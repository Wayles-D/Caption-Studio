/**
 * KEYFRAME CORRECTNESS HARDENING — the five fixes, at the level of the shared
 * code, plus a real export:
 *
 *  A. a caption's edits and keyframes live under its caption event's stable
 *     id; old start-time keys migrate (idempotently) onto it;
 *  B. (the editor's cleanup is browser-tested — see tests/e2e/
 *     keyframe-hardening.spec.js); here: an old orphaned key is never read
 *     by a caption that happens to start at the same instant;
 *  C. moving a text element shifts its keyframes, its words' keyframes and
 *     its time origin;
 *  D. a split's later half (timeOrigin) continues its original's entrance and
 *     word timing instead of replaying them;
 *  E. malformed keyframe data is repaired on load and cannot reach the
 *     evaluator as NaN; valid data comes back as the very same object.
 *
 *   node backend/test_keyframe_hardening.js
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import {
  getPhraseTransformKey, captionOverrideKey, legacyPhraseTransformKey, migrateCaptionTransformKeys, resolvePhraseParams
} from '../shared/captionTransform.js';
import { normalizeKeyframeList, evaluatePropertyAtTime, shiftKeyframeTimes } from '../shared/keyframes.js';
import { migrateProjectDocument } from '../shared/projectMigration.js';
import { shiftTextElementAnimation, textElementToPhrase, normalizeTextElement } from '../shared/textElement.js';
import { evaluateMotions, normalizeMotionList, resolveMotionWindow } from '../shared/motion/motion.js';
import { normalizeImageLayer } from '../shared/imageLayer.js';
import { resolveCaptionPhrases, splitCaptionEvent } from '../shared/captionEvent.js';
import { tryRenderCaptionsWithGraphics } from './utils/graphicsExport.js';
import { setExportGpu } from './utils/graphicsCompositor.js';

// --- A. Stable caption identity ------------------------------------------------
{
  const event = { id: 'cap_abc', start: 1.234, end: 2.5, wordIndices: [0] };
  assert.strictEqual(getPhraseTransformKey({ captionEventId: 'cap_abc', start: 1.234 }), 'event:cap_abc', 'a caption event phrase is keyed by its id');
  assert.strictEqual(getPhraseTransformKey({ start: 1.234 }), '123', 'a phrase with no event keeps the old key');
  const old = { 123: { rotation: 20, keyframes: [{ t: 1.3, values: { rotation: 0 } }] }, w0: { fontScale: 2 } };
  const migrated = migrateCaptionTransformKeys(old, [event]);
  assert.ok(migrated !== old && migrated['event:cap_abc'] && !migrated['123'] && migrated.w0, 'the old key moves onto the id; word keys untouched');
  assert.strictEqual(migrateCaptionTransformKeys(migrated, [event]), migrated, 'idempotent: a migrated map is returned as is');
  assert.strictEqual(migrateCaptionTransformKeys(old, []), old, 'no events: nothing moves');
  // An existing id entry is never overwritten by an old one.
  const both = migrateCaptionTransformKeys({ 123: { rotation: 1 }, 'event:cap_abc': { rotation: 2 } }, [event]);
  assert.strictEqual(both['event:cap_abc'].rotation, 2);
  // The override follows the caption wherever it moves.
  const words = [{ word: 'hi', start: 1.3, end: 1.6 }];
  const params = { captionTransforms: migrated };
  const [atOld] = resolveCaptionPhrases(words, [event]);
  const [atNew] = resolveCaptionPhrases(words, [{ ...event, start: 4.0, end: 5 }]);
  assert.strictEqual(resolvePhraseParams(params, atOld).rotation, 20);
  assert.strictEqual(resolvePhraseParams(params, atNew).rotation, 20, 'moved caption: still its own edit');
  // B. A different caption starting where an old orphaned key says: nothing inherited.
  const [other] = resolveCaptionPhrases(words, [{ id: 'cap_new', start: 1.234, end: 2.5, wordIndices: [0] }]);
  assert.strictEqual(resolvePhraseParams({ captionTransforms: { 123: { rotation: 45 } } }, other).rotation, undefined, 'an old orphaned key is never inherited by a new caption');
  // Split: the left half keeps the caption's id.
  const halves = splitCaptionEvent({ id: 'cap_x', start: 0, end: 2, wordIndices: [0, 1] }, 0, [{ start: 0, end: 1 }, { start: 1, end: 2 }]);
  assert.strictEqual(halves[0].id, 'cap_x', 'split: the left half keeps the identity');
  assert.notStrictEqual(halves[1].id, 'cap_x');
  console.log('✓ A/B: captions keyed by their stable id; old keys migrate once; orphans are never inherited; split keeps identity');
}

// --- E. Validation ---------------------------------------------------------------
{
  const valid = [{ t: 0, easing: 'ease-out', values: { rotation: 0, fontFamily: 'Anton' } }, { t: 2, values: { rotation: 90 } }];
  const v = normalizeKeyframeList(valid);
  assert.strictEqual(v.list, valid, 'valid data comes back as the same array');
  assert.strictEqual(v.repaired, 0);
  const bad = [
    { t: 2, easing: 'wobbly', values: { rotation: 90, scale: 'big' } },
    { t: NaN, values: { rotation: 10 } },
    null,
    { t: 0, values: { rotation: 0, futureThing: 7 } },
    { t: 1, values: {} },
    { t: 1.5, values: 'nope' }
  ];
  const r = normalizeKeyframeList(bad);
  assert.deepStrictEqual(r.list.map((k) => k.t), [0, 2], 'unusable entries dropped, the rest sorted');
  assert.strictEqual(r.list[1].easing, 'ease-out', 'an unknown easing becomes the default');
  assert.ok(!('scale' in r.list[1].values) && r.list[1].values.rotation === 90, 'a non-number scale dropped, its rotation kept');
  assert.strictEqual(r.list[0].values.futureThing, 7, 'a property this version does not know is kept');
  assert.deepStrictEqual(normalizeKeyframeList('garbage').list, [], 'not a list: empty');
  // The evaluator never turns a bad entry into NaN.
  const v1 = evaluatePropertyAtTime(bad, 'rotation', 1);
  assert.ok(Number.isFinite(v1), `malformed list still evaluates (${v1})`);
  assert.strictEqual(evaluatePropertyAtTime([{ t: 0, values: { scale: 'x' } }, { t: 1, values: { scale: 2 } }], 'scale', 0.5), 2);
  // The whole document.
  const doc = { captionEvents: [{ id: 'cap_abc', start: 1.234, end: 2.5, wordIndices: [0] }], captionTransforms: { 123: { keyframes: bad } }, textElements: [{ id: 't', keyframes: bad, wordTransforms: { w0: { keyframes: [{ t: 'x', values: { opacity: 1 } }] } } }], videoTransform: { keyframes: bad } };
  const out = migrateProjectDocument(doc);
  assert.strictEqual(out.migratedCaptionKeys, 1);
  assert.ok(out.repairedKeyframes > 0);
  assert.deepStrictEqual(out.doc.captionTransforms['event:cap_abc'].keyframes.map((k) => k.t), [0, 2]);
  assert.deepStrictEqual(out.doc.textElements[0].wordTransforms.w0.keyframes, []);
  const clean = { captionEvents: [], captionTransforms: { 'event:a': { keyframes: valid } }, textElements: [{ id: 't', keyframes: valid }], videoTransform: { keyframes: valid } };
  assert.strictEqual(migrateProjectDocument(clean).doc, clean, 'an up-to-date project comes back as the same object');
  console.log('✓ E: malformed keyframes repaired, never NaN; valid data untouched (same object)');
}

// --- C. Moving a text element carries its animation ------------------------------
{
  const el = normalizeTextElement({
    id: 'txt_1', kind: 'overlay', start: 2, end: 5, text: 'MOVE ME',
    keyframes: [{ t: 2.5, values: { rotation: 0 } }, { t: 4, values: { rotation: 40 } }],
    wordTransforms: { w0: { fontScale: 1.5, keyframes: [{ t: 3, values: { opacity: 0 } }] }, w1: { fontScale: 2 } }
  });
  const patch = shiftTextElementAnimation(el, 1.5);
  assert.deepStrictEqual(patch.keyframes.map((k) => k.t), [4, 5.5]);
  assert.strictEqual(patch.wordTransforms.w0.keyframes[0].t, 4.5);
  assert.strictEqual(patch.wordTransforms.w1, el.wordTransforms.w1, 'a word with no keyframes is untouched');
  assert.ok(!('timeOrigin' in patch), 'no origin to move unless it has one');
  const moved = { ...el, start: 3.5, end: 6.5, ...patch };
  // Same trajectory, 1.5s later.
  [2.5, 3, 3.7, 4].forEach((t) => assert.strictEqual(evaluatePropertyAtTime(moved.keyframes, 'rotation', t + 1.5), evaluatePropertyAtTime(el.keyframes, 'rotation', t)));
  assert.deepStrictEqual(shiftTextElementAnimation({ ...el, timeOrigin: 1 }, 2).timeOrigin, 3);
  assert.deepStrictEqual(shiftKeyframeTimes([], 2), []);
  console.log('✓ C: a moved text element keeps its animation trajectory (element and word keyframes, time origin)');
}

// --- D. The later half of a split does not replay its entrance ----------------------
{
  const motions = normalizeMotionList([{ kind: 'entrance', preset: 'slide-up', duration: 0.6, easing: 'linear' }]);
  const whole = normalizeImageLayer({ assetId: 'a', start: 1, end: 5, motions });
  const right = normalizeImageLayer({ ...whole, start: 3, timeOrigin: whole.start });
  assert.strictEqual(right.timeOrigin, 1, 'the normalizer keeps the origin');
  const atCut = evaluateMotions(right.motions, 3, right);
  assert.ok(atCut.opacity === 1 && atCut.offsetY === 0, 'after the cut: at rest, as the original was — no replay');
  // Cut inside the entrance: the right half carries on mid-way.
  const midRight = normalizeImageLayer({ ...whole, start: 1.3, timeOrigin: 1 });
  const a = evaluateMotions(whole.motions, 1.45, whole);
  const b = evaluateMotions(midRight.motions, 1.45, midRight);
  assert.deepStrictEqual(a, b, 'a cut mid-entrance continues it exactly');
  // Without an origin nothing changes.
  assert.deepStrictEqual(resolveMotionWindow({}, { start: 2, end: 4 }), { start: 2, end: 4 });
  // A text element's word timing continues too.
  const card = normalizeTextElement({
    id: 'txt_c', kind: 'overlay', start: 4, end: 8, text: 'one two', timeOrigin: 2,
    timing: [{ word: 'one', offset: 0, duration: 1 }, { word: 'two', offset: 2.5, duration: 1 }]
  });
  const phrase = textElementToPhrase(card);
  assert.deepStrictEqual(phrase.words.map((w) => w.start), [2, 4.5], 'words timed from the origin, not the later start');
  assert.strictEqual(phrase.timeOrigin, 2);
  console.log('✓ D: a split\'s later half continues its entrance and word timing; unsplit objects unchanged');
}

// --- Export: an old project and a moved caption render as the editor shows ----------
{
  setExportGpu(false);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'bhynd-kfh-'));
  const run = (args) => new Promise((resolve, reject) => {
    const p = spawn(ffmpegPath, args);
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('close', (c) => (c === 0 ? resolve() : reject(new Error(err.slice(-800)))));
  });
  const src = path.join(work, 'src.mp4');
  await run(['-y', '-f', 'lavfi', '-i', 'color=c=0x204060:s=360x640:d=3:r=25', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', src]);
  const words = [{ word: 'HELLO', start: 0.5, end: 1.0 }, { word: 'THERE', start: 1.0, end: 2.4 }];
  const base = { preset: 'caps-white', captionMode: 'sentence', fontSize: 28, position: 'center' };
  const event = { id: 'cap_exp', start: 0.5, end: 2.5, wordIndices: [0, 1] };
  const edit = { rotation: 25, keyframes: [{ t: 0.6, easing: 'linear', values: { rotation: 0 } }, { t: 2.0, easing: 'linear', values: { rotation: 50 } }] };
  const render = async (name, styles) => {
    const out = path.join(work, `${name}.mp4`);
    assert.strictEqual(await tryRenderCaptionsWithGraphics(src, words, styles, out, path.join(work, `f-${name}`)), true, `${name} renders`);
    return out;
  };
  const frameAt = async (file, t) => {
    const raw = path.join(work, `${path.basename(file)}-${t}.rgb`);
    await run(['-y', '-ss', String(t), '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', raw]);
    return fs.readFileSync(raw);
  };
  const diff = (a, b) => { let d = 0; for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b[i]); return d / a.length; };
  const current = await render('current', { ...base, captionEvents: [event], captionTransforms: { [captionOverrideKey('cap_exp')]: edit } });
  const legacy = await render('legacy', { ...base, captionEvents: [event], captionTransforms: { [legacyPhraseTransformKey(0.5)]: edit } });
  const plain = await render('plain', { ...base, captionEvents: [event], captionTransforms: {} });
  for (const t of [0.8, 1.6]) {
    const [c, l, p] = await Promise.all([frameAt(current, t), frameAt(legacy, t), frameAt(plain, t)]);
    assert.ok(diff(c, l) < 0.01, `${t}s: an old start-time-keyed export renders exactly as the current one (${diff(c, l).toFixed(4)})`);
    assert.ok(diff(c, p) > 0.2, `${t}s: and the edit really is applied (${diff(c, p).toFixed(3)} vs unedited)`);
  }
  fs.rmSync(work, { recursive: true, force: true });
  console.log('✓ export: an old project\'s caption edits and keyframes render exactly as the migrated ones');
}

console.log('\nAll keyframe hardening checks passed.');
