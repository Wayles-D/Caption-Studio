/**
 * AN OBJECT EFFECT AS A KEYFRAME TARGET (V2.9.1) — what the timeline's ◆ and
 * its diamonds need for the selected effect (keyframeEngine.js dispatches
 * here), on shared/objects/effectKeyframes.js. Its look is changed in the
 * Objects panel; once keyframed, a change there becomes a keyframe at the
 * playhead (objectEffects.js). Times count from the effect's start; the
 * timeline speaks timeline time — they cross that boundary here.
 */
import { appState } from '../state.js';
import { getTimelineTime } from '../timelineClock.js';
import { removeKeyframeEntry, moveKeyframeEntry, findKeyframeEntryNear, setKeyframeEntryEasing } from '../../../shared/keyframes.js';
import { keyframeEffectNow, effectAtTime, readEffectValue, hasEffectKeyframes } from '../../../shared/objects/effectKeyframes.js';
import { getObjectEffect, updateObjectEffect } from './objectEffects.js';

export function selectedEffectTarget() {
  const id = appState.selectedObjectEffectId;
  const effect = id ? getObjectEffect(id) : null;
  return effect || null;
}

const now = () => getTimelineTime();

export function addOrUpdateEffectKeyframeAtPlayhead() {
  const effect = selectedEffectTarget();
  if (effect) updateObjectEffect(effect.id, { keyframes: keyframeEffectNow(effect, now()) }, { recordHistory: true });
}

export function hasEffectKeyframeAtPlayhead() {
  const effect = selectedEffectTarget();
  return !!effect && !!findKeyframeEntryNear(effect.keyframes, now() - effect.start);
}

export const currentEffectHasKeyframes = () => hasEffectKeyframes(selectedEffectTarget());

/** Its opacity at the playhead for the timeline's Opacity field (0–100, as every other target); nothing else there applies. */
export function getCurrentEffectValue(property) {
  const effect = selectedEffectTarget();
  if (!effect || property !== 'opacity') return undefined;
  const v = readEffectValue(effectAtTime(effect, now()), 'opacity');
  return v === undefined ? undefined : v * 100;
}

export function setEffectValue(property, value) {
  const effect = selectedEffectTarget();
  if (!effect || property !== 'opacity' || effect.appearance.opacity === undefined) return;
  updateObjectEffect(effect.id, { appearance: { ...effect.appearance, opacity: value / 100 } }, { recordHistory: true });
}

export function getEffectKeyframeEntries() {
  const effect = selectedEffectTarget();
  return (effect?.keyframes || []).map((k) => ({ ...k, t: k.t + effect.start }));
}

export function getEffectKeyframeTimestamps() {
  return getEffectKeyframeEntries().map((k) => k.t).sort((a, b) => a - b);
}

export function deleteEffectKeyframeAt(time) {
  const effect = selectedEffectTarget();
  if (!effect) return;
  const next = removeKeyframeEntry(effect.keyframes, time - effect.start);
  if (next !== effect.keyframes) updateObjectEffect(effect.id, { keyframes: next }, { recordHistory: true });
}

/** The curve into the selected effect's keyframe at `time` (V2.9.41). */
export function setEffectKeyframeEasingAt(time, easing) {
  const effect = selectedEffectTarget();
  if (!effect) return;
  const next = setKeyframeEntryEasing(effect.keyframes, time - effect.start, easing);
  if (next !== effect.keyframes) updateObjectEffect(effect.id, { keyframes: next }, { recordHistory: true });
}

export function moveEffectKeyframeAt(oldTime, newTime) {
  const effect = selectedEffectTarget();
  if (!effect) return;
  const next = moveKeyframeEntry(effect.keyframes, oldTime - effect.start, newTime - effect.start);
  if (next !== effect.keyframes) updateObjectEffect(effect.id, { keyframes: next }, { recordHistory: true });
}
