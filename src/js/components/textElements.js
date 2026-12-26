/**
 * THE one module that mutates appState.textElements — manual caption events
 * and text overlays (see shared/textElement.js for the record shape and why
 * these can't live in the transcript's own `phrases` array).
 *
 * Deliberately shaped like src/js/components/audioTimeline.js, because the
 * problem is the same one: a list of independent, id'd, timed clips that the
 * timeline drags/trims/deletes and that both the preview and the exporter
 * read. Same conventions, for the same reasons:
 *   - every write goes through ONE function per list, which re-sorts and
 *     hands updateState a NEW array reference (updateState compares by
 *     identity, so an in-place mutation is invisible to it);
 *   - `recordHistory: false` during a live drag, `true` on the commit, so a
 *     gesture is one undo step rather than sixty;
 *   - normalize on every write, not just on read.
 */
import { appState, updateState, getStyleParams, captureDocument, commitAsOneUndo } from '../state.js';
import { layoutsOf, layoutAt, normalizeLayout, LAYOUT_DURATION, LAYOUT_BACKGROUND } from '../../../shared/layout.js';
import { resolveCaptionPhrases, normalizeCaptionEvent, mergeCaptionEvents } from '../../../shared/captionEvent.js';
import { breakWordOutOfCaption } from './captionEvents.js';
import { createSoundEvent } from '../../../shared/audioTimeline.js';
import { getWordTransformKey, captionOverrideKey, migrateCaptionTransformKeys } from '../../../shared/captionTransform.js';
import {
  createTextElement,
  createInterlude,
  textElementFromCaption,
  normalizeTextElement,
  resolveInterludeBackground,
  INTERLUDE_DEFAULT_STYLE,
  MIN_TEXT_ELEMENT_DURATION,
  DEFAULT_TEXT_ELEMENT_DURATION,
  DEFAULT_INTERLUDE_DURATION,
  shiftTextElementAnimation,
  activeTiming
} from '../../../shared/textElement.js';
import {
  KEYFRAME_PROPERTIES,
  STYLE_KEYFRAME_PROPERTIES,
  TEXT_STYLE_KEYFRAME_PROPERTIES,
  KEYFRAME_INHERIT,
  getPropertyTrack,
  PHRASE_FIELD_TO_PROPERTY,
  routeFieldsThroughKeyframes,
  upsertKeyframeEntry,
  removeKeyframeEntry,
  moveKeyframeEntry,
  setKeyframeEntryEasing,
  findKeyframeEntryNear,
  evaluatePropertyAtTime
} from '../../../shared/keyframes.js';
import { transform3dPatch, keyframeSnapshot3d } from './transform3dEdit.js';
import { normalizeTextCurve, defaultCurveAmount } from '../../../shared/textCurve.js';
import { getTimelineTime, getTimelineDuration, timelineSpanAt, sourceTimeAt } from '../timelineClock.js';
import { placeCardWords, captionsBackFrom, holdsTimedWords, neighbourCaption, withCaption } from '../../../shared/cardWords.js';
import { normalizeSceneTransition } from '../../../shared/scene.js';

// Property -> the element style field holding its STATIC (un-keyframed)
// value. Identical to a caption phrase's mapping, which is the point: an
// element is positioned/scaled/rotated in exactly the same units a caption
// is, so the timeline's lanes and ranges apply unchanged.
const STATIC_FIELD_BY_PROPERTY = {
  positionX: 'customPosX', positionY: 'customPosY',
  rotation: 'rotation', scale: 'captionScaleMultiplier', opacity: 'opacity',
  stretch: 'textStretch',
  curve: 'textCurveAmount'
};
const KEYFRAME_PROPERTY_DEFAULTS = { positionX: 50, positionY: 50, rotation: 0, scale: 1, opacity: 100, stretch: 1, curve: 0 };

/** The playhead — the same `#preview-video` every other part of the editor treats as the single source of time. */
export function getPlayheadTime() {
  return getTimelineTime();
}

function getVideoDuration() {
  // The TIMELINE's length (the edited video's — src/js/timelineClock.js).
  const d = getTimelineDuration();
  return d > 0 ? d : (appState.videoDuration || 0);
}

/** Keeps a clip from being dragged off either end of the timeline. */
function clampToTimeline(time) {
  const duration = getVideoDuration();
  const max = duration > 0 ? duration : Number.MAX_SAFE_INTEGER;
  return Math.min(max, Math.max(0, time));
}

function writeTextElements(next, recordHistory = true) {
  updateState(
    { textElements: next.slice().sort((a, b) => a.start - b.start) },
    { recordHistory }
  );
}

export function getTextElements() {
  return appState.textElements || [];
}

export function getTextElement(id) {
  return getTextElements().find((el) => el.id === id) || null;
}

/**
 * Creates an element at the playhead (or wherever the caller says).
 *
 * `style` starts EMPTY on purpose — an empty style bag means "inherit the
 * caption look", so a new overlay immediately matches the video the user is
 * already building instead of appearing as unstyled default text. Every key
 * they then change is stored here and wins over the inherited value.
 */
export function addTextElement({ kind = 'overlay', start = getPlayheadTime(), text = '', ...overrides } = {}) {
  const duration = getVideoDuration();
  const clampedStart = clampToTimeline(start);
  // Keep the whole clip on the timeline where possible, rather than letting
  // its tail hang past the end of the video where it can't be grabbed.
  const end = duration > 0
    ? Math.min(duration, clampedStart + DEFAULT_TEXT_ELEMENT_DURATION)
    : clampedStart + DEFAULT_TEXT_ELEMENT_DURATION;

  // WHERE a new element lands depends on its kind, and only on that.
  //
  // An OVERLAY is seeded at the centre, explicitly manual. Inheriting the
  // caption's `position` would drop it exactly on top of the caption (both
  // at the bottom), where it's indistinguishable from it — and 'bottom' is
  // an ANCHORED position, so there'd be no customPosX/Y for a drag to write
  // into either. Centre + 'manual' puts it somewhere visible and makes it
  // draggable from its very first frame.
  //
  // A manual CAPTION is the opposite case: the whole point of it being a
  // caption is that it sits where your captions sit and looks like them, so
  // it seeds NOTHING and inherits the caption style wholesale. It stays
  // draggable regardless — the first drag stamps position:'manual' itself
  // (see canvasTransform.js's text branch and setTextElementValues).
  //
  // Everything about how either one LOOKS inherits the caption in both cases.
  const placement = kind === 'caption'
    ? {}
    : { position: 'manual', customPosX: 50, customPosY: 50 };

  const { style: overrideStyle, ...restOverrides } = overrides;
  const element = createTextElement({
    kind,
    start: clampedStart,
    end: Math.max(clampedStart + MIN_TEXT_ELEMENT_DURATION, end),
    text,
    ...restOverrides,
    style: { ...placement, ...(overrideStyle || {}) }
  });
  writeTextElements([...getTextElements(), element]);
  selectTextElement(element.id);
  return element;
}

/**
 * "+ Cinematic Text": a new interlude starting EXACTLY at the playhead.
 *
 * The start is the playhead's own time, taken from the same #preview-video
 * every other part of the editor treats as the clock — never rounded or
 * snapped. Its default span is DEFAULT_INTERLUDE_DURATION, shortened only
 * if the video ends first.
 *
 * Built with createInterlude, the same factory a future suggestion pass would
 * call with a range of its own; either way the result is an ordinary element
 * the user drags, trims and styles like any other.
 */
export function addInterlude({ start = getPlayheadTime(), text = 'THIS CHANGED\nEVERYTHING.', ...overrides } = {}) {
  const duration = getVideoDuration();
  const clampedStart = clampToTimeline(start);
  const end = duration > 0
    ? Math.min(duration, clampedStart + DEFAULT_INTERLUDE_DURATION)
    : clampedStart + DEFAULT_INTERLUDE_DURATION;
  const element = createInterlude({
    start: clampedStart,
    end: Math.max(clampedStart + MIN_TEXT_ELEMENT_DURATION, end),
    text,
    ...overrides
  });
  writeTextElements([...getTextElements(), element]);
  selectTextElement(element.id);
  return element;
}

/**
 * A layout (V2.9.52, shared/layout.js) starting at the playhead: the video
 * moves into `type`'s place for a few seconds. With a layout already on
 * screen there, that one changes instead, so trying them out one after the
 * other never piles them up.
 */
export function putLayout(type, { start = getPlayheadTime() } = {}) {
  const here = layoutAt(layoutsOf(getTextElements()), start);
  if (here) { setLayout(here.id, { type }); selectTextElement(here.id); return getTextElement(here.id); }
  const next = layoutsOf(getTextElements()).find((r) => r.start > start);
  // Up to the next layout, unless that leaves only a flicker (then it runs into it).
  const length = next && next.start - start >= 1 ? Math.min(LAYOUT_DURATION, next.start - start) : LAYOUT_DURATION;
  const duration = getVideoDuration();
  // At the very end of the video there is no room left: it goes just before it.
  const from = duration > 0 ? Math.max(0, Math.min(clampToTimeline(start), duration - 1)) : clampToTimeline(start);
  return addInterlude({
    start: from,
    end: duration > 0 ? Math.min(duration, from + length) : from + length,
    text: type === 'headline' ? HEADLINE : '',
    background: { type: 'color', color: LAYOUT_BACKGROUND },
    layout: { type },
    style: { activeWordColor: '#FFFFFF', inactiveWordColor: '#FFFFFF', customPosY: 14 }
  });
}

const HEADLINE = 'YOUR HEADLINE';

/** Changes a layout. Another type brings its own size, corners and crop; the way it moves stays. */
export function setLayout(id, fields, { recordHistory = true } = {}) {
  const element = getTextElement(id);
  if (!element?.layout) return;
  const changed = fields.type && fields.type !== element.layout.type;
  const layout = normalizeLayout(changed ? { in: element.layout.in, out: element.layout.out, ...fields } : { ...element.layout, ...fields });
  const text = changed && layout.type === 'headline' && !element.text.trim() ? HEADLINE
    : changed && element.text === HEADLINE && layout.type !== 'headline' ? '' : element.text;
  updateTextElement(id, { layout, ...(text !== element.text ? { text } : {}) }, { recordHistory });
}

/**
 * Turns one of the transcript's captions into cinematic text (kind
 * 'interlude') or a text overlay — the caption capsule's own action, and the
 * alternative to creating one at the playhead.
 *
 * The caption BECOMES the new element: it leaves the Captions lane in the
 * same write that adds the element, so the words aren't shown twice, and one
 * Undo puts everything back. The caption's own "This Caption" edits travel
 * with it (see textElementFromCaption) and are removed from the caption list
 * along with it; the element keeps the caption as its source, so
 * restoreCaptionFromTextElement can turn it back.
 */
export function convertCaptionToTextElement(captionEventId, kind = 'interlude', { recordHistory = true } = {}) {
  const events = appState.captionEvents || [];
  const event = events.find((e) => e.id === captionEventId);
  if (!event) return null;
  const words = appState.words || [];
  // The caption's own edits, under its id (shared/captionTransform.js) — an
  // old start-time key is moved over first, so an old project converts too.
  const transformKey = captionOverrideKey(event.id);
  const transforms = migrateCaptionTransformKeys(appState.captionTransforms || {}, events);
  const transform = transforms[transformKey] || null;

  // On the edited timeline, where the speech plays now.
  const element = textElementFromCaption({ kind, event, words, transform, spanAt: timelineSpanAt });
  if (!element.text.trim()) return null;
  // Per-word edits live on the element itself (shared/textElement.js's
  // wordTransforms). An OVERLAY is the caption carried on as it was, so its
  // words' edits are copied across, re-keyed to their place in the overlay.
  // Cinematic text is a card of its own: it starts clean, and anything its
  // words should do is applied to them there, deliberately.
  if (kind !== 'interlude') {
    const own = {};
    (element.timing || []).forEach((t, i) => {
      const entry = t.wordIndex != null ? transforms[getWordTransformKey(t.wordIndex)] : null;
      if (entry) own[getWordTransformKey(i)] = entry;
    });
    if (Object.keys(own).length) element.wordTransforms = own;
  }

  const nextEvents = events.filter((e) => e.id !== captionEventId);
  const nextTransforms = { ...transforms };
  if (transform) delete nextTransforms[transformKey];
  updateState({
    captionEvents: nextEvents,
    phrases: resolveCaptionPhrases(words, nextEvents),
    captionTransforms: nextTransforms,
    textElements: [...getTextElements(), element].sort((a, b) => a.start - b.start),
    selectedCaptionEventId: null
  }, { recordHistory });
  selectTextElement(element.id);
  return element;
}

/** The least time a card made from captions stays up: long enough to read. */
const MIN_CARD_SECONDS = 1.2;

/**
 * SEVERAL CAPTIONS AS ONE SCENE (V2.9.48, a word card): the captions of a
 * sentence leave the Captions lane together and their words, still timed to
 * the voice, become one scene dressed in `look` ({ style, background,
 * transition }). One Undo; "Back to caption" puts every one of them back.
 */
export function captionsToScene(captionEventIds, look = {}) {
  const words = appState.words || [];
  const ids = new Set(captionEventIds);
  const events = appState.captionEvents || [];
  const chosen = events.filter((e) => ids.has(e.id)).sort((a, b) => a.start - b.start);
  if (!chosen.length) return null;
  const transforms = migrateCaptionTransformKeys(appState.captionTransforms || {}, events);
  const whole = chosen.reduce((a, b) => mergeCaptionEvents(a, b));
  // A word hidden from the captions stays hidden here.
  const shown = whole.wordIndices.filter((i) => !transforms[getWordTransformKey(i)]?.hidden);
  const made = textElementFromCaption({ kind: 'interlude', event: { ...whole, wordIndices: shown, breakAfterIndices: [] }, words, spanAt: timelineSpanAt });
  if (!made.timing?.length) return null;

  const rest = events.filter((e) => !ids.has(e.id));
  // Up long enough to read, but never over the next caption's words.
  const nextStart = Math.min(getTimelineDuration() || Infinity, ...rest.map((e) => timelineSpanAt(e.start, e.end)?.start ?? Infinity).filter((t) => t >= made.end - 1e-3));
  const end = Math.max(made.end, Math.min(made.start + MIN_CARD_SECONDS, nextStart));
  const sourceOf = (e) => ({ event: { ...e }, transform: transforms[captionOverrideKey(e.id)] || null });
  const element = normalizeTextElement({ ...made, ...look, end, source: { kind: 'caption', ...sourceOf(chosen[0]), more: chosen.slice(1).map(sourceOf) } });

  const nextTransforms = { ...transforms };
  chosen.forEach((e) => delete nextTransforms[captionOverrideKey(e.id)]);
  updateState({
    captionEvents: rest,
    phrases: resolveCaptionPhrases(words, rest),
    captionTransforms: nextTransforms,
    textElements: [...getTextElements(), element].sort((a, b) => a.start - b.start),
    selectedCaptionEventId: null
  }, { recordHistory: true });
  selectTextElement(element.id);
  return element;
}

/**
 * ONE WORD OF A CAPTION, READY TO GO BEHIND SOMEONE — "This is behind": take
 * "behind" out on its own, as a text overlay that keeps the caption's look,
 * its timing and its words, free to drag anywhere (above a head, behind a
 * shoulder) and with the "Behind a subject" control on its panel.
 *
 * It used to take a manual text typed in by hand, because a caption word
 * belongs to the captions layer, which a subject cannot be put in front of.
 * This does it in one action: break the word out of its caption (if it is not
 * alone already), then turn that one-word caption into an overlay. ONE undo
 * puts everything back — the overlay is written without a history step of its
 * own, so it folds into the break's (state.js snapshots before a recorded
 * write only).
 */
export function wordToOverlay(wordIndex) {
  const holding = () => (appState.captionEvents || []).find((e) => (e.wordIndices || []).includes(wordIndex));
  const event = holding();
  if (!event) return null;
  let recorded = false;
  if (event.wordIndices.length > 1) {
    if (!breakWordOutOfCaption(wordIndex)) return null;
    recorded = true;
  }
  const alone = holding();
  if (!alone) return null;
  return convertCaptionToTextElement(alone.id, 'overlay', { recordHistory: !recorded });
}

/**
 * The way back: puts the source caption back on the Captions lane — at the
 * time it was spoken, with the edits it had — and removes this element. One
 * undo step, like the conversion.
 */
export function restoreCaptionFromTextElement(id) {
  const element = getTextElement(id);
  const source = element?.source;
  if (!element || source?.kind !== 'caption' || !source.event) return null;
  const event = normalizeCaptionEvent(source.event);
  if (!event) return null;
  const words = appState.words || [];
  // A word card was several captions: every one comes back — only the words this element
  // still holds, once it was cut or trimmed (V2.9.74, shared/cardWords.js).
  const heldElsewhere = new Set(getTextElements().filter((el) => el.id !== id).flatMap((el) => (holdsTimedWords(el) ? activeTiming(el).map((t) => t.wordIndex) : [])));
  const back = captionsBackFrom(element, words, appState.captionEvents || [], heldElsewhere) || [{ event, transform: source.transform }, ...(source.more || []).map((m) => ({ event: normalizeCaptionEvent(m.event), transform: m.transform }))].filter((b) => b.event);
  // ...and the pieces of them a trim had already given back are joined in (they come back whole).
  const backIds = new Set(back.flatMap((b) => [b.event.id, ...(b.replaces || [])]));
  const nextEvents = [...(appState.captionEvents || []).filter((e) => !backIds.has(e.id)), ...back.map((b) => b.event)].sort((a, b) => a.start - b.start);
  const nextTransforms = { ...(appState.captionTransforms || {}) };
  back.forEach((b) => { if (b.transform) nextTransforms[captionOverrideKey(b.event.id)] = b.transform; });
  updateState({
    captionEvents: nextEvents,
    phrases: resolveCaptionPhrases(words, nextEvents),
    captionTransforms: nextTransforms,
    textElements: getTextElements().filter((el) => el.id !== id),
    selectedTextElementId: null
  }, { recordHistory: true });
  return event;
}

/** Patches an interlude's full-frame background (e.g. { color: '#000000' }). A no-op on any other kind. */
export function updateInterludeBackground(id, patch, { recordHistory = true } = {}) {
  const element = getTextElement(id);
  if (!element || element.kind !== 'interlude') return;
  updateTextElement(id, { background: resolveInterludeBackground({ kind: 'interlude', background: { ...element.background, ...patch } }) }, { recordHistory });
}

/**
 * A scene's way in or out (shared/scene.js): `side` 'in' | 'out' gets
 * `fields` ({ type, duration }) merged in; `color` is the wipe's colour.
 */
export function updateInterludeTransition(id, { side = null, fields = {}, color } = {}, { recordHistory = true } = {}) {
  const element = getTextElement(id);
  if (!element || element.kind !== 'interlude') return;
  const current = normalizeSceneTransition(element.transition);
  const next = { ...current, ...(color ? { color } : {}) };
  if (side === 'in' || side === 'out') next[side] = { ...current[side], ...fields };
  updateTextElement(id, { transition: next }, { recordHistory });
}

/** Back to the interlude's starting look — its seeded style, not the caption's. */
export function resetInterludeStyle(id) {
  const element = getTextElement(id);
  if (!element || element.kind !== 'interlude') return;
  updateTextElement(id, { style: { ...INTERLUDE_DEFAULT_STYLE } });
}

export function updateTextElement(id, patch, { recordHistory = true } = {}) {
  const elements = getTextElements();
  const idx = elements.findIndex((el) => el.id === id);
  if (idx === -1) return null;
  const next = elements.slice();
  next[idx] = normalizeTextElement({ ...elements[idx], ...patch });
  writeTextElements(next, recordHistory);
  return next[idx];
}

/** Merges style fields; null deletes a key so it goes back to inheriting. */
export function updateTextElementStyle(id, styleFields, { recordHistory = true } = {}) {
  const element = getTextElement(id);
  if (!element) return null;
  // A property that is already KEYFRAMED is edited at the playhead, not
  // globally — otherwise changing the font while a font animation exists
  // would silently flatten it.
  // Once the text is animated at all (V2.9.15), every look it can animate
  // changes AT THE PLAYHEAD — the same rule its position and size follow —
  // so a font, a colour, an outline can each change any number of times.
  const animated = Array.isArray(element.keyframes) && element.keyframes.length > 0;
  const keyed = Object.keys(styleFields).filter((f) => TEXT_STYLE_KEYFRAME_PROPERTIES.includes(f)
    && (animated || getPropertyTrack(element.keyframes, f).length > 0));
  if (keyed.length) {
    keyed.forEach((f) => setTextElementStyleKeyframe(f, styleFields[f], id, { recordHistory }));
    const rest = { ...styleFields };
    keyed.forEach((f) => delete rest[f]);
    if (!Object.keys(rest).length) return getTextElement(id);
    styleFields = rest;
  }
  const nextStyle = { ...element.style };
  Object.entries(styleFields).forEach(([field, value]) => {
    if (value == null) delete nextStyle[field];
    else nextStyle[field] = value;
  });
  return updateTextElement(id, { style: nextStyle }, { recordHistory });
}

/** Moves the whole clip, preserving its duration. */
export function moveTextElement(id, start, options) {
  const element = getTextElement(id);
  if (!element) return null;
  const duration = element.end - element.start;
  const videoDuration = getVideoDuration();
  const maxStart = videoDuration > 0 ? Math.max(0, videoDuration - duration) : Number.MAX_SAFE_INTEGER;
  const nextStart = Math.min(maxStart, clampToTimeline(start));
  const delta = nextStart - element.start;
  const linked = new Set(element.soundIds || []);
  // Its animation moves with it — its keyframes, its words' keyframes and its
  // animation origin (shared/textElement.js's shiftTextElementAnimation).
  const animation = shiftTextElementAnimation(element, delta);
  // Made from captions (V2.9.76): moving it moves its words in the transcript too, the
  // way moving a caption does (captionEvents.js's moveCaptionEventTo) — so its words are
  // "said" where the card now is, and a later trim, cut or Back to caption keeps them
  // there. Written once, when the move is let go (a drag previews the card alone).
  const wordPatch = delta && options?.recordHistory !== false ? movedCardWords(element, delta) : null;
  if (wordPatch) {
    const nextElements = getTextElements().map((el) => (el.id === id ? normalizeTextElement({ ...el, start: nextStart, end: nextStart + duration, ...animation }) : el));
    const soundEvents = linked.size ? (appState.soundEvents || []).map((e) => (linked.has(e.id)
      ? { ...e, startTime: Math.max(0, videoDuration > 0 ? Math.min(videoDuration, e.startTime + delta) : e.startTime + delta), userModified: e.source === 'ai' ? true : e.userModified }
      : e)).sort((a, b) => a.startTime - b.startTime) : appState.soundEvents;
    updateState({
      textElements: nextElements.sort((a, b) => a.start - b.start),
      words: wordPatch,
      phrases: resolveCaptionPhrases(wordPatch, appState.captionEvents || []),
      ...(linked.size ? { soundEvents } : {})
    }, { recordHistory: options?.recordHistory ?? true });
    return getTextElement(id);
  }
  if (!linked.size || !delta) return updateTextElement(id, { start: nextStart, end: nextStart + duration, ...animation }, options);

  // Linked sounds ride along by the same amount — in the SAME write as the
  // element, so a drag is one undo step and no frame renders a card whose
  // hit is still at the old time.
  const idx = getTextElements().findIndex((el) => el.id === id);
  const nextElements = getTextElements().slice();
  nextElements[idx] = normalizeTextElement({ ...element, start: nextStart, end: nextStart + duration, ...animation });
  const soundEvents = (appState.soundEvents || []).map((e) => (linked.has(e.id)
    ? { ...e, startTime: Math.max(0, videoDuration > 0 ? Math.min(videoDuration, e.startTime + delta) : e.startTime + delta), userModified: e.source === 'ai' ? true : e.userModified }
    : e)).sort((a, b) => a.startTime - b.startTime);
  updateState({ textElements: nextElements.sort((a, b) => a.start - b.start), soundEvents }, { recordHistory: options?.recordHistory ?? true });
  return nextElements.find((el) => el.id === id);
}

/**
 * The transcript with a caption-made element's words moved by `delta` seconds of
 * timeline, each to where the timeline then plays it in the recording. Null when
 * it holds no timed words, or nothing moved.
 */
function movedCardWords(element, delta, words = appState.words || []) {
  if (!holdsTimedWords(element)) return null;
  const next = words.slice();
  let moved = false;
  (element.timing || []).forEach((t) => {
    const w = words[t.wordIndex];
    const said = w ? timelineSpanAt(Number(w.start), Number(w.end)) : null;
    if (!said) return;
    const start = sourceTimeAt(said.start + delta);
    if (!Number.isFinite(start)) return;
    next[t.wordIndex] = { ...w, start, end: start + (Number(w.end) - Number(w.start)) };
    moved = true;
  });
  return moved ? next : null;
}

/**
 * After several clips were dragged together (written with history off): the
 * caption-made elements among them carry their words to where they now are,
 * as a single one does on its own move. `before` is the text list before the
 * drag. Written with history off too; the drag's one Undo takes it in.
 */
export function carryCardWordsAfterGroupMove(before, ids) {
  const was = new Map((before || []).map((el) => [el.id, el]));
  let words = null;
  ids.forEach((id) => {
    const from = was.get(id);
    const now = getTextElement(id);
    if (!from || !now || Math.abs(now.start - from.start) < 1e-6) return;
    // Each element's words onto the last one's result.
    const next = movedCardWords(from, now.start - from.start, words || appState.words || []);
    if (next) words = next;
  });
  if (words) updateState({ words, phrases: resolveCaptionPhrases(words, appState.captionEvents || []) }, { recordHistory: false });
}

/**
 * The caption next to a caption-made element (a word card, scene or overlay),
 * 'before' or 'after' it on the Captions lane — for its "Add the caption" buttons.
 */
export function captionNextTo(id, side) {
  const element = getTextElement(id);
  return element ? neighbourCaption(element, side, { captionEvents: appState.captionEvents || [], spanAt: timelineSpanAt }) : null;
}

/**
 * ADD THE CAPTION BEFORE / AFTER (V2.9.76): a caption-made element takes in the
 * caption next to it — its words, still timed to the voice, and its span — and
 * that caption leaves the Captions lane. One Undo. `patch` (e.g. a refitted
 * type size) is written in the same step.
 */
export function addCaptionNextTo(id, side, patch = null) {
  const element = getTextElement(id);
  const events = appState.captionEvents || [];
  const neighbour = element ? neighbourCaption(element, side, { captionEvents: events, spanAt: timelineSpanAt }) : null;
  if (!neighbour) return null;
  const transforms = migrateCaptionTransformKeys(appState.captionTransforms || {}, events);
  const key = captionOverrideKey(neighbour.event.id);
  const placed = withCaption(element, neighbour, transforms[key] || null, { words: appState.words || [], captionEvents: events, spanAt: timelineSpanAt });
  if (!placed) return null;
  const grown = patch ? normalizeTextElement({ ...placed.element, ...patch, style: { ...placed.element.style, ...(patch.style || {}) } }) : placed.element;
  const nextTransforms = { ...transforms };
  delete nextTransforms[key];
  updateState({
    textElements: getTextElements().map((el) => (el.id === id ? grown : el)).sort((a, b) => a.start - b.start),
    captionEvents: placed.captionEvents,
    phrases: resolveCaptionPhrases(appState.words || [], placed.captionEvents),
    captionTransforms: nextTransforms
  }, { recordHistory: true });
  return getTextElement(id);
}

/**
 * Trims one edge, in timeline time. Unlike an audio clip there is no source
 * media behind this, so trimming the head is a plain start move that does NOT
 * drag the tail with it — the simpler half of audioTimeline's trim.
 */
export function trimTextElement(id, edge, timelineTime, options) {
  const element = getTextElement(id);
  if (!element) return null;
  const t = clampToTimeline(timelineTime);
  const span = edge === 'start'
    ? { start: Math.min(t, element.end - MIN_TEXT_ELEMENT_DURATION), end: element.end }
    : { start: element.start, end: Math.max(t, element.start + MIN_TEXT_ELEMENT_DURATION) };
  // Made from captions (V2.9.74, shared/cardWords.js): on the committed trim, the words now
  // outside it go back to the Captions lane and its own words inside it come back to it, so
  // every spoken word stays on screen, shown once. While dragging, only its span changes.
  if (options?.recordHistory !== false) {
    const placed = placeCardWords(element, { ...span, words: appState.words || [], captionEvents: appState.captionEvents || [], spanAt: timelineSpanAt });
    if (placed?.changed) {
      updateState({
        textElements: getTextElements().map((el) => (el.id === id ? placed.element : el)).sort((a, b) => a.start - b.start),
        captionEvents: placed.captionEvents,
        phrases: resolveCaptionPhrases(appState.words || [], placed.captionEvents)
      }, { recordHistory: true });
      return getTextElement(id);
    }
    if (placed) return updateTextElement(id, { start: placed.element.start, end: placed.element.end, ...(Number.isFinite(placed.element.timeOrigin) ? { timeOrigin: placed.element.timeOrigin } : {}) }, options);
  }
  return updateTextElement(id, span, options);
}

export function setTextElementEnabled(id, enabled) {
  return updateTextElement(id, { enabled: !!enabled });
}

export function removeTextElement(id) {
  const elements = getTextElements();
  const element = elements.find((el) => el.id === id);
  if (!element) return;
  const next = elements.filter((el) => el.id !== id);
  // Its LINKED sounds go with it (a hit that belonged to a card that no
  // longer exists is a stray sound), in the same write so one Undo brings
  // both back. Unlinked sounds are the user's own and are left alone.
  const linked = new Set(element.soundIds || []);
  const updates = { textElements: next.slice().sort((a, b) => a.start - b.start) };
  if (linked.size) updates.soundEvents = (appState.soundEvents || []).filter((e) => !linked.has(e.id));
  updateState(updates, { recordHistory: true });
  if (appState.selectedTextElementId === id) selectTextElement(null);
}

/**
 * "+ Sound at start": a new, ordinary SFX clip at the element's first frame,
 * LINKED to it — added and linked in one write, so one Undo removes both.
 */
export function addLinkedSound(id, soundId) {
  const element = getTextElement(id);
  if (!element || !soundId) return null;
  const event = createSoundEvent(soundId, element.start);
  const idx = getTextElements().findIndex((el) => el.id === id);
  const nextElements = getTextElements().slice();
  nextElements[idx] = normalizeTextElement({ ...element, soundIds: [...(element.soundIds || []), event.id] });
  updateState({
    textElements: nextElements.sort((a, b) => a.start - b.start),
    soundEvents: [...(appState.soundEvents || []), event].sort((a, b) => a.startTime - b.startTime)
  }, { recordHistory: true });
  return event;
}

/** Links a sound-effect clip to a text element, so it moves (and is removed) with it. */
export function attachSoundToTextElement(id, soundEventId) {
  const element = getTextElement(id);
  if (!element || !soundEventId) return;
  updateTextElement(id, { soundIds: [...new Set([...(element.soundIds || []), soundEventId])] });
}

/** Unlinks it again — the clip stays exactly where it is. */
export function detachSoundFromTextElement(id, soundEventId) {
  const element = getTextElement(id);
  if (!element) return;
  updateTextElement(id, { soundIds: (element.soundIds || []).filter((s) => s !== soundEventId) });
}

// --- Selection (editor UI only — never undo-tracked, never exported) --------

export function selectTextElement(id) {
  if (appState.selectedTextElementId === id) return;
  updateState({ selectedTextElementId: id,
  // Selecting this releases a selected image (src/js/components/imageLayers.js) — one selection at a time.
  ...(id && appState.selectedImageLayerId ? { selectedImageLayerId: null } : {}),
  ...(id && appState.selectedShapeLayerId ? { selectedShapeLayerId: null } : {}),
  ...(id && appState.selectedObjectEffectId ? { selectedObjectEffectId: null } : {}) }, { recordHistory: false });
}

export function getSelectedTextElement() {
  const id = appState.selectedTextElementId;
  return id ? getTextElement(id) : null;
}

export function removeSelectedTextElement() {
  const id = appState.selectedTextElementId;
  if (id) removeTextElement(id);
}

/**
 * Placement keys, excluded when one element's look is copied onto others.
 *
 * Copying these would stack every target element at the source's exact spot,
 * which is destructive and obviously not what "make these look the same"
 * means — the volume "Apply to All" this mirrors has no equivalent problem
 * because a volume has no position. Rotation is NOT here: it's applied about
 * an element's own centre, so it's part of how the text looks, not where it
 * sits.
 */
const PLACEMENT_KEYS = ['position', 'customPosX', 'customPosY'];

/**
 * Copies `sourceId`'s whole look onto `targetIds` in ONE undoable write.
 *
 * Everything in the style bag except placement: font, weight, size, italic,
 * underline, case, colours, opacity, outline, shadow, rotation, entrance
 * animation. Keyframes are deliberately not copied — they are timed against
 * one element's own window and mean nothing on another's.
 *
 * Targets keep their own position, and a target's existing style is REPLACED
 * rather than merged, so "apply to all" actually makes them match instead of
 * leaving whichever keys they happened to have set already.
 */
export function applyTextElementStyleTo(sourceId, targetIds) {
  const source = getTextElement(sourceId);
  if (!source) return 0;
  const targets = new Set((targetIds || []).filter((id) => id !== sourceId));
  if (!targets.size) return 0;

  const look = { ...(source.style || {}) };
  PLACEMENT_KEYS.forEach((key) => { delete look[key]; });

  let applied = 0;
  const next = getTextElements().map((element) => {
    if (!targets.has(element.id)) return element;
    applied++;
    const placement = {};
    PLACEMENT_KEYS.forEach((key) => {
      if (element.style?.[key] != null) placement[key] = element.style[key];
    });
    return normalizeTextElement({ ...element, style: { ...look, ...placement } });
  });

  if (applied) writeTextElements(next);
  return applied;
}

// --- Keyframes -------------------------------------------------------------
//
// The text target's keyframe read/write API, modelled on
// src/js/components/videoTransform.js's — same shape, same shared engine
// (shared/keyframes.js), plugged into the same dispatcher
// (src/js/components/keyframeEngine.js). A text element is simpler than a
// caption: there is no wordIndex fan-out, no scope toggle, no group
// membership, just one element and one keyframe list.
//
// The "override" these functions operate on is the element's own style bag
// plus its keyframe list — deliberately the SAME shape a caption phrase's
// override has (see shared/keyframes.js's PHRASE_FIELD_TO_PROPERTY), which
// is why that field map and every range in the timeline panel are reused
// verbatim rather than duplicated for a second target kind.

function getSelectedId() {
  return appState.selectedTextElementId || null;
}

/** The selected element as a keyframe override: static fields + keyframe list. */
function getOverride(id = getSelectedId()) {
  const element = id ? getTextElement(id) : null;
  if (!element) return null;
  return { ...(element.style || {}), keyframes: element.keyframes || [] };
}

/** True while a text element is the active keyframe target (see keyframeEngine.js). */
export function isTextTargetSelected() {
  return !!getSelectedId() && !!getTextElement(getSelectedId());
}

/**
 * Current resolved (static-or-keyframed) value for `property` at the
 * playhead — what the timeline panel's property inputs display.
 */
export function getCurrentTextElementValue(property, id = getSelectedId()) {
  const override = getOverride(id);
  if (!override) return KEYFRAME_PROPERTY_DEFAULTS[property];
  const kfValue = evaluatePropertyAtTime(override.keyframes, property, getPlayheadTime());
  if (kfValue !== undefined) return kfValue;
  const field = STATIC_FIELD_BY_PROPERTY[property];
  if (override[field] != null) return override[field];
  // A curved text with no amount set curves by its shape's own (V2.9.19), never 0.
  if (property === 'curve') return defaultCurveAmount(normalizeTextCurve(override.textCurve).shape);
  return KEYFRAME_PROPERTY_DEFAULTS[property];
}

/**
 * Writes one animatable property on the selected element, auto-keying through
 * the same shared primitive captions/words/the video use: once a property has
 * been keyframed, an ordinary edit updates the keyframe AT the playhead
 * rather than silently overwriting the static base underneath the animation.
 */
export function setTextElementValue(property, value, { recordHistory = true } = {}) {
  const id = getSelectedId();
  const element = id ? getTextElement(id) : null;
  if (!element) return;
  const field = STATIC_FIELD_BY_PROPERTY[property];
  const existing = getOverride(id);
  const { remainingFields, nextKeyframes } = routeFieldsThroughKeyframes(
    existing, { [field]: value }, PHRASE_FIELD_TO_PROPERTY, getPlayheadTime(), getCurrentTextElementValue
  );
  const patch = { style: { ...(element.style || {}), ...remainingFields } };
  // A position written here is a manual one, for the same reason
  // resolveTextElementParams stamps it on the read side.
  if (remainingFields.customPosX != null || remainingFields.customPosY != null) patch.style.position = 'manual';
  if (nextKeyframes) patch.keyframes = nextKeyframes;
  updateTextElement(id, patch, { recordHistory });
}

/**
 * Several properties in one write — what an on-canvas drag/resize/rotate
 * gesture uses (see canvasTransform.js's text branch), exactly as the video
 * target's own gestures use setVideoValues.
 *
 * Routing a gesture through here rather than writing the style field
 * directly is what makes dragging a KEYFRAMED element update the keyframe at
 * the playhead instead of silently changing the static base underneath the
 * animation — where the edit would appear to do nothing, because the
 * keyframe track wins on the read side.
 */
export function setTextElementValues(valuesByProperty, { recordHistory = true, id = getSelectedId() } = {}) {
  const element = id ? getTextElement(id) : null;
  if (!element) return;
  const fields = {};
  Object.entries(valuesByProperty).forEach(([property, value]) => {
    fields[STATIC_FIELD_BY_PROPERTY[property]] = value;
  });
  const { remainingFields, nextKeyframes } = routeFieldsThroughKeyframes(
    getOverride(id), fields, PHRASE_FIELD_TO_PROPERTY, getPlayheadTime(), (property) => getCurrentTextElementValue(property, id)
  );
  const patch = { style: { ...(element.style || {}), ...remainingFields } };
  if (remainingFields.customPosX != null || remainingFields.customPosY != null) patch.style.position = 'manual';
  if (nextKeyframes) patch.keyframes = nextKeyframes;
  updateTextElement(id, patch, { recordHistory });
}

/** Snapshots every animatable property's CURRENT value into one entry at the playhead. */
export function addOrUpdateTextElementKeyframeAtPlayhead(id = getSelectedId()) {
  const element = id ? getTextElement(id) : null;
  if (!element) return;
  const valuesPatch = {};
  // Its stretch is held too (V2.9.12), so it can animate from here.
  // …and, on a curve (V2.9.19), how far it curves.
  const curved = normalizeTextCurve(element.style?.textCurve).shape !== 'none';
  [...KEYFRAME_PROPERTIES, 'stretch', ...(curved ? ['curve'] : [])].forEach((property) => { valuesPatch[property] = getCurrentTextElementValue(property, id); });
  // ...and every look it has set (V2.9.15), as it is at the playhead.
  TEXT_STYLE_KEYFRAME_PROPERTIES.forEach((property) => {
    const now = evaluatePropertyAtTime(element.keyframes, property, getPlayheadTime()) ?? element.style?.[property];
    if (now != null) valuesPatch[property] = now;
  });
  // With 3D on, the snapshot holds its tilt too (V2.4.0).
  Object.assign(valuesPatch, keyframeSnapshot3d(element, getPlayheadTime()));
  updateTextElement(id, {
    keyframes: upsertKeyframeEntry(element.keyframes, getPlayheadTime(), valuesPatch)
  }, { recordHistory: true });
}

/**
 * Its 3D settings (V2.4.0, shared/transform3d.js) — a keyframed tilt is
 * edited at the playhead (transform3dEdit.js).
 */
/** A text's curve as shown now (V2.9.19): { curve (normalized), amount } — an animated amount at the playhead. */
export function textElementCurveValue(id) {
  const element = getTextElement(id);
  const curve = normalizeTextCurve(element?.style?.textCurve);
  const keyed = (element?.keyframes || []).some((k) => k?.values && 'curve' in k.values);
  const amount = keyed || element?.style?.textCurveAmount != null ? getCurrentTextElementValue('curve', id) : defaultCurveAmount(curve.shape);
  return { curve, amount };
}

/**
 * Changes a text's curve (V2.9.19, shared/textCurve.js): `fields.textCurve`
 * (shape, waves, motion, speed — merged) and/or `fields.textCurveAmount`,
 * which an animated text takes as a keyframe at the playhead. One Undo.
 */
export function setTextElementCurve(id, fields, { recordHistory = true } = {}) {
  const element = getTextElement(id);
  if (!element) return;
  const before = recordHistory ? captureDocument() : null;
  if (fields.textCurve) {
    const textCurve = normalizeTextCurve({ ...normalizeTextCurve(element.style?.textCurve), ...fields.textCurve });
    updateTextElement(id, { style: { ...(element.style || {}), textCurve } }, { recordHistory: false });
  }
  if (fields.textCurveAmount != null) setTextElementValues({ curve: fields.textCurveAmount }, { id, recordHistory: false });
  if (before) commitAsOneUndo(before);
}

export function setTextElementTransform3d(id, fields, { recordHistory = true } = {}) {
  const element = getTextElement(id);
  if (!element) return null;
  return updateTextElement(id, transform3dPatch(element, fields, getPlayheadTime()), { recordHistory });
}

/**
 * STYLE KEYFRAMES — the font (or weight, casing, colour) this element has
 * from this moment on.
 *
 * A style keyframe HOLDS rather than eases (shared/keyframes.js's
 * STYLE_KEYFRAME_PROPERTIES): there is no half-way between two fonts. So
 * one keyframe at 1s and another at 2.5s means "this font until 2.5s, then
 * that one" — which is the whole point of keyframing a font.
 *
 * The FIRST style keyframe for a property also pins the element's current
 * value at the element's own start, so the change happens where the user
 * put it rather than retroactively from the beginning of time.
 */
export function setTextElementStyleKeyframe(property, value, id = getSelectedId(), { recordHistory = true } = {}) {
  const element = id ? getTextElement(id) : null;
  if (!element || !TEXT_STYLE_KEYFRAME_PROPERTIES.includes(property)) return null;
  const at = getPlayheadTime();
  // What the element wears before this property's first change: its own
  // setting, else "as styled" (V2.9.15 — the caption style it inherits).
  const effective = element.style?.[property] ?? KEYFRAME_INHERIT;
  const target = value ?? KEYFRAME_INHERIT;
  let keyframes = element.keyframes;
  const existing = getPropertyTrack(keyframes, property);
  if (!existing.length && at > element.start + 1e-3) {
    keyframes = upsertKeyframeEntry(keyframes, element.start, { [property]: effective });
  }
  keyframes = upsertKeyframeEntry(keyframes, at, { [property]: target });
  return updateTextElement(id, { keyframes }, { recordHistory });
}

/** Whether this property changes over time on the selected element. */
export function hasTextElementStyleKeyframes(property, id = getSelectedId()) {
  const element = id ? getTextElement(id) : null;
  return !!element && getPropertyTrack(element.keyframes, property).length > 0;
}

/** Every instant this property changes, for the panel to list. */
export function getTextElementStyleKeyframeTimes(property, id = getSelectedId()) {
  const element = id ? getTextElement(id) : null;
  return element ? getPropertyTrack(element.keyframes, property).map((k) => k.t) : [];
}

/** Drops every keyframe of one style property, leaving the element's static style. */
export function clearTextElementStyleKeyframes(property, id = getSelectedId()) {
  const element = id ? getTextElement(id) : null;
  if (!element) return null;
  const keyframes = (element.keyframes || [])
    .map((k) => {
      if (!k.values || k.values[property] == null) return k;
      const values = { ...k.values };
      delete values[property];
      return Object.keys(values).length ? { ...k, values } : null;
    })
    .filter(Boolean);
  return updateTextElement(id, { keyframes }, { recordHistory: true });
}

export function hasTextElementKeyframeAtPlayhead() {
  return !!findKeyframeEntryNear(getOverride()?.keyframes, getPlayheadTime());
}

export function currentTextElementHasKeyframes() {
  const list = getOverride()?.keyframes;
  return Array.isArray(list) && list.length > 0;
}

export function getTextElementKeyframeTimestamps() {
  return (getOverride()?.keyframes || []).map((k) => k.t).sort((a, b) => a - b);
}

export function getTextElementKeyframeEntries() {
  return getOverride()?.keyframes || [];
}

export function deleteTextElementKeyframeAt(time) {
  const id = getSelectedId();
  const element = id ? getTextElement(id) : null;
  if (!element) return;
  const next = removeKeyframeEntry(element.keyframes, time);
  if (next !== element.keyframes) updateTextElement(id, { keyframes: next }, { recordHistory: true });
}

/** The curve into the selected text's keyframe at `time` (V2.9.41). */
export function setTextElementKeyframeEasingAt(time, easing) {
  const id = getSelectedId();
  const element = id ? getTextElement(id) : null;
  if (!element) return;
  const next = setKeyframeEntryEasing(element.keyframes, time, easing);
  if (next !== element.keyframes) updateTextElement(id, { keyframes: next }, { recordHistory: true });
}

export function moveTextElementKeyframeAt(oldTime, newTime) {
  const id = getSelectedId();
  const element = id ? getTextElement(id) : null;
  if (!element) return;
  const next = moveKeyframeEntry(element.keyframes, oldTime, newTime);
  if (next !== element.keyframes) updateTextElement(id, { keyframes: next }, { recordHistory: true });
}
