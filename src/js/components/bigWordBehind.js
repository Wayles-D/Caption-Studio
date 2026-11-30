/**
 * BIG WORD BEHIND YOU (V2.8.4) — the reel move: one word of what you say,
 * huge, standing BEHIND you. One action from the word's panel:
 *
 *   1. the word is lifted out of its caption as its own text (wordToOverlay),
 *      kept up for the rest of its sentence — at least MIN_SECONDS;
 *   2. it is made big: a tall condensed face, capitals, high in the frame;
 *   3. it goes behind the person — the one already followed for an earlier
 *      word (their follow is grown to cover this one too, no click needed),
 *      or, the first time, the video becomes a picker: click the person.
 *
 * Built entirely on what exists: the lifted word (textElements.js), the
 * follow and the picker (tamSegmentation.js), the subject as a layer
 * (shared/objects/occlusion.js). ONE undo puts everything back: every write
 * after the lift folds into its history step.
 */
import { appState, updateState } from '../state.js';
import { wordToOverlay, updateTextElement, getTextElement } from './textElements.js';
import { getOcclusions } from './occlusion.js';
import { extendFollow, startPickingBehind } from './tamSegmentation.js';
import { createOcclusion } from '../../../shared/objects/occlusion.js';
import { timelineSpanAt } from '../timelineClock.js';
import { useFollowStore } from '../../store/followStore.js';
import { PHONE_FRAME_CSS_WIDTH } from '../../../shared/captionGraphics.js';
import { loadLocalFontFace } from './preview.js';

/** The shortest a big word stays up, in seconds — a title needs a moment to read. */
export const MIN_SECONDS = 1.5;

/** How much of the frame's width the word spans. */
const SPAN_OF_FRAME = 0.85;
const MIN_SIZE = 40;
const MAX_SIZE = 180;

/**
 * How big: the size at which the word, in Anton capitals, spans 85% of the
 * frame's width — MEASURED, since the renderer sizes text against a fixed
 * reference width (shared/captionGraphics.js's PHONE_FRAME_CSS_WIDTH), so a
 * word's share of the frame is its width over that reference.
 */
export async function bigWordSize(text) {
  const word = String(text || '').trim().toUpperCase() || 'W';
  loadLocalFontFace('Anton');
  try { await document.fonts.load('100px Anton', word); } catch { /* measured in a fallback face */ }
  const ctx = document.createElement('canvas').getContext('2d');
  ctx.font = '100px Anton';
  const width = ctx.measureText(word).width || 1;
  return Math.round(Math.min(MAX_SIZE, Math.max(MIN_SIZE, (100 * SPAN_OF_FRAME * PHONE_FRAME_CSS_WIDTH) / width)));
}

/** The look: tall, condensed, capitals, high in the frame (where a head usually is). */
export const BIG_BEHIND_STYLE = {
  fontFamily: 'Anton',
  textCase: 'uppercase',
  // Shown whole, not popped word by word like a caption: a title, held still.
  animationMode: 'instant',
  position: 'manual',
  customPosX: 50,
  customPosY: 24,
  activeWordColor: '#FFFFFF',
  inactiveWordColor: '#FFFFFF',
  textMotion: 'none',
  keywordMark: 'none'
};

/** The person a word was last put behind, if they are still in the project. */
export function lastBehindPerson() {
  const relations = getOcclusions().filter((r) => r.mode === 'behind' && r.trackKey && appState.objectTracks?.[r.trackKey]);
  return relations.length ? relations[relations.length - 1].trackKey : null;
}

/**
 * Lifts word `wordIndex`, makes it big, and puts it behind the person.
 * Resolves to { ok, id, picking } — `picking`: waiting for the person to be
 * clicked — or { ok: false, reason }.
 */
export async function bigWordBehind(wordIndex, { onProgress = null } = {}) {
  // The sentence it belongs to, on the timeline: how long the title stays up.
  const phrase = (appState.phrases || []).find((p) => (p.words || []).some((w) => w.wordIndex === wordIndex));
  const sentence = phrase ? timelineSpanAt(phrase.start, phrase.end) : null;

  const lifted = wordToOverlay(wordIndex);
  if (!lifted) return { ok: false, reason: 'no-word' };
  const end = Math.max(lifted.end, sentence?.end ?? 0, lifted.start + MIN_SECONDS);
  updateTextElement(lifted.id, { end, style: { ...lifted.style, ...BIG_BEHIND_STYLE, fontSize: await bigWordSize(lifted.text) } }, { recordHistory: false });
  const element = getTextElement(lifted.id);

  const trackKey = lastBehindPerson();
  if (!trackKey) {
    startPickingBehind(element.id);
    return { ok: true, id: element.id, picking: true };
  }
  // Someone is already followed: follow them over this word's time too —
  // shown, with Cancel, on the word's own panel (the follow store's job).
  const store = useFollowStore.getState();
  const label = appState.objectTracks[trackKey]?.label || 'Person';
  store.setJob({ layerId: element.id, kind: 'follow', label, done: 0, total: 0, secondsLeft: null });
  let grown;
  try {
    grown = await extendFollow(trackKey, element.start, element.end, {
      onProgress: (prog) => { store.setJob({ layerId: element.id, kind: 'follow', label, ...prog }); onProgress?.(prog); }
    });
  } finally {
    store.setJob(null);
  }
  if (!grown) {
    startPickingBehind(element.id);
    return { ok: true, id: element.id, picking: true };
  }
  const relation = createOcclusion({ trackKey, layerIds: [element.id], mode: 'behind', label: appState.objectTracks[trackKey]?.label || 'Person', start: element.start, end: element.end });
  if (relation) updateState({ occlusions: [...getOcclusions(), { ...relation, followsLayer: true }] }, { recordHistory: false });
  return { ok: true, id: element.id, picking: false };
}
