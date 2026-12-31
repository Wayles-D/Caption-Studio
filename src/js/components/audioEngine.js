/**
 * Live audio preview — the playback half of the audio timeline.
 *
 * Built on the Web Audio API rather than a pool of <audio> elements, for one
 * reason that matters: <audio>.play() is best-effort and arrives "soon",
 * which is fine for a notification sound and useless for an editor, where a
 * tick landing 40ms late against the word it punctuates is exactly the thing
 * the user is trying to judge. Web Audio schedules on the audio clock with
 * sample accuracy, so what the user hears in the preview is what the FFmpeg
 * mix will place in the exported file (see backend/utils/audioMixFilter.js —
 * both resolve timing from the SAME shared/audioTimeline.js data).
 *
 * TIMING MODEL. Nothing here keeps its own clock. `#preview-video` is the
 * source of time, exactly as it is for captions, keyframes and the timeline
 * ruler. On every event that can break the correspondence between video time
 * and audio-context time — play, pause, seek, rate change, or an edit to the
 * audio timeline itself — every scheduled source is torn down and the whole
 * timeline is re-scheduled from the video's current position. That is
 * deliberately blunt: re-deriving from scratch can't drift, whereas
 * incrementally patching a schedule against a media element that can stall,
 * loop or seek under you absolutely can.
 *
 * COST. Each distinct asset is fetched and decoded exactly ONCE per session
 * and cached as an AudioBuffer (`bufferCache`); an AudioBufferSourceNode is a
 * cheap, throwaway handle onto that shared buffer. Scrubbing creates no audio
 * objects at all — scheduling only happens while the video is actually
 * playing, so dragging the playhead stays as cheap as it was before this
 * feature existed.
 */
import { trackPlayUrl } from './voice.js';
import { useVoiceStore } from '../../store/voiceStore.js';
import { currentDuck, DUCK_KEYS } from './autoDuck.js';
import { duckPoints, isDucked } from '../../../shared/ducking.js';
import { hasVolumeKeyframes, volumeEnvelope } from '../../../shared/audioKeyframes.js';
import { appState, subscribe } from '../state.js';
import { resolveSoundUrl } from '../../../shared/soundRegistry.js';
import { getAudioTrackDuration, audibleSoundEvents } from '../../../shared/audioTimeline.js';
import { soundingListSpans } from '../../../shared/listCards.js';
import { getTimelineTime, isCrossingCut, isBlankAt, getTimelineRate } from '../timelineClock.js';
import { videoSoundGainAt } from '../../../shared/videoSound.js';
import { getVideoSound } from './videoSound.js';
import { clipHasTone, clipToneSamples, toneFilterParams, toneAt, isNeutralTone, TONE_FILTER } from '../../../shared/soundTone.js';
import { videoSoundClipAt } from '../../../shared/videoSound.js';

// ── A sound's tone (V2.9.61, shared/soundTone.js) ─────────────────────────
// Four filters in a row — the same four, at the same settings, the export
// uses. Web Audio's low/high-pass Q is in dB: Butterworth's 0.7071 is -3.01 dB.
const BUTTERWORTH_Q_DB = 20 * Math.log10(TONE_FILTER.butterworthQ);

/** The four filters, chained: { input, output, set(params, at, ramp) }. */
function createToneChain(context) {
  const hp = context.createBiquadFilter();
  hp.type = 'highpass'; hp.Q.value = BUTTERWORTH_Q_DB;
  const lp = context.createBiquadFilter();
  lp.type = 'lowpass'; lp.Q.value = BUTTERWORTH_Q_DB;
  const ls = context.createBiquadFilter();
  ls.type = 'lowshelf'; ls.frequency.value = TONE_FILTER.bassHz;
  const hs = context.createBiquadFilter();
  hs.type = 'highshelf'; hs.frequency.value = TONE_FILTER.trebleHz;
  hp.connect(lp); lp.connect(ls); ls.connect(hs);
  const nyquist = context.sampleRate / 2;
  const set = (p, at, how = 'set') => {
    const pairs = [[hp.frequency, p.highpass], [lp.frequency, Math.min(nyquist, p.lowpass)], [ls.gain, p.bassDb], [hs.gain, p.trebleDb]];
    pairs.forEach(([param, v]) => {
      if (how === 'ramp') param.linearRampToValueAtTime(v, at);
      else if (how === 'follow') param.setTargetAtTime(v, at, 0.015);
      else param.setValueAtTime(v, at);
    });
  };
  return { input: hp, output: hs, set };
}

/**
 * A clip's tone, scheduled: from `startAt` (context time; the clip began at
 * `when`, its seconds run `rate` times faster than the context's) along its
 * samples. null when it is as recorded throughout.
 */
function scheduleTone(context, clip, duration, when, startAt, rate) {
  if (!clipHasTone(clip)) return null;
  const chain = createToneChain(context);
  const localNow = Math.max(0, (startAt - when) * rate);
  chain.set(toneFilterParams(toneAt(clip, localNow)), startAt);
  clipToneSamples(clip, duration).forEach((s) => {
    const at = when + s.t / rate;
    if (at > startAt) chain.set(toneFilterParams(s.tone), at, 'ramp');
  });
  return chain;
}

// Where sound assets are fetched from. Local (`/sounds`) by default; point
// VITE_SOUNDS_BASE_URL at object storage/a CDN to serve them from elsewhere
// with no other change anywhere in the editor.
const SOUNDS_BASE_URL = import.meta.env.VITE_SOUNDS_BASE_URL || '/sounds';

let ctx = null;
/** url -> Promise<AudioBuffer>. Promises (not buffers) so concurrent requests for the same asset share one fetch+decode. */
const bufferCache = new Map();
/** Every currently-scheduled source, so a reschedule can tear all of them down. */
let activeSources = [];
let started = false;
let rescheduleQueued = 0; // the frame it is due in

/**
 * Which reschedule is current. Every reschedule() takes a new number, and a
 * buffer that finishes loading for an OLDER one is dropped instead of played.
 *
 * Without it, the first play of a project played every sound effect twice.
 * `play` and `playing` arrive in different animation frames, so
 * queueReschedule's per-frame coalescing lets both through; on a first play
 * the buffers are still loading, so the second reschedule's stopAll() runs
 * while nothing is scheduled yet, and then BOTH reschedules' callbacks fire on
 * the same resolved load — two sources per effect, same instant, same phase:
 * every SFX ~6dB louder in the preview than in the export. Measured on the
 * home-office test video: 19 clips, 38 sources started. It stops once buffers
 * are cached, which is why it only showed on the first press of play.
 *
 * stopAll() cannot fix this on its own — it can only stop what has already
 * been scheduled, and the duplicates are scheduled after it has run.
 */
let scheduleGeneration = 0;

function getVideo() {
  return document.getElementById('preview-video');
}

/**
 * The AudioContext, created lazily. Browsers refuse to start one outside a
 * user gesture, and every path that reaches here (pressing play, previewing a
 * sound, adding a clip) is one — but a context created before a gesture would
 * be born `suspended`, so resume() is attempted on every use rather than only
 * at construction.
 */
function getContext() {
  if (!ctx) {
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

/** url -> Promise<ArrayBuffer>: the file's bytes, fetched ahead of first play (see prefetchTimeline). */
const bytesCache = new Map();

function fetchBytes(url) {
  if (!bytesCache.has(url)) {
    bytesCache.set(url, fetch(url).then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.arrayBuffer();
    }));
  }
  return bytesCache.get(url);
}

/**
 * Downloads every sound the project uses as soon as it is known — at load,
 * and whenever a clip is added — instead of on the first press of play.
 * Fetched only, not decoded: decoding needs the AudioContext, which a browser
 * won't start before a click; decoding a short effect then takes
 * milliseconds. Without it, a fresh load's first play had to download every
 * file first, and the effects due before they arrived were silent.
 */
function prefetchTimeline() {
  (appState.soundEvents || []).forEach((event) => {
    const url = resolveSoundUrl(event.soundId, SOUNDS_BASE_URL);
    if (url && !bufferCache.has(url)) fetchBytes(url).catch(() => {});
  });
  (appState.audioTracks || []).forEach((track) => {
    const url = trackPlayUrl(track);
    if (url && !bufferCache.has(url)) fetchBytes(url).catch(() => {});
  });
}

function loadBuffer(url) {
  if (!url) return Promise.resolve(null);
  if (bufferCache.has(url)) return bufferCache.get(url);

  const promise = fetchBytes(url)
    .then((data) => {
      // Decoding takes (detaches) the bytes; the decoded buffer is cached from here on.
      bytesCache.delete(url);
      const context = getContext();
      if (!context) return null;
      return context.decodeAudioData(data);
    })
    .catch((err) => {
      // A missing/undecodable asset must never break playback of everything
      // else — the clip is simply silent, and says so once in the console.
      console.warn(`[AudioEngine] Could not load "${url}": ${err.message}`);
      // Cached as a resolved null so a broken asset isn't re-fetched on every
      // single reschedule (a play/pause/seek loop would otherwise hammer it).
      return null;
    });

  bufferCache.set(url, promise);
  return promise;
}

/** Pre-warms the decode cache so the first play doesn't have to wait on a fetch. */
export function preloadSound(soundId) {
  return loadBuffer(resolveSoundUrl(soundId, SOUNDS_BASE_URL));
}

/**
 * The decoded AudioBuffer for a URL, or null if it can't be decoded.
 *
 * Exposed so the timeline's waveform drawing (see audioWaveform.js) reads the
 * SAME decoded buffer playback uses, rather than fetching and decoding the
 * file a second time — a full-length song decodes to hundreds of megabytes of
 * float samples, so doing that twice is not a small waste.
 */
export function getDecodedAudio(url) {
  return loadBuffer(url);
}

function stopAll() {
  activeSources.forEach(({ source }) => {
    try {
      source.onended = null;
      source.stop();
      source.disconnect();
    } catch {
      // Already stopped/ended — nothing to do.
    }
  });
  activeSources = [];
}

/**
 * Schedules one buffer.
 *
 * @param {AudioBuffer} buffer
 * @param {number} when - AudioContext time to begin. May be in the past, meaning "already playing" — then `offset` covers the part already elapsed.
 * @param {number} offset - Seconds into the buffer to begin at.
 * @param {number} playDuration - How long to play for, in CONTEXT seconds (already rate-adjusted), or null for "to the end".
 * @param {object} opts - { volume, fadeIn, fadeOut, playbackRate, loop, loopStart, loopEnd, envelope }
 *   envelope (V2.9.0): a keyframed volume as [{ at: context time, v }] — followed
 *   by its own gain stage, the fades applied on top as always.
 */
function scheduleBuffer(buffer, when, offset, playDuration, opts) {
  const context = getContext();
  if (!context || !buffer) return;

  const source = context.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = opts.playbackRate || 1;
  if (opts.loop) {
    source.loop = true;
    source.loopStart = opts.loopStart || 0;
    if (opts.loopEnd) source.loopEnd = opts.loopEnd;
  }

  const gain = context.createGain();
  const volume = opts.volume ?? 1;
  const startAt = Math.max(when, context.currentTime);

  // Fades are expressed against the CLIP's own head/tail, so a clip that is
  // already partway through when playback resumes (a seek into the middle of
  // a music bed) must not restart its fade-in from zero — the elapsed part of
  // the ramp is skipped and the gain picks up where it should already be.
  const elapsed = Math.max(0, startAt - when);
  const fadeIn = opts.fadeIn || 0;
  if (fadeIn > elapsed) {
    gain.gain.setValueAtTime(volume * (elapsed / fadeIn), startAt);
    gain.gain.linearRampToValueAtTime(volume, startAt + (fadeIn - elapsed));
  } else {
    gain.gain.setValueAtTime(volume, startAt);
  }

  const fadeOut = opts.fadeOut || 0;
  if (fadeOut > 0 && playDuration != null) {
    const endAt = when + playDuration;
    const fadeStart = Math.max(startAt, endAt - fadeOut);
    gain.gain.setValueAtTime(gain.gain.value, fadeStart);
    gain.gain.linearRampToValueAtTime(0.0001, endAt);
  }

  // Its tone (V2.9.61) sits between the source and the level.
  const tone = opts.tone ? opts.tone(context, startAt) : null;
  const into = tone ? tone.input : gain;
  if (tone) tone.output.connect(gain);

  // Its own keyframed level, then the lowering under talk: each a gain that
  // follows its line from wherever playback starts.
  let from = source;
  [opts.envelope, opts.under].forEach((pts) => {
    if (!pts?.length) return;
    const level = context.createGain();
    // The level at the moment playback starts (part way along the curve after a seek)…
    const i = pts.findIndex((p) => p.at > startAt);
    const startLevel = i === -1 ? pts[pts.length - 1].v
      : i === 0 ? pts[0].v
        : pts[i - 1].v + (pts[i].v - pts[i - 1].v) * ((startAt - pts[i - 1].at) / Math.max(1e-6, pts[i].at - pts[i - 1].at));
    level.gain.setValueAtTime(startLevel, startAt);
    // …then along the rest of it.
    pts.forEach((p) => { if (p.at > startAt) level.gain.linearRampToValueAtTime(p.v, p.at); });
    from.connect(level);
    from = level;
  });
  from.connect(into);
  gain.connect(context.destination);

  const remaining = playDuration == null ? null : playDuration - elapsed;
  if (remaining != null && remaining <= 0) return;

  const entry = { source, gain, toned: !!tone };
  source.onended = () => {
    try { gain.disconnect(); } catch { /* already torn down */ }
    activeSources = activeSources.filter((s) => s !== entry);
  };

  if (remaining == null) source.start(startAt, offset);
  else source.start(startAt, offset, remaining * (opts.playbackRate || 1));

  activeSources.push(entry);
}

/**
 * Tears down every scheduled source and re-schedules the whole audio timeline
 * from the video's current position. The one and only scheduling path.
 *
 * Silent no-op while paused — which is what keeps scrubbing free: dragging
 * the playhead fires `seeked` repeatedly, and each of those just clears the
 * (empty) schedule rather than building anything.
 */
function reschedule() {
  stopAll();
  const generation = ++scheduleGeneration;

  const video = getVideo();
  if (quiet || !video || video.paused || video.ended) return;

  const context = getContext();
  if (!context) return;
  // Never schedule against a clock that isn't running. A suspended context's
  // currentTime stands still while the video plays, so every effect would be
  // silent now and then fire, late and all at once, whenever the context
  // finally resumes — typically on the user's next click, which is pause.
  if (context.state !== 'running') {
    context.resume().then(() => {
      if (generation === scheduleGeneration && context.state === 'running') queueReschedule();
    }).catch(() => {});
    return;
  }

  // The TIMELINE's rate: the picture on screen (across a cut, the stand-in's,
  // cutPlayback.js) over its piece's own speed — a piece at 2× plays its
  // player twice as fast, the timeline (and its sounds) at their own pace.
  const rate = getTimelineRate();
  // Timeline time: it runs on smoothly across a cut while the source jumps.
  const videoTime = getTimelineTime();
  const contextNow = context.currentTime;
  /**
   * True while the video is still where this schedule's mapping says it
   * should be. NOT "has the video moved since we started": it is meant to be
   * moving. Comparing against the start time instead dropped every effect on
   * a first play whose sounds took over half a second to load — the video had
   * simply played on in the meantime.
   */
  const mappingHolds = (v) => {
    const expected = videoTime + (context.currentTime - contextNow) * rate;
    return Math.abs(getTimelineTime() - expected) < 0.25;
  };
  /** A buffer arrived for this schedule: play it if the mapping still holds, otherwise rebuild from where the video is now (it's cached, so that's instant). */
  const ready = (buffer) => {
    if (!buffer || generation !== scheduleGeneration) return false;
    const v = getVideo();
    if (!v || v.paused || v.ended) return false;
    if (!mappingHolds(v)) { queueReschedule(); return false; }
    return true;
  };
  // Small lead so sources scheduled for "right now" land on a future audio
  // clock instant rather than racing it (which the spec resolves as "start
  // immediately", losing sub-block accuracy for that one clip).
  const anchor = contextNow + 0.02;

  /** Video-timeline seconds -> AudioContext seconds. The whole synchronization contract, in one line. */
  const toContextTime = (t) => anchor + (t - videoTime) / rate;

  // The same "heard" rule the export uses — clashing automatic sounds play once (V2.9.7).
  audibleSoundEvents(appState.soundEvents, soundingListSpans(appState.lists)).forEach((event) => {
    const url = resolveSoundUrl(event.soundId, SOUNDS_BASE_URL);
    loadBuffer(url).then((buffer) => {
      // The schedule this buffer was requested for may have been torn down
      // while the fetch/decode was in flight (a seek, a pause, a stall).
      // Re-checking here is what stops a late decode from playing a sound for
      // a position the user has already left.
      if (!ready(buffer)) return;

      // Anything trimmed off the HEAD is skipped, so what is left is what
      // plays — the same offset the exporter's atrim uses.
      const offset = Math.max(0, Math.min(event.trimStart || 0, Math.max(0, buffer.duration - 0.01)));
      const naturalDuration = (buffer.duration - offset) / (event.playbackRate || 1);
      const clipDuration = event.duration != null
        ? Math.min(event.duration, naturalDuration)
        : naturalDuration;
      const when = toContextTime(event.startTime);
      // Context-seconds: a video played at 2x compresses the effect's
      // footprint on the timeline the same way it compresses everything else.
      const playDuration = clipDuration / rate;
      if (when + playDuration <= context.currentTime) return; // already over
      // A keyframed level follows its curve (clip seconds -> context time).
      const envelope = hasVolumeKeyframes(event) ? volumeEnvelope(event, clipDuration).map((pt) => ({ at: when + pt.t / rate, v: pt.v })) : null;
      scheduleBuffer(buffer, when, offset, playDuration, {
        tone: (ctx, startAt) => scheduleTone(ctx, event, clipDuration, when, startAt, rate),
        envelope,
        volume: envelope ? 1 : event.volume,
        fadeIn: event.fadeIn,
        fadeOut: event.fadeOut,
        playbackRate: (event.playbackRate || 1) * rate
      });
    });
  });

  const duck = currentDuck();
  (appState.audioTracks || []).forEach((track) => {
    if (!track.enabled || !track.url) return;
    loadBuffer(trackPlayUrl(track)).then((buffer) => {
      if (!ready(buffer)) return;

      // sourceDuration may not have been known when the clip was created
      // (metadata still loading); the decoded buffer is authoritative, so an
      // untrimmed clip resolves its length from the real media here.
      const trimEnd = track.trimEnd != null ? Math.min(track.trimEnd, buffer.duration) : buffer.duration;
      const windowLength = Math.max(0, trimEnd - track.trimStart);
      if (windowLength <= 0) return;

      const declared = getAudioTrackDuration(track);
      const clipDuration = declared != null ? Math.min(declared, windowLength) : windowLength;
      const when = toContextTime(track.startTime);
      const playDuration = clipDuration / rate;
      if (when + playDuration <= context.currentTime) return;

      // Seeking into the middle of a bed must resume from the matching point
      // in the media, not restart it.
      const elapsed = Math.max(0, context.currentTime - when) * rate;
      const envelope = hasVolumeKeyframes(track) ? volumeEnvelope(track, clipDuration).map((pt) => ({ at: when + pt.t / rate, v: pt.v })) : null;
      scheduleBuffer(buffer, when, track.trimStart + elapsed, playDuration, {
        tone: (ctx, startAt) => scheduleTone(ctx, track, clipDuration, when, startAt, rate),
        envelope,
        // Down while someone talks (V2.9.139).
        under: isDucked(duck, track.id) ? duckPoints(duck, track.startTime, clipDuration).map((pt) => ({ at: when + pt.t / rate, v: pt.v })) : null,
        volume: envelope ? 1 : track.volume,
        fadeIn: track.fadeIn,
        fadeOut: track.fadeOut,
        playbackRate: rate,
        loop: track.loop,
        loopStart: track.trimStart,
        loopEnd: trimEnd
      });
    });
  });
}

// --- The video's own audio level -------------------------------------------
//
// Two paths, and which one is used matters for reliability:
//
//   0-100%: written straight to `<video>.volume`. Native, synchronous, and
//   completely independent of the AudioContext — so the overwhelming majority
//   of sessions (including every session that never touches this control)
//   carry no added risk whatsoever.
//
//   Above 100%: a media element cannot amplify (its `volume` is capped at 1),
//   so the element is routed through a Web Audio gain node instead. That
//   routing is PERMANENT for the element once made and makes the element's
//   audio depend on the AudioContext being running, which is why it is created
//   lazily — only if and when the user actually asks for a boost, never
//   speculatively.
//
//   An EDITED video (V2.5.0) is routed too, once it plays with its context
//   running: crossing a cut hands the sound from one player to the other
//   (src/js/cutPlayback.js), and only Web Audio can fade that over 10ms —
//   the export's fade (backend/utils/editedSource.js). An element's own
//   `volume` changes once per painted frame: ~50ms at best, a click at worst.
//
// Each player routed has its own FADE gain (the crossing's), and both feed one
// LEVEL gain (the user's volume, boost and mute):
//   #preview-video          -> fade -+
//   #preview-video-standby  -> fade -+-> level -> speakers
let videoGainNode = null; // the level
let videoTone = null; // its tone (V2.9.61): level -> tone -> speakers
const videoRoutes = new WeakMap(); // element -> { source, fade }
let videoSourceFailed = false;

function routeVideo(element) {
  if (videoRoutes.has(element)) return videoRoutes.get(element);
  if (videoSourceFailed || !element) return null;
  const context = getContext();
  if (!context) return null;
  try {
    if (!videoGainNode) {
      videoGainNode = context.createGain();
      videoTone = createToneChain(context);
      videoGainNode.connect(videoTone.input);
      videoTone.output.connect(context.destination);
    }
    const source = context.createMediaElementSource(element);
    const fade = context.createGain();
    source.connect(fade);
    fade.connect(videoGainNode);
    const route = { source, fade };
    videoRoutes.set(element, route);
    return route;
  } catch (err) {
    // Most likely a cross-origin video the context isn't allowed to read, or
    // an element already routed elsewhere. Boost (and the 10ms cut fade) is
    // simply unavailable then — the native path below still gives full
    // 0-100% control.
    console.warn(`[AudioEngine] Cannot route the video through Web Audio (boost above 100% unavailable): ${err.message}`);
    videoSourceFailed = true;
    return null;
  }
}

/**
 * A fader for one player's own sound, for crossing a cut — or null when it
 * cannot have one (no running AudioContext: routing then would silence the
 * video; or the browser refused). `fade(to, seconds)` ramps from wherever
 * the sound is now, sample-accurately. Routing a player for the first time
 * carries the user's level over onto the level gain.
 */
export function videoFader(element) {
  if (!element) return null;
  let route = videoRoutes.get(element);
  if (!route) {
    if (!ctx || ctx.state !== 'running') return null;
    route = routeVideo(element);
    if (!route) return null;
    applyVideoAudio();
  }
  return (to, seconds = 0) => {
    const gain = route.fade.gain;
    const now = ctx.currentTime;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    if (seconds > 0) gain.linearRampToValueAtTime(to, now + seconds);
    else gain.setValueAtTime(to, now);
  };
}

/**
 * Applies the current video-audio settings to the `<video>` element. Called
 * whenever they change and whenever the element is (re)attached, so a newly
 * uploaded video immediately inherits the level the user already set.
 */
// The video's sound as parts on its lane (V2.9.25): src/js/components/videoSound.js.
const videoSoundClips = getVideoSound;

/**
 * The video's own sound level now, before any transition crossfade: muted
 * (switched off, inside a gap, or its part on the Video sound lane silent),
 * and the level (0–2) its part and the volume give.
 */
export function videoSoundLevel() {
  if (quiet) return { muted: true, volume: 0 };
  const t = getTimelineTime();
  const sound = videoSoundClips();
  // Its part on the Video sound lane: that part's level, fades, mute.
  const part = sound.plain ? 1 : videoSoundGainAt(sound.clips, t);
  return {
    muted: appState.videoMuted === true || isBlankAt(t) || part <= 0,
    volume: Math.min(2, Math.max(0, (appState.videoVolume ?? 1) * part))
  };
}

// Everything silent while the mic is on (V2.9.139, ./recordVoice.js): the
// video plays for the person to talk over, and must not be recorded with them.
let quiet = false;
export function setQuiet(on) {
  quiet = !!on;
  applyVideoAudio();
  queueReschedule();
}

// How far a transition's sound crossfade has brought the incoming shot in
// (V2.9.40, src/js/components/cutOutgoing.js): 1 outside one.
let cutSoundGain = 1;

/** The incoming shot's share of the sound during a transition crossfade (0–1). */
export function setCutSoundGain(gain) {
  const g = Math.min(1, Math.max(0, Number.isFinite(gain) ? gain : 1));
  if (Math.abs(g - cutSoundGain) < 1e-3) return;
  cutSoundGain = g;
  applyVideoAudio();
}

/** What the video's own sound is played at now, for the browser tests: the level gain when routed, else the element's volume. */
export function videoOutputLevel() {
  const video = getVideo();
  if (!video) return null;
  if (video.muted) return 0;
  return videoRoutes.has(video) && videoGainNode ? videoGainNode.gain.value : video.volume;
}

/** How many sounds playing now go through a tone, for the browser tests. */
export function playingTonedSounds() {
  return activeSources.filter((s) => s.toned).length;
}

/** The tone of the video's own sound at the playhead (its part's), or null when as recorded. */
function videoToneNow() {
  const sound = videoSoundClips();
  if (sound.plain) return null;
  const t = getTimelineTime();
  const part = videoSoundClipAt(sound.clips, t);
  if (!part || !clipHasTone(part)) return null;
  const tone = toneAt(part, t - part.start);
  return isNeutralTone(tone) ? null : tone;
}

/** The video's tone now, for the browser tests: the filters' settings, or null when it plays as recorded. */
let videoToneParams = null;
export function videoToneLevel() {
  return videoTone && videoRoutes.has(getVideo()) ? videoToneParams : null;
}

export function applyVideoAudio() {
  const video = getVideo();
  if (!video) return;
  // A tone needs the Web Audio route (like a boost); only on a running context,
  // so routing never silences the video.
  const tone = videoToneNow();
  if (tone && !videoRoutes.has(video) && ctx?.state === 'running') routeVideo(video);
  if (videoTone && ctx) {
    videoToneParams = toneFilterParams(tone);
    videoTone.set(videoToneParams, ctx.currentTime, 'follow');
  }

  // Inside a deleted piece left as a gap (V2.5.0) the video is silent — its
  // picture is black, its sound was deleted with it.
  const level = videoSoundLevel();
  const muted = level.muted;
  const volume = level.volume * cutSoundGain;

  video.muted = muted;

  if (videoRoutes.has(video) || (volume > 1 && routeVideo(video))) {
    // The element runs at unity and the level gain carries the whole level,
    // so the two never multiply together into something unexpected — and the
    // stand-in, feeding the same gain, is heard at the same level.
    video.volume = 1;
    videoGainNode.gain.value = muted ? 0 : volume;
    return;
  }
  // No Web Audio route — clamp a boost rather than pretend to apply it.
  video.volume = Math.min(1, volume);
  // The stand-in covering a cut is heard instead of it: the same level.
  const standIn = document.getElementById('preview-video-standby');
  if (standIn?.classList.contains('is-standing-in') && !videoRoutes.has(standIn)) standIn.volume = video.volume;
}

/**
 * Stops playback AND retires the current schedule. Bumping the generation is
 * what matters on a stall (`waiting`): the video is frozen but not paused, so
 * a sound whose decode finishes during the stall would otherwise pass every
 * check and play over a frozen picture. `playing` reschedules afterwards.
 */
function halt() {
  // One already asked for would start the sounds again a frame from now.
  cancelAnimationFrame(rescheduleQueued);
  rescheduleQueued = 0;
  scheduleGeneration++;
  stopAll();
}

/**
 * Coalesces bursts of reschedule requests into one per frame. An edit like
 * dragging a clip fires a state notification per pointermove; without this,
 * each one would tear down and rebuild the entire schedule mid-drag.
 */
function queueReschedule() {
  if (rescheduleQueued) return;
  rescheduleQueued = requestAnimationFrame(() => {
    rescheduleQueued = 0;
    reschedule();
  });
}

/**
 * Lines the sound effects and music up with the clock again — after the
 * preview held still across a cut (src/js/cutPlayback.js), which this engine
 * cannot see: #preview-video's events are ignored while a crossing is on.
 */
export function resyncTimelineAudio() {
  queueReschedule();
}

/**
 * Plays one sound immediately, outside the timeline — the "preview this
 * effect" button in the sound picker. Goes through the same buffer cache, so
 * auditioning a sound also warms it for playback.
 */
export function previewSound(soundId, volume) {
  const context = getContext();
  if (!context) return;
  loadBuffer(resolveSoundUrl(soundId, SOUNDS_BASE_URL)).then((buffer) => {
    if (!buffer) return;
    scheduleBuffer(buffer, context.currentTime + 0.01, 0, null, { volume: volume ?? 0.8, playbackRate: 1 });
  });
}

/** A sound file decoded, or null when it cannot be. */
export async function decodeSound(url) {
  const buffer = await loadBuffer(url);
  // One that did not come may come next time it is asked for.
  if (!buffer) { bufferCache.delete(url); bytesCache.delete(url); }
  return buffer;
}

/** Auditions any sound file, from `trimStart` seconds in. */
export function previewUrl(url, volume = 1, trimStart = 0) {
  const context = getContext();
  if (!context) return;
  loadBuffer(url).then((buffer) => {
    if (buffer) scheduleBuffer(buffer, context.currentTime + 0.01, trimStart, null, { volume, playbackRate: 1 });
  });
}

/** Auditions an imported audio track from its own trim-in point. */
export function previewAudioTrack(track) {
  const context = getContext();
  if (!context || !track?.url) return;
  loadBuffer(trackPlayUrl(track)).then((buffer) => {
    if (!buffer) return;
    const trimEnd = track.trimEnd != null ? Math.min(track.trimEnd, buffer.duration) : buffer.duration;
    scheduleBuffer(buffer, context.currentTime + 0.01, track.trimStart, Math.max(0, trimEnd - track.trimStart), {
      volume: track.volume,
      fadeIn: track.fadeIn,
      fadeOut: track.fadeOut,
      playbackRate: 1
    });
  });
}

/** Stops anything this engine is currently playing (timeline or audition). */
export function stopPreview() {
  stopAll();
}

/**
 * Reads an audio file's duration in the browser, so a newly imported track
 * knows its own length immediately (for the timeline clip's width and its
 * trim bounds) without waiting for a server round-trip.
 */
export function readAudioDuration(url) {
  return loadBuffer(url).then((buffer) => (buffer ? buffer.duration : null));
}

/**
 * Wires the engine to the video element and the audio timeline's state.
 * Called once from PreviewStage.jsx's mount effect, alongside the existing
 * initPreviewWorkspace()/initCanvasTransform() calls.
 *
 * Guarded against double-initialization for the same reason preview.js and
 * sidebarInspector.js are: Vite Fast Refresh can re-run a mount effect with
 * no cleanup, which would otherwise leave two engines scheduling the same
 * sounds (audibly doubled).
 */
export function initAudioEngine() {
  if (started) return;
  started = true;

  const attach = (video) => {
    if (!video || video.dataset.audioEngineBound === 'true') {
      // Re-applied even for an already-bound element: React swaps the `src`
      // in place on a new upload, and a fresh source resets `volume`/`muted`
      // to their defaults, which would silently discard the user's level.
      if (video) applyVideoAudio();
      return;
    }
    video.dataset.audioEngineBound = 'true';
    applyVideoAudio();
    // Every event that can invalidate the video-time <-> audio-time mapping.
    // Crossing a cut, #preview-video seeks (and may wait) while the stand-in
    // plays on: the timeline clock never stops, so neither does the schedule.
    ['play', 'playing', 'seeked', 'ratechange'].forEach((name) => {
      // (#preview-video also changes speed, hidden, to catch the stand-in up: not the timeline's rate.)
      video.addEventListener(name, (e) => { if (!(isCrossingCut() && (e.type === 'seeked' || e.type === 'playing' || e.type === 'ratechange'))) queueReschedule(); });
    });
    ['pause', 'ended', 'emptied', 'waiting'].forEach((name) => {
      video.addEventListener(name, (e) => { if (!(isCrossingCut() && e.type === 'waiting')) halt(); });
    });
  };

  // Creates/resumes the AudioContext INSIDE a real user gesture. Scheduling
  // runs a frame after `play` — outside the click — and a context first
  // touched there (or one born suspended because a waveform decoded at page
  // load) can stay suspended, which is a silent first play.
  const unlock = () => {
    const context = getContext();
    if (context?.state === 'running') {
      ['pointerdown', 'keydown'].forEach((n) => document.removeEventListener(n, unlock, true));
    }
  };
  ['pointerdown', 'keydown'].forEach((n) => document.addEventListener(n, unlock, true));

  attach(getVideo());
  prefetchTimeline();
  // The <video> is mounted by React and may not exist yet on the first call
  // (and is replaced when a new upload swaps the source), so re-attach on a
  // short poll rather than assuming a single stable element. Cheap, and it
  // keeps this module free of any coupling to React's mount ordering.
  const pollId = setInterval(() => attach(getVideo()), 500);

  // Edits to the audio timeline while playing take effect immediately —
  // adding a sound mid-playback should be audible on this pass, not the next.
  const unsubscribers = [
    // A track's finished voice arriving (V2.9.128).
    useVoiceStore.subscribe((s, was) => { if (s.tracks !== was.tracks) { prefetchTimeline(); queueReschedule(); } }),
    ...DUCK_KEYS.filter((k) => k !== 'audioTracks').map((key) => subscribe(key, () => { if ((appState.audioTracks || []).length) queueReschedule(); })),
    ...['soundEvents', 'audioTracks'].map((key) => subscribe(key, () => { prefetchTimeline(); queueReschedule(); })),
    // The video's own level is applied to the element directly rather than
    // scheduled, so it takes effect instantly — including mid-playback.
    ...['videoVolume', 'videoMuted', 'videoSoundClips'].map((key) => subscribe(key, applyVideoAudio))
  ];
  // The parts' levels change with time (fades, keyframes, a silenced part):
  // while the video plays they are applied every frame.
  let levelFrame = 0;
  const followLevel = () => {
    levelFrame = 0;
    const video = getVideo();
    if (!video || video.paused || videoSoundClips().plain) return;
    applyVideoAudio();
    levelFrame = requestAnimationFrame(followLevel);
  };
  const startFollowing = () => { if (!levelFrame) levelFrame = requestAnimationFrame(followLevel); };
  const levelPoll = setInterval(() => {
    const video = getVideo();
    if (video && !video.dataset.videoSoundBound) {
      video.dataset.videoSoundBound = 'true';
      ['play', 'playing', 'seeked'].forEach((name) => video.addEventListener(name, () => { applyVideoAudio(); startFollowing(); }));
    }
  }, 500);
  unsubscribers.push(() => { clearInterval(levelPoll); if (levelFrame) cancelAnimationFrame(levelFrame); });

  return () => {
    clearInterval(pollId);
    ['pointerdown', 'keydown'].forEach((n) => document.removeEventListener(n, unlock, true));
    unsubscribers.forEach((fn) => fn());
    stopAll();
    started = false;
  };
}

// DEV ONLY. This engine cannot be hot-swapped. A hot update re-runs this file
// as a new module, but initAudioEngine is only called on mount and the video is
// already marked bound, so the NEW copy never listens — while the OLD copy
// keeps listening against the old copy of the editor state, which never sees
// a clip added after the update. The result was a timeline whose sounds went
// silent while the library's preview (which needs no listener) still played.
// So the module accepts its own hot updates — including ones that arrive
// through anything it imports — and answers each with a full page reload.
// Vite calls this ONLY for a hot update, never on a normal page load. (An
// earlier version counted evaluations instead; after a long editing session
// the dev server can serve one module under two URLs on a FRESH load, which
// that version mistook for a stale copy and reloaded forever.
// hot.decline() would say the same thing, but Vite implements it as a no-op.)
if (import.meta.hot) {
  import.meta.hot.accept(() => window.location.reload());
}
