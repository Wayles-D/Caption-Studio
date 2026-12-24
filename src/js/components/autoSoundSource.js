/**
 * EVERY AUTOMATIC SOUND FOLLOWS "SOUNDS FROM" (V2.9.58; the rules in
 * shared/soundSource.js).
 *
 * Sounds with motion (caption templates, edit styles, auto motion), a list's
 * card pops and reveals, and a Subject flash's sound each name one of BHYND's
 * sounds. They are all made here, through autoSoundEvent: with BHYND as the
 * source it is that sound; with the free library (alone or with BHYND's) it is
 * the free recording chosen to stand in for it, once per project, levelled and
 * cut short like any free accent, or nothing at all where the free library
 * alone has nothing that fits.
 *
 * A stand-in not chosen yet is asked for (autoFreeSounds.js, the same request
 * as the sounds from what is said); when it arrives, or when the source
 * changes, each kind of automatic sound is placed again by its own module
 * (onAutoSoundRefresh). A sound the creator changed by hand is theirs and is
 * never replaced.
 */
import { appState } from '../state.js';
import { createSoundEvent } from '../../../shared/audioTimeline.js';
import { getSoundDefinition, isKnownSoundId, isUserSoundId } from '../../../shared/soundRegistry.js';
import { soundSourceOf, resolveKindSound, kindPickRequest } from '../../../shared/soundSource.js';
import { MICRO_MAX_DURATION } from '../../../shared/sfxDirection.js';
import { requestSoundPicks } from './audioTimeline.js';

/** A stand-in is cut to about its BHYND sound's own length: never shorter than this, never longer than an accent. */
const SHORTEST_STAND_IN = 0.35;
const STAND_IN_FADE_OUT = 0.08;

/**
 * The sound effect an automatic sound naming BHYND sound `soundId` becomes:
 * the ordinary clip `createSoundEvent(soundId, at, opts)` would make, or its
 * free stand-in, or null (silent). `level` scales the sound's own level (a
 * motion sound sits at 60% of it). `opts.duration`, when set, is kept: a
 * Subject flash's sound lasts as long as its flash.
 */
export function autoSoundEvent(soundId, at, { level = 1, ...opts } = {}) {
  const source = soundSourceOf(appState.soundSource);
  const { play, pick, missing } = resolveKindSound(soundId, source, appState.soundPicks?.[source]);
  if (missing && isKnownSoundId(soundId) && !isUserSoundId(soundId)) {
    const request = kindPickRequest(getSoundDefinition(soundId));
    if (request) requestSoundPicks(source, [request]);
  }
  if (play === 'silent') return null;
  if (play === 'bhynd') {
    return createSoundEvent(soundId, at, { volume: getSoundDefinition(soundId).defaultVolume * level, ...opts, basedOn: soundId });
  }
  const own = getSoundDefinition(soundId).duration || 0;
  const length = Math.min(MICRO_MAX_DURATION, Math.max(SHORTEST_STAND_IN, own), pick.duration || Infinity);
  return createSoundEvent(pick.soundId, at, {
    volume: (Number.isFinite(pick.volume) ? pick.volume : 0.5) * level,
    trimStart: pick.trimStart || 0,
    duration: length,
    fadeOut: STAND_IN_FADE_OUT,
    ...opts,
    basedOn: soundId,
    userSound: { name: pick.name || getSoundDefinition(pick.soundId).label, duration: pick.duration ?? null }
  });
}

/**
 * The BHYND sound an automatic effect is (or stands in for): `basedOn`, or
 * its own sound when that is one of BHYND's. Null for one of your own sounds.
 */
export function baseSoundOf(event) {
  if (event?.basedOn && isKnownSoundId(event.basedOn) && !isUserSoundId(event.basedOn)) return event.basedOn;
  return event && !isUserSoundId(event.soundId) && isKnownSoundId(event.soundId) ? event.soundId : null;
}

// Each kind placing itself again: registered in audioTimeline.js (which
// setSoundSource and the arriving picks call), re-exported here for them.
export { onAutoSoundRefresh, refreshAutoSounds } from './audioTimeline.js';
