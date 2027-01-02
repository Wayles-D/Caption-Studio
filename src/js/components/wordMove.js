/**
 * MOVE A WORD WITH YOUR FINGER (V2.9.147), the editor's half of
 * shared/wordPath.js: take a caption word, drag it across the video, let go.
 * The word makes that journey, at that speed, and plays back straight away.
 *
 *   startWordMove ─► the next drag on the video (WordMoveBar.jsx) ─► finishWordMove
 *
 * It goes behind the person by itself where the drag crossed them, when the
 * app already knows who they are; the Behind button finds them otherwise.
 * Every change is one Undo.
 */
import { create } from 'zustand';
import { appState, updateState, getStyleParams } from '../state.js';
import { useFollowStore } from '../../store/followStore.js';
import { getSourceTime, getTimelineTime, seekTimeline, timelineTimeAt, timelineSpanAt, pictureSourceAt } from '../timelineClock.js';
import { wordAtHome } from './canvasTransform.js';
import { canOcclude, getOcclusionTrack, lastBehindPerson, wordsMoved } from './occlusion.js';
import { getMaskAt } from './objectSegmentation.js';
import { currentPlacement } from './objectOverlay.js';
import { putBehindSpeaker, setWordLayers } from './tamSegmentation.js';
import { compositionToVideo } from '../../../shared/objects/coordinates.js';
import { PHONE_FRAME_CSS_WIDTH } from '../../../shared/captionGraphics.js';
import { getWordTransformKey, resolvePhraseParams } from '../../../shared/captionTransform.js';
import { buildWordPath, wordPathOf, wordPathWindow, wordPathOffset, wordPathAt, behindSpans, PATH_SPEEDS } from '../../../shared/wordPath.js';

const say = (message) => window.dispatchEvent(new CustomEvent('bhynd:toast', { detail: message }));

/** moving: the word waiting to be dragged, or null; slot: the open phone sheet's place for the buttons, or null. */
export const useWordMove = create(() => ({ moving: null, slot: null }));
export const setWordMoveSlot = (slot) => useWordMove.setState({ slot });

const BOX = PHONE_FRAME_CSS_WIDTH;
const keyOf = (wordIndex) => getWordTransformKey(wordIndex);
const video = () => document.getElementById('preview-video');
export const wordText = (wordIndex) => { const w = (appState.words || [])[wordIndex]; return String(w?.word || w?.text || '').trim(); };
export const wordMoveOf = (wordIndex) => wordPathOf(appState.captionTransforms, wordIndex);

/** The caption-transform map with this word's entry changed. */
function withEntry(wordIndex, change, map = appState.captionTransforms || {}) {
  const next = { ...map };
  const entry = change({ ...(next[keyOf(wordIndex)] || {}) });
  if (Object.keys(entry).length) next[keyOf(wordIndex)] = entry; else delete next[keyOf(wordIndex)];
  return next;
}
const setPath = (wordIndex, path, options) => updateState({
  captionTransforms: withEntry(wordIndex, ({ path: _, ...rest }) => (path ? { ...rest, path } : rest))
}, options);

// --- The drag ---------------------------------------------------------------------------------

let take = null; // { wordIndex, before, home, scale, samples, t0 }

/** Ready for the finger: the video stops and the next drag on it is the word's journey. */
export function startWordMove(wordIndex) {
  cancelWordMove();
  video()?.pause();
  stopReplay();
  const home = wordAtHome(wordIndex);
  if (!home) return false;
  homes.set(wordIndex, home);
  const params = resolvePhraseParams(getStyleParams(), home.phrase, getSourceTime());
  take = { wordIndex, before: appState.captionTransforms, home, scale: params.captionScaleMultiplier || 1, samples: null };
  window.dispatchEvent(new CustomEvent('bhynd:word-move'));
  useWordMove.setState({ moving: wordIndex });
  return true;
}

/** Never mind: everything as it was. */
export function cancelWordMove() {
  if (take && appState.captionTransforms !== take.before) updateState({ captionTransforms: take.before }, { recordHistory: false });
  take = null;
  if (useWordMove.getState().moving != null) useWordMove.setState({ moving: null });
}

/** A point on the video (0–1 of the frame) where the word's offsets are measured: the caption's own turn and size taken out. */
function toWordSpace(at) {
  const { block, frameHeight } = take.home;
  const x = at.x * BOX - block.x;
  const y = at.y * frameHeight - block.y;
  const a = (-block.rotationDeg * Math.PI) / 180;
  return {
    x: block.x + (x * Math.cos(a) - y * Math.sin(a)) / take.scale,
    y: block.y + (x * Math.sin(a) + y * Math.cos(a)) / take.scale
  };
}

/** The finger, as it moves; the word goes with it. `seconds`: the event's own clock, so nothing is lost when the page is busy. */
export function dragWordTo(at, seconds) {
  if (!take) return;
  const p = toWordSpace(at);
  if (!take.samples) { take.samples = []; take.t0 = seconds; }
  take.samples.push({ t: seconds - take.t0, ...p });
  const first = take.samples[0];
  const { home } = take;
  if (take.samples.length < 2 || Math.hypot(p.x - first.x, p.y - first.y) < 4) { if (!take.going) return; }
  take.going = true;
  const onWord = Math.abs(first.x - home.x) <= Math.max(home.width / 2, 22) && Math.abs(first.y - home.y) <= Math.max(home.height / 2, 22);
  const dx = p.x - (onWord ? first.x : home.x);
  const dy = p.y - (onWord ? first.y : home.y);
  const own = take.before?.[keyOf(take.wordIndex)] || {};
  updateState({
    captionTransforms: withEntry(take.wordIndex, ({ path: _, keyframes: __, ...rest }) => ({
      ...rest, offsetXPx: (own.offsetXPx || 0) + dx, offsetYPx: (own.offsetYPx || 0) + dy
    }), take.before || {})
  }, { recordHistory: false });
}

/** Let go: the drag becomes the word's journey, and plays. Returns whether there was one. */
export function finishWordMove() {
  if (!take) return false;
  const { wordIndex, before, home, samples } = take;
  const made = buildWordPath(samples, home, home.frameHeight);
  if (!made) { take.samples = null; take.going = false; if (appState.captionTransforms !== before) updateState({ captionTransforms: before }, { recordHistory: false }); return false; }
  cancelWordMove();
  const old = wordMoveOf(wordIndex);
  const person = old?.trackKey && canOcclude(old.trackKey) ? old.trackKey : lastBehindPerson();
  const path = withBehind(wordIndex, { ...made, behind: old?.behind === 'none' ? 'none' : 'auto', trackKey: person && canOcclude(person) ? person : null });
  setPath(wordIndex, path);
  replayWordMove(wordIndex);
  return true;
}

// --- After the drag -----------------------------------------------------------------------------

/** Where the word sat when it was last on screen: a person being looked for can take the playhead elsewhere. */
const homes = new Map();
const homeOf = (wordIndex) => { const home = wordAtHome(wordIndex); if (home) homes.set(wordIndex, home); return home || homes.get(wordIndex) || null; };

/** When a word's journey runs, in the caption's time, or null. */
function windowOf(wordIndex, path = wordMoveOf(wordIndex)) {
  const phrase = (appState.phrases || []).find((p) => (p.words || []).some((w) => w.wordIndex === wordIndex));
  const word = phrase?.words.find((w) => w.wordIndex === wordIndex);
  if (!path || !word) return null;
  const container = wordsMoved().find((m) => m.word.wordIndex === wordIndex)?.container || phrase;
  return { ...wordPathWindow(path, word, container), container };
}

/** Is the word over the person at this share of its journey? */
function overPerson(wordIndex, path) {
  const home = homeOf(wordIndex);
  const when = windowOf(wordIndex, path);
  const track = path.trackKey && getOcclusionTrack({ trackKey: path.trackKey });
  if (!home || !when || !track) return () => false;
  const a = (home.block.rotationDeg * Math.PI) / 180;
  return (share) => {
    const at = timelineTimeAt(when.start + share * (when.end - when.start));
    const mask = at == null ? null : getMaskAt(path.trackKey, track, pictureSourceAt(at));
    if (!mask) return false;
    const placement = currentPlacement(at);
    const off = wordPathOffset(path, share);
    let hits = 0;
    for (let i = 0; i < 7; i++) for (let j = 0; j < 3; j++) {
      const x = home.x + off.x + (i / 6 - 0.5) * home.width * 0.96 - home.block.x;
      const y = home.y + off.y + (j / 2 - 0.5) * home.height * 0.7 - home.block.y;
      const v = compositionToVideo({
        x: (home.block.x + x * Math.cos(a) - y * Math.sin(a)) / BOX,
        y: (home.block.y + x * Math.sin(a) + y * Math.cos(a)) / home.frameHeight
      }, placement);
      const gx = Math.floor(((v.x - mask.frame.x) / mask.frame.width) * mask.grid.width);
      const gy = Math.floor(((v.y - mask.frame.y) / mask.frame.height) * mask.grid.height);
      if (gx >= 0 && gy >= 0 && gx < mask.grid.width && gy < mask.grid.height && mask.alpha[gy * mask.grid.width + gx] > 127) hits += 1;
    }
    return hits > 0;
  };
}

/** A path with the parts of it spent behind the person worked out, from where they really are. */
function withBehind(wordIndex, path) {
  if (!path.trackKey) return { ...path, spans: [], rest: false };
  return { ...path, ...behindSpans(path.behind, overPerson(wordIndex, path)) };
}

export const isWordBehind = (path) => !!path && (path.rest || path.spans.length > 0);

/** Slower (below 1) or faster (above 1). A word can take no longer than its caption is on screen. */
export function changeWordSpeed(wordIndex, by) {
  const path = wordMoveOf(wordIndex);
  const now = path && windowOf(wordIndex);
  if (!now) return;
  // From the speed it really plays at, so the first press is always seen.
  const real = path.dur / (now.end - now.start);
  const speed = Math.min(PATH_SPEEDS[1], Math.max(PATH_SPEEDS[0], real * by));
  const next = withBehind(wordIndex, { ...path, speed: +speed.toFixed(3) });
  const then = windowOf(wordIndex, next);
  if (Math.abs((then.end - then.start) - (now.end - now.start)) < 0.02) {
    say(by < 1 ? 'That is as slow as it can go: the caption is not on screen for longer.' : 'That is as fast as it goes.');
    return;
  }
  setPath(wordIndex, next);
  replayWordMove(wordIndex);
}

/** The Behind button: in front if it is behind, and the other way round. Finds the person the first time. */
export async function toggleWordBehind(wordIndex) {
  const path = wordMoveOf(wordIndex);
  if (!path) return;
  if (isWordBehind(path)) {
    setPath(wordIndex, { ...path, behind: 'none', spans: [], rest: false });
    replayWordMove(wordIndex);
    return;
  }
  stopReplay();
  video()?.pause();
  homeOf(wordIndex);
  const person = [path.trackKey, lastBehindPerson()].find((k) => k && canOcclude(k) && overPerson.seen(wordIndex, { ...path, trackKey: k }));
  if (person) { linkWord(wordIndex, person); return; }
  const { ok, reason } = await putBehindSpeaker(WORD_LAYER + wordIndex);
  if (!ok && reason !== 'cancelled') say(useFollowStore.getState().problem?.message || 'The person could not be found here. Try again from a clearer moment.');
}
/** Whether this person can be seen at all while the word is on its way. */
overPerson.seen = (wordIndex, path) => {
  const when = windowOf(wordIndex, path);
  const track = getOcclusionTrack({ trackKey: path.trackKey });
  return !!when && !!track && [0.1, 0.5, 0.9].some((s) => { const at = timelineTimeAt(when.start + s * (when.end - when.start)); return at != null && !!getMaskAt(path.trackKey, track, pictureSourceAt(at)); });
};

/** Puts the word behind this person: passing behind and out again if it does, else behind them to the end. */
function linkWord(wordIndex, trackKey, recordHistory = true) {
  const path = wordMoveOf(wordIndex);
  if (!path) return;
  const covered = overPerson(wordIndex, { ...path, trackKey });
  let next = withBehind(wordIndex, { ...path, trackKey, behind: 'auto' });
  if (!isWordBehind(next)) {
    const crosses = Array.from({ length: 61 }, (_, i) => covered(i / 60)).some(Boolean);
    if (!crosses) say('The word does not cross them on its way. Redo it across the person, and it will go behind.');
    next = crosses ? withBehind(wordIndex, { ...path, trackKey, behind: 'all' }) : { ...next, behind: 'auto' };
  }
  setPath(wordIndex, next, { recordHistory });
  replayWordMove(wordIndex);
}

/** The word back in its caption, still. */
export function removeWordMove(wordIndex) {
  stopReplay();
  setPath(wordIndex, null);
}

// A word being put behind someone, as the person finder sees it (tamSegmentation.js).
const WORD_LAYER = 'caption-word:';
setWordLayers({
  owns: (id) => typeof id === 'string' && id.startsWith(WORD_LAYER),
  span: (id) => {
    const index = Number(id.slice(WORD_LAYER.length));
    const phrase = (appState.phrases || []).find((p) => (p.words || []).some((w) => w.wordIndex === index));
    return phrase ? timelineSpanAt(phrase.start, phrase.end) : null;
  },
  link: (id, trackKey, recordHistory) => linkWord(Number(id.slice(WORD_LAYER.length)), trackKey, recordHistory)
});
export const isWordJob = (id, wordIndex) => id === WORD_LAYER + wordIndex;

// --- Playing it back ------------------------------------------------------------------------------

let replaying = 0;
function stopReplay() { replaying += 1; }

/** Plays the journey once, from just before it to just after, and stops with the word still there. */
export function replayWordMove(wordIndex) {
  const when = windowOf(wordIndex);
  const player = video();
  if (!when || !player) return;
  const from = timelineTimeAt(Math.max(when.container.start + 0.002, when.start - 0.3));
  const to = timelineTimeAt(Math.min(when.container.end - 0.04, when.end + 0.6));
  if (from == null) return;
  const mine = ++replaying;
  seekTimeline(from);
  player.play().catch(() => {});
  const stopAt = to ?? from + (when.end - when.start) + 0.6;
  const watch = () => {
    if (mine !== replaying || player.paused) return;
    if (getTimelineTime() >= stopAt) { player.pause(); return; }
    requestAnimationFrame(watch);
  };
  requestAnimationFrame(watch);
}

// For the browser tests: where the word is at a moment, and when a share of its journey is reached.
if (typeof window !== 'undefined') {
  window.__wordMove = {
    wordPathNow: (wordIndex, time) => { const m = wordsMoved().find((x) => x.word.wordIndex === wordIndex); return m ? wordPathAt({ captionTransforms: appState.captionTransforms }, m.word, m.container, time) : null; },
    timeOfShare: (wordIndex, share) => { const w = windowOf(wordIndex); return w && timelineTimeAt(w.start + share * (w.end - w.start)); }
  };
}
