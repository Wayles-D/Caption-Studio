/**
 * THE CURVE INTO A KEYFRAME (V2.9.41, shared/keyframes.js setKeyframeEntryEasing):
 * the entry at a time takes a curve; nothing else changes; a curve that is not
 * one, or no entry there, leaves the list as it was; and the curve is what
 * the move into that keyframe follows (preview and export share evaluatePropertyAtTime).
 */
import assert from 'assert';
import { setKeyframeEntryEasing, evaluatePropertyAtTime } from '../shared/keyframes.js';

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };

const list = [
  { t: 0, easing: 'ease-out', values: { opacity: 0 } },
  { t: 2, easing: 'linear', values: { opacity: 100 } },
  { t: 4, easing: 'ease-out', values: { opacity: 50 } }
];
const next = setKeyframeEntryEasing(list, 2, 'expo-in');
ok(next !== list && next[1].easing === 'expo-in', 'the entry at 2 s takes the curve');
ok(next[0] === list[0] && next[2] === list[2] && next[1].values === list[1].values, 'nothing else changes');
ok(list[1].easing === 'linear', 'the old list is untouched (Undo keeps it)');
ok(setKeyframeEntryEasing(list, 2.0001, 'ease-in')[1].easing === 'ease-in', 'found within the same-instant tolerance');
ok(setKeyframeEntryEasing(list, 3, 'ease-in') === list, 'no entry there: the same list');
ok(setKeyframeEntryEasing(list, 2, 'wobble-wobble') === list, 'not a curve: the same list');
ok(setKeyframeEntryEasing(list, 2, 'linear') === list, 'already that curve: the same list (no empty Undo step)');
ok(setKeyframeEntryEasing(list, 2, 'cubic-bezier(0.2, 0, 0, 1)')[1].easing === 'cubic-bezier(0.2, 0, 0, 1)', 'a custom curve');
ok(setKeyframeEntryEasing(list, 2, 'spring(0.4)')[1].easing === 'spring(0.4)', 'a spring');
ok(setKeyframeEntryEasing(list, 2, 'steps(1)')[1].easing === 'steps(1)', 'a hold');

const mid = (l) => evaluatePropertyAtTime(l, 'opacity', 1);
ok(Math.abs(mid(list) - 50) < 1e-6, 'linear: halfway at half time');
ok(mid(next) < 10, 'expo-in into the keyframe: barely moved at half time');
ok(Math.abs(evaluatePropertyAtTime(next, 'opacity', 3) - evaluatePropertyAtTime(list, 'opacity', 3)) < 1e-9, 'the next stretch (its own curve) is untouched');
ok(setKeyframeEntryEasing(null, 2, 'linear') === null, 'no list: nothing to do');

console.log(`test_keyframe_curve: ${checks} checks passed`);
