/**
 * PLAYING ACROSS A CUT (V2.5.0) — gapless preview of an edited video.
 *
 * Once the video has been cut (shared/timelineMap.js), playing the timeline
 * means jumping the player from the end of one piece to the start of the
 * next. A <video> cannot do that invisibly: a seek takes tens to hundreds of
 * milliseconds, during which the picture freezes and the sound drops out —
 * at every cut.
 *
 * So the editor has a second player, the STAND-IN (#preview-video-standby):
 *   1. Ahead of each cut it waits, paused, on the first frame of the next
 *      piece, decoded and ready.
 *   2. At the cut it starts playing and is shown over #preview-video, which
 *      only then seeks to the same place (plus how long a seek usually takes).
 *   3. When #preview-video has landed and is showing frames again, the
 *      stand-in is hidden and goes back to waiting for the next cut.
 * Everything else in the editor keeps reading #preview-video through the
 * timeline clock (src/js/timelineClock.js), which reads the stand-in while it
 * is on screen — so the playhead, captions and sound effects run on smoothly
 * through the cut.
 *
 * An uncut video never gives the stand-in a source: nothing extra is decoded.
 */
import { subscribe } from './state.js';
import {
  getSegments, isUncut, getActiveIndex, setActiveIndex, setStandIn, isCrossingCut, onTimelineSeek, isBlankAt, getTimelineTime, getActiveSegment
} from './timelineClock.js';
import { applyVideoAudio, videoFader, resyncTimelineAudio } from './components/audioEngine.js';

const main = () => document.getElementById('preview-video');
const standby = () => document.getElementById('preview-video-standby');

/** A frame at 30fps: how close to a piece's end counts as "at the end". */
const FRAME = 1 / 30;
/** The two players show the same moment: the hand-back moves the playhead by no more than this. */
const SAME = 0.008;
/** Held within a frame but not SAME for this long (a machine reading too rarely to steer finer): near enough. */
const NEAR_MS = 400;
/** Pieces this close together in the file play straight on: no jump needed. */
const CONTIGUOUS = 0.002;
/** A crossing that has not finished in this long is ended anyway (a stalled seek). */
const GIVE_UP_MS = 2000;
/** The sound's fade at each cut, in seconds — the export's (backend/utils/editedSource.js). */
const FADE = 0.01;
/** Seeks #preview-video may take to land on the stand-in's frame before handing back anyway. */
const MAX_TRIES = 3;

// How long #preview-video's seek takes, learned at every cut: it is sent this
// far past the stand-in's position, so it lands where the stand-in has got to.
let seekLead = 0.12;

let crossing = null; // { index, target, startedAt, cancelled }
// What each crossing did (the 10ms fade? a settle?), for the browser tests.
const crossings = [];
if (typeof window !== 'undefined') window.__cutCrossings = crossings;
let bound = null;

// A DELETED piece left as a gap (shared/timelineMap.js's blank segments): the
// players run on through it — the clock never stops — but the picture is
// black (the video's own box, as the export renders it) and the sound is off.
let blankShown = false;
function syncBlank() {
  const blank = isBlankAt(getTimelineTime());
  if (blank === blankShown) return;
  blankShown = blank;
  document.getElementById('state-video')?.classList.toggle('is-blank', blank);
  applyVideoAudio();
  const v = main();
  const s = standby();
  if (v && s) s.muted = v.muted;
}

/**
 * A player set to play piece `seg`: at its speed, the voice at its natural
 * pitch unless the piece says otherwise (shared/timelineMap.js). Only what
 * differs is written — every change of rate is an event the audio engine
 * answers.
 */
function playAt(el, seg) {
  if (!el) return;
  const rate = seg?.speed || 1;
  const pitch = seg?.keepPitch !== false;
  if (Math.abs(el.playbackRate - rate) > 1e-6) el.playbackRate = rate;
  if (el.preservesPitch !== pitch) el.preservesPitch = pitch;
}

/** #preview-video at the speed of the piece it is in (not while a crossing has it catching up). */
function syncPieceRate() {
  if (crossing) return;
  playAt(main(), isUncut() ? null : getActiveSegment());
}

/**
 * Gives the stand-in the same picture, place and look as #preview-video.
 * Routed through Web Audio, both feed one level gain (audioEngine.js), so the
 * stand-in itself runs at unity.
 */
function mirrorLook(v, s, routed, seg) {
  if (s.style.cssText !== v.style.cssText) s.style.cssText = v.style.cssText;
  s.muted = v.muted;
  s.volume = routed ? 1 : v.volume;
  playAt(s, seg);
}

/** The stand-in plays the same file as #preview-video — but only when there is a cut to cover. */
function syncStandbySource() {
  const v = main();
  const s = standby();
  if (!v || !s) return;
  const want = isUncut() ? '' : (v.currentSrc || v.src || '');
  if ((s.getAttribute('src') || '') === want) return;
  endCrossing();
  if (want) s.src = want;
  else { s.removeAttribute('src'); s.load(); }
}

/** Parks the stand-in on the first frame of the piece after the one playing. */
function parkStandby() {
  const s = standby();
  if (!s || !s.getAttribute('src') || isCrossingCut()) return;
  const segments = getSegments();
  if (segments.length < 2) return;
  const next = segments[(getActiveIndex() + 1) % segments.length];
  if (!s.paused) s.pause();
  if (Math.abs(s.currentTime - next.sourceIn) > 0.001) {
    try { s.currentTime = next.sourceIn; } catch { /* not loaded yet: parked on loadedmetadata */ }
  }
}

/** Puts #preview-video back on screen and the stand-in back to waiting. */
function endCrossing() {
  if (!crossing) return;
  const done = crossing;
  done.cancelled = true;
  crossing = null;
  const s = standby();
  const v = main();
  // #preview-video back to its piece's speed and its own sound (see crossInto).
  syncPieceRate();
  setStandIn(null);
  applyVideoAudio();
  if (s) s.classList.remove('is-standing-in');
  if (done.fades) {
    // Hand the sound back over FADE: the two play the same moment by now, so
    // a crossfade is seamless. The stand-in stops (and is parked, a seek)
    // only once it is silent.
    done.fades.main(1, FADE);
    done.fades.standby(0, FADE);
    setTimeout(() => {
      if (crossing) return;
      if (s && !s.paused) s.pause();
      parkStandby();
    }, FADE * 1000 + 5);
    return;
  }
  if (s && !s.paused) s.pause();
  parkStandby();
}

/** Crosses from the piece playing into piece `index`. */
function crossInto(index) {
  const v = main();
  const s = standby();
  const segments = getSegments();
  const next = segments[index];
  if (!v || !s || !next) return;

  // A stand-in not ready on the right frame (the file is still loading, an
  // edit has just moved the cut) cannot cover anything: plain seek instead.
  const ready = s.getAttribute('src') && s.readyState >= 2 && Math.abs(s.currentTime - next.sourceIn) < 0.05;
  setActiveIndex(index);
  if (!ready) {
    v.currentTime = next.sourceIn;
    syncPieceRate();
    parkStandby();
    return;
  }

  // The sound across the cut: faded over FADE, as the export does each cut
  // (editedSource.js) — through Web Audio, the only sample-accurate way.
  const mainFade = videoFader(v);
  const standbyFade = mainFade && videoFader(s);
  const fades = mainFade && standbyFade ? { main: mainFade, standby: standbyFade } : null;
  mirrorLook(v, s, !!fades, next);
  // The rate #preview-video plays the next piece at (catching up runs around it).
  const me = { index, tries: 0, sentAt: 0, cancelled: false, rate: next.speed || 1, fades };
  v.preservesPitch = next.keepPitch !== false;
  crossing = me;
  crossings.push({ fades: !!fades, settled: false });
  me.record = crossings[crossings.length - 1];
  setStandIn(s);
  // Only the stand-in is heard while it covers: #preview-video, once it has
  // landed, plays on behind it — and its sound over the stand-in's was an echo.
  if (fades) {
    fades.main(0, FADE);
    fades.standby(0);
    // In from the stand-in's first sound, not from when it was asked to play.
    const fadeIn = () => { if (crossing === me) fades.standby(1, FADE); };
    if (!s.paused && !s.seeking) fadeIn();
    else s.addEventListener('playing', fadeIn, { once: true });
  } else {
    v.muted = true;
  }
  // Into (or out of) a deleted piece: black and silent from its first frame.
  syncBlank();
  s.classList.add('is-standing-in');
  if (!fades) {
    // No Web Audio (a context not yet running, or refused): the element's
    // own volume, stepped per painted frame — ~50ms.
    const volume = s.volume;
    s.volume = 0;
    const rampStart = performance.now();
    const ramp = () => {
      if (crossing !== me) { s.volume = volume; return; }
      const k = Math.min(1, (performance.now() - rampStart) / 50);
      s.volume = volume * k;
      if (k < 1) requestAnimationFrame(ramp);
    };
    requestAnimationFrame(ramp);
  }
  s.play().catch(() => {});

  const nextFrame = (fn) => (typeof v.requestVideoFrameCallback === 'function'
    ? v.requestVideoFrameCallback(fn)
    : requestAnimationFrame(() => fn(0, null)));

  // #preview-video is sent ahead of the stand-in by how long a seek usually
  // takes, so that it lands near the frame the stand-in has reached by then.
  const send = (target) => {
    me.sentAt = performance.now();
    v.addEventListener('seeked', landed);
    v.currentTime = target;
  };
  const landed = () => {
    v.removeEventListener('seeked', landed);
    if (me.cancelled || me.settling) return;
    // What this seek really took, learned for the next cut.
    seekLead = Math.min(0.6, Math.max(0.02, (seekLead + (performance.now() - me.sentAt) / 1000) / 2));
    // CATCHING UP, frame by frame (judged on the frames #preview-video really
    // presents). Seeking again to close the last gap chased its own tail on a
    // video whose seeks are slow and uneven (keyframes seconds apart): every
    // seek landed somewhere else, and the stand-in covered for well over a
    // second. Instead #preview-video — hidden and muted behind the stand-in —
    // plays a little faster or slower until the two show the same frame,
    // then takes over. Only a gap too big to close that way is seeked again.
    me.stuck = 0;
    me.lastGap = Infinity;
    let readAt = performance.now();
    let every = FRAME * 1000; // how often this gets to look, in ms
    let nearSince = 0;
    const follow = (now, meta) => {
      // Holding (settle) — #preview-video is on its way to where play goes
      // on: catching up now would send it somewhere else.
      if (me.cancelled || crossing !== me || me.settling) return;
      // Clock against clock (V2.9.50). It compared the frame #preview-video had
      // presented with the stand-in's running clock, and took over anywhere
      // within a frame: coming from behind, always a frame or two back.
      const ahead = v.currentTime - s.currentTime;
      const at = performance.now();
      every = Math.min(250, Math.max(8, every * 0.6 + (at - readAt) * 0.4));
      readAt = at;
      const near = Math.abs(ahead) <= FRAME;
      if (!near) nearSince = 0;
      else if (!nearSince) nearSince = at;
      // (...and the frame it has really presented is there too, not still decoding.)
      const shown = meta?.mediaTime == null || Math.abs(meta.mediaTime - s.currentTime) <= 2 * FRAME * Math.max(1, me.rate);
      if ((shown && Math.abs(ahead) <= SAME) || (near && at - nearSince > NEAR_MS)) {
        v.playbackRate = me.rate;
        endCrossing();
        return;
      }
      // Not closing (a starved machine cannot decode faster than real time):
      // seek again rather than fall further behind.
      me.stuck = !near && Math.abs(ahead) >= me.lastGap - 0.002 ? me.stuck + 1 : 0;
      me.lastGap = Math.abs(ahead);
      if ((Math.abs(ahead) > 0.75 || me.stuck > 8) && me.tries < MAX_TRIES) {
        me.tries++;
        v.playbackRate = me.rate;
        send(Math.min(segments[index].sourceOut - FRAME, s.currentTime + seekLead * me.rate));
        return;
      }
      // Just enough faster or slower to be level by the next look; a big gap at full tilt.
      const closing = ahead / me.rate / (every / 1000);
      v.playbackRate = me.rate * Math.min(1.5, Math.max(0.5, 1 - closing));
      nextFrame(follow);
    };
    nextFrame(follow);
  };
  // NEVER HAND BACK TO A DIFFERENT FRAME. When #preview-video cannot catch
  // up in time (a starved machine: it decodes no faster than real time) and
  // the stand-in must stop — its piece is ending, or it has covered too long —
  // handing back anyway was a visible jump of up to half a second, back or
  // forth. Instead the stand-in HOLDS its frame (its sound faded out first),
  // #preview-video seeks to exactly where play goes on from — that moment, or
  // at the piece's end the next piece's start — and takes over the instant it
  // lands: a short pause on the right picture, then on. The clock reads the
  // stand-in throughout, so the playhead holds too.
  const settle = (toNext) => {
    if (me.settling || crossing !== me) return;
    me.settling = true;
    me.record.settled = true;
    v.removeEventListener('seeked', landed);
    v.playbackRate = me.rate;
    const hold = () => {
      if (crossing !== me) return;
      s.pause();
      const seg = segments[index];
      // Held on the piece's last frame, never one past it.
      if (toNext && s.currentTime > seg.sourceOut - FRAME / 2) s.currentTime = seg.sourceOut - FRAME / 2;
      const nextIndex = (index + 1) % segments.length;
      const target = toNext ? segments[nextIndex].sourceIn : s.currentTime;
      const done = () => {
        v.removeEventListener('seeked', done);
        if (crossing !== me) return;
        if (fades) fades.standby(0);
        if (toNext) setActiveIndex(nextIndex);
        endCrossing();
        resyncTimelineAudio();
      };
      v.addEventListener('seeked', done);
      // Stopped where it lands until it takes over (endCrossing gives it its
      // speed back): playing on while a starved browser got round to the
      // hand-back, it took over a few hundred ms past the frame held. Speed 0,
      // not pause() — a pause is the user's, and stops the whole editor.
      try { v.playbackRate = 0; } catch { v.playbackRate = 0.0625; }
      v.currentTime = target;
    };
    // At the piece's end it holds at once: on a starved machine even a 10ms
    // timer fires late, and the stand-in played on past the cut meanwhile.
    if (fades && !toNext) {
      fades.standby(0, FADE);
      setTimeout(hold, FADE * 1000 + 2);
    } else {
      if (fades) fades.standby(0, FADE);
      hold();
    }
  };
  send(next.sourceIn + seekLead * me.rate); // (the footage runs at the piece's speed meanwhile)
  // A crossing that has not finished in GIVE_UP_MS: one more aimed seek;
  // after a second round, settle (above).
  const giveUp = () => {
    if (crossing !== me || me.settling) return;
    if (!me.extended && !v.seeking) {
      me.extended = true;
      me.tries = Math.max(0, MAX_TRIES - 1);
      v.removeEventListener('seeked', landed);
      v.playbackRate = me.rate;
      send(Math.min(segments[index].sourceOut - FRAME, s.currentTime + seekLead * me.rate));
      setTimeout(giveUp, GIVE_UP_MS);
      return;
    }
    settle(false);
  };
  setTimeout(giveUp, GIVE_UP_MS);

  // THE STAND-IN'S OWN END, watched on its own frames from the moment it is
  // shown — not only once #preview-video has landed: on a starved machine
  // that seek can still be running when the piece ends, and the stand-in
  // played on into footage that was cut away. On the piece's last frame it
  // holds, and #preview-video goes straight to the next piece (settle).
  const standInFrame = (fn) => (typeof s.requestVideoFrameCallback === 'function'
    ? s.requestVideoFrameCallback(fn)
    : requestAnimationFrame(() => fn(0, null)));
  const standInAhead = lookAhead();
  const guard = (now, meta) => {
    if (crossing !== me || me.settling) return;
    const media = meta?.mediaTime ?? s.currentTime;
    // One reading ahead, plus the sound's fade-out (FADE) before it holds.
    if (media + standInAhead(media) + FADE >= segments[index].sourceOut - 0.001) {
      settle(true);
      return;
    }
    standInFrame(guard);
  };
  standInFrame(guard);
}

/**
 * Called on every frame while playing: when the piece playing reaches its
 * end, move into the next one (or back to the first: the preview loops).
 */
function watch(sourceNow, ahead) {
  if (isUncut() || crossing) return;
  const v = main();
  if (!v || v.paused) return;
  const segments = getSegments();
  const index = Math.min(getActiveIndex(), segments.length - 1);
  const seg = segments[index];
  if (!seg) return;
  const nextIndex = (index + 1) % segments.length;
  const next = segments[nextIndex];
  // The file's own loop carried the player back to its start: that is the
  // end of the last piece too.
  const wrapped = sourceNow < seg.sourceIn - 0.25;
  // Crossed on the piece's LAST frame — the last reading before one past its
  // end (lookAhead) — so the next frame painted is already the next piece's.
  if (!wrapped && sourceNow + ahead < seg.sourceOut - 0.001) return;
  if (!wrapped && Math.abs(next.sourceIn - seg.sourceOut) < CONTIGUOUS && nextIndex !== 0) {
    setActiveIndex(nextIndex); // the next piece carries straight on in the file
    syncPieceRate(); // (at its own speed)
    parkStandby();
    return;
  }
  crossInto(nextIndex);
}

/**
 * How far the video moves between two looks at it: one frame on a machine
 * that keeps up — measured from the frames presented (FRAME until known) —
 * but on a starved one the browser calls back only every few frames, and a
 * piece's end checked one frame ahead was noticed a reading too late: the
 * footage after it, cut away, showed. So a crossing looks one READING ahead.
 */
function lookAhead() {
  let last = null;
  const gaps = [];
  return (media) => {
    if (last != null) {
      const d = media - last;
      // The LONGEST of the last few: a starved browser stalls in bursts, and
      // an average under-reads the stall that matters.
      if (d > 0.005 && d < 0.5) { gaps.push(d); if (gaps.length > 12) gaps.shift(); }
    }
    last = media;
    return Math.max(FRAME / 2, Math.min(0.4, gaps.length ? Math.max(...gaps) : FRAME));
  };
}

function frameLoop(v) {
  const ahead = lookAhead();
  const step = (now, meta) => {
    if (bound?.video !== v || v.paused) { if (bound) bound.looping = false; return; }
    const media = meta?.mediaTime ?? v.currentTime;
    watch(media, ahead(media));
    syncBlank();
    if (typeof v.requestVideoFrameCallback === 'function') v.requestVideoFrameCallback(step);
    else requestAnimationFrame(() => step(0, null));
  };
  if (bound.looping) return;
  bound.looping = true;
  if (typeof v.requestVideoFrameCallback === 'function') v.requestVideoFrameCallback(step);
  else requestAnimationFrame(() => step(0, null));
}

function attach(v) {
  if (!v || bound?.video === v) return;
  bound = { video: v, looping: false };
  v.addEventListener('play', () => { if (bound?.video === v) frameLoop(v); });
  // Paused mid-crossing: the stand-in's place is where the user stopped.
  v.addEventListener('pause', () => {
    if (!crossing) return;
    const s = standby();
    const at = s ? s.currentTime : null;
    endCrossing();
    if (at != null) v.currentTime = at;
  });
  v.addEventListener('loadedmetadata', () => { syncPieceRate(); syncStandbySource(); parkStandby(); });
  v.addEventListener('seeked', syncBlank);
  // A new upload or the proxy arriving swaps the file under both players.
  v.addEventListener('emptied', () => { endCrossing(); syncStandbySource(); });
  if (!v.paused) frameLoop(v);
  syncStandbySource();
}

export function initCutPlayback() {
  attach(main());
  // React mounts (and replaces) the <video>; follow it the way audioEngine does.
  setInterval(() => {
    attach(main());
    syncStandbySource();
  }, 500);
  standby()?.addEventListener('loadedmetadata', parkStandby);
  document.addEventListener('loadedmetadata', (e) => { if (e.target?.id === 'preview-video-standby') parkStandby(); }, true);
  // A seek from anywhere in the editor ends the crossing in favour of the place asked for.
  onTimelineSeek(() => { endCrossing(); syncPieceRate(); queueMicrotask(parkStandby); });
  subscribe('videoEdits', () => {
    endCrossing();
    syncPieceRate();
    syncStandbySource();
    parkStandby();
    syncBlank();
  });
}
