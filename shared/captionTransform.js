/**
 * Per-caption on-canvas transform overrides (see
 * src/js/components/canvasTransform.js). appState.captionTransforms is a map
 * keyed by getPhraseTransformKey(phrase) -> { customPosX?, customPosY?,
 * rotation?, fontSize? }, populated only for the phrases a user has actually
 * dragged/resized/rotated with "Apply to THIS CAPTION" — every other phrase
 * keeps using the plain global style params untouched, exactly as before
 * this feature existed. "Apply to ALL CAPTIONS" never writes into this map;
 * it writes the SAME global fields (customPosX/customPosY/rotation/fontSize)
 * this file already reads for the no-override case, so it needs no special
 * casing here at all.
 *
 * Shared (not frontend-only) because the backend export pipeline
 * (backend/utils/graphicsFrameGenerator.js) must resolve the exact same
 * per-phrase params the preview used, from the exact same `styles` payload
 * the frontend sent (see src/main.js's regenerate call).
 */

import { resolveAnimatableField, evaluatePropertyAtTime, isSteppedProperty, WORD_STYLE_KEYFRAME_FIELDS, KEYFRAME_INHERIT } from './keyframes.js';
import { fadeFactor, fadeSpans, normalizeFade } from './adjust.js';

/**
 * A caption's FADES (V2.9.27): its own fade in / out, else every caption's
 * (the Fades card's "All captions"), in seconds.
 */
export function phraseFades(baseParams, phrase) {
  const own = phrase ? baseParams?.captionTransforms?.[getPhraseTransformKey(phrase)] : null;
  return {
    fadeIn: normalizeFade(own?.fadeIn ?? baseParams?.captionFadeIn),
    fadeOut: normalizeFade(own?.fadeOut ?? baseParams?.captionFadeOut)
  };
}

/** The layout settings one caption can have for itself (V2.9.132). */
export const CAPTION_LAYOUT_FIELDS = ['captionLayout', 'emphasisSize', 'stackAlign'];

/** Where a caption's fades animate it (the exporter samples there densely); `keyPhrase` names whose settings. */
export function phraseFadeSpans(baseParams, phrase, keyPhrase = phrase) {
  const { fadeIn, fadeOut } = phraseFades(baseParams, keyPhrase);
  return fadeSpans(phrase.start, phrase.end, fadeIn, fadeOut).map(([start, end]) => ({ start, end }));
}

/**
 * THE KEY A CAPTION'S OWN OVERRIDE (and its keyframes) LIVES UNDER in
 * captionTransforms: its caption event's stable id — `event:<id>` — whenever
 * the phrase came from a caption event (resolveCaptionPhrases stamps
 * `captionEventId`), so the override stays with its caption however the
 * caption is moved, trimmed, split or merged.
 *
 * It used to be the phrase's start in hundredths of a second. That key
 * detached every edit and keyframe the moment a caption was moved, and a new
 * caption that happened to start at the same instant as a deleted one
 * inherited its edits. It is still the key for a phrase with no event (a
 * transcript that predates caption events), and migrateCaptionTransformKeys
 * moves old entries over to their events' ids.
 */
export function getPhraseTransformKey(phrase) {
  return phrase?.captionEventId ? captionOverrideKey(phrase.captionEventId) : legacyPhraseTransformKey(phrase?.start);
}

/** A caption event's override key. The prefix keeps it apart from word keys ('w<n>') and old time keys (digits). */
export function captionOverrideKey(eventId) {
  return `event:${eventId}`;
}

/** Whether a captionTransforms key is a caption event's (see captionOverrideKey). */
export function isCaptionOverrideKey(key) {
  return typeof key === 'string' && key.startsWith('event:');
}

/** The caption event id inside an override key, or null. */
export function captionIdOfOverrideKey(key) {
  return isCaptionOverrideKey(key) ? key.slice('event:'.length) : null;
}

/**
 * The OLD key: start in hundredths of a second (rounded so float noise from a
 * JSON round trip cannot split one phrase into two keys).
 */
export function legacyPhraseTransformKey(start) {
  return String(Math.round((start || 0) * 100));
}

/**
 * MIGRATION: every caption event whose override still sits under its old
 * start-time key gets it moved to its id key (unless it already has one).
 * Pure; returns the SAME map when there is nothing to move, so a project
 * already migrated is never touched. Old keys no event claims are left as
 * they are: nothing reads them any more, and they are not deleted — they
 * might be someone's data.
 */
export function migrateCaptionTransformKeys(transforms, events) {
  if (!transforms || typeof transforms !== 'object' || !Array.isArray(events) || !events.length) return transforms;
  let next = null;
  events.forEach((event) => {
    if (!event?.id) return;
    const idKey = captionOverrideKey(event.id);
    const oldKey = legacyPhraseTransformKey(event.start);
    const map = next || transforms;
    if (map[idKey] || !map[oldKey]) return;
    next = next || { ...transforms };
    next[idKey] = next[oldKey];
    delete next[oldKey];
  });
  return next || transforms;
}

/**
 * Merges a phrase-specific transform override (if any) on top of the base
 * style params. Returns `baseParams` unchanged (same reference) when there's
 * no override for this phrase, so callers that don't care about transforms
 * see zero behavior change.
 *
 * A position override (customPosX/customPosY) forces position:'manual' for
 * THIS PHRASE ONLY — it never mutates global state — so a per-caption move
 * takes effect regardless of what the global `position` setting is, while
 * every other phrase keeps resolving from the global position/customPosX/Y
 * exactly as before.
 *
 * `currentTime` (optional) additionally resolves any KEYFRAMED property
 * (position/scale/rotation/opacity — see shared/keyframes.js) at that exact
 * instant, taking precedence over the phrase's own static override value for
 * that one property. Omitting it reproduces the prior static-only behavior
 * exactly (safe default for any caller that hasn't been updated) — this is
 * what keeps every existing (non-keyframed) caption byte-for-byte unchanged.
 * `merged.captionScaleMultiplier`/`merged.opacity` are NEW fields (default
 * 1 / 100) only ever set here — see shared/captionGraphics.js's
 * renderResolvedFrame, which composes them into the entrance-animation's own
 * scale/alpha the same way it already composes everything else.
 */
export function resolvePhraseParams(baseParams, phrase, currentTime) {
  // EVERY caption's opacity and size (the Basic card's "All captions"): a
  // base each caption's own value multiplies.
  const allOpacity = Number.isFinite(Number(baseParams?.captionOpacity)) ? Number(baseParams.captionOpacity) : 100;
  const allScale = Number.isFinite(Number(baseParams?.captionScale)) && Number(baseParams.captionScale) > 0 ? Number(baseParams.captionScale) : 1;
  // ...and its fades (V2.9.27), on top of both.
  const { fadeIn, fadeOut } = phraseFades(baseParams, phrase);
  const fade = phrase && currentTime != null ? fadeFactor(currentTime, phrase.start, phrase.end, fadeIn, fadeOut) : 1;
  const withAll = (p) => (allOpacity === 100 && allScale === 1 && fade === 1 ? p : {
    ...p,
    captionScaleMultiplier: (p.captionScaleMultiplier != null ? p.captionScaleMultiplier : 1) * allScale,
    opacity: ((p.opacity != null ? p.opacity : 100) * allOpacity * fade) / 100
  });
  const overrides = baseParams && baseParams.captionTransforms;
  if (!overrides) return withAll(baseParams);

  const key = getPhraseTransformKey(phrase);
  const override = overrides[key];
  if (!override) return withAll(baseParams);

  const merged = { ...baseParams };

  const posX = resolveAnimatableField(override, 'positionX', currentTime, override.customPosX);
  const posY = resolveAnimatableField(override, 'positionY', currentTime, override.customPosY);
  if (posX != null || posY != null) {
    merged.position = 'manual';
    if (posX != null) merged.customPosX = posX;
    if (posY != null) merged.customPosY = posY;
  }
  const rotation = resolveAnimatableField(override, 'rotation', currentTime, override.rotation);
  if (rotation != null) merged.rotation = rotation;
  if (override.fontSize != null) merged.fontSize = override.fontSize;
  // This caption's own stretch (V2.9.10), eased between its keyframes (V2.9.12).
  if (override.textStretch != null) merged.textStretch = override.textStretch;
  const stretch = resolveAnimatableField(override, 'stretch', currentTime, undefined);
  if (stretch !== undefined) merged.textStretch = stretch;
  // This caption's own curve (V2.9.19, shared/textCurve.js), its amount eased between keyframes.
  if (override.textCurve) merged.textCurve = override.textCurve;
  if (override.textCurveAmount != null) merged.textCurveAmount = override.textCurveAmount;
  const curveAmount = resolveAnimatableField(override, 'curve', currentTime, undefined);
  if (curveAmount !== undefined) merged.textCurveAmount = curveAmount;
  merged.captionScaleMultiplier = resolveAnimatableField(override, 'scale', currentTime, override.captionScaleMultiplier != null ? override.captionScaleMultiplier : 1);
  merged.opacity = resolveAnimatableField(override, 'opacity', currentTime, override.opacity != null ? override.opacity : 100);

  // Caption-level entrance animation, scoped to "This Caption" — the
  // per-target animation scope feature (src/js/components/canvasTransform.js)
  // writes these onto THIS phrase's own override exactly like every other
  // "This Caption" field above; without merging them here, a "This Caption"
  // animation choice would update captionTransforms correctly but never
  // actually reach the motion engine's entranceFromParams (shared/motion, which
  // only ever reads captionAnimationType/Duration/Easing/Intensity off the
  // resolved params object), silently doing nothing.
  if (override.animationType != null) merged.captionAnimationType = override.animationType;
  if (override.animationDuration != null) merged.captionAnimationDuration = override.animationDuration;
  if (override.animationEasing != null) merged.captionAnimationEasing = override.animationEasing;
  if (override.animationIntensity != null) merged.captionAnimationIntensity = override.animationIntensity;

  // THIS caption's text motion (V2.6.5 — set by auto-motion or by the Motion
  // tool scoped to one caption): its entrance style, exit, loop and keyword
  // mark, each replacing the project-wide choice for this caption alone.
  // …and its own layout: which way it is laid out, how big its big words are, where its rows stand (V2.9.132).
  ['textMotion', 'textMotionExit', 'textMotionLoop', 'keywordMark', 'focusFlash', ...CAPTION_LAYOUT_FIELDS].forEach((field) => {
    if (override[field] != null) merged[field] = override[field];
  });

  // THIS caption in 3D (V2.9.18, shared/transform3d.js): its own settings in
  // place of every caption's, its tilts eased between its keyframes.
  if (override.transform3d) merged.captionTransform3d = override.transform3d;
  const tiltX = resolveAnimatableField(override, 'rotateX', currentTime, undefined);
  const tiltY = resolveAnimatableField(override, 'rotateY', currentTime, undefined);
  if (tiltX !== undefined || tiltY !== undefined) {
    merged.captionTransform3d = {
      ...(merged.captionTransform3d || {}),
      ...(tiltX !== undefined ? { rotateX: tiltX } : {}),
      ...(tiltY !== undefined ? { rotateY: tiltY } : {})
    };
  }

  return withAll(merged);
}

/**
 * A stable per-WORD key, independent of any phrase. Deliberately NOT
 * `${phraseKey}:${wordIndex}` — phraseGrouper.js's `wordIndex` is already the
 * word's position in the ENTIRE flat transcript (stamped once, before the
 * transcript is split into phrases), so it alone is a globally unique,
 * stable identity that survives text edits and doesn't require the word's
 * owning phrase to be in scope to look itself up — Rolling Stack's renderer
 * (shared/captionGraphics.js's paintRollingStackLines) never receives a
 * phrase, only `windowChunks` (each chunk's `words` already carry their own
 * `wordIndex`, see shared/rollingStack.js's buildRollingStackChunks).
 *
 * The `w` prefix guarantees no collision with getPhraseTransformKey's plain
 * numeric strings in the same captionTransforms map.
 *
 * A word-level override is always scoped to that one word specifically —
 * there is no "all captions" equivalent for an individual word occurrence,
 * so unlike phrase overrides, word overrides are never read/written any
 * differently based on transformApplyScope (see
 * src/js/components/canvasTransform.js's applyWordTransformFields).
 */
export function getWordTransformKey(wordIndex) {
  return `w${wordIndex}`;
}

/**
 * Looks up a single word's on-canvas transform override, if any —
 * `{ offsetXPx?, offsetYPx?, rotationDeg?, fontScale?, animationType?,
 * animationDuration?, animationEasing?, animationIntensity? }`, applied at
 * paint time around that word's own rendered pivot, additively on top of
 * whatever phrase/global transform already placed the block it's part of.
 * The animation* fields (keyword-scope editing feature) are resolved through
 * the exact same motion engine (shared/motion) the caption/Rolling-Stack-
 * window-level animation uses, just anchored to this word's own [start,end)
 * — see shared/captionGraphics.js's per-word paint blocks. Returns null (not
 * baseParams) since callers apply this per-word inside a paint loop, not as
 * a whole-params merge like resolvePhraseParams.
 */
export function resolveWordOverride(baseParams, wordIndex) {
  const overrides = baseParams && baseParams.captionTransforms;
  if (!overrides || wordIndex == null) return null;
  return overrides[getWordTransformKey(wordIndex)] || null;
}

/**
 * Whether a word is SWITCHED OFF — kept in the transcript, kept in its
 * caption's timing, just not drawn. Stored on the word's own override
 * (captionTransforms' `w<index>` entry: `{ hidden: true }`) so it travels
 * with everything else about the word: undo, saving, the export payload.
 */
export function isWordHidden(baseParams, wordIndex) {
  return !!resolveWordOverride(baseParams, wordIndex)?.hidden;
}

/**
 * The phrase without its switched-off words — what both renderers draw.
 *
 * Every other word keeps its own start and end, so the caption's rhythm, the
 * karaoke highlight and the entrance animation are exactly as before; the
 * word simply is not there. Manual line breaks are stored by POSITION in the
 * word list, so they are re-expressed against the shorter list — and a break
 * that came after a hidden word moves to the word before it, keeping the
 * line layout the user made. Returns the SAME phrase object when nothing is
 * hidden, so captions without hidden words take the unchanged path.
 */
export function withoutHiddenWords(phrase, baseParams) {
  const words = phrase?.words;
  if (!Array.isArray(words) || !words.some((w) => isWordHidden(baseParams, w.wordIndex))) return phrase;
  const breaks = new Set(phrase.breakAfterIndices || []);
  const kept = [];
  const nextBreaks = new Set();
  words.forEach((w, i) => {
    if (!isWordHidden(baseParams, w.wordIndex)) kept.push(w);
    if (breaks.has(i) && kept.length) nextBreaks.add(kept.length - 1);
  });
  // No break after the last word drawn — it would only add an empty line.
  nextBreaks.delete(kept.length - 1);
  return { ...phrase, words: kept, breakAfterIndices: [...nextBreaks].sort((a, b) => a - b) };
}

/**
 * Keyframe-aware counterpart to resolveWordOverride, used ONLY for the
 * transform fields (position/scale/rotation/opacity) at actual paint time —
 * see shared/captionGraphics.js's paintSentenceComposite/paintRollingStackLines.
 * Returns null when the word has no override at all (same as
 * resolveWordOverride); otherwise returns a plain object with each transform
 * field resolved via shared/keyframes.js's resolveAnimatableField, falling
 * back to the word's plain static value whenever it has no keyframe track —
 * so a word with static-only overrides (the common case today) resolves to
 * numbers byte-identical to reading the override directly. The animation*
 * fields (entrance-animation config) are NOT part of this — those aren't
 * keyframed, callers should keep reading them off the raw override.
 */
export function resolveWordOverrideAtTime(baseParams, wordIndex, currentTime) {
  const override = resolveWordOverride(baseParams, wordIndex);
  if (!override) return null;
  return {
    offsetXPx: resolveAnimatableField(override, 'positionX', currentTime, override.offsetXPx || 0),
    offsetYPx: resolveAnimatableField(override, 'positionY', currentTime, override.offsetYPx || 0),
    rotationDeg: resolveAnimatableField(override, 'rotation', currentTime, override.rotationDeg || 0),
    fontScale: resolveAnimatableField(override, 'scale', currentTime, override.fontScale != null ? override.fontScale : 1),
    opacity: resolveAnimatableField(override, 'opacity', currentTime, override.opacity != null ? override.opacity : 100)
  };
}

/**
 * The per-word VISUAL STYLE override — a single word's own font/colour/
 * outline/shadow/italic/underline, independent of every other word in the
 * same caption. Stored as a nested `style` object on the SAME
 * `captionTransforms['w<index>']` entry the transform fields above already
 * live on, so one word has exactly one override entry covering both "where
 * it is" and "what it looks like".
 *
 * Every field is optional and `null`/absent means INHERIT — the word falls
 * back to the keyword tier (if it's a keyword), then the preset/global
 * style, exactly as it did before it had any override. That's the same
 * "null = unset, defer to the preset" convention the global style fields in
 * src/store/editorStore.js already use.
 *
 * Values are authored in the SAME units as the global style controls
 * (`outlineSize`/`shadowSize` in the 0-50 / 0-100 slider units, not px), so
 * the Word panel reuses those controls' ranges verbatim and the renderer
 * converts them with the same maths resolveGeometry already applies to the
 * caption-level values.
 *
 * These CAN be keyframed (resolveWordStyleOverrideAtTime below). They were
 * not, on the reasoning that a font family has no meaningful interpolation
 * between two keyframes — which is true, and is why they STEP instead:
 * the value set at a keyframe holds until the next one and then changes
 * outright. That is what makes "this word is one font until 2.5s and
 * another after" possible.
 *
 * @returns {{fontFamily?, fontWeight?, italic?, underline?, color?,
 *   outlineSize?, outlineColor?, shadowEnabled?, shadowSize?, shadowColor?,
 *   shadowOffsetX?, shadowOffsetY?}|null}
 */
export function resolveWordStyleOverride(baseParams, wordIndex) {
  const override = resolveWordOverride(baseParams, wordIndex);
  const style = override && override.style;
  if (!style || typeof style !== 'object') return null;
  // An entry whose style object exists but has been emptied back out (every
  // field reset to inherit) must read as "no override" so the renderers'
  // fast paths stay on their original, byte-identical code path.
  return Object.values(style).some((v) => v != null) ? style : null;
}

/**
 * Whether this word carries ANY override at all — transform or style. The
 * renderers use this to decide whether a word needs its own isolated paint
 * pass instead of the cheaper shared one (see shared/captionGraphics.js's
 * paintRollingStackLines fast path), so it must stay true for a word that
 * has ONLY a style override and no transform.
 */
/**
 * A word's style AT AN INSTANT: its static override, with any keyframed
 * style properties resolved at `currentTime`.
 *
 * Style keyframes live in the SAME `keyframes` list the word's transform
 * keyframes already use, under the style property's own name — so one
 * marker on the timeline can carry both "move here" and "change font here".
 * They hold rather than ease (shared/keyframes.js's isSteppedProperty).
 *
 * With no time, or no style keyframes, this returns exactly what
 * resolveWordStyleOverride returns — so every word that has never been
 * keyframed renders through the unchanged path.
 */
export function resolveWordStyleOverrideAtTime(baseParams, wordIndex, currentTime) {
  const style = resolveWordStyleOverride(baseParams, wordIndex);
  if (currentTime == null) return style;
  const override = resolveWordOverride(baseParams, wordIndex);
  if (!Array.isArray(override?.keyframes) || !override.keyframes.length) return style;
  let out = style;
  // Every look a word can animate (V2.9.15) — not only the stepped ones.
  WORD_STYLE_KEYFRAME_FIELDS.forEach((property) => {
    const value = evaluatePropertyAtTime(override.keyframes, property, currentTime);
    // None, or "as styled": the word's own setting stands.
    if (value === undefined || value === KEYFRAME_INHERIT) return;
    if (out === style) out = { ...(style || {}) };
    out[property] = value;
  });
  return out && Object.values(out).some((v) => v != null) ? out : null;
}

export function hasWordOverride(baseParams, wordIndex) {
  const override = resolveWordOverride(baseParams, wordIndex);
  if (!override) return false;
  if (resolveWordStyleOverride(baseParams, wordIndex)) return true;
  // Any non-style key present means a transform/animation/group override.
  return Object.keys(override).some((k) => k !== 'style');
}

/**
 * The whole caption-transform map with every word's STYLE resolved at
 * `currentTime` — the one call a renderer makes per frame so that each word
 * below it reads its whole look (fonts, colours, outline, shadow) for that instant
 * without knowing anything about keyframes.
 *
 * Returns the SAME object when nothing is style-keyframed, so a project that
 * has never used the feature renders through the identical path it always
 * did (and the renderers' own fast paths still compare by identity).
 */
export function resolveCaptionTransformsAtTime(params, currentTime) {
  const map = params?.captionTransforms;
  if (!map || typeof map !== 'object' || currentTime == null) return params;
  let next = null;
  Object.keys(map).forEach((key) => {
    const entry = map[key];
    if (!entry || !Array.isArray(entry.keyframes) || !entry.keyframes.length) return;
    // Every look a word can animate (V2.9.15): fonts step, colours blend, sizes ease.
    const animatesLook = entry.keyframes.some((k) => Object.keys(k?.values || {}).some((p) => WORD_STYLE_KEYFRAME_FIELDS.includes(p)));
    if (!animatesLook) return;
    const style = { ...(entry.style || {}) };
    WORD_STYLE_KEYFRAME_FIELDS.forEach((property) => {
      const value = evaluatePropertyAtTime(entry.keyframes, property, currentTime);
      // None, or "as styled": the word's own setting (or its caption's) stands.
      if (value !== undefined && value !== KEYFRAME_INHERIT) style[property] = value;
    });
    if (!next) next = { ...map };
    next[key] = { ...entry, style };
  });
  return next ? { ...params, captionTransforms: next } : params;
}
