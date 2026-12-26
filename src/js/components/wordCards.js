/**
 * WORD CARDS (V2.9.48, looks and rules in shared/wordCards.js): the sentence a
 * caption belongs to, as a full-screen card, in one action and one Undo; and
 * a card's look changed whole, in one.
 */
import { appState } from '../state.js';
import { captionsToScene, getTextElement, updateTextElement, captionNextTo, addCaptionNextTo } from './textElements.js';
import { loadLocalFontFace } from './preview.js';
import { getTimelineTime, seekTimeline } from '../timelineClock.js';
import { PHONE_FRAME_CSS_WIDTH } from '../../../shared/captionGraphics.js';
import { resolveFontFace } from '../../../shared/fontRegistry.js';
import { normalizeSceneBackground } from '../../../shared/scene.js';
import { WORD_CARD_LOOKS, getWordCardLook, fitCardFontSize } from '../../../shared/wordCards.js';
import { multiRefs } from '../../store/multiSelectStore.js';

const LAST_LOOK_KEY = 'bhynd.wordCardLook';

/** The look the next card gets: the last one chosen, so a video's cards match. */
export function lastCardLook() {
  try { return getWordCardLook(localStorage.getItem(LAST_LOOK_KEY)) || WORD_CARD_LOOKS[0]; } catch { return WORD_CARD_LOOKS[0]; }
}
function rememberLook(id) {
  try { localStorage.setItem(LAST_LOOK_KEY, id); } catch { /* storage unavailable: the first look next time */ }
}

/**
 * The captions a card is made from, and the words it would carry (for a button's
 * label): the caption tapped — and, when several captions are selected together
 * with it, all of them (V2.9.74; it used to reach out to the whole sentence, so
 * tapping one caption of three took all three).
 */
export function cardSentenceFor({ captionEventId = null, wordIndex = null }) {
  const events = appState.captionEvents || [];
  const event = captionEventId ? events.find((e) => e.id === captionEventId) : events.find((e) => (e.wordIndices || []).includes(wordIndex));
  const picked = new Set(multiRefs().filter((r) => r.startsWith('caption:')).map((r) => r.slice('caption:'.length)));
  const captions = !event ? [] : picked.has(event.id)
    ? events.filter((e) => picked.has(e.id)).sort((a, b) => a.start - b.start)
    : [event];
  return { captions, text: captions.flatMap((e) => e.wordIndices).map((i) => String(appState.words?.[i]?.word ?? '').trim()).filter(Boolean).join(' ') };
}

/** The type size `text` fits the frame at, in a look's own face, measured. */
async function cardFontSize(text, style) {
  const face = resolveFontFace(style.fontFamily);
  const font = `${style.fontWeight} 100px "${face.familyName}"`;
  const words = (style.textCase === 'uppercase' ? text.toUpperCase() : text).split(/\s+/);
  loadLocalFontFace(style.fontFamily);
  try { await document.fonts.load(font, words.join('')); } catch { /* measured in a fallback face */ }
  const ctx = document.createElement('canvas').getContext('2d');
  ctx.font = font;
  const frame = document.getElementById('text-elements-canvas');
  const aspect = frame?.width > 0 && frame?.height > 0 ? frame.width / frame.height : 9 / 16;
  return fitCardFontSize(words, (w) => ctx.measureText(w).width, {
    // A little inside the box the renderer wraps in, so it breaks the lines counted here.
    maxWidth: PHONE_FRAME_CSS_WIDTH * (style.textMaxWidth - 6) / 100,
    maxHeight: (PHONE_FRAME_CSS_WIDTH / aspect) * 0.6,
    lineHeight: style.lineHeight,
    wordSpacing: style.wordSpacing
  });
}

/**
 * The caption (or the captions selected with it) as a card. Resolves to the
 * new element, or null when there is nothing to show (cut away, all hidden).
 */
export async function makeWordCard(target, lookId = null) {
  const look = getWordCardLook(lookId) || lastCardLook();
  const { captions, text } = cardSentenceFor(target);
  if (!captions.length) return null;
  const fontSize = await cardFontSize(text, look.style);
  const element = captionsToScene(captions.map((e) => e.id), { style: { ...look.style, fontSize }, background: look.background, transition: look.transition });
  if (!element) return null;
  rememberLook(look.id);
  // On screen, all of it said: what was just made is what is seen.
  const now = getTimelineTime();
  if (now < element.start || now >= element.end) seekTimeline(element.start + (element.end - element.start) * 0.7);
  return element;
}

/** Puts a look on a scene, whole: background, type, motion, way in and out. One Undo. */
export async function applyCardLook(id, lookId) {
  const look = getWordCardLook(lookId);
  const before = getTextElement(id);
  if (!look || before?.kind !== 'interlude') return;
  const fontSize = await cardFontSize(before.text, look.style);
  const element = getTextElement(id);
  if (!element) return; // deleted while the font loaded
  updateTextElement(id, { style: { ...look.style, fontSize }, background: look.background, transition: look.transition });
  rememberLook(look.id);
}

/** The look a scene wears now, or null once its background or type has been changed. */
export function cardLookOf(element) {
  const bg = JSON.stringify(normalizeSceneBackground(element?.background));
  return WORD_CARD_LOOKS.find((l) => JSON.stringify(normalizeSceneBackground(l.background)) === bg && l.style.fontFamily === element.style?.fontFamily && l.style.activeWordColor === element.style?.activeWordColor)?.id || null;
}

/** The words of the caption next to a caption-made element, for its button's label ('' when there is none). */
export function captionTextNextTo(id, side) {
  const n = captionNextTo(id, side);
  return n ? n.event.wordIndices.map((i) => String(appState.words?.[i]?.word ?? '').trim()).filter(Boolean).join(' ') : '';
}

/**
 * "Add the caption before / after" (V2.9.76): the card takes in the caption next
 * to it. A card still in one of its looks has its type refitted, so the longer
 * text still fits the frame (in the same Undo); a size the person chose is kept.
 */
export async function addCaptionToCard(id, side) {
  const element = getTextElement(id);
  const more = captionTextNextTo(id, side);
  if (!element || !more) return null;
  let patch = null;
  if (element.kind === 'interlude' && cardLookOf(element)) {
    const text = side === 'before' ? `${more} ${element.text}` : `${element.text} ${more}`;
    patch = { style: { fontSize: await cardFontSize(text, element.style) } };
  }
  return addCaptionNextTo(id, side, patch);
}
