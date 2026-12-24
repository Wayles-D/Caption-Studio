/**
 * Real timeline keyframes — storage + interpolation ONLY, no rendering, no
 * DOM. Extends the existing per-target override object
 * (appState.captionTransforms[key] — see shared/captionTransform.js) with an
 * optional `keyframes` list:
 *
 *   override.keyframes = [
 *     { t: 0,   easing: 'ease-out', values: { positionX: 500, positionY: 500, scale: 1,   rotation: 0,  opacity: 100 } },
 *     { t: 3,   easing: 'ease-out', values: { scale: 1.3 } },
 *     ...
 *   ]
 *
 * This mirrors how a real video editor (CapCut/Filmora-style) models a
 * keyframe: ONE marker at a point in time, holding whichever properties were
 * captured/changed at that instant — not five independent per-property
 * tracks the user has to manage separately. A single click on the editor's
 * "add keyframe" control (src/js/components/canvasTransform.js's
 * addOrUpdateKeyframeAtPlayhead) captures every animatable property at once,
 * producing one entry/one visible timeline marker; a later edit to just ONE
 * property (e.g. dragging position while scale/rotation/opacity are
 * untouched) only touches that property within whichever entry already
 * exists at that instant (or starts a new, partial one) — so two different
 * properties are still free to have keyframes at different timestamps (see
 * getPropertyTrack), it's just that the common "snapshot everything now"
 * action produces one coherent entry instead of five.
 *
 * Every function here is pure (array/object in, array/object out) so the
 * render path (shared/captionGraphics.js, via shared/captionTransform.js's
 * resolvePhraseParams/resolveWordOverrideAtTime) and the write path
 * (src/js/components/canvasTransform.js) both go through the SAME
 * evaluation logic — the "one canonical keyframe evaluation mechanism" both
 * live preview and server export call into (see resolveAnimatableField).
 */
import { applyEasing, isEasing, EASING_TYPES } from './motion/easing.js';
// The 3D tilts (V2.4.0) interpolate like rotation; they are captured into a
// keyframe only for a target whose 3D is switched on (see the targets' own
// "add keyframe" — textElements.js, videoTransform.js).
import { TRANSFORM_3D_KEYFRAME_PROPERTIES } from './transform3d.js';

export const KEYFRAME_PROPERTIES = ['positionX', 'positionY', 'scale', 'rotation', 'opacity'];

/**
 * STYLE properties that can be keyframed but NOT interpolated.
 *
 * There is no half-way between Montserrat and Anton, between bold and
 * regular, or between UPPERCASE and lowercase. So these HOLD: the value set
 * at a keyframe stays until the next one, and then changes outright. That is
 * what makes "this word is beautiful until 2.5s, then it is ugly" possible,
 * and it is the only sensible reading of a keyframed font.
 *
 * Colour is here too, deliberately. It COULD be blended, and one day might
 * be; stepping it now means a colour keyframe does exactly what a font
 * keyframe does, which is easier to predict than two rules.
 */
export const STYLE_KEYFRAME_PROPERTIES = ['fontFamily', 'fontWeight', 'textCase', 'textColor'];

/**
 * UNIVERSAL KEYFRAMES (V2.9.0) — what every keyframed value IS, in one place,
 * so how it moves between keyframes is decided once:
 *
 *   number  eases from one value to the next (position, size, opacity, a
 *           border's width, a corner's roundness, a shadow's blur…)
 *   angle   rotation — eases by the shorter way round
 *   colour  BLENDS (red fades through to blue) — colours used to switch
 *           outright; the user chose blending (30/11/2026)
 *   step    holds, then changes outright (a font, a weight, a casing:
 *           there is no half-way between two fonts)
 *
 * Images and shapes (shared/layerKeyframes.js) add their own numbers and
 * colours here; anything not listed holds, so a value from a newer version
 * is kept and simply held.
 */
export const LAYER_NUMBER_KEYFRAME_PROPERTIES = ['width', 'height', 'borderWidth', 'cornerRadius', 'shadowBlur', 'shadowOpacity', 'pictureZoom', 'picturePanX', 'picturePanY', 'pictureRotation'];
// A sound's or a track's level (shared/audioKeyframes.js).
// Its tone (V2.9.61, shared/soundTone.js) eases the same way.
export const AUDIO_NUMBER_KEYFRAME_PROPERTIES = ['volume', 'muffle', 'thin', 'bass', 'treble'];
// An object effect's look (shared/objects/effectKeyframes.js, V2.9.1).
export const EFFECT_NUMBER_KEYFRAME_PROPERTIES = ['thickness', 'intensity', 'radius', 'strength', 'feather', 'padding'];
/**
 * A text's or caption's STRETCH (V2.9.12, field textStretch): eased like a
 * number. Kept out of KEYFRAME_PROPERTIES on purpose — that list is shared
 * with the video and single words, which have no stretch.
 */
export const TEXT_NUMBER_KEYFRAME_PROPERTIES = ['stretch', 'curve'];
/** ADJUST (V2.9.27, shared/adjust.js): the video's and a picture's colour, eased. */
export const ADJUST_NUMBER_KEYFRAME_PROPERTIES = ['brightness', 'contrast', 'saturation', 'warmth'];
export const COLOUR_KEYFRAME_PROPERTIES = ['textColor', 'fillColor', 'borderColor', 'shadowColor', 'iconColor', 'effectColor', 'color', 'outlineColor', 'bgColor', 'sayingColor'];

/**
 * KEYFRAMES ON EVERYTHING A WORD LOOKS LIKE (V2.9.15). Every Word-panel field
 * can be keyed: fonts, weight, case, italic, underline and the shadow switch
 * STEP; the word's, outline's and shadow's colours BLEND; outline width and
 * shadow size and offsets EASE. A text overlay animates the same looks under
 * its own field names (TEXT_STYLE_KEYFRAME_PROPERTIES).
 */
export const STYLE_NUMBER_KEYFRAME_PROPERTIES = ['outlineSize', 'shadowSize', 'shadowOffsetX', 'shadowOffsetY'];
// A word's own size, letter spacing and background (V2.9.17) ease too; its
// stretch eases under the same name a text's does (TEXT_NUMBER_KEYFRAME_PROPERTIES),
// its background switch steps, its while-said and background colours blend.
export const WORD_LOOK_NUMBER_KEYFRAME_PROPERTIES = ['fontSize', 'letterSpacing', 'bgOpacity', 'bgPadding', 'bgRadius'];
export const WORD_STYLE_KEYFRAME_FIELDS = ['fontFamily', 'fontWeight', 'textCase', 'italic', 'underline', 'shadowEnabled', 'color', 'sayingColor', 'outlineColor', 'shadowColor', ...STYLE_NUMBER_KEYFRAME_PROPERTIES, ...WORD_LOOK_NUMBER_KEYFRAME_PROPERTIES, 'stretch', 'bgEnabled', 'bgColor'];
export const TEXT_STYLE_KEYFRAME_PROPERTIES = ['fontFamily', 'fontWeight', 'textCase', 'textColor', 'italic', 'underline', 'outlineColor', 'outlineSize', 'shadowColor', 'shadowSize'];

/**
 * "AS STYLED" — a keyframe value meaning: whatever this word or text would
 * wear without this property's animation (its own setting, else its
 * caption's). What a word was before its first change is often not one value
 * (a karaoke highlight changes as it is spoken), so the keyframe before the
 * first change holds this. Next to it a value holds and then switches; two
 * real values blend or ease as usual.
 */
export const KEYFRAME_INHERIT = 'inherit';

/**
 * A WHOLE COLOUR GRADE held by one of the video's keyframes (V2.9.60,
 * shared/gradeTimeline.js). It is not eased here: the picture mixes from one
 * grade's look to the next (gradeTimeline.js); to everything else it holds.
 */
export const GRADE_KEYFRAME_PROPERTY = 'grade';

/** How a property moves between keyframes: 'number' | 'angle' | 'colour' | 'step' | 'grade'. */
export function interpolationOf(property) {
  if (property === GRADE_KEYFRAME_PROPERTY) return 'grade';
  if (property === 'rotation') return 'angle';
  if (KEYFRAME_PROPERTIES.includes(property) || TRANSFORM_3D_KEYFRAME_PROPERTIES.includes(property) || LAYER_NUMBER_KEYFRAME_PROPERTIES.includes(property) || AUDIO_NUMBER_KEYFRAME_PROPERTIES.includes(property) || EFFECT_NUMBER_KEYFRAME_PROPERTIES.includes(property) || TEXT_NUMBER_KEYFRAME_PROPERTIES.includes(property) || ADJUST_NUMBER_KEYFRAME_PROPERTIES.includes(property) || STYLE_NUMBER_KEYFRAME_PROPERTIES.includes(property) || WORD_LOOK_NUMBER_KEYFRAME_PROPERTIES.includes(property)) return 'number';
  if (COLOUR_KEYFRAME_PROPERTIES.includes(property)) return 'colour';
  return 'step';
}

/** Whether a property changes outright at its keyframes rather than easing between them (see interpolationOf). */
export function isSteppedProperty(property) {
  const how = interpolationOf(property);
  return how === 'step' || how === 'grade';
}

const HEX_COLOUR = /^#[0-9a-f]{6}$/i;
const isColourValue = (v) => typeof v === 'string' && HEX_COLOUR.test(v);
/** Two #RRGGBB colours mixed: `amount` 0 is `a`, 1 is `b`. */
export function mixColours(a, b, amount) {
  const ch = (hex, i) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  const k = Math.max(0, Math.min(1, amount));
  return `#${[0, 1, 2].map((i) => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * k).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}
/** A property's value is one it can be evaluated with. */
function validValue(property, value) {
  if (value === KEYFRAME_INHERIT) return true;
  const how = interpolationOf(property);
  if (how === 'grade') return !!value && typeof value === 'object' && !Array.isArray(value);
  // On/off looks (italic, underline, the shadow) hold a true/false.
  if (how === 'step' && typeof value === 'boolean') return true;
  // Any colour text is kept (an older project's may not be #RRGGBB); only two #RRGGBB ends blend, anything else holds.
  if (how === 'colour') return typeof value === 'string' && value.length > 0;
  if (how === 'step') return typeof value === 'string' || Number.isFinite(value);
  return Number.isFinite(value);
}

export const DEFAULT_KEYFRAME_EASING = 'ease-out';

// Two keyframes closer together than this are treated as "the same instant"
// — matches the export pipeline's own sub-frame sampling step (see
// backend/utils/graphicsFrameGenerator.js's ANIMATION_SAMPLE_STEP_SECONDS),
// so a click that lands a frame or two off an existing keyframe still
// updates it in place instead of creating a visually-indistinguishable
// duplicate entry.
export const TIME_EPSILON_SECONDS = 0.03;

/**
 * Canonical property name <-> per-target-kind field name, used by the write
 * path (src/js/components/canvasTransform.js) to know which raw override
 * field a keyframe entry "belongs to" when auto-keying an in-progress edit.
 * Mirrors the read-side mapping used by shared/captionTransform.js's
 * resolvePhraseParams/resolveWordOverrideAtTime — keep both in sync if a
 * property is ever added.
 */
export const PHRASE_FIELD_TO_PROPERTY = {
  customPosX: 'positionX',
  customPosY: 'positionY',
  rotation: 'rotation',
  captionScaleMultiplier: 'scale',
  opacity: 'opacity',
  // A changed stretch on an animated text or caption is a keyframe at the playhead (V2.9.12).
  textStretch: 'stretch',
  // How far a curved text curves (V2.9.19, shared/textCurve.js).
  textCurveAmount: 'curve'
};

export const WORD_FIELD_TO_PROPERTY = {
  offsetXPx: 'positionX',
  offsetYPx: 'positionY',
  rotationDeg: 'rotation',
  fontScale: 'scale',
  opacity: 'opacity'
};

/** Video-target counterpart (see shared/videoTransform.js / src/js/components/videoTransform.js) — the video has exactly one instance, so its field names are plain, un-prefixed. */
export const VIDEO_FIELD_TO_PROPERTY = {
  offsetXPct: 'positionX',
  offsetYPct: 'positionY',
  rotation: 'rotation',
  scale: 'scale',
  opacity: 'opacity',
  // Its colour (V2.9.27, shared/adjust.js): the same names as the keyframes'.
  brightness: 'brightness',
  contrast: 'contrast',
  saturation: 'saturation',
  warmth: 'warmth'
};

function isValidList(list) {
  return Array.isArray(list) && list.length > 0;
}

/**
 * Given an incoming field write (e.g. { offsetXPx: 12 }) and the target's
 * EXISTING override object, ACTION-DRIVEN auto-keying: once a target IS
 * animated (it has at least one keyframe entry), any field whose mapped
 * property is one of KEYFRAME_PROPERTIES routes into the unified keyframe
 * entry at `time`, creating that entry if none exists there yet. A target
 * with no keyframes is static, and the write falls through untouched.
 *
 * HISTORY — this gate has been flipped twice, so the reasoning matters. An
 * earlier version required a property to already be keyframed before an
 * ordinary edit would auto-key it; that was then removed to make auto-keying
 * unconditional, on the stated grounds that "real editors don't make you
 * pre-declare this is now animated". That premise is simply not true: After
 * Effects, Premiere, Final Cut and Resolve all gate animation behind an
 * explicit opt-in (the stopwatch / "Toggle animation" — here the ◆ button,
 * which snapshots current values into a first keyframe via
 * upsertKeyframeEntry), and a property with no keyframes is static.
 *
 * Making it unconditional removed the static mode entirely, which is what
 * produced the reported bug: setting an opacity of 0 on a never-animated
 * video created ONE keyframe, and a single-point track is constant across
 * the whole timeline (see evaluatePropertyAtTime), so the video went black
 * from 0:00 — a change that appeared to reach backwards in time, with a
 * diamond on the timeline nobody asked for and animation switched on
 * permanently. The evaluator was never at fault and is unchanged;
 * hold-before-first and single-keyframe-is-constant are standard everywhere.
 *
 * The resulting entry is always a FULL snapshot of every KEYFRAME_PROPERTY,
 * not just the field(s) this particular call happens to touch:
 * `readCurrentValue(property)` supplies whatever an untouched property
 * currently resolves to (its own keyframe-interpolated value if it has a
 * track, else its plain static value) so it's carried forward into this
 * entry unchanged. This matters because a keyframe entry containing ONLY
 * `{ rotation: 45 }` would make evaluatePropertyAtTime treat 45 as
 * rotation's value for the ENTIRE timeline (a single-point track is
 * constant everywhere) the instant this becomes that property's first
 * keyframe — silently "moving" every earlier moment in the video too,
 * rather than leaving everything before this instant exactly as it was and
 * only introducing motion from here onward. Full-snapshotting is what lets
 * a later, unrelated edit elsewhere in time correctly interpolate this
 * property between two real points instead of discovering it only has one.
 *
 * Reused identically by an on-canvas drag (captions/words, see
 * src/js/components/canvasTransform.js) and a property-inspector control
 * (the video target, see src/js/components/videoTransform.js) — one shared
 * implementation, one behavior.
 *
 * @param {object} existing - The target's current override object (may be undefined).
 * @param {object} fields - Raw field writes, e.g. `{ offsetXPx: 12, rotationDeg: 5 }`.
 * @param {object} fieldToProperty - PHRASE_FIELD_TO_PROPERTY / WORD_FIELD_TO_PROPERTY / VIDEO_FIELD_TO_PROPERTY.
 * @param {number} time - The playhead time to key at, if any field routes through.
 * @param {(property: string) => number} readCurrentValue - Resolves a KEYFRAME_PROPERTY's current value (keyframed-or-static) for whatever this call doesn't itself touch.
 * @returns {{ remainingFields: object, nextKeyframes: object[]|null }}
 */
export function routeFieldsThroughKeyframes(existing, fields, fieldToProperty, time, readCurrentValue) {
  // A target that has never been keyframed is NOT animated, so an ordinary
  // value edit writes the plain static value for the whole clip — it does not
  // silently switch animation on.
  //
  // This is the two-mode model every production editor uses (After Effects,
  // Premiere, Final Cut, Resolve): a property is static until you explicitly
  // enable animation (the stopwatch — here the ◆ button, which snapshots the
  // current values into a first keyframe via upsertKeyframeEntry), and only
  // after that does changing a value create or update a keyframe at the
  // playhead.
  //
  // Without this gate EVERY edit auto-created a keyframe, so there was no
  // static mode at all: setting "opacity 50" with no keyframes produced a
  // lone keyframe, and a single-point track is constant across the entire
  // timeline (see evaluatePropertyAtTime). The value therefore applied to the
  // whole video anyway, but with a diamond on the timeline and animation
  // switched on permanently — which is what made keyframes feel like they
  // "reached backwards in time". The evaluator itself was always correct and
  // is deliberately unchanged here; hold-before-first and single-keyframe-is-
  // constant are standard across all of those tools.
  //
  // Deleting the last keyframe returns the target to static mode, which is
  // also how those tools behave when you switch the stopwatch back off.
  if (!isValidList(existing?.keyframes)) {
    return { remainingFields: { ...fields }, nextKeyframes: null };
  }

  const remainingFields = {};
  const touchedValues = {}; // property -> the NEW value this call is writing

  Object.entries(fields).forEach(([field, value]) => {
    const property = fieldToProperty[field];
    if (property) {
      touchedValues[property] = value;
    } else {
      remainingFields[field] = value;
    }
  });

  if (Object.keys(touchedValues).length === 0) {
    return { remainingFields, nextKeyframes: null };
  }

  const valuesPatch = {};
  KEYFRAME_PROPERTIES.forEach((property) => {
    const v = property in touchedValues ? touchedValues[property] : readCurrentValue(property);
    // A value the caller cannot tell (a caption's unmoved position) is left unkeyed.
    if (v !== undefined) valuesPatch[property] = v;
  });
  // A property outside that shared list (a text's stretch, V2.9.12) is keyed too when it is the one being changed.
  Object.entries(touchedValues).forEach(([property, value]) => { if (!(property in valuesPatch)) valuesPatch[property] = value; });

  const nextKeyframes = upsertKeyframeEntry(existing?.keyframes, time, valuesPatch);
  return { remainingFields, nextKeyframes };
}

/**
 * Derives ONE property's sorted {t, v, e}[] track from the unified keyframe
 * list — only entries that actually define `property` contribute a point,
 * so two properties keyed at different instants (see this module's own doc
 * comment) each get their own independent sequence even though they may
 * live inside the same or different entries.
 */
export function getPropertyTrack(keyframeList, property) {
  if (!isValidList(keyframeList)) return [];
  return keyframeList
    // A malformed entry (no time, or a non-number where a number is
    // interpolated) is skipped rather than turning the whole track into NaN —
    // loading repairs these (normalizeKeyframeList); this guards anything
    // that reaches the evaluator another way.
    .filter((k) => k && Number.isFinite(k.t) && k.values && k.values[property] != null
      && validValue(property, k.values[property]))
    .map((k) => ({ t: k.t, v: k.values[property], e: k.easing }))
    .sort((a, b) => a.t - b.t);
}

/**
 * Shortest signed angular delta from `fromDeg` to `toDeg`, in (-180, 180] —
 * so a 350°->10° pair rotates forward 20° (350->360/0->10) instead of naive
 * linear interpolation's -340° (350 down through 180 to 10, spinning the
 * long way around). Stored rotation values are already constrained to
 * [-180, 180] by the timeline's own numeric field range (see
 * timelinePanel.js's RANGE_BY_FAMILY), but this normalizes regardless of
 * that so it's correct even if that ever changes.
 */
function shortestAngleDelta(fromDeg, toDeg) {
  let delta = (toDeg - fromDeg) % 360;
  if (delta > 180) delta -= 360;
  if (delta < -180) delta += 360;
  return delta;
}

/**
 * Resolves a property track's value at `time`:
 *   - before the first keyframe -> hold the first value
 *   - after the last keyframe -> hold the last value
 *   - between two keyframes -> eased interpolation, using the LATER
 *     keyframe's own easing (the curve describes the transition INTO that
 *     keyframe, matching how the entrance-animation's own single easing
 *     field is interpreted). `rotation` interpolates by the SHORTEST
 *     angular path (see shortestAngleDelta) rather than a naive numeric
 *     lerp; every other property is a plain linear interpolation.
 * Returns undefined when the property has no keyframed points at all.
 */
export function evaluatePropertyAtTime(keyframeList, property, time) {
  const track = getPropertyTrack(keyframeList, property);
  if (!track.length) return undefined;
  if (track.length === 1 || time <= track[0].t) return track[0].v;
  const last = track[track.length - 1];
  if (time >= last.t) return last.v;

  for (let i = 0; i < track.length - 1; i++) {
    const a = track[i];
    const b = track[i + 1];
    if (time >= a.t && time <= b.t) {
      const span = b.t - a.t;
      const progress = span > 0 ? (time - a.t) / span : 1;
      // A stepped property has no in-between: it is whatever the last
      // keyframe said until the next one arrives.
      const how = interpolationOf(property);
      // "As styled" on either side: nothing to blend from or to — hold, then switch.
      // At the next keyframe's own instant, it is already the next value (V2.9.15).
      if (how === 'step' || how === 'grade' || a.v === KEYFRAME_INHERIT || b.v === KEYFRAME_INHERIT) return progress >= 1 ? b.v : a.v;
      const eased = applyEasing(progress, b.e || DEFAULT_KEYFRAME_EASING);
      if (how === 'angle') return a.v + shortestAngleDelta(a.v, b.v) * eased;
      if (how === 'colour') return isColourValue(a.v) && isColourValue(b.v) ? mixColours(a.v, b.v, eased) : a.v;
      return a.v + (b.v - a.v) * eased;
    }
  }
  return last.v;
}

/**
 * The single "getKeyframedValue" call the whole render path uses: returns
 * the keyframe-interpolated value for `property` at `time` if it has any
 * keyframed points on `override`, otherwise returns `staticValue`
 * completely unchanged — so a target with no keyframes ever created
 * renders byte-for-byte as it did before this feature existed.
 */
export function resolveAnimatableField(override, property, time, staticValue) {
  if (isValidList(override?.keyframes) && time != null) {
    const value = evaluatePropertyAtTime(override.keyframes, property, time);
    if (value !== undefined) return value;
  }
  return staticValue;
}

/** Whether ANY keyframe entry exists on `override` (any property, any time) — the toolbar diamond's "this target is being keyframed at all" state. */
export function hasAnyKeyframes(override) {
  return isValidList(override?.keyframes);
}

/** Whether `property` specifically has been keyframed at least once on `override` — used by the write path to decide whether an ordinary edit should auto-key instead of overwriting the static field. */
export function hasKeyframedProperty(override, property) {
  return getPropertyTrack(override?.keyframes, property).length > 0;
}

/** Whether a keyframe ENTRY (any properties) already exists at ~`time` — drives the toolbar diamond's filled/hollow state and the "update, don't duplicate" behavior. */
export function findKeyframeEntryNear(keyframeList, time) {
  if (!isValidList(keyframeList)) return null;
  return keyframeList.find((k) => k && Math.abs(k.t - time) <= TIME_EPSILON_SECONDS) || null;
}

/**
 * Creates or updates ONE keyframe entry at `time`, merging `valuesPatch`
 * into whatever values (if any) already exist there — this is what makes
 * "press the keyframe button twice at the same instant" or "edit two
 * different properties one after another at the same playhead time" update
 * a single coherent entry instead of producing duplicates. Never mutates
 * `keyframeList` — returns a new, time-sorted array (undo/redo correctness).
 */
export function upsertKeyframeEntry(keyframeList, time, valuesPatch, easing = DEFAULT_KEYFRAME_EASING) {
  const list = Array.isArray(keyframeList) ? keyframeList : [];
  const idx = list.findIndex((k) => k && Math.abs(k.t - time) <= TIME_EPSILON_SECONDS);
  if (idx !== -1) {
    const next = [...list];
    next[idx] = { ...next[idx], easing: easing || next[idx].easing, values: { ...next[idx].values, ...valuesPatch } };
    return next;
  }
  return [...list, { t: time, easing, values: { ...valuesPatch } }].sort((a, b) => a.t - b.t);
}

/** Removes the whole keyframe entry (every property it holds) at ~`time` — "delete this keyframe" on the timeline marker. */
export function removeKeyframeEntry(keyframeList, time) {
  if (!isValidList(keyframeList)) return keyframeList;
  return keyframeList.filter((k) => k && Math.abs(k.t - time) > TIME_EPSILON_SECONDS);
}

/**
 * THE CURVE INTO A KEYFRAME (V2.9.41): the entry at `time` given `easing`
 * (any shared/motion/easing.js spec: a name, cubic-bezier(...), spring(...),
 * steps(n)). It shapes the move from the keyframe before into this one. The
 * same list back when there is no entry there, the easing is not one, or it
 * is already that.
 */
export function setKeyframeEntryEasing(keyframeList, time, easing) {
  if (!isValidList(keyframeList) || !isEasing(easing)) return keyframeList;
  const idx = keyframeList.findIndex((k) => k && Math.abs(k.t - time) <= TIME_EPSILON_SECONDS);
  if (idx === -1 || keyframeList[idx].easing === easing) return keyframeList;
  const next = [...keyframeList];
  next[idx] = { ...next[idx], easing };
  return next;
}

/** Moves the whole keyframe entry nearest `oldTime` to `newTime` (timeline drag-to-retime), re-sorting. */
export function moveKeyframeEntry(keyframeList, oldTime, newTime) {
  if (!isValidList(keyframeList)) return keyframeList;
  const idx = keyframeList.findIndex((k) => k && Math.abs(k.t - oldTime) <= TIME_EPSILON_SECONDS);
  if (idx === -1) return keyframeList;
  const next = [...keyframeList];
  next[idx] = { ...next[idx], t: newTime };
  return next.sort((a, b) => a.t - b.t);
}

/**
 * Union time range [min,max] across every keyframe entry on `override`, or
 * null if it has none — used by the export pipeline to decide which stretch
 * of a phrase/word's slices need dense sub-frame sampling (see
 * backend/utils/graphicsFrameGenerator.js's subdivideSlicesForAnimation,
 * reused as-is for keyframes).
 */
/**
 * The span over which INTERPOLATED properties move — the only span that needs
 * dense, per-frame sampling in the exporter.
 *
 * A STEPPED property (a font, a weight, a casing — see
 * STYLE_KEYFRAME_PROPERTIES) holds and then changes outright, so the frames
 * between two of its keyframes are all identical. Sampling them densely costs
 * one rendered PNG per output frame to express a change that needs two, which
 * is pure export time: a single font keyframe pair over 1.5s took one caption
 * from 3 rendered frames to 27. Pair this with getSteppedKeyframeTimes, which
 * gives the instants that DO need their own boundary.
 */
export function getInterpolatedKeyframeTimeRange(override) {
  const list = override?.keyframes;
  if (!isValidList(list)) return null;
  const times = list
    .filter((k) => Number.isFinite(k?.t) && Object.keys(k?.values || {}).some((property) => !isSteppedProperty(property)))
    .map((k) => k.t);
  if (!times.length) return null;
  return { min: Math.min(...times), max: Math.max(...times) };
}

/**
 * The instants a stepped property changes. Each needs a frame boundary of its
 * own — and nothing in between, because nothing in between differs.
 */
export function getSteppedKeyframeTimes(override) {
  const list = override?.keyframes;
  if (!isValidList(list)) return [];
  return [...new Set(
    list
      .filter((k) => Number.isFinite(k?.t) && Object.keys(k?.values || {}).some(isSteppedProperty))
      .map((k) => k.t)
  )].sort((a, b) => a - b);
}

export function getKeyframeTimeRange(override) {
  const list = override?.keyframes;
  if (!isValidList(list)) return null;
  const times = list.filter((k) => k && Number.isFinite(k.t)).map((k) => k.t);
  if (!times.length) return null;
  return { min: Math.min(...times), max: Math.max(...times) };
}

/**
 * Every keyframe moved by `delta` seconds — what an object's keyframes do when
 * the object itself is moved along the timeline (keyframe times are absolute
 * timeline seconds, so the animation would otherwise stay behind). Returns
 * the SAME list when there is nothing to move.
 */
export function shiftKeyframeTimes(keyframeList, delta) {
  if (!isValidList(keyframeList) || !delta || !Number.isFinite(delta)) return keyframeList;
  return keyframeList.map((k) => (k && Number.isFinite(k.t) ? { ...k, t: k.t + delta } : k));
}

/**
 * A keyframe list made safe to evaluate — run on everything a project loads
 * and on everything an export receives. Valid data comes back as the SAME
 * array, untouched; only what cannot be evaluated is repaired:
 *  - an entry that is not an object, has no finite time, or has no values left: dropped;
 *  - an interpolated property (position, scale, rotation, opacity, 3D tilt)
 *    whose value is not a finite number: that value dropped;
 *  - a stepped (style) property with a value that is not a string or a
 *    number: that value dropped;
 *  - an unknown easing name: the default easing;
 *  - entries out of time order: sorted.
 * Properties this version does not know are kept as they are (a newer
 * project's data is not discarded; the evaluator simply holds them).
 * @returns {{ list: Array, repaired: number }}
 */
export function normalizeKeyframeList(keyframeList) {
  if (keyframeList == null) return { list: keyframeList, repaired: 0 };
  if (!Array.isArray(keyframeList)) return { list: [], repaired: 1 };
  let repaired = 0;
  const out = [];
  keyframeList.forEach((k) => {
    if (!k || typeof k !== 'object' || !Number.isFinite(k.t) || !k.values || typeof k.values !== 'object' || Array.isArray(k.values)) {
      repaired += 1;
      return;
    }
    let entry = k;
    let values = null;
    Object.entries(k.values).forEach(([property, value]) => {
      const ok = validValue(property, value);
      if (!ok) {
        values = values || { ...k.values };
        delete values[property];
        repaired += 1;
      }
    });
    if (values) entry = { ...entry, values };
    if (!Object.keys(entry.values).length) {
      repaired += 1;
      return;
    }
    if (entry.easing != null && !isEasing(entry.easing)) {
      entry = { ...entry, easing: DEFAULT_KEYFRAME_EASING };
      repaired += 1;
    }
    out.push(entry);
  });
  const sorted = out.every((k, i) => i === 0 || out[i - 1].t <= k.t);
  if (!sorted) {
    out.sort((a, b) => a.t - b.t);
    repaired += 1;
  }
  return { list: repaired ? out : keyframeList, repaired };
}

export { EASING_TYPES };
