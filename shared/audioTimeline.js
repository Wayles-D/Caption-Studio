/**
 * The audio timeline's data model — storage + normalization ONLY, no DOM, no
 * Web Audio, no FFmpeg. Pure functions in/out, exactly like
 * shared/keyframes.js, so the live preview engine
 * (src/js/components/audioEngine.js) and the export pipeline
 * (backend/utils/audioMixFilter.js) resolve every clip's timing and gain from
 * the SAME code rather than from two implementations that can disagree.
 * That shared resolution is what makes "preview timing == export timing" a
 * structural property here instead of something to keep manually in sync.
 *
 * TWO DISTINCT CONCEPTS, never merged:
 *
 *   Sound effect (SFX) — a short, punctuating sound at ONE instant: tick,
 *   pop, whoosh. It refers to a semantic sound ID from
 *   shared/soundRegistry.js (never a file path), it has no source media of
 *   its own to trim, and it is placed by a time. Several may overlap freely.
 *
 *   Audio track — a long piece of media the user imported: music, ambience,
 *   a voiceover. It owns an uploaded file, occupies a SPAN of the timeline,
 *   and can be trimmed into that span.
 *
 * They live in two separate lists and get two separate timeline lanes,
 * because they are two different editing gestures — "place a beat" vs.
 * "lay a bed under the whole video".
 *
 * TIME IS ALWAYS IN SECONDS on the same axis as #preview-video.currentTime
 * and the keyframe engine's `t`. There is deliberately no second clock.
 */
import { normalizeDuck } from './ducking.js';
import { getSoundDefinition, isKnownSoundId, withCurrentSound, FALLBACK_SOUND_ID, isUserSoundId, userSoundAssetId, registerUserSound } from './soundRegistry.js';
import { normalizeVideoSoundClip, isDefaultVideoSound } from './videoSound.js';
import { normalizeVideoVoice, voiceField } from './voicePolish.js';
import { normalizeKeyframeList } from './keyframes.js';
import { toneField } from './soundTone.js';

// V2.9.0: a clip's volume keyframes (shared/audioKeyframes.js), times from its start — absent when it has none.
function volumeKeyframesField(raw) {
  const { list } = normalizeKeyframeList(raw);
  return Array.isArray(list) && list.length ? { keyframes: list } : {};
}

/** Sensible bounds — playbackRate's range matches what FFmpeg's `atempo` accepts in a single stage. */
export const MIN_PLAYBACK_RATE = 0.5;
export const MAX_PLAYBACK_RATE = 2;
export const MAX_VOLUME = 2; // allows a quiet asset to be boosted past unity

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function finiteOr(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Stable-enough unique id. Not cryptographic — it only has to be unique
 * within one project's own two clip lists, which it is by construction
 * (monotonic counter + time + randomness).
 */
let idCounter = 0;
export function createClipId(prefix) {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}${idCounter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

// --- Sound effects ---------------------------------------------------------

/**
 * A new sound event at `startTime`.
 *
 * Kept deliberately small — sound ID, when, how loud, fades, rate, on/off —
 * rather than modelling everything a DAW clip could have. The one hard
 * requirement is that `startTime` means exactly the same instant to the
 * preview and to the exporter.
 *
 * PROVENANCE — three states, not two, because "who placed this" and "has the
 * creator since touched it" are different questions and reconciliation needs
 * both:
 *   source 'manual'                     -> the creator placed it
 *   source 'ai', userModified false     -> an untouched suggestion; a re-run
 *                                          may freely replace it
 *   source 'ai', userModified true      -> the creator moved/re-sounded/
 *                                          re-levelled a suggestion. It keeps
 *                                          its AI origin for display, but
 *                                          reconciliation must treat it as
 *                                          the creator's, not regenerable.
 *
 * `eventType` records which semantic moment an AI-placed one came from, and
 * `eventKey` is that moment's STABLE identity (type + resolved timestamp — the
 * same key the analysis de-duplicates on). Identity has to survive a re-run,
 * because the clip's own `id` is regenerated each time: the key is what lets
 * reconciliation recognise "this suggestion is already on the timeline" and
 * what a tombstone refers to when the creator deletes one and does not want
 * it resurrected.
 */
export function createSoundEvent(soundId, startTime, overrides = {}) {
  const safeId = isKnownSoundId(soundId) ? soundId : FALLBACK_SOUND_ID;
  return normalizeSoundEvent({
    id: createClipId('sfx'),
    type: 'sound',
    soundId: safeId,
    startTime,
    volume: getSoundDefinition(safeId).defaultVolume,
    fadeIn: 0,
    fadeOut: 0,
    playbackRate: 1,
    // How far INTO the asset playback begins, and how long it runs.
    // duration null = to the end of the asset. Together these are what
    // makes a sound effect trimmable without moving it: trimStart changes
    // which part is heard, startTime changes when it is heard.
    trimStart: 0,
    duration: null,
    enabled: true,
    source: 'manual',
    eventType: null,
    eventKey: null,
    userModified: false,
    // Set when this effect exists BECAUSE of another timeline object (an
    // image's entrance, a caption reveal). Purely a back-reference for the
    // UI and for cascade-delete — timing still comes from `startTime` on this
    // one shared timeline, so an attached effect is not a special case
    // anywhere in the preview or export path.
    attachedTo: null,
    ...overrides
  });
}

export function normalizeSoundEvent(saved) {
  if (!saved || typeof saved !== 'object') return null;
  const raw = withCurrentSound(saved);
  const soundId = isKnownSoundId(raw.soundId) ? raw.soundId : FALLBACK_SOUND_ID;
  // One of your own sounds (V2.9.28): its name and length travel with it, and
  // put it in the sound registry wherever the project opens (browser or export).
  if (isUserSoundId(soundId) && raw.userSound) registerUserSound({ assetId: userSoundAssetId(soundId), name: raw.userSound.name, duration: raw.userSound.duration });
  const userSound = isUserSoundId(soundId)
    ? { name: getSoundDefinition(soundId).label, duration: getSoundDefinition(soundId).duration ?? null }
    : null;
  const duration = raw.duration == null ? null : Math.max(0, finiteOr(raw.duration, 0)) || null;
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : createClipId('sfx'),
    type: 'sound',
    soundId,
    startTime: Math.max(0, finiteOr(raw.startTime, 0)),
    volume: clamp(finiteOr(raw.volume, getSoundDefinition(soundId).defaultVolume), 0, MAX_VOLUME),
    ...volumeKeyframesField(raw.keyframes),
    ...toneField(raw.tone),
    fadeIn: Math.max(0, finiteOr(raw.fadeIn, 0)),
    fadeOut: Math.max(0, finiteOr(raw.fadeOut, 0)),
    playbackRate: clamp(finiteOr(raw.playbackRate, 1), MIN_PLAYBACK_RATE, MAX_PLAYBACK_RATE),
    trimStart: Math.max(0, finiteOr(raw.trimStart, 0)),
    duration,
    enabled: raw.enabled !== false,
    // 'motion' (V2.6.9): placed by Sounds with motion with the captions'
    // motion (shared/motion/motionSounds.js) — replaced when auto-motion is
    // re-run or cleared, unless the creator has edited it. 'list' (V2.8.6):
    // a list's card pops and reveals (shared/listCards.js), replaced whenever
    // the list changes.
    // 'cut-flash' (V2.9.37): a Subject flash's sound at its cut (shared/cutEffects.js
    // cutFlashSounds), kept at the cut when cuts move, removed with the flash.
    source: ['ai', 'motion', 'list', 'cut-flash'].includes(raw.source) ? raw.source : 'manual',
    eventType: typeof raw.eventType === 'string' ? raw.eventType : null,
    eventKey: typeof raw.eventKey === 'string' && raw.eventKey ? raw.eventKey : null,
    userModified: raw.userModified === true,
    // The BHYND sound an automatic effect was placed for (V2.9.58): itself, or
    // the one its free recording stands in for, so it can follow "Sounds from".
    ...(typeof raw.basedOn === 'string' && raw.basedOn && !isUserSoundId(raw.basedOn) && isKnownSoundId(raw.basedOn) ? { basedOn: raw.basedOn } : {}),
    attachedTo: raw.attachedTo && typeof raw.attachedTo === 'object' ? raw.attachedTo : null,
    ...(userSound ? { userSound } : {})
  };
}

/**
 * THE LENGTH OF A SOUND EFFECT, in timeline seconds.
 *
 * The asset's own length comes from the registry (no decoding needed), is
 * reduced by anything trimmed off its head, and divided by the playback
 * rate — a sound played at 2x occupies half the timeline. An explicit
 * `duration` (the user trimmed its tail) wins, but can never run past the
 * end of the asset.
 */
export function soundEventNaturalDuration(event) {
  const asset = getSoundDefinition(event.soundId)?.duration;
  if (!(asset > 0)) return null; // unknown until the buffer is decoded
  const rate = event.playbackRate || 1;
  return Math.max(0, asset - (event.trimStart || 0)) / rate;
}

export function soundEventDuration(event) {
  const natural = soundEventNaturalDuration(event);
  if (event.duration == null) return natural;
  return natural == null ? event.duration : Math.min(event.duration, natural);
}

/** Whether anything has been trimmed off either end — i.e. whether Full length would do something. */
export function isSoundEventTrimmed(event) {
  return (event.trimStart || 0) > 1e-4 || event.duration != null;
}

// --- Audio tracks ----------------------------------------------------------

/**
 * A new audio track clip.
 *
 * `assetId` is the server-side file this clip plays (see the /api/upload/audio
 * endpoint) and is what the exporter resolves to a real path; `url` is the
 * browser-side URL the preview decodes. Both refer to the SAME uploaded file
 * — the two fields exist only because the two runtimes address it differently.
 *
 * `trimStart`/`trimEnd` are offsets INTO the source media (not timeline
 * times), which is what makes "move the clip" and "trim the clip" independent
 * operations rather than one gesture that silently changes the other.
 */
export function createAudioTrack(asset, overrides = {}) {
  return normalizeAudioTrack({
    id: createClipId('aud'),
    type: 'audio',
    name: asset?.name || 'Audio',
    assetId: asset?.assetId || null,
    url: asset?.url || null,
    sourceDuration: asset?.duration ?? null,
    startTime: 0,
    trimStart: 0,
    trimEnd: null, // null = to the end of the source media
    volume: 0.5, // a bed sits under speech by default, not level with it
    fadeIn: 0,
    fadeOut: 0,
    loop: false,
    enabled: true,
    ...overrides
  });
}

export function normalizeAudioTrack(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const sourceDuration = raw.sourceDuration == null ? null : Math.max(0, finiteOr(raw.sourceDuration, 0));
  const trimStart = Math.max(0, finiteOr(raw.trimStart, 0));
  let trimEnd = raw.trimEnd == null ? null : Math.max(0, finiteOr(raw.trimEnd, 0));
  // A trim window that has collapsed or inverted (possible after dragging a
  // handle past its partner, or after editing the stored JSON by hand) would
  // otherwise reach FFmpeg as an `atrim` with end <= start, which produces an
  // empty stream and a silent clip with no error anywhere.
  if (trimEnd != null && trimEnd <= trimStart) trimEnd = null;
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : createClipId('aud'),
    type: 'audio',
    name: typeof raw.name === 'string' && raw.name ? raw.name : 'Audio',
    assetId: typeof raw.assetId === 'string' ? raw.assetId : null,
    url: typeof raw.url === 'string' ? raw.url : null,
    sourceDuration,
    startTime: Math.max(0, finiteOr(raw.startTime, 0)),
    trimStart,
    trimEnd,
    volume: clamp(finiteOr(raw.volume, 0.5), 0, MAX_VOLUME),
    ...volumeKeyframesField(raw.keyframes),
    ...toneField(raw.tone),
    ...voiceField(raw),
    fadeIn: Math.max(0, finiteOr(raw.fadeIn, 0)),
    fadeOut: Math.max(0, finiteOr(raw.fadeOut, 0)),
    loop: raw.loop === true,
    // Talked into the app (V2.9.139): a voice, so music goes down under it.
    ...(raw.recorded === true ? { recorded: true } : {}),
    enabled: raw.enabled !== false
  };
}

/**
 * How long an audio-track clip occupies the timeline, given its trim window.
 * Returns null when the source's own length isn't known yet AND no trim end
 * bounds it — the caller (timeline UI) draws nothing rather than guessing a
 * width, and the exporter simply doesn't trim the tail.
 */
export function getAudioTrackDuration(track) {
  if (!track) return null;
  if (track.trimEnd != null) return Math.max(0, track.trimEnd - track.trimStart);
  if (track.sourceDuration != null) return Math.max(0, track.sourceDuration - track.trimStart);
  return null;
}

/** The clip's [start, end) on the timeline, or null when its length isn't yet known. */
export function getAudioTrackRange(track) {
  const duration = getAudioTrackDuration(track);
  if (duration == null) return null;
  return { start: track.startTime, end: track.startTime + duration };
}

// --- The video's own audio -------------------------------------------------

/**
 * The source video's own soundtrack is the THIRD volume in the mix, alongside
 * sound effects and imported tracks — and it is the one everything else is
 * balanced against, so it needs the same controls rather than being an
 * untouchable constant at unity.
 *
 * It is modelled here (not as a caption style) because it belongs to the
 * audio mix: the preview applies it to the <video> element and the exporter
 * applies it to `[0:a]`, both reading THIS resolved value, so what the user
 * hears while editing is what the exported file contains.
 */
export const VIDEO_AUDIO_DEFAULTS = { volume: 1, muted: false };

export function normalizeVideoAudio(raw) {
  const value = raw && typeof raw === 'object' ? raw : {};
  return {
    volume: clamp(finiteOr(value.volume, VIDEO_AUDIO_DEFAULTS.volume), 0, MAX_VOLUME),
    muted: value.muted === true,
    // Its parts on the Video sound lane (V2.9.25, ./videoSound.js) — laid
    // over the timeline by the exporter, which knows its length.
    ...(Array.isArray(value.clips) && value.clips.length ? { clips: value.clips.map(normalizeVideoSoundClip) } : {}),
    // What is done to its voice (V2.9.128, ./voicePolish.js): a finished file
    // both the preview and the export play, so nothing here mixes it.
    ...(normalizeVideoVoice(value.voice) ? { voice: normalizeVideoVoice(value.voice) } : {})
  };
}

/** Whether the video's audio is anything other than "play it exactly as it is". */
export function isDefaultVideoAudio(videoAudio) {
  const v = normalizeVideoAudio(videoAudio);
  return !v.muted && Math.abs(v.volume - 1) < 1e-6 && isDefaultVideoSound(v.clips);
}

// --- Whole-timeline helpers ------------------------------------------------

/**
 * The canonical shape passed across the wire and into both renderers:
 * `{ soundEvents, audioTracks }`, each normalized and time-sorted.
 *
 * Accepts a JSON STRING as well as an object — the initial-upload request
 * sends style params as multipart form fields, where every value arrives
 * stringified, while /regenerate sends real JSON. Handling both here means
 * neither caller needs to know which transport it happens to be on.
 */
export function normalizeAudioTimeline(raw) {
  let value = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      value = null;
    }
  }
  const soundEvents = (Array.isArray(value?.soundEvents) ? value.soundEvents : [])
    .map(normalizeSoundEvent)
    .filter(Boolean)
    .sort((a, b) => a.startTime - b.startTime);
  const audioTracks = (Array.isArray(value?.audioTracks) ? value.audioTracks : [])
    .map(normalizeAudioTrack)
    .filter(Boolean)
    .sort((a, b) => a.startTime - b.startTime);
  return { soundEvents, audioTracks, video: normalizeVideoAudio(value?.video), listSpans: normalizeListSpans(value?.listSpans), duck: normalizeDuck(value?.duck) };
}

/** The lists that make their own sounds, as { start, end } on the timeline (see silencedSoundIds). */
function normalizeListSpans(raw) {
  return (Array.isArray(raw) ? raw : [])
    .filter((s) => s && Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start)
    .map((s) => ({ start: s.start, end: s.end }));
}

/**
 * Whether anything at all would be mixed — the exporter's "leave the audio
 * path completely untouched" check.
 *
 * Turning the video's own volume down (or muting it) counts, even with no
 * clips: the mix is the only place that change can be applied, so skipping it
 * would silently export the original soundtrack at full level while the
 * preview played it quiet.
 */
export function hasAnyAudio(timeline) {
  if (!timeline) return false;
  return (timeline.soundEvents || []).some((e) => e.enabled)
    || (timeline.audioTracks || []).some((t) => t.enabled && (t.assetId || t.url))
    || !isDefaultVideoAudio(timeline.video);
}

/**
 * WHEN AUTOMATIC SOUNDS CLASH (V2.9.7). Keyword sounds ('ai'), the template's
 * motion sounds ('motion') and a list's card sounds ('list') are each placed
 * by their own feature, so two can land on the same instant — a doubled tick.
 * Within SOUND_CLASH_SECONDS of each other, only the one tied to what is on
 * screen plays: a card's sound over a motion sound over a keyword sound. A
 * sound the creator placed or changed outranks them all and is never silenced.
 * And while a list with its own sounds is on the video (`listSpans`), the
 * analysis's sounds for that list (its whoosh, a tick per item) are silent:
 * the cards already sound those moments.
 * Nothing is deleted — take the list away and the keyword sound is back.
 */
export const SOUND_CLASH_SECONDS = 0.3;
const AUTO_SOUND_RANK = { ai: 1, motion: 2, list: 3 };
const soundRank = (e) => (e.userModified ? Infinity : AUTO_SOUND_RANK[e.source] ?? Infinity);

const LIST_EVENT_TYPES = new Set(['list_start', 'list_item']);
const LIST_LEAD_SECONDS = 0.5;

/** Ids of the enabled sounds a higher-ranked sound (or a sounding list) covers — heard by neither the preview nor the export. */
export function silencedSoundIds(events, listSpans = []) {
  const on = (events || []).filter((e) => e && e.enabled);
  const silenced = new Set();
  on.forEach((e) => {
    const rank = soundRank(e);
    if (rank === Infinity) return;
    if (e.source === 'ai' && LIST_EVENT_TYPES.has(e.eventType)
      && listSpans.some((s) => e.startTime >= s.start - LIST_LEAD_SECONDS && e.startTime <= s.end)) { silenced.add(e.id); return; }
    if (on.some((o) => o !== e && soundRank(o) > rank && Math.abs(o.startTime - e.startTime) < SOUND_CLASH_SECONDS)) silenced.add(e.id);
  });
  return silenced;
}

/** The sound effects actually heard: enabled, and not covered by a clashing one or a sounding list. */
export function audibleSoundEvents(events, listSpans = []) {
  const silenced = silencedSoundIds(events, listSpans);
  return (events || []).filter((e) => e && e.enabled && !silenced.has(e.id));
}

/** Only the clips that should actually be heard — the one definition of "enabled" both runtimes use. */
export function getActiveAudio(timeline) {
  const normalized = timeline && timeline.soundEvents ? timeline : normalizeAudioTimeline(timeline);
  return {
    soundEvents: audibleSoundEvents(normalized.soundEvents, normalized.listSpans || []),
    audioTracks: normalized.audioTracks.filter((t) => t.enabled && (t.assetId || t.url)),
    video: normalizeVideoAudio(normalized.video),
    duck: normalizeDuck(normalized.duck)
  };
}
