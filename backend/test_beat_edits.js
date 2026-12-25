/**
 * BEAT-ASSISTED EDITING (V2.9.67) — which beats a tool uses, the pictures'
 * spans, the zoom / shake / flash keyframes, the keywords said on a beat and
 * merging new keys into old ones (shared/rhythm/beatEdits.js), checked
 * against the keyframe engine the preview and export use.
 */
import assert from 'assert';
import { pickBeats, pictureSlots, zoomKeyframes, shakeKeyframes, flashKeyframes, keywordsOnBeats, mergeKeyframes } from '../shared/rhythm/beatEdits.js';
import { evaluatePropertyAtTime } from '../shared/keyframes.js';

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };
const near = (a, b, tol, m) => ok(Math.abs(a - b) <= tol, `${m} (${a} vs ${b})`);
console.log('--- Beat-assisted editing ---');

// 120 bpm: a beat every 0.5 s from 0.25 s; bar starts every 4th.
const beats = Array.from({ length: 24 }, (_, i) => ({ time: 0.25 + i * 0.5, strength: i % 4 === 0 ? 1 : 0.6, index: i, type: i % 4 === 0 ? 'downbeat' : 'beat' }));

// 1. Which beats.
{
  const all = pickBeats(beats, { start: 1, end: 4 });
  ok(all.length === 6 && all[0].time === 1.25 && all.at(-1).time === 3.75, `every beat in the part (${all.map((b) => b.time)})`);
  const two = pickBeats(beats, { start: 1, end: 4, every: 'two' });
  ok(two.length === 3 && two[1].time === 2.25, 'every 2nd, from the first in the part');
  const bars = pickBeats(beats, { start: 0, end: 12, every: 'bar' });
  ok(bars.every((b) => b.type === 'downbeat') && bars.length === 6, 'bar starts are the downbeats');
  const plain = beats.map(({ type, ...b }) => ({ ...b, type: 'beat' }));
  ok(pickBeats(plain, { start: 0, end: 12, every: 'bar' }).length === 6, 'without downbeats, every 4th beat');
  ok(pickBeats(beats, { start: 20, end: 30 }).length === 0 && pickBeats(null).length === 0, 'none outside, none from nothing');
  ok(pickBeats(beats, { start: 1.25, end: 1.25 }).length === 1, 'a beat on the edge counts');
}

// 2. Pictures: one per beat, beat to beat.
{
  const times = [1, 1.5, 2, 2.5, 3];
  const slots = pictureSlots(times, 3, { end: 4 });
  ok(slots.length === 3 && slots.map((s) => s.index).join() === '0,1,2', 'three pictures, three slots, in order');
  ok(slots[0].start === 1 && slots[0].end === 1.5 && slots[2].end === 2.5, 'each from its beat to the next');
  const looped = pictureSlots(times, 2, { end: 3.5, loop: true });
  ok(looped.length === 5 && looped.map((s) => s.index).join() === '0,1,0,1,0', 'repeated until the beats run out');
  ok(looped.at(-1).end === 3.5, 'the last one ends at the part\'s end');
  const more = pictureSlots([1, 2], 5, { end: 10 });
  ok(more.length === 2 && more[1].end > 2, 'more pictures than beats: as many as fit, the last given a beat\'s length');
  ok(pictureSlots(times, 0).length === 0, 'no pictures, no slots');
}

// 3. Zoom: in on the beat, back out, at its own scale between.
{
  const times = [1, 2];
  const keys = zoomKeyframes(times, { strength: 'medium', baseAt: () => 1.1 });
  near(evaluatePropertyAtTime(keys, 'scale', 0.9), 1.1, 1e-6, 'held at its own zoom before the beat');
  near(evaluatePropertyAtTime(keys, 'scale', 1), 1.1 * 1.12, 1e-6, 'punched in on the beat');
  near(evaluatePropertyAtTime(keys, 'scale', 1.5), 1.1, 1e-6, 'back out between beats');
  near(evaluatePropertyAtTime(keys, 'scale', 2), 1.1 * 1.12, 1e-6, 'and again on the next');
  const strong = zoomKeyframes([1], { strength: 'strong' });
  ok(Math.max(...strong.map((k) => k.values.scale)) > Math.max(...zoomKeyframes([1], { strength: 'subtle' }).map((k) => k.values.scale)), 'stronger zooms further');
  const quick = zoomKeyframes([1, 1.1], {});
  ok(quick[2].t < 1.1, 'beats close together: each hit ends before the next');
}

// 4. Shake: jolts that die away, a little closer, then back.
{
  const keys = shakeKeyframes([2], { strength: 'medium' });
  const xs = keys.map((k) => k.values.positionX);
  ok(Math.max(...xs.map(Math.abs)) > 1.5, 'it moves');
  ok(Math.abs(xs[1]) > Math.abs(xs[3]), 'each jolt smaller than the last');
  near(evaluatePropertyAtTime(keys, 'positionX', 2.5), 0, 1e-6, 'back where it was after');
  ok(evaluatePropertyAtTime(keys, 'scale', 2.05) > 1, 'held closer while it shakes, so no edge shows');
  near(evaluatePropertyAtTime(keys, 'scale', 2.5), 1, 1e-6, 'and back to its size');
}

// 5. Flash: clear, bright on the beat, fading; in the layer's own time.
{
  const keys = flashKeyframes([1, 2], 0.95, { strength: 'strong' });
  near(evaluatePropertyAtTime(keys, 'opacity', 0), 0, 1e-6, 'clear at the layer\'s start');
  near(evaluatePropertyAtTime(keys, 'opacity', 0.05), 100, 1e-6, 'full on the first beat (layer time)');
  near(evaluatePropertyAtTime(keys, 'opacity', 0.6), 0, 1e-6, 'clear between beats');
  near(evaluatePropertyAtTime(keys, 'opacity', 1.05), 100, 1e-6, 'full on the second');
  ok(new Set(keys.map((k) => k.t)).size === keys.length, 'one keyframe a moment');
  ok(Math.max(...flashKeyframes([1], 0.9, { strength: 'subtle' }).map((k) => k.values.opacity)) < 100, 'subtle is softer');
}

// 6. Keywords said on a beat.
{
  const words = [{ start: 0.98, isKeyword: true }, { start: 1.3, isKeyword: true }, { start: 2.05 }, { start: 2.02, isKeyword: true }, { start: 5, isKeyword: true }];
  ok(keywordsOnBeats(words, [1, 2], {}).join() === '0,3', 'keywords near a beat; not off-beat ones, not plain words');
  ok(keywordsOnBeats(words, [1, 2, 5], { end: 3 }).join() === '0,3', 'only inside the part');
  ok(keywordsOnBeats(words, [2], { keywordsOnly: false }).join() === '2,3', 'any word when asked');
}

// 7. New keys merged into old ones.
{
  const old = [{ t: 0, easing: 'ease-out', values: { scale: 1, rotation: 5 } }, { t: 1.01, easing: 'ease-out', values: { scale: 2, opacity: 50 } }];
  const merged = mergeKeyframes(old, [{ t: 1, easing: 'linear', values: { scale: 1.2 } }]);
  ok(merged.length === 3, 'a nearby key keeps its other values');
  ok(merged.find((k) => k.t === 1.01).values.scale === undefined && merged.find((k) => k.t === 1.01).values.opacity === 50, 'its clashing value goes');
  ok(merged[0].values.rotation === 5, 'keys elsewhere untouched');
  const twice = mergeKeyframes(mergeKeyframes([], zoomKeyframes([1], {})), zoomKeyframes([1], {}));
  ok(twice.length === 3, 'running a tool twice does not pile keys up');
  const gone = mergeKeyframes([{ t: 1.01, values: { scale: 3 } }], [{ t: 1, values: { scale: 1 } }]);
  ok(gone.length === 1, 'a key left empty goes');
}

console.log(`All ${checks} beat editing checks passed.`);
