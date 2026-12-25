/**
 * Manually-authored timed text — the data model behind both "manual caption
 * events" and "text overlays".
 *
 * ONE record type, discriminated by `kind`, because the two differ in what
 * they MEAN, not in what they can do:
 *
 *   kind: 'caption'  — a caption the user placed and timed themselves, shown
 *                      on the captions lane, inheriting caption styling.
 *   kind: 'overlay'  — an independent piece of text over the video, on its
 *                      own lane, unrelated to the transcript.
 *   kind: 'interlude' — a CINEMATIC TEXT INTERLUDE: a full-frame composition
 *                      (a solid background plus this same text) that replaces
 *                      the video's PICTURE for its span while the video's
 *                      audio carries on underneath. Nothing about the source
 *                      video changes — the renderer simply paints this over
 *                      it, opaque, for [start, end). See
 *                      resolveInterludeBackground and orderForCompositing.
 *
 * Both carry the same `style` bag and render through the same engine, so a
 * styling feature added later reaches both without being built twice. That
 * shared-capability/split-semantics arrangement is the whole point; a second
 * parallel implementation for "basic text" is explicitly what this avoids.
 *
 * Why these can't just be transcript phrases: `appState.phrases` is derived
 * SERVER-side by backend/utils/phraseGrouper.js from `words` on every
 * export/regenerate, and isn't undo-tracked. Anything pushed into it from the
 * client is silently discarded the next time the video renders. These records
 * are persisted, undo-tracked state of their own instead.
 *
 * Pure: no DOM, no canvas, no FFmpeg. Deliberately shared by the preview and
 * the export frame generator so the two can never disagree about which text
 * is on screen at a given instant — the same reason shared/audioTimeline.js
 * is shared.
 */
import { createClipId } from './audioTimeline.js';
import { STYLE_KEYFRAME_PROPERTIES, TEXT_STYLE_KEYFRAME_PROPERTIES, KEYFRAME_INHERIT, resolveAnimatableField, shiftKeyframeTimes, normalizeKeyframeList } from './keyframes.js';
import { resolveTransform3d, pivotFor, rotatedBounds, transform3dField } from './transform3d.js';
import { pinField, pinHomographyAt, pinSpans } from './objects/pin.js';
import { evaluateMotions, motionsFromParams } from './motion/motion.js';
import { normalizeSceneBackground, normalizeSceneTransition } from './scene.js';
import { normalizeLayout } from './layout.js';
import { fadeFactor, fadeSpans, normalizeFade } from './adjust.js';

/** Where a text's fades (V2.9.27) animate it — the exporter samples there densely. */
export const textElementFadeSpans = (element) => fadeSpans(element.start, element.end, element.fadeIn, element.fadeOut).map(([start, end]) => ({ start, end }));

export const TEXT_ELEMENT_KINDS = ['caption', 'overlay', 'interlude'];

/** What a freshly created element occupies, before the user drags its edges. */
export const DEFAULT_TEXT_ELEMENT_DURATION = 3;
/**
 * An interlude's default span. Shorter than a text overlay's: it takes the
 * whole picture away, so its natural length is one beat of the speech — long
 * enough to read three or four words, short enough not to lose the video.
 */
export const DEFAULT_INTERLUDE_DURATION = 2;

/** The interlude's own full-frame fill. A record rather than a bare colour, so gradients or images can follow as new types. */
export const DEFAULT_INTERLUDE_BACKGROUND = { type: 'color', color: '#FFFFFF' };

/**
 * The look a NEW interlude starts from — seeded into its style bag, the same
 * sparse bag every text element uses.
 *
 * Seeded rather than inherited, which is the opposite of an overlay. An
 * overlay inheriting the caption look is right: it sits over the same video.
 * An interlude is a card of its own, and the caption look carries things that
 * are wrong on one — a black outline, a boxed background, keyword colours,
 * pop scaling — so it starts from a neutral, unboxed, non-keyword preset and
 * clean type, and the user styles it from there. Every key is an ordinary
 * getStyleParams() key (plus the layout keys resolveGeometry reads), so every
 * control in the Text panel applies to it.
 */
export const INTERLUDE_DEFAULT_STYLE = {
  preset: 'caps-white',
  fontFamily: 'Montserrat',
  fontWeight: '800',
  // Sized so a short line reads as ONE horizontal composition — "HOME
  // OFFICE HACKS" fits across the card on a single line — and longer text
  // wraps only once it genuinely meets the card's width (textMaxWidth). At
  // the previous 30 the same three words needed ~114% of the frame and so
  // always stacked one per line.
  fontSize: 22,
  // Word spacing is authored in px, not em: the caption default (4px) suits
  // 14px caption type and all but closes the gap between words at this size.
  wordSpacing: 7,
  textCase: 'uppercase',
  activeWordColor: '#111111',
  inactiveWordColor: '#111111',
  outlineSize: 0,
  shadowMode: 'none',
  shadowSize: 0,
  backgroundColor: 'transparent',
  enableKeywordHighlighting: false,
  animationMode: 'karaoke',
  position: 'manual',
  customPosX: 50,
  customPosY: 50,
  textAlign: 'center',
  lineHeight: 1.1,
  // Wrap width, % of the frame: the card is the whole frame, so text uses
  // most of it before it breaks a line.
  textMaxWidth: 90,
  letterSpacing: 1,
  captionAnimationType: 'fade',
  captionAnimationDuration: 0.4
};


/**
 * An interlude's background, normalized; null for every other kind. A
 * colour, a gradient or a picture since Scenes (V2.9.20, shared/scene.js).
 */
export function resolveInterludeBackground(element) {
  if (!element || element.kind !== 'interlude') return null;
  return normalizeSceneBackground(element.background);
}

/**
 * A new interlude over [start, end) — THE one way one is made.
 *
 * The editor's "+ Cinematic Text" calls this with the playhead; a future
 * suggestion pass would call it with a range resolved from transcript words
 * ("create an interlude from 12.4s to 14.2s"). Both get the same ordinary
 * record, which the user then edits like any other — a suggester never needs
 * to know how one is drawn.
 */
export function createInterlude({ start = 0, end, text = '', background, style = {}, ...overrides } = {}) {
  return createTextElement({
    kind: 'interlude',
    start,
    end: end ?? start + DEFAULT_INTERLUDE_DURATION,
    text,
    background: { ...DEFAULT_INTERLUDE_BACKGROUND, ...(background || {}) },
    style: { ...INTERLUDE_DEFAULT_STYLE, ...style },
    ...overrides
  });
}
/** Never let a clip collapse to something unclickable on the timeline. */
export const MIN_TEXT_ELEMENT_DURATION = 0.1;

function finiteOr(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * A new element starting at `start`.
 *
 * `style` is a SPARSE bag using the exact key names src/js/state.js's
 * getStyleParams() emits (fontFamily, activeWordColor, outlineSize, …). An
 * absent key means "inherit whatever the caption style says", matching the
 * null-is-inherit convention the global colour fields and
 * resolveWordStyleOverride already use. A fully independent element simply
 * sets more keys; nothing here caps what it may contain, which is what keeps
 * text at visual parity with captions as new style features land.
 */
export function createTextElement({ kind = 'overlay', start = 0, text = '', style = {}, ...overrides } = {}) {
  return normalizeTextElement({
    id: createClipId(idPrefixFor(kind)),
    kind,
    start,
    end: start + (kind === 'interlude' ? DEFAULT_INTERLUDE_DURATION : DEFAULT_TEXT_ELEMENT_DURATION),
    text,
    enabled: true,
    style,
    ...overrides
  });
}

function idPrefixFor(kind) {
  return kind === 'caption' ? 'mcap' : kind === 'interlude' ? 'intl' : 'txt';
}

export function normalizeTextElement(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const kind = TEXT_ELEMENT_KINDS.includes(raw.kind) ? raw.kind : 'overlay';
  const start = Math.max(0, finiteOr(raw.start, 0));
  // An inverted or collapsed window (possible after dragging one trim handle
  // past the other) would otherwise render as a clip that can never be
  // visible and can never be grabbed again to fix.
  const end = Math.max(start + MIN_TEXT_ELEMENT_DURATION, finiteOr(raw.end, start + DEFAULT_TEXT_ELEMENT_DURATION));

  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : createClipId(idPrefixFor(kind)),
    kind,
    start,
    end,
    text: typeof raw.text === 'string' ? raw.text : '',
    enabled: raw.enabled !== false,
    // Its fades (V2.9.27) — absent until set.
    ...(normalizeFade(raw.fadeIn) > 0 ? { fadeIn: normalizeFade(raw.fadeIn) } : {}),
    ...(normalizeFade(raw.fadeOut) > 0 ? { fadeOut: normalizeFade(raw.fadeOut) } : {}),
    style: raw.style && typeof raw.style === 'object' ? { ...raw.style } : {},
    // Kept OUTSIDE `style` on purpose. `style` is spread straight over the
    // caption params (see resolveTextElementParams), and params has no
    // `keyframes` key — putting them there would leak an array into the
    // renderer's params bag and make "reset style" silently delete the
    // element's animation. Same `{t, easing, values}[]` shape every other
    // keyframed target uses (shared/keyframes.js).
    // Checked (shared/keyframes.js's normalizeKeyframeList): a valid list is
    // kept as the very same array; entries that cannot be evaluated are
    // repaired, so damaged data never reaches a renderer.
    keyframes: Array.isArray(raw.keyframes) ? normalizeKeyframeList(raw.keyframes).list : [],
    // Only an interlude has one; every other kind keeps exactly the shape it
    // always had.
    ...(kind === 'interlude' ? { background: resolveInterludeBackground({ kind, background: raw.background }) } : {}),
    // ...and its way in and out over the video (Scenes, shared/scene.js) —
    // kept only once one is set, so older cards keep their exact shape.
    ...(kind === 'interlude' && raw.transition ? { transition: normalizeSceneTransition(raw.transition) } : {}),
    // The place it puts the video in (V2.9.52, shared/layout.js), when it is a layout.
    ...(kind === 'interlude' && normalizeLayout(raw.layout) ? { layout: normalizeLayout(raw.layout) } : {}),
    // Only an element made FROM a caption has these (see
    // textElementFromCaption); a typed element keeps its original shape.
    ...(normalizeTiming(raw.timing) ? { timing: normalizeTiming(raw.timing) } : {}),
    ...(raw.source && raw.source.kind === 'caption' && raw.source.event ? { source: { kind: 'caption', event: raw.source.event, transform: raw.source.transform || null, ...(Array.isArray(raw.source.more) && raw.source.more.length ? { more: raw.source.more.filter((m) => m?.event) } : {}) } } : {}),
    // (`more`: the sentence's other captions, for a word card made of several.)
    // Sound effects LINKED to this element (their clip ids): they move with
    // it and are removed with it — see textElements.js's moveTextElement /
    // removeTextElement. Ordinary SFX clips otherwise; only the link lives here.
    ...(Array.isArray(raw.soundIds) && raw.soundIds.some((s) => typeof s === 'string' && s)
      ? { soundIds: [...new Set(raw.soundIds.filter((s) => typeof s === 'string' && s))] }
      : {}),
    // This element's OWN per-word edits — style, entrance animation,
    // transform, keyframes — in exactly the entry shape a caption word's live
    // in (appState.captionTransforms['w<index>'], see
    // shared/captionTransform.js), keyed by the word's position in THIS
    // element's text. The renderer reads them the same way it reads a
    // caption's (resolveTextElementParams hands them over as the params'
    // captionTransforms), so a word in a card can do whatever a caption word
    // can, through the same code.
    ...(normalizeWordTransforms(raw.wordTransforms) ? { wordTransforms: normalizeWordTransforms(raw.wordTransforms) } : {}),
    // Where its own animation clock starts — its entrance and, for an
    // element made from a caption, its words' timing — when that is not its
    // start: the second half of a split keeps the original's (see
    // src/js/components/splitClip.js), so it continues the animation instead
    // of replaying it. Absent on everything else (= its start).
    ...(Number.isFinite(raw.timeOrigin) ? { timeOrigin: raw.timeOrigin } : {}),
    // V2.4.0: its place in simulated 3D space (shared/transform3d.js). Kept
    // OUTSIDE `style` for the reason keyframes are; absent when never used.
    ...transform3dField(raw.transform3d),
    // Pinned into a tracked surface (V2.9.70, ./objects/pin.js).
    ...pinField(raw.pin)
  };
}

/**
 * A text element MOVED along the timeline by `delta` seconds, with everything
 * timed against it moved too: its keyframes and its words' keyframes (their
 * times are absolute timeline seconds) and its animation origin (timeOrigin,
 * when it has one). Without this a moved element left its animation behind,
 * at the old times. Returns the patch — start/end are the caller's.
 */
export function shiftTextElementAnimation(element, delta) {
  const patch = {};
  if (!delta || !Number.isFinite(delta) || !element) return patch;
  if (Array.isArray(element.keyframes) && element.keyframes.length) patch.keyframes = shiftKeyframeTimes(element.keyframes, delta);
  if (element.wordTransforms) {
    let words = null;
    Object.entries(element.wordTransforms).forEach(([key, entry]) => {
      if (!entry?.keyframes?.length) return;
      words = words || { ...element.wordTransforms };
      words[key] = { ...entry, keyframes: shiftKeyframeTimes(entry.keyframes, delta) };
    });
    if (words) patch.wordTransforms = words;
  }
  if (Number.isFinite(element.timeOrigin)) patch.timeOrigin = element.timeOrigin + delta;
  return patch;
}

/**
 * The 3D state of a text element at `time` (shared/transform3d.js), or null
 * to draw it flat as always: its stored 3D settings, its keyframed tilt, and
 * a 3D entrance's tilt on top. `params` is resolveTextElementParams' result
 * (the entrance lives in its captionAnimation* fields). The preview and the
 * exporter both call this, then drawTextElement3d's placement below.
 */
export function resolveTextElementTransform3d(element, params, time) {
  const keyframes = element.keyframes;
  const keyframed = Array.isArray(keyframes) && keyframes.length
    ? {
      rotateX: resolveAnimatableField({ keyframes }, 'rotateX', time, undefined),
      rotateY: resolveAnimatableField({ keyframes }, 'rotateY', time, undefined)
    }
    : null;
  const motion = evaluateMotions(motionsFromParams(params), time, { start: element.start, end: element.end, timeOrigin: element.timeOrigin });
  return resolveTransform3d(element.transform3d, { keyframed, motion });
}

/**
 * Where a tilted text element pivots and how far its flat drawing can reach,
 * from its measured box (captionGraphics' measureSentenceFrame — the box
 * before any 3D). Generous: outlines, shadows, a slide-in and per-word pops
 * all draw outside the text's own box.
 */
export function textElement3dPlacement(t3d, box, canvasWidth) {
  const placed = { centerX: box.centerX, centerY: box.centerY, width: box.width, height: box.height, rotationDeg: box.rotationDeg || 0 };
  return {
    pivot: pivotFor(t3d, placed),
    bounds: rotatedBounds(placed, Math.max(box.height * 1.5, canvasWidth * 0.08))
  };
}

/**
 * A text element pinned into a tracked surface (V2.9.70) at `time`: the
 * homography taking its measured flat box onto the surface's corners, and
 * how far its flat drawing can reach — or null when it is not pinned (then
 * its 3D, if any, applies). The preview and the exporter both call this.
 */
export function textElementPinPlacement(element, time, box, canvasWidth, canvasHeight) {
  if (!element?.pin || !box) return null;
  const h = pinHomographyAt(element.pin, time, box, canvasWidth, canvasHeight);
  if (!h) return null;
  const placed = { centerX: box.centerX, centerY: box.centerY, width: box.width, height: box.height, rotationDeg: box.rotationDeg || 0 };
  return { h, bounds: rotatedBounds(placed, Math.max(box.height * 1.5, canvasWidth * 0.08)) };
}

/** Where a pinned text element moves — what the exporter samples frame by frame. */
export function textElementPinSpans(element) {
  return pinSpans(element);
}

/** Only well-formed 'w<n>' entries; null when there are none. */
function normalizeWordTransforms(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = {};
  Object.entries(raw).forEach(([key, entry]) => {
    if (/^w\d+$/.test(key) && entry && typeof entry === 'object' && !Array.isArray(entry)) out[key] = entry;
  });
  return Object.keys(out).length ? out : null;
}

/**
 * Per-word timing for an element made from a caption: each word's own spoken
 * offset from the element's start and its length, the transcript word it came
 * from, whether it is a keyword, and whether a line breaks after it. Null
 * when absent or malformed.
 */
function normalizeTiming(raw) {
  if (!Array.isArray(raw) || !raw.length) return null;
  const out = raw.map((t) => ({
    word: String(t?.word ?? ''),
    offset: Math.max(0, finiteOr(t?.offset, 0)),
    duration: Math.max(0.01, finiteOr(t?.duration, 0.01)),
    wordIndex: Number.isInteger(t?.wordIndex) ? t.wordIndex : null,
    isKeyword: !!t?.isKeyword,
    breakAfter: !!t?.breakAfter
  })).filter((t) => t.word.trim().length > 0);
  return out.length ? out : null;
}

/**
 * A text element made FROM one of the transcript's captions — the caption
 * capsule's "Cinematic text" / "Text overlay" action, and the seam a future
 * suggestion pass would use to turn a spoken line into a card.
 *
 * It keeps what makes it the caption it was:
 *   - its span, words and line breaks;
 *   - each word's REAL spoken timing (as offsets from the element's start, so
 *     moving the element carries them along) — the karaoke highlight, pop and
 *     typewriter reveal therefore behave exactly as they do on the caption,
 *     instead of every word being lit for the element's whole life;
 *   - its transcript word indices and keyword flags, so per-word styling and
 *     keyword highlighting made on those words still apply;
 *   - for an OVERLAY, the caption's own edits too — its position, rotation,
 *     scale, size, animation and keyframes — so it looks exactly as it did.
 *     An INTERLUDE is a card of its own and starts from the cinematic look.
 *
 * source records the caption it came from, so it can be turned back.
 *
 * `spanAt(start, end)` puts a moment of SPEECH on the edited timeline, where
 * an element lives: { start, end }, or null for speech cut away (V2.9.48).
 * Without it the video is taken to be uncut, and the two are the same.
 */
export function textElementFromCaption({ kind = 'interlude', event, words, transform = null, spanAt = (start, end) => ({ start, end }) }) {
  const span = spanAt(event.start, event.end) || { start: event.start, end: event.end };
  const breaks = new Set(event.breakAfterIndices || []);
  const timing = [];
  event.wordIndices.forEach((idx, pos) => {
    const w = (words || [])[idx];
    const word = String(w?.word ?? w?.text ?? '').trim();
    if (!w || !word) return;
    const said = spanAt(finiteOr(w.start, event.start), finiteOr(w.end, event.end));
    if (!said) return; // its footage was cut away: it is not said any more
    timing.push({
      word,
      offset: Math.max(0, said.start - span.start),
      duration: Math.max(0.01, said.end - said.start),
      wordIndex: idx,
      isKeyword: !!w.isKeyword,
      breakAfter: breaks.has(pos)
    });
  });
  // One line of words: the card wraps them to its own width, from real text
  // metrics ("HOME OFFICE HACKS" stays on one line while it fits). The
  // caption's line breaks were chosen for a caption-sized block and used to
  // be carried over as hard newlines, forcing "MANAGING / MULTIPLE
  // CHARGERS." however wide the card was. A break typed into the card's text
  // is still honoured.
  const text = timing.map((t) => t.word).join(' ');

  let style = {};
  let keyframes = [];
  if (kind === 'interlude') {
    style = { ...INTERLUDE_DEFAULT_STYLE };
  } else if (transform) {
    // The caption's own "This Caption" edits, in the element's style keys —
    // the same field names resolvePhraseParams reads them as.
    if (transform.customPosX != null || transform.customPosY != null) {
      style.position = 'manual';
      if (transform.customPosX != null) style.customPosX = transform.customPosX;
      if (transform.customPosY != null) style.customPosY = transform.customPosY;
    }
    if (transform.rotation != null) style.rotation = transform.rotation;
    if (transform.fontSize != null) style.fontSize = transform.fontSize;
    if (transform.captionScaleMultiplier != null) style.captionScaleMultiplier = transform.captionScaleMultiplier;
    if (transform.opacity != null) style.opacity = transform.opacity;
    if (transform.animationType != null) style.captionAnimationType = transform.animationType;
    if (transform.animationDuration != null) style.captionAnimationDuration = transform.animationDuration;
    if (transform.animationEasing != null) style.captionAnimationEasing = transform.animationEasing;
    if (transform.animationIntensity != null) style.captionAnimationIntensity = transform.animationIntensity;
    // Theirs are moments of speech too; one in cut footage goes with it.
    if (Array.isArray(transform.keyframes)) {
      keyframes = transform.keyframes.flatMap((k) => { const at = spanAt(k.t, k.t); return at ? [at.start === k.t ? k : { ...k, t: at.start }] : []; });
    }
  }

  const common = { start: span.start, end: span.end, text, style, keyframes, timing, source: { kind: 'caption', event: { ...event }, transform: transform || null } };
  return kind === 'interlude'
    ? createInterlude(common)
    : createTextElement({ kind: kind === 'caption' ? 'caption' : 'overlay', ...common });
}

/**
 * The element's per-word timing, but only while its text still reads as
 * those words in that order. Once the text is edited into different words the
 * timing no longer describes it, and the element falls back to showing every
 * word for its whole span — what a typed element does.
 */
function activeTiming(element) {
  const timing = element.timing;
  if (!Array.isArray(timing) || !timing.length) return null;
  const tokens = String(element.text || '').split(/\s+/).filter(Boolean);
  if (tokens.length !== timing.length) return null;
  return tokens.every((tok, i) => tok === timing[i].word) ? timing : null;
}

/**
 * Whether an element draws anything. A text element with no words draws
 * nothing and is skipped — but an interlude's BACKGROUND is content in its
 * own right (a black beat with no words is a legitimate edit), so an
 * interlude always draws. One predicate, used by the preview, the exporter
 * and the boundary list alike, so none of them can disagree about it.
 */
export function isTextElementRenderable(el) {
  return !!el && el.enabled !== false && (el.kind === 'interlude' || String(el.text || '').trim().length > 0);
}

/**
 * The draw order for everything active at one instant, and the rule for
 * overlapping interludes. Shared by the preview and the exporter.
 *
 *   1. manual captions — part of the caption layer, UNDER the picture's replacement
 *   2. ONE interlude   — the most recently started, if several overlap
 *   3. overlays        — independent artwork, on top of everything
 *
 * An interlude replaces the picture, so what it covers is the video AND the
 * captions over it; overlays are drawn after it, so an overlay placed during
 * an interlude still shows. When interludes overlap, only the latest-starting
 * one is drawn: it covers the frame completely anyway, and drawing exactly
 * one keeps the result well defined.
 *
 * In the export, manual captions are their own layer beneath this one (see
 * graphicsFrameGenerator.js), so the same order holds there structurally.
 */
/**
 * Whether the VIDEO is hidden behind an interlude at this instant.
 *
 * An interlude replaces the picture (see orderForCompositing): for as long as
 * one is on screen, the video and the captions over it are not visible. So
 * anything that describes the video — a tracked object's box, its confidence
 * badge, its segmentation silhouette — is describing something nobody can
 * see, and drawing it over the interlude shows a trace of a frame that has
 * been covered.
 */
export function isVideoCoveredAt(elements, time) {
  // (A layout does not cover the video, it moves it: shared/layout.js.)
  return getActiveTextElements(elements, time, 'interlude').some((el) => !el.layout);
}

export function orderForCompositing(active) {
  const list = Array.isArray(active) ? active : [];
  const interludes = list.filter((el) => el.kind === 'interlude');
  const top = interludes.length
    ? interludes.reduce((a, b) => (b.start > a.start || (b.start === a.start && b.id > a.id) ? b : a))
    : null;
  return [
    ...list.filter((el) => el.kind === 'caption'),
    ...(top ? [top] : []),
    ...list.filter((el) => el.kind !== 'caption' && el.kind !== 'interlude')
  ];
}

/**
 * Normalizes a whole list, tolerating a JSON STRING as well as an array.
 *
 * The string case is not defensive padding: the initial-upload path posts
 * state as FormData, where every value is stringified, while the regenerate
 * path posts real JSON (see src/App.jsx). The backend receives one or the
 * other depending on which path ran, so the list normalizer has to accept
 * both — exactly what normalizeAudioTimeline does for the same reason.
 */
export function normalizeTextElementList(raw) {
  let source = raw;
  if (typeof source === 'string') {
    try { source = JSON.parse(source); } catch { return []; }
  }
  if (!Array.isArray(source)) return [];
  return source
    .map(normalizeTextElement)
    .filter(Boolean)
    .sort((a, b) => a.start - b.start);
}

/** Every element that should be on screen at `time` (enabled, and in range). */
export function getActiveTextElements(elements, time, kind = null) {
  if (!Array.isArray(elements)) return [];
  return elements.filter((el) => (
    isTextElementRenderable(el)
    && (kind == null || el.kind === kind)
    && time >= el.start
    // HALF-OPEN at the end: an element is on screen over [start, end), not
    // [start, end]. With back-to-back elements the inclusive form showed the
    // outgoing and incoming one together for one instant, and — because the
    // exporter used this same test to decide what a whole SEGMENT contains —
    // made every element bleed past its end in the rendered file (see
    // graphicsFrameGenerator.js's buildTextElementSegments). A clip's own
    // minimum duration (MIN_TEXT_ELEMENT_DURATION) keeps this from ever
    // making one invisible.
    && time < el.end
    // (Empty text is excluded by isTextElementRenderable: it would cost a
    // render pass and an export PNG for nothing — except on an interlude,
    // whose background is visible on its own.)
  ));
}

/**
 * Every instant at which the set of visible text changes — the element's own
 * edges. The export frame generator unions these with the transcript's own
 * phrase/word boundaries to decide where one rendered frame has to end and
 * the next begin.
 */
export function getTextElementBoundaryTimes(elements) {
  if (!Array.isArray(elements)) return [];
  const times = [];
  elements.forEach((el) => {
    if (!isTextElementRenderable(el)) return;
    times.push(el.start, el.end);
  });
  return times;
}

/**
 * THE one place an element's render params are resolved: the caption's own
 * params, the element's style bag on top, then its keyframes on top of that.
 *
 * Both renderers call this — src/js/components/preview.js's
 * syncTextElementsCanvas and backend/utils/graphicsFrameGenerator.js's
 * composite pass — so the preview and the exported file cannot resolve an
 * element differently. That is the same reason this module is shared at all.
 *
 * The field-to-property mapping is deliberately identical to a caption
 * phrase's (shared/keyframes.js's PHRASE_FIELD_TO_PROPERTY): an element's
 * position is a frame percentage, its scale a multiplier, its rotation
 * degrees — exactly like a caption's — so the timeline's property lanes,
 * their ranges, and the interpolation engine are all reused as-is rather
 * than reimplemented for a second kind of target.
 *
 * An element with no keyframes returns early, so it renders byte-for-byte
 * as it did before this function grew a keyframe branch.
 */
export function resolveTextElementParams(baseParams, element, currentTime) {
  const merged = {
    ...baseParams,
    // Blending happens at COMPOSITE time, per layer — never inherited from
    // the caption. Without this, an overlay on a project using a blend mode
    // for its transparent caption look would carry that mode along, and the
    // exporter would apply it to text the user had deliberately coloured.
    // (The preview has always had a separate, unblended text canvas, so this
    // was a preview/export divergence: correct on screen, wrong in the file.)
    textBlendMode: 'normal',
    // Likewise the captions' line alignment (V2.5.1): an overlay is centred
    // unless it sets its own (an interlude's Layout → Alignment).
    textAlign: 'center',
    // …and the captions' text motion style (an overlay moves by its own).
    textMotion: 'none',
    textMotionExit: 'none',
    textMotionLoop: 'none',
    keywordMark: 'none',
    captionLayout: 'flow',
    // …and the captions' curve and 3D (V2.9.19): a text curves and tilts by its own.
    textCurve: null,
    textCurveAmount: null,
    captionTransform3d: null,
    ...(element.style || {}),
    // The element's own per-word edits, and ONLY those. A caption's per-word
    // and per-caption edits (appState.captionTransforms) belong to the
    // caption — an element made from one starts clean and is edited as
    // itself (see normalizeTextElement's wordTransforms). Before this, a card
    // converted from a caption silently took on that caption's word
    // animations, keyed by transcript position.
    captionTransforms: element.wordTransforms || {}
  };
  // Its fades (V2.9.27): on its opacity, after everything else.
  const fade = currentTime != null ? fadeFactor(currentTime, element.start, element.end, element.fadeIn, element.fadeOut) : 1;
  const faded = (p) => (fade === 1 ? p : { ...p, opacity: ((p.opacity != null ? p.opacity : 100) * fade) });
  const keyframes = element.keyframes;
  if (!Array.isArray(keyframes) || !keyframes.length || currentTime == null) return faded(merged);

  const override = { keyframes };
  const posX = resolveAnimatableField(override, 'positionX', currentTime, merged.customPosX);
  const posY = resolveAnimatableField(override, 'positionY', currentTime, merged.customPosY);
  if (posX != null || posY != null) {
    // A keyframed position is by definition a manual one — an anchored
    // position ('bottom', 'center') has nowhere to put an interpolated
    // coordinate, so it would animate to nothing at all.
    merged.position = 'manual';
    if (posX != null) merged.customPosX = posX;
    if (posY != null) merged.customPosY = posY;
  }
  const rotation = resolveAnimatableField(override, 'rotation', currentTime, merged.rotation);
  if (rotation != null) merged.rotation = rotation;
  merged.captionScaleMultiplier = resolveAnimatableField(
    override, 'scale', currentTime, merged.captionScaleMultiplier != null ? merged.captionScaleMultiplier : 1
  );
  merged.opacity = resolveAnimatableField(
    override, 'opacity', currentTime, merged.opacity != null ? merged.opacity : 100
  );
  // Its stretch, eased between keyframes (V2.9.12).
  const stretch = resolveAnimatableField(override, 'stretch', currentTime, undefined);
  if (stretch !== undefined) merged.textStretch = stretch;
  // How far it curves (V2.9.19), eased between keyframes.
  const curveAmount = resolveAnimatableField(override, 'curve', currentTime, undefined);
  if (curveAmount !== undefined) merged.textCurveAmount = curveAmount;
  // STYLE keyframes: the font, weight, casing or colour this element has AT
  // THIS INSTANT. They hold rather than interpolate (see
  // STYLE_KEYFRAME_PROPERTIES), so the text simply changes at the keyframe
  // — which is what a font change has to do. Untouched properties keep the
  // element's own static style exactly as before.
  TEXT_STYLE_KEYFRAME_PROPERTIES.forEach((property) => {
    const value = resolveAnimatableField(override, property, currentTime, undefined);
    if (value !== undefined && value !== KEYFRAME_INHERIT) merged[property] = value;
  });
  return faded(merged);
}

/**
 * Adapts an element to the shape the caption renderer already consumes, so a
 * hand-authored element draws through the exact same path as a transcript
 * phrase rather than a parallel one.
 *
 * Every word is given the element's OWN full time span rather than a share of
 * it: word timings drive the active/inactive highlight model
 * (resolveWordDrawSpec) and typewriter reveal, and a manually typed line has
 * no per-word timing to honour — so every word reads as active for the whole
 * element, which is the "just show this text" behaviour expected here.
 *
 * `wordIndex` is deliberately omitted: it addresses the flat transcript, and
 * borrowing an index would make this text share per-word style overrides with
 * a real transcript word. resolveWordOverride returns null for a missing
 * index, so these words simply carry no per-word overrides.
 */
export function textElementToPhrase(element) {
  // Made from a caption, text unchanged: the words keep their real spoken
  // timing and transcript identity (see textElementFromCaption). wordIndex is
  // carried deliberately here — the caption has become this element, so the
  // per-word styling made on those words belongs to it now.
  // Its words' timing and its entrance run from its time origin (its start,
  // unless it is the later half of a split — see normalizeTextElement).
  const origin = Number.isFinite(element.timeOrigin) ? element.timeOrigin : element.start;
  const originField = Number.isFinite(element.timeOrigin) ? { timeOrigin: element.timeOrigin } : {};
  const timing = activeTiming(element);
  if (timing) {
    const words = timing.map((t, i) => ({
      word: t.word,
      start: origin + t.offset,
      end: origin + t.offset + t.duration,
      // The word's place in THIS element — the key its own edits live under
      // (normalizeTextElement's wordTransforms).
      wordIndex: i,
      isKeyword: t.isKeyword
    }));
    const breakAfterIndices = element.kind === 'interlude'
      ? newlineBreaks(element.text)
      : timing.map((t, i) => (t.breakAfter && i < timing.length - 1 ? i : -1)).filter((i) => i >= 0);
    return { start: element.start, end: element.end, ...originField, words, breakAfterIndices };
  }

  // An interlude honours the line breaks typed into it — "THIS CHANGED /
  // EVERYTHING." is a composition, and where its lines break is part of it.
  // Other kinds keep flowing their words exactly as they always have.
  const lines = element.kind === 'interlude'
    ? String(element.text || '').split(/\r?\n/)
    : [String(element.text || '')];
  const words = [];
  const breakAfterIndices = [];
  lines.forEach((line, i) => {
    line.split(/\s+/).filter(Boolean).forEach((word) => words.push({ word, start: element.start, end: element.end, wordIndex: words.length }));
    if (i < lines.length - 1 && words.length && breakAfterIndices.at(-1) !== words.length - 1) breakAfterIndices.push(words.length - 1);
  });

  return { start: element.start, end: element.end, ...originField, words, breakAfterIndices };
}

/** Word positions a line break follows, from newlines in the text. */
function newlineBreaks(text) {
  const breaks = [];
  let count = 0;
  String(text || '').split(/\r?\n/).forEach((line, i, lines) => {
    count += line.split(/\s+/).filter(Boolean).length;
    if (i < lines.length - 1 && count > 0 && breaks.at(-1) !== count - 1) breaks.push(count - 1);
  });
  return breaks;
}
