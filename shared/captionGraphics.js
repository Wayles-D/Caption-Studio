/**
 * BHYND Graphics Renderer.
 *
 * A single Canvas2D drawing engine meant to eventually replace BOTH the
 * HTML/CSS preview and the ASS/FFmpeg export as the one place that turns a
 * resolved caption style (shared/captionConfig.js) into actual pixels. It is
 * plain Canvas2D code with no DOM or Node dependency, so the exact same
 * word-layout/draw code runs from a browser <canvas> (live preview) and from
 * a node-canvas/@napi-rs/canvas context (server-side frame generation).
 *
 * GEOMETRY: both preview and export draw into the SAME conceptual space —
 * the preview's own fixed-size phone-frame box (330x586 CSS px, see
 * src/style.css's `.phone-frame`) — just at different final pixel
 * resolutions. resolveGeometry() below computes every px-domain quantity
 * (font size, word spacing, outline, shadow, wrap width) as a proportion of
 * that box, then both drawCaptionFrame (preview) and drawCaptionFrameForExport
 * (server) scale that SAME proportion up to their own canvas's actual pixel
 * dimensions — preview via devicePixelRatio against the box's live on-screen
 * size, export via the ratio between the output video's resolution and the
 * box's fixed 330px width. This is deliberately NOT the ASS/libass design
 * canvas (1080x1920, FONT_SIZE_ASS_SCALE, etc.) — those constants encode
 * libass's own font-metrics calibration, which is irrelevant once export
 * stops going through libass for a given preset; matching the CSS preview
 * (this renderer's other output) is what "preview equals export" requires.
 * Only presets/modes canDrawCaptionFrame() accepts render this way — see
 * shared/captionConfig.js's getASSStyleFromConfig for the still-authoritative
 * ASS-domain geometry every other preset continues to use unchanged.
 *
 * SCOPE: 'sentence' and 'rolling-stack' modes both cover every preset now,
 * including keyword-driven ones and boxed backgrounds — 'sentence' mode's
 * per-word typography is resolved through the exact same resolveWordStyleMetadata
 * Rolling Stack and the CSS/DOM renderer already use (see computeSentenceLines),
 * and box-fill/padding is drawn from the same cssConfig.backgroundColor /
 * cssConfig.text.padding / cssConfig.text.borderRadius both modes already
 * resolve (see resolveGeometry's isBoxed/boxPadXPx/boxPadYPx/borderRadiusPx
 * fields and fillBoxBackground). Word Mode reuses this SAME sentence-mode renderer by
 * feeding it a synthetic one-word "phrase" (see
 * src/js/components/preview.js's syncVideoSubtitles) rather than a separate
 * code path — selection/editing is therefore uniform across every caption
 * mode and preset; only layout (sentence vs. stacked vs. single-word) and
 * Rolling Stack's own chunk-grouping differ. Unified Shadow mode is handled
 * by every mode via its own offscreen-composite branch (paintSentenceComposite
 * for sentence/word, renderRollingStackResolvedFrame for Rolling Stack) — see
 * canDrawCaptionFrame — so callers must supply createOffscreenCanvas.
 */
import { clipForBlur, shadowReach } from './blurClip.js';
import {
  applyCaseTransform,
  resolveWordTextCase,
  resolveWordStyleMetadata,
  resolveShadowOutlineParams,
  resolveShadowMode,
  resolveUnifiedShadowParams,
  applyOpacityToColor,
  FONT_SIZE_ASS_SCALE
} from './captionConfig.js';
import { setCanvasFont } from './canvasFont.js';
import { isHeavyFont, resolveFontFace } from './fontRegistry.js';
import { chunkRawText } from './rollingStack.js';
import { motionsFromParams, motionsFromWordOverride, evaluateMotions, isIdentityDelta, combineMotionDeltas } from './motion/motion.js';
import { applyMotionToCanvas } from './motion/canvas.js';
import { evaluateTextMotion, textMotionShowsEarly, textMotionHasLetters, evaluateTextMotionLetters, hasTextMotion, evaluateTextMotionExtras } from './motion/textMotion.js';
import { keywordMarkIsBehind, keywordMarkProgress, drawKeywordMark } from './motion/keywordMarks.js';
import { wordMotionParams, wordMark, wordMotionOwn } from './motion/wordMotion.js';
import { drawWithTransform3d, resolveTransform3d, pivotFor, textProjectionBounds, textOptsAtScale } from './transform3d.js';
import { wordInLayer, isBaseLayer } from './wordBlend.js';
import { wordPathAt, lineSpan as saidSpan } from './wordPath.js';
import { resolveTextCurve, curvePoint } from './textCurve.js';
import { resolveKeywordIcon, keywordIconProgress, drawKeywordIcon } from './motion/keywordIcons.js';

// Path2D from an SVG path string: the browser's own, or the one the export
// installs (backend/utils/frameCanvas.js). Without one, icons are skipped.
const makeIconPath = (d) => (typeof globalThis.Path2D === 'function' ? new globalThis.Path2D(d) : null);
import { isEmphasisLayout, emphasisScale, emphasisState, scaleFontString, isHierarchyLayout, hierarchyHeroScale, hierarchyHero, hierarchyProgress, hierarchyAlign, HIERARCHY_SMALL, isStackedLayout, stackBig, stackRows, stackStep, STACK_SMALL, STACK_MIDDLE, STACK_BIG } from './emphasisLayout.js';

/**
 * Applies a motion delta (shared/motion) to `ctx`, around the object's own
 * pivot: its offset — object units, here font sizes, times `unitPx` — then
 * its scale about the pivot, times `extraScale` (the object's own keyframed
 * scale, which composes with it), then its rotation. The one place any
 * draw site turns motion into canvas transforms. Opacity is left to the
 * caller: a block SETS its layer's alpha, a word multiplies into its
 * block's.
 *
 * The offset is applied in plain screen space, before the scale (and before
 * any rotation the object itself has), so a tilted caption still slides in
 * along a straight screen-space line, and the distance it travels is not
 * scaled by the motion's own scale.
 */
/**
 * A single word's own case, set on that word alone (the Word panel's Case):
 * 'uppercase', 'lowercase' or 'capitalize' (first letter capital).
 */
function applyWordOwnCase(text, textCase) {
  // "Capitalized" means exactly that — first letter capital, even for a word
  // typed in capitals (sentence case would leave those alone).
  if (textCase === 'capitalize') return text ? text.charAt(0).toUpperCase() + text.slice(1).toLowerCase() : text;
  return applyCaseTransform(text, textCase, true);
}

// Every motion channel (offset, turn, skew, stretch) through the one shared transform.
function applyMotionTransform(ctx, d, pivotX, pivotY, unitPx, extraScale = 1) {
  applyMotionToCanvas(ctx, d, { pivotX, pivotY, unitPx, extraScale });
}
import { resolveWordOverride, resolveWordOverrideAtTime, resolveWordStyleOverride, resolveCaptionTransformsAtTime, hasWordOverride, withoutHiddenWords, isWordHidden } from './captionTransform.js';

/**
 * Whether the graphics engine currently knows how to render this resolved
 * cssConfig. Keeping this check explicit (rather than attempting a best
 * effort draw) means an unmigrated preset/mode silently keeps using the
 * existing, already-correct CSS/ASS renderers instead of showing a wrong
 * graphics render.
 *
 * @param {object} cssConfig - Result of getCSSPreviewFromConfig(params).
 */
export function canDrawCaptionFrame(cssConfig) {
  if (!cssConfig) return false;
  // 'word' mode is not a separate layout — see src/js/components/preview.js's
  // syncVideoSubtitles, which feeds this exact sentence-mode renderer a
  // synthetic one-word "phrase" so Word Mode gets the SAME selection/
  // transform/keyword editing as every other mode instead of a second,
  // unimplemented code path.
  if (!['sentence', 'rolling-stack', 'word'].includes(cssConfig.captionMode)) return false;
  // Unified shadow is implemented by every mode now — sentence/word mode via
  // renderResolvedFrame's own offscreen-composite branch (see
  // paintSentenceComposite), Rolling Stack via renderRollingStackResolvedFrame
  // — both requiring the caller to supply createOffscreenCanvas (see
  // drawCaptionFrame/drawCaptionFrameForExport/drawRollingStackFrame).
  return true;
}

/**
 * Whether this resolved style should use the graphics renderer BY DEFAULT
 * (no opt-in flag required). This is now identical to canDrawCaptionFrame —
 * every mode/preset this renderer's code can draw IS the default for it, the
 * same way Rolling Stack has always worked (no separate preset allowlist).
 * caption mode/style choice affects LAYOUT only; it must never gate whether
 * a caption is editable (selection/transform/word-drilldown — see
 * src/js/components/canvasTransform.js, which reads generic box/word
 * geometry and has no mode/preset branches of its own). A preset that isn't
 * genuinely supported yet belongs in canDrawCaptionFrame's own scope check
 * (currently just Unified Shadow in sentence mode), not a second gate here.
 * Both the preview (src/js/components/preview.js) and the export gate
 * (backend/utils/graphicsFrameGenerator.js's canGenerateGraphicsFrames) call
 * this exact function, so "what's live" can never drift between the two.
 *
 * @param {object} cssConfig - Result of getCSSPreviewFromConfig(params).
 */
export function isGraphicsRendererDefault(cssConfig) {
  return canDrawCaptionFrame(cssConfig);
}

function toPx(cssLength, basisPx) {
  if (cssLength == null) return null;
  if (typeof cssLength === 'number') return cssLength;
  const trimmed = String(cssLength).trim();
  if (trimmed.endsWith('%')) return (parseFloat(trimmed) / 100) * basisPx;
  if (trimmed.endsWith('px')) return parseFloat(trimmed);
  if (trimmed === 'auto') return null;
  return parseFloat(trimmed) || 0;
}

/**
 * Browsers synthesize a heavier stroke for CSS `font-weight: 800` even when
 * only a Regular file is registered for that family; @napi-rs/canvas (like
 * libass) does not — it draws exactly the registered face and nothing
 * heavier. Rather than depend on that synthesis (which the preview's DOM/CSS
 * path still gets from the browser for free), this detects the same "no real
 * bold file bundled" case via the font registry and reports it so the paint
 * step can add its own explicit synthetic-bold stroke — keeping "which font
 * file actually got used" fully explicit either way, per this project's
 * font-handling rule of never leaning on a runtime's implicit substitution.
 */
function needsSyntheticBold(fontFamilyDisplayName, fontWeightNum) {
  if (!fontFamilyDisplayName || fontWeightNum < 600 || isHeavyFont(fontFamilyDisplayName)) return false;
  const bold = resolveFontFace(fontFamilyDisplayName, 'bold');
  const regular = resolveFontFace(fontFamilyDisplayName, 'regular');
  return bold.file === regular.file;
}

function buildFontString({ fontFamily, fontWeight, italic, fontSizePx }) {
  // A browser thickens a heavy font by itself when asked for bold; asked for
  // its own weight, it doesn't (see isHeavyFont).
  const weight = isHeavyFont(fontFamily) ? '400' : fontWeight || '400';
  const style = italic ? 'italic ' : '';
  return `${style}${weight} ${fontSizePx}px '${fontFamily}'`;
}

/**
 * Applies ONE word's own style override (see shared/captionTransform.js's
 * resolveWordStyleOverride) on top of the word unit the normal style
 * resolution already produced.
 *
 * This is deliberately the LAST step, applied to the finished unit rather
 * than inside resolveWordStyleMetadata: only keyword-driven presets go
 * through that function at all (computeSentenceLines takes the plain
 * resolveWordDrawSpec branch otherwise), so merging there would make
 * per-word styling silently do nothing on most presets. Merging on the unit
 * covers every preset, and — because a word unit is what the rolling-stack
 * path builds too — every caption mode, from one place.
 *
 * Precedence: an explicit per-word override always wins. It is the most
 * specific thing the user authored, so it outranks the keyword tier, the
 * active-highlight colour and the preset/global style alike. Fields left
 * unset fall through untouched, so styling one property of a word never
 * disturbs the others.
 *
 * @param {object} unit - The word unit from computeSentenceLines / a rolling-stack line spec.
 * @param {object|null} style - resolveWordStyleOverride's result for this word.
 * @param {object} geometry - resolveGeometry's result (supplies pxScale + the frame-level fallbacks).
 * @param {number} baseFontSizePx - The size this word would render at with no override.
 * @returns {object} A NEW unit; `unit` itself is never mutated.
 */
function applyWordStyleOverride(unit, style, geometry, baseFontSizePx) {
  if (!style) return unit;

  const next = { ...unit };
  // Authored in the same slider units as the caption-level controls, so they
  // convert to px through the identical maths resolveGeometry uses.
  const toPxFromAuthored = (v) => (v / FONT_SIZE_ASS_SCALE) * geometry.pxScale;

  // A word's OWN SIZE (V2.9.17), in the caption Size control's authored px: it
  // replaces the size the word would have had, so the line re-flows around it
  // and a bigger word makes its line taller (lineTall, see place()).
  const ownSize = Number(style.fontSize);
  const sized = Number.isFinite(ownSize) && ownSize > 0;
  const fontSizePx = sized ? ownSize * geometry.pxScale : (unit.ownFontSizePx ?? baseFontSizePx);
  if (sized) {
    next.ownFontSizePx = fontSizePx;
    next.font = scaleFontString(unit.font, fontSizePx / (unit.ownFontSizePx ?? baseFontSizePx));
    const tall = fontSizePx / geometry.fontSizePx;
    if (tall > 1) next.lineTall = tall;
  }

  if (style.fontFamily || style.fontWeight != null || style.italic != null) {
    // Resolving through the registry (rather than trusting the family name)
    // is what makes "is there a real italic/bold file for this?" answerable,
    // which in turn decides synthetic slant/weight below.
    const wantsItalic = !!style.italic;
    const requestedFamily = style.fontFamily || unit.baseFontDisplayName || null;
    const face = resolveFontFace(requestedFamily, wantsItalic ? 'italic' : 'regular');
    const weight = style.fontWeight != null ? String(style.fontWeight) : (unit.baseFontWeight ?? null);

    next.font = buildFontString({
      fontFamily: face.familyName,
      fontWeight: weight || undefined,
      // Only claim italic in the font string when a REAL italic face backs
      // it; otherwise the slant is drawn by paintText instead.
      italic: wantsItalic && face.italic,
      fontSizePx
    });
    next.syntheticItalic = wantsItalic && !face.italic;
    next.syntheticBold = needsSyntheticBold(face.displayName, parseInt(weight, 10) || 0);
    next.ownFontSizePx = fontSizePx;
  }

  if (style.underline != null) next.underline = !!style.underline;
  if (style.color) next.color = style.color;

  if (style.outlineSize != null) {
    next.outlineWidthPx = toPxFromAuthored(style.outlineSize);
    // An outline of zero must actually REMOVE the caption-level outline for
    // this word, not fall back to it through paintSentenceComposite's `??`.
    if (style.outlineSize === 0) next.outlineWidthPx = 0;
  }
  if (style.outlineColor) next.outlineColor = style.outlineColor;

  if (style.shadowEnabled != null) next.hasShadow = !!style.shadowEnabled;
  if (style.shadowSize != null) next.shadowBlurPx = toPxFromAuthored(style.shadowSize);
  if (style.shadowOffsetX != null) next.shadowOffsetXPx = toPxFromAuthored(style.shadowOffsetX);
  if (style.shadowOffsetY != null) next.shadowOffsetYPx = toPxFromAuthored(style.shadowOffsetY);
  if (style.shadowColor) next.shadowColor = style.shadowColor;

  // WHILE IT IS SAID (V2.9.17): the word's own colour for the moment it is
  // spoken — so a coloured word still lights up like the karaoke highlight.
  // Unset, the word's colour (if any) holds throughout, as before.
  if (style.sayingColor && unit.saying) next.color = style.sayingColor;

  // Letter spacing and stretch of this word alone, in the caption controls' units.
  if (style.letterSpacing != null && Number.isFinite(Number(style.letterSpacing))) next.letterSpacingPx = Number(style.letterSpacing) * geometry.pxScale;
  if (style.stretch != null && clampStretch(style.stretch) !== 1) next.stretchX = clampStretch(style.stretch);

  // ITS OWN BACKGROUND: a box (or, rounded all the way, a pill) behind this
  // word alone. Padding and roundness in authored px; opacity 0-100.
  if (style.bgEnabled) {
    const opacity = Number.isFinite(Number(style.bgOpacity)) ? Math.max(0, Math.min(100, Number(style.bgOpacity))) : 100;
    next.wordBox = {
      color: applyOpacityToColor(style.bgColor || '#000000', opacity),
      padXPx: (Number.isFinite(Number(style.bgPadding)) ? Number(style.bgPadding) : 6) * geometry.pxScale,
      padYPx: (Number.isFinite(Number(style.bgPadding)) ? Number(style.bgPadding) : 6) * geometry.pxScale * 0.6,
      radiusPx: (Number.isFinite(Number(style.bgRadius)) ? Number(style.bgRadius) : 6) * geometry.pxScale
    };
  }

  return next;
}

/** A word's own background (applyWordStyleOverride's wordBox), behind its glyphs. */
function paintWordBox(ctx, word, fontSizePx) {
  const box = word.wordBox;
  if (!box) return;
  const size = word.ownFontSizePx ?? fontSizePx;
  const height = size * 1.05 + box.padYPx * 2;
  const top = word.baselineY - size * 0.8 - box.padYPx;
  fillBoxBackground(ctx, { x: word.x - box.padXPx, y: top, width: word.width + box.padXPx * 2, height }, { borderRadiusPx: box.radiusPx, backgroundColor: box.color });
}

// The preview's #subtitles-overlay element carries a base `padding: 0 20px`
// in src/style.css that getCSSPreviewFromConfig's `overlay` object never
// overrides (only position/left/top/bottom/transform/width are set inline —
// see its own comment on why: that padding is deliberately left as a
// layout-only base style, not a themeable param). The graphics engine has no
// DOM/CSS to inherit that from, so it's re-declared here as an explicit
// constant instead of guessing — if that CSS rule's value ever changes, this
// must change with it, matching how the ASS-domain constants above are kept
// in one documented place.
const OVERLAY_HORIZONTAL_PADDING_PX = 20;

// The preview's phone-frame stage is a fixed-size box in CSS px (see
// src/style.css's `.phone-frame`), regardless of the actual uploaded video's
// real resolution — every preview px-domain value (font size, word spacing,
// outline, shadow, wrap width) is authored relative to THIS box. Export
// reuses the exact same resolveGeometry() below with this as the reference
// width instead of a live DOM measurement, so "how big is a word-space
// relative to the font" is provably the same number in both places.
export const PHONE_FRAME_CSS_WIDTH = 330;

/**
 * Converts a word-level position override (offsetXPx/offsetYPx — see
 * src/js/components/canvasTransform.js's drag gestures) from its authored
 * unit into the caller's own canvas pixels.
 *
 * The authored unit is "px within the 330px-wide reference box", the SAME
 * unit fontSize/wordSpacing/outline/shadow/padding are authored in (see
 * resolveGeometry, which multiplies each of them by pxScale). Word offsets
 * were previously the ONE px-domain quantity that skipped that conversion:
 * they were written in, and applied as, raw canvas backing-store px. Since
 * the preview canvas (~168-322px wide, sized from the live on-screen
 * phone-frame) and the export canvas (the output video's real width, e.g.
 * 1080px) have very different pixel widths, the same stored number meant a
 * completely different distance in each renderer — a word dragged far left
 * in the preview travelled ~6x less of the frame in export, landing back
 * near its default laid-out position. Confirmed by pixel-scanning both
 * renderers with an identical payload: preview put the glyph's center at
 * 21.1% of frame width, export at 44.6% (default center is 50%).
 *
 * Deliberately derived from canvasWidth and the constant directly rather
 * than from geometry.pxScale: the preview currently passes its LIVE frame
 * width as resolveGeometry's referenceCssWidth (not the fixed 330), so
 * pxScale is not a reliable "canvas px per reference px" there. This
 * formula is correct in both renderers regardless of that.
 */
export function wordOffsetToCanvasPx(offset, canvasWidth) {
  if (!offset) return 0;
  return offset * (canvasWidth / PHONE_FRAME_CSS_WIDTH);
}

/** Inverse of wordOffsetToCanvasPx — canvas px back into the authored 330-box unit. */
export function canvasPxToWordOffset(canvasPx, canvasWidth) {
  if (!canvasPx || !canvasWidth) return 0;
  return canvasPx * (PHONE_FRAME_CSS_WIDTH / canvasWidth);
}

/**
 * Resolves every px-domain drawing quantity as a proportion of the preview's
 * phone-frame box, then scales that proportion to the caller's actual canvas.
 * This is the ONE place a caption's size/spacing/shadow numbers are computed,
 * so preview and export can't drift apart by having two separately-maintained
 * formulas.
 *
 * TWO DIFFERENT SCALES, deliberately — they are not interchangeable:
 *
 *  - `pxScale` = canvasWidth / PHONE_FRAME_CSS_WIDTH — "canvas px per
 *    AUTHORED px". Every authored quantity (font size, word spacing,
 *    outline, shadow, box padding, keyword emphasis) multiplies by this.
 *    Always referenced to the fixed 330px box, in BOTH renderers, so a 14px
 *    font always covers 14/330 of the frame no matter what resolution it
 *    is finally rasterised at. This used to take `referenceCssWidth` from
 *    the caller, and the preview passed its LIVE on-screen frame width —
 *    which made pxScale collapse to devicePixelRatio and silently redefined
 *    the authored unit as "1/live-width of the frame". Whenever the layout
 *    shrank the phone-frame below 330px (the common case — it is ~168px at
 *    a 1280x720 window), the preview drew every caption proportionally
 *    LARGER than the export did: measured 56.5% of frame width in preview
 *    vs 27.3% in export for one identical caption, converging to 29.5% vs
 *    27.3% once the frame was allowed to reach its natural ~322px.
 *
 *  - `cssPxScale` = canvasWidth / cssPixelWidth — "canvas px per ON-SCREEN
 *    CSS px". Nothing drawn here uses it; it exists purely so the measure*
 *    functions can hand the on-canvas transform overlay
 *    (src/js/components/canvasTransform.js) the number it needs to map
 *    canvas coordinates to DOM coordinates for its selection box/handles.
 *    Export has no DOM and ignores it.
 */
function resolveGeometry(cssConfig, params, canvasWidth, canvasHeight, cssPixelWidth) {
  const profile = cssConfig.profile;
  const pxScale = canvasWidth / PHONE_FRAME_CSS_WIDTH;
  const cssPxScale = canvasWidth / (cssPixelWidth || canvasWidth);

  const fontSizePx = (parseFloat(cssConfig.text.fontSize) || 14) * pxScale;
  const wordSpacingPx = (cssConfig.wordSpacingPx || 0) * pxScale;

  // BLOCK LAYOUT OVERRIDES — optional, and set only by a text element's own
  // style bag (the cinematic interlude seeds them; see shared/textElement.js).
  // getStyleParams() never emits these keys, so for every transcript caption
  // each one is absent and the preset-derived value below is used exactly as
  // before they existed.
  //   textMaxWidth  — wrap width, % of frame width
  //   lineHeight    — line box as a multiple of the font size
  //   letterSpacing — authored px between glyphs (scaled like every authored px)
  //   textAlign     — 'left' | 'center' | 'right' | 'justify' within the block
  //                   (captions: the Position tool's Alignment, V2.5.1)
  //
  // textMaxWidth is the TEXT's own width — the caption overlay's side padding
  // is not taken off it again. (It used to be, which left a "90%" card
  // wrapping at about 74% of the frame: "HOME OFFICE HACKS" broke a line
  // with room to spare.)
  const widthPct = Number(params.textMaxWidth);
  const maxWidthPx = Number.isFinite(widthPct) && widthPct >= 10 && widthPct <= 100
    ? canvasWidth * (widthPct / 100)
    : (toPx(cssConfig.overlay.width, canvasWidth) || canvasWidth * 0.9) - (OVERLAY_HORIZONTAL_PADDING_PX * 2 * pxScale);
  const lineHeightMultiple = Number(params.lineHeight);
  const lineHeightPx = fontSizePx * (Number.isFinite(lineHeightMultiple) && lineHeightMultiple >= 0.5 && lineHeightMultiple <= 3
    ? lineHeightMultiple
    : (parseFloat(profile.lineSpacing) || 1.25));
  const letterSpacingPx = (Number(params.letterSpacing) || 0) * pxScale;
  const textAlign = ['left', 'right', 'justify'].includes(params.textAlign) ? params.textAlign : 'center';

  const shadowMode = resolveShadowMode(params);
  const shadowParams = resolveShadowOutlineParams(params, profile, false);
  const outlineWidthPx = (shadowParams.outlineSizeAss != null ? shadowParams.outlineSizeAss / FONT_SIZE_ASS_SCALE : 0) * pxScale;
  const outlineColor = params.outlineColor || profile.colors.outlineHex || '#000000';
  const hasShadow = shadowMode === 'individual' && shadowParams.shadowSizeAss > 0;
  const shadowBlurPx = (shadowParams.shadowSizeAss / FONT_SIZE_ASS_SCALE) * pxScale;
  const shadowOffsetXPx = (shadowParams.shadowOffsetXAss / FONT_SIZE_ASS_SCALE) * pxScale;
  const shadowOffsetYPx = (shadowParams.shadowOffsetYAss / FONT_SIZE_ASS_SCALE) * pxScale;
  const shadowColor = shadowParams.shadowColorHex || profile.colors.shadowHex || '#000000';

  // getCSSPreviewFromConfig's overlay anchors: translateX(-50%) on
  // top/bottom presets (block's TOP or BOTTOM edge fixed, grows the other
  // way) and translate(-50%,-50%) on center/manual (block's CENTER fixed).
  // Percentages, so this is already resolution-independent — no scaling needed.
  const overlay = cssConfig.overlay;
  const anchorX = toPx(overlay.left, canvasWidth) ?? canvasWidth / 2;
  const isCenterTransform = overlay.transform === 'translate(-50%, -50%)';
  let anchorY, yEdge;
  if (isCenterTransform) {
    anchorY = toPx(overlay.top, canvasHeight) ?? canvasHeight / 2;
    yEdge = 'center';
  } else {
    const topPx = toPx(overlay.top, canvasHeight);
    if (topPx != null) {
      anchorY = topPx;
      yEdge = 'top';
    } else {
      const bottomPx = toPx(overlay.bottom, canvasHeight);
      anchorY = canvasHeight - (bottomPx ?? 0);
      yEdge = 'bottom';
    }
  }

  // On-canvas transform (see src/js/components/canvasTransform.js): a plain
  // degrees value, applied as a canvas rotate() around the caption block's
  // own center (computed per-mode in renderResolvedFrame/
  // renderRollingStackResolvedFrame) — never around the anchor point itself,
  // since the anchor is often a block EDGE (e.g. bottom position), not its
  // visual center, and the feature spec requires rotation around center.
  const rotationDeg = parseFloat(params.rotation) || 0;
  // STRETCH (V2.9.10): the text made wider (or narrower) without growing
  // taller — a horizontal scale of the whole block in its own direction
  // (after the rotation, so a turned text stretches along its line). 1 = none.
  const stretchX = clampStretch(params.textStretch);

  // Boxed background (e.g. Boxed Black) — cssConfig.text.padding/borderRadius
  // are the SAME CSS values the legacy DOM renderer already applies to
  // #captions-text's `display:inline-block` box (see getCSSPreviewFromConfig's
  // cssPadding/profile.cssBorderRadius), so the canvas fill below reproduces
  // that exact box rather than inventing separate box-fill geometry. Padding
  // is a two-value shorthand ("Ypx Xpx", vertical then horizontal — see
  // getCSSPreviewFromConfig's cssPadding); a single "0" (unboxed) parses to
  // 0/0 the same way.
  const isBoxed = !!(cssConfig.backgroundColor && cssConfig.backgroundColor !== 'transparent');
  const paddingParts = String(cssConfig.text.padding || '0').trim().split(/\s+/).map((v) => parseFloat(v) || 0);
  const boxPadYPx = (paddingParts[0] || 0) * pxScale;
  const boxPadXPx = (paddingParts.length > 1 ? paddingParts[1] : paddingParts[0] || 0) * pxScale;
  const borderRadiusPx = (parseFloat(cssConfig.text.borderRadius) || 0) * pxScale;
  const backgroundColor = cssConfig.backgroundColor;

  return { pxScale, cssPxScale, fontSizePx, wordSpacingPx, maxWidthPx, lineHeightPx, letterSpacingPx, textAlign, outlineWidthPx, outlineColor, hasShadow, shadowBlurPx, shadowOffsetXPx, shadowOffsetYPx, shadowColor, anchorX, anchorY, yEdge, rotationDeg, stretchX, isBoxed, boxPadXPx, boxPadYPx, borderRadiusPx, backgroundColor };
}

export const TEXT_STRETCH_MIN = 0.3;
export const TEXT_STRETCH_MAX = 4;
/** A stretch value made safe: a number in [TEXT_STRETCH_MIN, TEXT_STRETCH_MAX], 1 when unset. */
export function clampStretch(value) {
  const v = parseFloat(value);
  return Number.isFinite(v) && v > 0 ? Math.max(TEXT_STRETCH_MIN, Math.min(TEXT_STRETCH_MAX, v)) : 1;
}

/** A rect [x, x+width] stretched by `s` about `centerX` (the same transform the paint applies). */
const stretchRect = (r, centerX, s) => (s === 1 ? r : { ...r, x: centerX + (r.x - centerX) * s, width: r.width * s });

/**
 * Sets the canvas's letter spacing for a block, and resets it to none for a
 * block without any. Both canvases in use (the browser's and @napi-rs/canvas)
 * support letterSpacing and measure it identically — it widens measureText by
 * the spacing after every glyph, trailing one included, and layout accounts
 * for that (see layoutLines / the paint x-offset). A block with no spacing
 * leaves a context that has never had any untouched.
 */
function applyLetterSpacing(ctx, letterSpacingPx) {
  if (!('letterSpacing' in ctx)) return;
  const value = letterSpacingPx ? letterSpacingPx + 'px' : '0px';
  if (ctx.letterSpacing !== value) ctx.letterSpacing = value;
}

/**
 * Fills the WHOLE frame with a solid colour — a cinematic interlude's
 * background (see shared/textElement.js's resolveInterludeBackground). The
 * one place it is painted, called by both the preview's text layer and the
 * exporter's, so the two fill the same frame the same way. A frame, not a
 * text box: it is not rotated, scaled or animated with the text on top of it.
 */
export function paintFrameBackground(ctx, background, canvasWidth, canvasHeight) {
  if (!background || background.type !== 'color' || !background.color) return;
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.fillStyle = background.color;
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);
  ctx.restore();
}

/**
 * Draws a filled rounded rect behind the text block — the canvas counterpart
 * of the legacy DOM renderer's `background` + `border-radius` on
 * #captions-text (see getCSSPreviewFromConfig's cssBackground/cssBorderRadius),
 * used by both sentence mode and Rolling Stack whenever geometry.isBoxed
 * (e.g. Boxed Black) so a boxed preset looks the same regardless of which
 * mode/renderer draws it. Manual arc path rather than ctx.roundRect(), which
 * @napi-rs/canvas (the server-side export renderer) does not implement.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x:number,y:number,width:number,height:number}} rect - Already padding-inflated (see getBoxFillRect).
 * @param {object} geometry - resolveGeometry's result (reads borderRadiusPx/backgroundColor).
 */
function fillBoxBackground(ctx, rect, geometry) {
  const { x, y, width, height } = rect;
  const r = Math.max(0, Math.min(geometry.borderRadiusPx, width / 2, height / 2));
  ctx.save();
  ctx.fillStyle = geometry.backgroundColor;
  ctx.beginPath();
  if (r <= 0) {
    ctx.rect(x, y, width, height);
  } else {
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + width, y, x + width, y + height, r);
    ctx.arcTo(x + width, y + height, x, y + height, r);
    ctx.arcTo(x, y + height, x, y, r);
    ctx.arcTo(x, y, x + width, y, r);
    ctx.closePath();
  }
  ctx.fill();
  ctx.restore();
}

/**
 * Inflates an unpadded text-block rect (as computed by computeSentenceLines/
 * layoutRollingStackLines) by geometry's box padding — the box BOTH the
 * background fill and the reported selection-overlay box use whenever
 * geometry.isBoxed, so what's visibly boxed is exactly what's selectable,
 * matching the legacy DOM renderer's own `display:inline-block; padding`
 * box (see fillBoxBackground). Returns the unpadded rect unchanged when not
 * boxed, so every non-boxed preset's box math is completely untouched.
 */
function getBoxFillRect(rect, geometry) {
  if (!geometry.isBoxed) return rect;
  const { boxPadXPx, boxPadYPx } = geometry;
  return {
    x: rect.x - boxPadXPx,
    y: rect.y - boxPadYPx,
    width: rect.width + boxPadXPx * 2,
    height: rect.height + boxPadYPx * 2
  };
}

/**
 * Resolves one word's draw-time style: fill color and pop-scale, in the same
 * raw units regardless of target (colors are plain hex/rgba strings valid in
 * any Canvas2D implementation). Only handles the base active/inactive
 * highlight model (karaoke/instant color swap, pop scale, typewriter
 * reveal) — the same three branches syncVideoSubtitles() implements for
 * non-keyword-driven presets. Keyword-driven presets use a different model
 * entirely (resolveWordStyleMetadata) — see computeSentenceLines's own
 * keywordDriven branch, which never calls this function.
 */
function resolveWordDrawSpec(word, drawCtx) {
  const { currentTime, mode, keywordsEnabled, keywordColor, activeHighlight, inactiveColor, params, profile, blockFontWeight } = drawCtx;

  const isWordActive = currentTime >= word.start && currentTime <= word.end;
  const isPastWord = currentTime > word.end;
  const isActiveKeyword = keywordsEnabled && word.isKeyword && isWordActive;

  let color = inactiveColor;
  let visible = true;
  let scale = 1;

  if (mode === 'typewriter') {
    // A motion style may show a word early, faint (textMotion.js's 'early').
    if (!isWordActive && !isPastWord && !textMotionShowsEarly(wordMotionParams(params, word).textMotion, word)) {
      visible = false;
    } else {
      color = isWordActive ? activeHighlight : inactiveColor;
    }
  } else if (mode === 'pop') {
    if (isWordActive) {
      color = isActiveKeyword ? keywordColor : activeHighlight;
      scale = (parseFloat(params.popScale || 118) || 118) / 100;
    } else {
      color = inactiveColor;
    }
  } else {
    color = isWordActive ? (isActiveKeyword ? keywordColor : activeHighlight) : inactiveColor;
  }

  const fontWeight = (keywordsEnabled && word.isKeyword) ? '900' : (blockFontWeight || profile.fontWeight);

  return { visible, color, scale, fontWeight };
}

/**
 * Lays out an already case-transformed, spec-resolved word list into
 * center-aligned lines wrapped to maxWidthPx — the canvas equivalent of the
 * CSS preview's `display:inline-block; width:90%; text-align:center`
 * container — with manual line breaks at breakAfterIndices. Only visible
 * words (typewriter's not-yet-spoken words are dropped) occupy layout space.
 */
function layoutLines(ctx, wordUnits, { maxWidthPx, wordSpacingPx, breakAfterIndices, letterSpacingPx = 0 }) {
  const lines = [];
  let current = [];
  let currentWidth = 0;

  const pushLine = () => {
    if (current.length) lines.push({ words: current, width: currentWidth });
    current = [];
    currentWidth = 0;
  };

  // The FINAL layout: every word in the caption has its place, whether or not
  // it is showing yet, and at its resting size. A word typewriter mode hasn't
  // revealed yet still holds its space (it just isn't painted), and pop
  // mode's enlarged active word grows in place around its own centre — so no
  // word ever pushes another along as the caption plays. (Both used to
  // re-flow the line: typewriter re-centred it as each word appeared, pop
  // shoved the neighbours aside.)
  wordUnits.forEach((unit) => {
    setCanvasFont(ctx, unit.font);
    // Letter spacing is also measured after a word's LAST glyph; that
    // trailing gap is not part of the word, so it is taken back out here
    // (and the paint step shifts by half of it — see paintSentenceComposite).
    // A word with a layoutScale is given a slot as wide as it will be drawn;
    // so is a word with its own letter spacing or stretch (V2.9.17).
    const ownSpacing = unit.letterSpacingPx != null;
    if (ownSpacing) applyLetterSpacing(ctx, unit.letterSpacingPx);
    const measuredWidth = (ctx.measureText(unit.text).width - (ownSpacing ? unit.letterSpacingPx : letterSpacingPx)) * (unit.layoutScale || 1) * (unit.stretchX || 1);
    if (ownSpacing) applyLetterSpacing(ctx, letterSpacingPx);
    const spacing = current.length ? wordSpacingPx : 0;

    if (current.length && currentWidth + spacing + measuredWidth > maxWidthPx) {
      pushLine();
    }

    current.push({ ...unit, width: measuredWidth });
    currentWidth += (current.length > 1 ? wordSpacingPx : 0) + measuredWidth;

    if (breakAfterIndices.has(unit.originalIndex)) pushLine();
  });
  pushLine();

  return lines;
}

/**
 * Shared paint step: given fully-resolved geometry (in whichever unit space
 * the caller's canvas actually is), builds the word list, wraps lines, and
 * draws fill/outline/shadow — identical for preview and export.
 */
/**
 * Pure layout step for sentence mode: resolves every word's draw spec, wraps
 * into lines, and computes the block's bounding box — no painting. Shared by
 * renderResolvedFrame (paints it) and measureSentenceFrame (just reports the
 * box, for the on-canvas selection overlay — see canvasTransform.js).
 */
function computeSentenceLines(ctx, { activePhrase, currentTime, cssConfig, params, geometry }) {
  const profile = cssConfig.profile;
  // BLOCK-LEVEL typeface overrides, resolved once for the whole caption (see
  // getCSSPreviewFromConfig: params.fontWeight / params.italic /
  // params.underline). cssConfig.profile is the RAW preset entry, so the
  // preset's own weight is what these fall back to when nothing overrides
  // it — which is every caption today. A per-word override still wins over
  // both, since applyWordStyleOverride runs last on the finished unit.
  const blockFontWeight = cssConfig.text?.fontWeight || profile.fontWeight;
  const blockSyntheticItalic = !!cssConfig.text?.syntheticItalic;
  const blockUnderline = !!cssConfig.text?.underline;
  const mode = cssConfig.animationMode;
  const keywordsEnabled = !!params.enableKeywordHighlighting && params.enableKeywordHighlighting !== 'false';
  const keywordColor = cssConfig.keywordColor || '#EF4444';
  const activeHighlight = cssConfig.highlightColor || '#FEF08A';
  const inactiveColor = cssConfig.inactiveColor || '#FFFFFF';

  const { fontSizePx, wordSpacingPx, maxWidthPx, lineHeightPx, anchorX, anchorY, yEdge, letterSpacingPx = 0, textAlign = 'center' } = geometry;

  const breakAfterIndices = new Set(activePhrase.breakAfterIndices || []);
  const drawCtx = { currentTime, mode, keywordsEnabled, keywordColor, activeHighlight, inactiveColor, params, profile, blockFontWeight };

  // WHEN SCALED TEXT REACHES THE EDGE: stack it, or keep it on one line.
  //
  // Two things scale text AFTER the layout has decided where lines break: a
  // keyword's own scale (painted around that word's centre, see
  // paintSentenceComposite) and the whole caption's scale (applied to the
  // block). Neither used to be known to the line-breaker, so a caption that
  // fit at 1x simply grew past the frame edge as the scale went up, instead
  // of wrapping onto another line the way it does when its font size grows.
  //
  // 'stack' (the default) tells the layout about both, so the line breaks
  // where the SCALED text meets the edge:
  //   - a scaled keyword takes a slot as wide as it will be drawn, so the
  //     words around it make room and the line wraps around it;
  //   - a scaled-up block wraps at the frame width divided by its scale, so
  //     it is exactly the frame width once scaled.
  // 'keep' leaves the layout alone — the text keeps its line breaks and may
  // run past the edge, which is a deliberate look some people want.
  //
  // Only GROWTH narrows the wrap width. A caption scaled down keeps the
  // breaks it had; re-flowing it to use the extra room would rearrange text
  // nobody asked to rearrange.
  const stackOnScale = params.scaleOverflow !== 'keep';
  const phraseScale = stackOnScale ? Math.max(1, Number(params.captionScaleMultiplier) || 1) : 1;
  const wrapWidthPx = maxWidthPx / phraseScale;

  const resolvedFontFamily = cssConfig.text.fontFamily.replace(/'/g, '');
  // STACKED WORDS (V2.9.132): the caption's big words, and with none marked the one it picks looks like a keyword.
  const stacked = isStackedLayout(params) ? stackBig(activePhrase, keywordsEnabled) : null;
  if (stacked && keywordsEnabled) activePhrase = { ...activePhrase, words: activePhrase.words.map((w, i) => (stacked.has(i) && !w.isKeyword ? { ...w, isKeyword: true } : w)) };
  const wordUnits = activePhrase.words.map((w, idx) => {
    // A word's OWN case (its style override's textCase) wins over the
    // caption's and the keyword tier's — "OFFICE" can be lowercase in an
    // otherwise uppercase line.
    const ownCase = resolveWordStyleOverride(params, w.wordIndex)?.textCase;
    const text = ownCase
      ? applyWordOwnCase(w.word || w.text || '', ownCase)
      : applyCaseTransform(w.word || w.text || '', resolveWordTextCase(!!w.isKeyword, keywordsEnabled, params.textCase, cssConfig.keywordTextCase), w.sentenceStart ?? idx === 0);
    // This word's own style override, applied to whichever unit the two
    // branches below produce — see applyWordStyleOverride for why the merge
    // happens on the finished unit rather than inside the style resolution.
    const styleOverride = resolveWordStyleOverride(params, w.wordIndex);

    // Keyword-driven presets (e.g. WAYLES) derive a word's ENTIRE appearance
    // (font/weight/italic/scale/color/shadow/outline) from
    // resolveWordStyleMetadata — the exact same function Rolling Stack
    // (resolveRollingStackChunkSpec) and the legacy CSS/DOM renderer
    // (preview.js's syncVideoSubtitles) already call, so a keyword-driven
    // preset's canvas output matches its CSS output exactly (see this
    // module's SCOPE note) instead of falling back to the plain
    // active/inactive model below. metadata.animation ('pop') is
    // deliberately not read here — same simplification Rolling Stack's own
    // resolveRollingStackChunkSpec documents ("No animation").
    if (cssConfig.keywordDriven) {
      const isWordActive = currentTime >= w.start && currentTime <= w.end;
      const metadata = resolveWordStyleMetadata(w, {
        keywordStyleConfig: cssConfig.keywordStyleConfig,
        keywordsEnabled,
        activeHighlightEnabled: cssConfig.activeHighlightEnabled,
        isWordActive,
        mode,
        activeHighlightColorHex: activeHighlight,
        inactiveColorHex: inactiveColor,
        baseFontFamily: cssConfig.baseFontFamily ?? profile.fontFamily,
        baseFontWeight: blockFontWeight
      });
      // Matches preview.js's own opacity composition exactly: global Text
      // Opacity only ever applies to keyword words, composed with the
      // dedicated Keyword Opacity control; normal words are unaffected by
      // either (activeHighlight/inactiveColor above already have global
      // opacity baked in — see getCSSPreviewFromConfig).
      const opacity = metadata.isKeyword
        ? (params.textOpacity ?? 100) * (cssConfig.keywordStyleConfig.opacity ?? 100) / 100
        : 100;
      const wordFontFamily = (metadata.fontFamily || resolvedFontFamily || 'Poppins').toString();
      const wordFontWeight = metadata.fontWeight || blockFontWeight;
      const ownFontSizePx = fontSizePx * (metadata.fontScale || 1);
      const emphasisOffsetPx = (KEYWORD_EMPHASIS_ASS_DEPTH / FONT_SIZE_ASS_SCALE) * geometry.pxScale;
      const useEmphasisOutline = !!metadata.outline;
      const useEmphasisShadow = !!metadata.shadow;
      return applyWordStyleOverride({
        originalIndex: idx,
        text,
        saying: isWordActive,
        // Typewriter (build-up): a word shows from when it is said and stays
        // — the same rule resolveWordDrawSpec applies to the other looks.
        visible: !(mode === 'typewriter' && currentTime < w.start && !textMotionShowsEarly(wordMotionParams(params, w).textMotion, w)),
        color: applyOpacityToColor(metadata.colorHex, opacity),
        scale: 1,
        ownFontSizePx,
        // The DISPLAY name (what shared/fontRegistry.js looks fonts up by),
        // kept alongside the resolved family so a partial per-word override
        // — italic on, family untouched — still resolves against the font
        // this word was actually using.
        baseFontDisplayName: metadata.isKeyword
          ? (params.keywordFont || profile.keywordStyle?.fontFamily || params.fontFamily)
          : params.fontFamily,
        baseFontWeight: wordFontWeight,
        syntheticBold: needsSyntheticBold(wordFontFamily, parseInt(wordFontWeight, 10) || 0),
        font: buildFontString({ fontFamily: wordFontFamily, fontWeight: wordFontWeight, italic: metadata.italic, fontSizePx: ownFontSizePx }),
        syntheticItalic: blockSyntheticItalic,
        underline: blockUnderline,
        outlineWidthPx: useEmphasisOutline ? emphasisOffsetPx : undefined,
        outlineColor: useEmphasisOutline ? KEYWORD_EMPHASIS_OUTLINE_COLOR : undefined,
        hasShadow: useEmphasisShadow || undefined,
        shadowBlurPx: useEmphasisShadow ? emphasisOffsetPx * KEYWORD_EMPHASIS_BLUR_RATIO : undefined,
        shadowOffsetXPx: useEmphasisShadow ? emphasisOffsetPx : undefined,
        shadowOffsetYPx: useEmphasisShadow ? emphasisOffsetPx : undefined,
        shadowColor: useEmphasisShadow ? KEYWORD_EMPHASIS_SHADOW_COLOR : undefined
      }, styleOverride, geometry, ownFontSizePx);
    }

    const spec = resolveWordDrawSpec(w, drawCtx);
    return applyWordStyleOverride({
      originalIndex: idx,
      text,
      saying: currentTime >= w.start && currentTime <= w.end,
      visible: spec.visible,
      color: spec.color,
      scale: spec.scale,
      baseFontDisplayName: params.fontFamily,
      baseFontWeight: spec.fontWeight,
      syntheticBold: needsSyntheticBold(params.fontFamily, parseInt(spec.fontWeight, 10) || 0),
      font: buildFontString({ fontFamily: resolvedFontFamily, fontWeight: spec.fontWeight, italic: cssConfig.text.fontStyle === 'italic', fontSizePx }),
      syntheticItalic: blockSyntheticItalic,
      underline: blockUnderline
    }, styleOverride, geometry, fontSizePx);
  });

  // TWO-COLOUR KEYWORDS (V2.9.132): from the keyword colour across to a second one. A word given a colour of its own keeps that.
  if (keywordsEnabled && params.keywordColor2) {
    wordUnits.forEach((unit, idx) => {
      const source = activePhrase.words[idx];
      const own = resolveWordStyleOverride(params, source?.wordIndex);
      if (!source?.isKeyword || own?.color || own?.sayingColor) return;
      const opacity = (params.textOpacity ?? 100) * (cssConfig.keywordStyleConfig?.opacity ?? 100) / 100;
      unit.gradient = [params.keywordColor || '#EF4444', params.keywordColor2].map((c) => applyOpacityToColor(c, opacity));
    });
  }

  // A keyword's own scale, resolved at THIS moment (so a keyframed scale
  // re-flows as it animates, exactly as it is drawn). Keywords only: scaling
  // one ordinary word is a deliberate single-word edit that must not shove its
  // neighbours about, which is what painting it around its own centre is for.
  // The slot is recorded on the unit so the selection box can tell the width
  // it was given from the scale it is drawn at (see wordBoxFor).
  if (stackOnScale && keywordsEnabled) {
    wordUnits.forEach((unit, idx) => {
      const source = activePhrase.words[idx];
      if (!source?.isKeyword) return;
      const scale = Number(resolveWordOverrideAtTime(params, source.wordIndex, currentTime)?.fontScale);
      if (Number.isFinite(scale) && scale > 0 && scale !== 1) unit.layoutScale = scale;
    });
  }

  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  applyLetterSpacing(ctx, letterSpacingPx);

  // Lays `units` out into lines with these manual breaks and places every
  // word — its rect, centre and baseline. `tallOf(word)`: how many times the
  // usual line height a word needs (an emphasised keyword's line is as tall
  // as the keyword is); a line takes its tallest word's.
  // A word sized bigger than the caption (its own Size) makes its line taller.
  const place = (units, breaks, tallOf = (w) => w.lineTall || 1) => {
    const lines = layoutLines(ctx, units, { maxWidthPx: wrapWidthPx, wordSpacingPx, breakAfterIndices: breaks, letterSpacingPx });
    if (!lines.length) return null;
    const heights = lines.map((line) => lineHeightPx * Math.max(1, ...line.words.map((w) => tallOf(w))));
    const totalHeight = heights.reduce((sum, h) => sum + h, 0);
    const blockTop = yEdge === 'top' ? anchorY : yEdge === 'center' ? anchorY - totalHeight / 2 : anchorY - totalHeight;
    const blockWidth = Math.max(...lines.map((l) => l.width));

    // Resolve each word's own top-left rect + baseline within the block, in
    // the SAME pre-rotation local coordinate space the block's own box is
    // reported in (see measureSentenceFrame) — this is the one place that walk
    // is done; renderResolvedFrame's paint loop and measureSentenceFrame's
    // per-word hit-test rects both read it back off `line.words[i]` instead of
    // recomputing the cursor walk a second time.
    let lineTop = blockTop;
    lines.forEach((line, lineIdx) => {
      const height = heights[lineIdx];
      const baselineY = lineTop + height * 0.8;
      // Lines are aligned WITHIN the block, and the block stays centred on the
      // anchor — so a left-aligned block still sits where it was placed, and its
      // box (and rotation pivot) is unchanged by the alignment.
      // Justify: every line but the last spreads its gaps to the block's full
      // width (the last, like a paragraph's, sits on the left).
      const justified = textAlign === 'justify' && lineIdx < lines.length - 1 && line.words.length > 1;
      const gap = justified ? wordSpacingPx + (blockWidth - line.width) / (line.words.length - 1) : wordSpacingPx;
      let cursorX = textAlign === 'left' || textAlign === 'justify' ? anchorX - blockWidth / 2
        : textAlign === 'right' ? anchorX + blockWidth / 2 - line.width
        : anchorX - line.width / 2;
      // Which line, and where its centre is — curved text (V2.9.19) bends each line about it.
      const lineCenterX = cursorX + (justified ? blockWidth : line.width) / 2;
      line.words.forEach((word) => {
        word.lineIndex = lineIdx;
        word.lineCenterX = lineCenterX;
        word.x = cursorX;
        word.y = lineTop;
        word.height = height;
        word.centerX = cursorX + word.width / 2;
        word.centerY = lineTop + height / 2;
        word.baselineY = baselineY;
        cursorX += word.width + gap;
      });
      lineTop += height;
    });

    return { lines, lineHeightPx, totalHeight, blockTop, blockWidth, centerX: anchorX, centerY: blockTop + totalHeight / 2 };
  };

  // STACKED WORDS (V2.9.132, shared/emphasisLayout.js): tight rows, the big
  // words as wide as they may go, each row stepped along the widest.
  if (stacked) {
    const most = STACK_BIG[params.emphasisSize] || STACK_BIG.medium;
    const measure = (unit, k) => {
      const font = scaleFontString(unit.font, k);
      const size = (unit.ownFontSizePx ?? fontSizePx) * k;
      // Set tight, as big type is; letter spacing chosen by hand is added to it.
      const spacing = unit.letterSpacingPx != null ? unit.letterSpacingPx * k : letterSpacingPx * k - size * 0.035;
      setCanvasFont(ctx, font);
      applyLetterSpacing(ctx, spacing);
      const width = (ctx.measureText(unit.text).width - spacing) * (unit.layoutScale || 1) * (unit.stretchX || 1);
      return { ...unit, font, ownFontSizePx: size, letterSpacingPx: spacing, width, emphasisScale: k };
    };
    // A word given its own size keeps exactly that size.
    const sizedByHand = (i) => Number(resolveWordStyleOverride(params, activePhrase.words[i]?.wordIndex)?.fontSize) > 0;
    const layRows = (shrink) => stackRows(activePhrase, stacked).map((row) => {
      const at = (k, i) => measure(wordUnits[i], sizedByHand(i) ? 1 : k * shrink);
      const width = (ws) => ws.reduce((n, w, j) => n + w.width + (j ? ws[j - 1].ownFontSizePx * 0.24 : 0), 0);
      const kOf = (i) => (row.big && stacked.has(i) ? most : row.big ? STACK_MIDDLE : row.items.length === 1 && wordUnits[i].text.length > 5 ? STACK_MIDDLE : STACK_SMALL);
      let words = row.items.map((i) => at(kOf(i), i));
      // As wide as the frame allows, never wider.
      const over = width(words) / (wrapWidthPx * 0.96);
      if (over > 1) words = row.items.map((i) => at(kOf(i) / over, i));
      const size = Math.max(...words.map((w) => w.ownFontSizePx));
      // Tall narrow letters stand higher than others: a row is never lower than its tallest.
      const ascent = Math.max(...words.map((w) => { setCanvasFont(ctx, w.font); return ctx.measureText(w.text).actualBoundingBoxAscent || 0; }));
      return { words, width: width(words), size, base: Math.max(size * 0.82, ascent + size * 0.05) };
    });
    const rowHeight = (r, last) => r.base + r.size * (last ? 0.28 : 0.12);
    const tall = (rows) => rows.reduce((n, r, i) => n + rowHeight(r, i === rows.length - 1), 0);
    let rows = layRows(1);
    // A long caption is made smaller rather than filling the frame from top to bottom.
    const tooTall = tall(rows) / (wrapWidthPx * 1.15);
    if (tooTall > 1) rows = layRows(1 / tooTall);
    applyLetterSpacing(ctx, letterSpacingPx);
    const totalHeight = tall(rows);
    const blockWidth = Math.max(...rows.map((r) => r.width));
    const blockTop = yEdge === 'top' ? anchorY : yEdge === 'center' ? anchorY - totalHeight / 2 : anchorY - totalHeight;
    const seed = activePhrase.words[0]?.wordIndex || 0;
    let top = blockTop;
    rows.forEach((row, r) => {
      const height = rowHeight(row, r === rows.length - 1);
      let cursorX = anchorX - blockWidth / 2 + (blockWidth - row.width) * stackStep(params, r, seed);
      row.words.forEach((word) => {
        word.lineIndex = r;
        word.lineCenterX = cursorX + row.width / 2;
        word.x = cursorX;
        word.baselineY = top + row.base;
        // Its box is its own size, not its row's: what is clicked is what is seen.
        word.height = word.ownFontSizePx;
        word.y = word.baselineY - word.ownFontSizePx * 0.82;
        word.centerX = cursorX + word.width / 2;
        word.centerY = word.y + word.height / 2;
        cursorX += word.width + word.ownFontSizePx * 0.24;
      });
      top += height;
    });
    return { lines: rows.map((r) => ({ words: r.words, width: r.width })), lineHeightPx, totalHeight, blockTop, blockWidth, centerX: anchorX, centerY: blockTop + totalHeight / 2 };
  }

  // HIERARCHY LAYOUT (V2.7.1, shared/emphasisLayout.js): the caption's first
  // keyword (the hero) huge in the middle; the words before it small on lines
  // aligned to its LEFT edge, the words after it small on lines aligned to its
  // RIGHT edge, stacked tight. While the hero is being said (Grow when said)
  // the plain line and the hierarchy are both laid out and every word moves,
  // and scales, from one to the other.
  const hero = isHierarchyLayout(params) ? hierarchyHero(activePhrase) : -1;
  if (hero >= 0) {
    const progress = hierarchyProgress(params, activePhrase, currentTime);
    if (progress <= 0) return place(wordUnits, breakAfterIndices);
    const small = HIERARCHY_SMALL;
    setCanvasFont(ctx, wordUnits[hero].font);
    const heroBaseWidth = (ctx.measureText(wordUnits[hero].text).width - letterSpacingPx) * (wordUnits[hero].layoutScale || 1);
    const heroScale = Math.max(1, Math.min(hierarchyHeroScale(params), (wrapWidthPx * 0.98) / Math.max(1, heroBaseWidth)));
    const sized = wordUnits.map((unit, idx) => {
      const k = idx === hero ? heroScale : small;
      return { ...unit, font: scaleFontString(unit.font, k), ownFontSizePx: (unit.ownFontSizePx ?? fontSizePx) * k, emphasisScale: k };
    });
    const none = new Set();
    const [heroLine] = layoutLines(ctx, [sized[hero]], { maxWidthPx: Infinity, wordSpacingPx, breakAfterIndices: none, letterSpacingPx });
    // The small lines wrap no wider than the hero (or half the frame, for a short hero).
    const groupWidth = Math.max(heroLine.width, wrapWidthPx * 0.55);
    const smallLines = (units) => (units.length ? layoutLines(ctx, units, { maxWidthPx: groupWidth, wordSpacingPx: wordSpacingPx * small, breakAfterIndices: none, letterSpacingPx }) : []);
    const rows = [
      ...smallLines(sized.slice(0, hero)).map((line) => ({ line, height: lineHeightPx * small * 0.95, align: hierarchyAlign(params, 'lead'), gap: wordSpacingPx * small })),
      { line: heroLine, height: lineHeightPx * heroScale * 0.8, align: 'center', gap: wordSpacingPx },
      ...smallLines(sized.slice(hero + 1)).map((line) => ({ line, height: lineHeightPx * small * 0.95, align: hierarchyAlign(params, 'trail'), gap: wordSpacingPx * small }))
    ];
    const totalHeight = rows.reduce((sum, r) => sum + r.height, 0);
    const blockTop = yEdge === 'top' ? anchorY : yEdge === 'center' ? anchorY - totalHeight / 2 : anchorY - totalHeight;
    const heroLeft = anchorX - heroLine.width / 2;
    const heroRight = anchorX + heroLine.width / 2;
    let top = blockTop;
    rows.forEach(({ line, height, align, gap }) => {
      // A small line no wider than the hero hugs its chosen edge (or its
      // centre); a wider one is centred.
      let cursorX = line.width > heroLine.width ? anchorX - line.width / 2
        : align === 'left' ? heroLeft : align === 'right' ? heroRight - line.width : anchorX - line.width / 2;
      line.words.forEach((word) => {
        word.x = cursorX;
        word.y = top;
        word.height = height;
        word.centerX = cursorX + word.width / 2;
        word.centerY = top + height / 2;
        word.baselineY = top + height * 0.8;
        cursorX += word.width + gap;
      });
      top += height;
    });
    const lines = rows.map((r) => r.line);
    const blockWidth = Math.max(...lines.map((l) => l.width));
    const hierarchy = { lines, lineHeightPx, totalHeight, blockTop, blockWidth, centerX: anchorX, centerY: blockTop + totalHeight / 2 };
    if (progress >= 1) return hierarchy;
    // Forming: each word from its place in the plain line, at its plain size.
    const plain = place(wordUnits.map((u) => ({ ...u })), breakAfterIndices);
    if (!plain) return hierarchy;
    const was = new Map(plain.lines.flatMap((l) => l.words).map((w) => [w.originalIndex, w]));
    hierarchy.lines.forEach((line) => line.words.forEach((word) => {
      const from = was.get(word.originalIndex);
      if (!from) return;
      const dx = (from.centerX - word.centerX) * (1 - progress);
      const dy = (from.centerY - word.centerY) * (1 - progress);
      word.x += dx;
      word.centerX += dx;
      word.y += dy;
      word.centerY += dy;
      word.baselineY += dy;
      word.reflowScale = 1 / word.emphasisScale + (1 - 1 / word.emphasisScale) * progress;
    }));
    return hierarchy;
  }

  if (!isEmphasisLayout(params) || !activePhrase.words.some((w) => w.isKeyword)) return place(wordUnits, breakAfterIndices);

  // EMPHASIS LAYOUT (V2.6.8, shared/emphasisLayout.js): each keyword that has
  // grown sits on its own line, bigger — but never wider than the frame — and
  // the other words stack in lines above and below. While a keyword grows
  // (Grow when said), the caption is laid out both before and after it, and
  // every word moves between the two; the keyword itself scales up from its
  // in-line size (reflowScale, applied around its centre when painted).
  const size = emphasisScale(params);
  const scaleOf = new Map();
  wordUnits.forEach((unit, idx) => {
    if (!activePhrase.words[idx]?.isKeyword) return;
    setCanvasFont(ctx, unit.font);
    const width = (ctx.measureText(unit.text).width - letterSpacingPx) * (unit.layoutScale || 1);
    scaleOf.set(idx, Math.max(1, Math.min(size, (wrapWidthPx * 0.98) / Math.max(1, width))));
  });
  const layoutWith = (grownSet) => {
    const breaks = new Set(breakAfterIndices);
    const units = wordUnits.map((unit, idx) => {
      if (!grownSet.has(idx)) return { ...unit };
      const k = scaleOf.get(idx);
      if (idx > 0) breaks.add(idx - 1);
      breaks.add(idx);
      return { ...unit, font: scaleFontString(unit.font, k), ownFontSizePx: (unit.ownFontSizePx ?? fontSizePx) * k, emphasisScale: k };
    });
    return place(units, breaks, (w) => Math.max(w.emphasisScale || 1, w.lineTall || 1));
  };
  const { grown, growing } = emphasisState(params, activePhrase, currentTime);
  const current = layoutWith(grown);
  if (!current || !growing) return current;
  const before = new Set(grown);
  before.delete(growing.index);
  const previous = layoutWith(before);
  if (!previous) return current;
  const was = new Map(previous.lines.flatMap((l) => l.words).map((w) => [w.originalIndex, w]));
  const t = growing.progress;
  current.lines.forEach((line) => line.words.forEach((word) => {
    const from = was.get(word.originalIndex);
    if (!from) return;
    const dx = (from.centerX - word.centerX) * (1 - t);
    const dy = (from.centerY - word.centerY) * (1 - t);
    word.x += dx;
    word.centerX += dx;
    word.y += dy;
    word.centerY += dy;
    word.baselineY += dy;
    if (word.originalIndex === growing.index) word.reflowScale = 1 / word.emphasisScale + (1 - 1 / word.emphasisScale) * t;
  }));
  return current;
}

/**
 * Paints the sentence-mode block's boxed background + every word (with
 * per-word on-canvas transform/animation overrides) into `targetCtx`, with
 * NO phrase-level rotation/animation transform and NO Unified shadow — those
 * are applied by the caller around either this function's direct ctx (the
 * ordinary None/Individual shadow path) or a drop-shadowed drawImage of an
 * offscreen canvas this function painted into (the Unified shadow path) —
 * see renderResolvedFrame. Rotation IS applied here (baked into whichever
 * surface this paints onto), matching Rolling Stack's own
 * paintComposite/renderRollingStackResolvedFrame split.
 */
function paintSentenceComposite(targetCtx, { lines, centerX, centerY, computed, activePhrase, params, currentTime, canvasWidth, canvasHeight, geometry, createOffscreenCanvas }) {
  const { fontSizePx, outlineWidthPx, outlineColor, hasShadow, shadowBlurPx, shadowOffsetXPx, shadowOffsetYPx, shadowColor, rotationDeg, stretchX = 1, letterSpacingPx = 0 } = geometry;

  targetCtx.save();
  // Painted onto whichever surface this is — the live canvas or the Unified
  // shadow's offscreen one — so it has to be set here, not only where the
  // lines were measured.
  applyLetterSpacing(targetCtx, letterSpacingPx);
  if (rotationDeg || stretchX !== 1) {
    targetCtx.translate(centerX, centerY);
    if (rotationDeg) targetCtx.rotate((rotationDeg * Math.PI) / 180);
    if (stretchX !== 1) targetCtx.scale(stretchX, 1);
    targetCtx.translate(-centerX, -centerY);
  }

  // Boxed background (e.g. Boxed Black) — drawn INSIDE the same rotation
  // transform as the text so a rotated boxed caption's fill rotates with it,
  // matching the legacy CSS renderer's single `display:inline-block`
  // element (background + text always move together there too).
  // CURVED TEXT (V2.9.19, shared/textCurve.js): every letter where the curve
  // puts it, turned to follow it. A straight block box has no place on a
  // curve, so it is left out while curved.
  const curve = resolveTextCurve(params, currentTime, activePhrase);
  const curveOpts = { width: computed.blockWidth, fontSizePx, lineHeightPx: geometry.lineHeightPx, centerX };

  if (geometry.isBoxed && !curve && isBaseLayer(params)) {
    const rawRect = { x: centerX - computed.blockWidth / 2, y: computed.blockTop, width: computed.blockWidth, height: computed.totalHeight };
    fillBoxBackground(targetCtx, getBoxFillRect(rawRect, geometry), geometry);
  }

  lines.forEach((line) => {
    line.words.forEach((word) => {
      // MOVED BY HAND (V2.9.147, shared/wordPath.js): where its journey has it now.
      const path = wordPathAt(params, activePhrase.words[word.originalIndex], activePhrase, currentTime);
      // Laid out but not yet revealed (typewriter) — its space is kept, it
      // isn't drawn. See layoutLines. A word flying in is its own reveal.
      if (word.visible === false && !path?.path.enters) return;
      if (!wordPathInPass(params, path)) return;
      const size = Math.max(fontSizePx, word.ownFontSizePx || 0) * (word.scale || 1);
      paintOnPath(targetCtx, path, path && whereDrawn(params, activePhrase.words[word.originalIndex], { ...word, fontSizePx: size }, currentTime, canvasWidth), canvasWidth, createOffscreenCanvas, (targetCtx) => {
      // Blend layers (V2.9.20, shared/wordBlend.js): this pass paints only the
      // words of its own blend mode (the others are on their own layers).
      // Layout above already placed every word, so the layers line up exactly.
      if (!wordInLayer(params, activePhrase.words[word.originalIndex])) return;
      // wordIndex is the word's position in the ENTIRE flat transcript (see
      // shared/captionTransform.js's getWordTransformKey doc comment) —
      // word.originalIndex is only its position within THIS phrase, so the
      // override lookup must go through the source word object.
      const sourceWord = activePhrase.words[word.originalIndex];
      const rawOverride = resolveWordOverride(params, sourceWord?.wordIndex);
      // Keyframe-resolved transform fields (see shared/captionTransform.js's
      // resolveWordOverrideAtTime / shared/keyframes.js) — falls back to the
      // word's plain static values whenever it has no keyframe track, so a
      // static-only override paints byte-identical to before this feature.
      const override = resolveWordOverrideAtTime(params, sourceWord?.wordIndex, currentTime);
      if (override) {
        // Additive, on-canvas-only transform (see
        // src/js/components/canvasTransform.js) applied around this word's
        // own pivot, on top of whatever the block's own rotation/position
        // already did — a sibling word with no override is entirely
        // untouched by this ctx.save/restore pair.
        targetCtx.save();
        const pivotX = word.centerX;
        const pivotY = word.centerY;
        // Offsets are authored in 330-box px, NOT canvas px — see
        // wordOffsetToCanvasPx's doc comment for why applying them raw made
        // a dragged word land in a different place in export than preview.
        targetCtx.translate(
          pivotX + wordOffsetToCanvasPx(override.offsetXPx, canvasWidth),
          pivotY + wordOffsetToCanvasPx(override.offsetYPx, canvasWidth)
        );
        if (override.rotationDeg) targetCtx.rotate((override.rotationDeg * Math.PI) / 180);
        if (override.fontScale && override.fontScale !== 1) targetCtx.scale(override.fontScale, override.fontScale);
        targetCtx.translate(-pivotX, -pivotY);
        if (override.opacity != null && override.opacity !== 100) targetCtx.globalAlpha *= override.opacity / 100;

        // Per-word entrance animation (keyword editing scope) — same
        // motion engine (shared/motion) the caption/Rolling-Stack-window
        // level animation uses, just anchored to THIS WORD's own [start,end)
        // instead of the whole phrase's. Composes with (doesn't replace) the
        // caption-level animation already applied around the whole block
        // (either directly, or via the Unified-shadow offscreen composite —
        // see renderResolvedFrame).
        //
        // Its window (resolveWordAnimationWindow) starts at the word's own
        // start — or the caption's, for words set to enter together — and may
        // run until the caption ends. The word's place in the layout was
        // fixed above, before any of this: the animation only moves the word
        // relative to where it will land, so no other word ever shifts.
        if (rawOverride.animationType && rawOverride.animationType !== 'none' && sourceWord && !path?.path.enters) {
          const wordMotion = evaluateMotions(motionsFromWordOverride(rawOverride), currentTime, sourceWord, activePhrase);
          applyMotionTransform(targetCtx, wordMotion, pivotX, pivotY, fontSizePx);
          targetCtx.globalAlpha *= wordMotion.opacity;
        }
      }

      // TEXT MOTION (V2.6.0, the Motion tool): the caption's style moves each
      // word — timed by when it is said — unless the word has an animation of
      // its own (set above, which wins). Around the word's own centre, after
      // layout, so no other word ever moves; blur is in font sizes.
      // Its exit and loop (V2.6.2) combine with whatever entrance style it has.
      // A word may have motion of its own (V2.9.18, shared/motion/wordMotion.js): its text motion, exit, loop and mark.
      // A word that flies in needs no other entrance: its exit and loop stay.
      const motionParams = path?.path.enters ? { ...wordMotionParams(params, sourceWord), textMotion: 'none' } : wordMotionParams(params, sourceWord);
      const styled = hasTextMotion(motionParams) && sourceWord && !(rawOverride?.animationType && rawOverride.animationType !== 'none');
      const textMotion = styled
        ? combineMotionDeltas(
          evaluateTextMotion(motionParams.textMotion, sourceWord, word.originalIndex, activePhrase, currentTime),
          evaluateTextMotionExtras(motionParams.textMotionExit, motionParams.textMotionLoop, sourceWord, word.originalIndex, activePhrase, currentTime)
        )
        : null;
      const moving = textMotion && !isIdentityDelta(textMotion);
      if (moving) {
        if (textMotion.opacity <= 0) { if (override) targetCtx.restore(); return; }
        targetCtx.save();
        applyMotionTransform(targetCtx, textMotion, word.centerX, word.centerY, fontSizePx);
        targetCtx.globalAlpha *= Math.min(1, textMotion.opacity);
        if (textMotion.blur > 0) {
          targetCtx.filter = `blur(${(textMotion.blur * fontSizePx).toFixed(2)}px)`;
          if (!curve) softWordClip(targetCtx, word, textMotion.blur * fontSizePx, Math.max(fontSizePx, word.ownFontSizePx || 0), { shadowBlurPx: word.shadowBlurPx ?? shadowBlurPx, shadowOffsetXPx: word.shadowOffsetXPx ?? shadowOffsetXPx, shadowOffsetYPx: word.shadowOffsetYPx ?? shadowOffsetYPx });
        }
      }

      // A keyword growing onto its own line (Emphasis layout) is drawn at its
      // final size, scaled about its centre from its in-line size.
      const reflowing = word.reflowScale && word.reflowScale !== 1;
      if (reflowing) {
        targetCtx.save();
        targetCtx.translate(word.centerX, word.centerY);
        targetCtx.scale(word.reflowScale, word.reflowScale);
        targetCtx.translate(-word.centerX, -word.centerY);
      }

      // THIS WORD'S OWN LOOK (V2.9.17): its stretch (about its centre — its
      // slot was measured stretched), its letter spacing, and its background
      // box/pill behind the glyphs. All inside the word's own transforms, so
      // they move, turn and animate with it.
      const ownLook = word.stretchX || word.letterSpacingPx != null || word.wordBox;
      const wordSpacingLetters = word.letterSpacingPx ?? letterSpacingPx;
      // In the stretched space the glyphs span the unstretched width.
      const glyphWord = word.stretchX ? { ...word, x: word.centerX - word.width / word.stretchX / 2, width: word.width / word.stretchX } : word;
      if (ownLook) {
        targetCtx.save();
        if (word.stretchX) {
          targetCtx.translate(word.centerX, word.centerY);
          targetCtx.scale(word.stretchX, 1);
          targetCtx.translate(-word.centerX, -word.centerY);
        }
        if (word.letterSpacingPx != null) applyLetterSpacing(targetCtx, word.letterSpacingPx);
        if (word.wordBox) {
          withCurveFrame(targetCtx, curve, word, curveOpts, () => paintWordBox(targetCtx, glyphWord, fontSizePx));
        }
      }

      // A keyword-driven word carries its own outline/shadow/fontSize (see
      // computeSentenceLines's keywordDriven branch) whenever it opts into
      // the keyword tier's "soft emphasis" (shadowByDefault/outlineByDefault
      // — see resolveWordStyleMetadata); every other word (including every
      // word of a non-keyword-driven preset) falls back to the frame-level
      // Shadow/Outline slider values exactly as before this feature existed.
      // Centred text with letter spacing is drawn with a trailing gap after
      // its last glyph; shifting by half of it centres the visible glyphs on
      // the word's own centre (a no-op without letter spacing).
      const textStyle = {
        font: word.font,
        color: word.color,
        gradient: word.gradient ? { colors: word.gradient, x0: glyphWord.x, x1: glyphWord.x + glyphWord.width } : null,
        scale: word.scale,
        syntheticBold: word.syntheticBold,
        // Either the BLOCK-level value (params.italic/params.underline, used
        // by text elements — see computeSentenceLines's blockSyntheticItalic/
        // blockUnderline) or a per-word override on top of it (see
        // applyWordStyleOverride). Both unset for any caption nobody has
        // styled, so this stays a no-op there.
        syntheticItalic: word.syntheticItalic,
        underline: word.underline,
        fontSizePx: word.ownFontSizePx ?? fontSizePx,
        outlineWidthPx: word.outlineWidthPx ?? outlineWidthPx,
        outlineColor: word.outlineColor ?? outlineColor,
        hasShadow: word.hasShadow ?? hasShadow,
        shadowBlurPx: word.shadowBlurPx ?? shadowBlurPx,
        shadowOffsetXPx: word.shadowOffsetXPx ?? shadowOffsetXPx,
        shadowOffsetYPx: word.shadowOffsetYPx ?? shadowOffsetYPx,
        shadowColor: word.shadowColor ?? shadowColor
      };

      // LETTER BY LETTER (V2.6.1): while a letter style is moving this word,
      // each letter is drawn on its own, at exactly the place it has in the
      // whole word, with its own motion; at rest the word is drawn whole.
      const letters = styled && (word.scale || 1) === 1 && textMotionHasLetters(motionParams.textMotion)
        ? evaluateTextMotionLetters(motionParams.textMotion, sourceWord, word.originalIndex, activePhrase, currentTime, word.text)
        : null;
      // KEYWORD MARKS (V2.6.4): a keyword's underline / circle / box / arrow
      // draws itself on as the word is said — inside the word's own transform,
      // so it moves with it; a highlighter goes behind the text, the rest over.
      const markId = sourceWord ? wordMark(params, sourceWord) : null;
      const markParams = markId ? { ...params, keywordMark: markId } : null;
      const mark = markParams
        ? { box: { x: glyphWord.x, y: word.y, width: glyphWord.width, height: word.height }, baselineY: word.baselineY, fontSizePx: word.ownFontSizePx ?? fontSizePx, seed: `mark-${sourceWord.wordIndex}`, progress: keywordMarkProgress(sourceWord, currentTime) }
        : null;
      if (mark && keywordMarkIsBehind(markParams)) withCurveFrame(targetCtx, curve, word, curveOpts, () => drawKeywordMark(targetCtx, markParams, mark));
      if (curve) paintCurvedWord(targetCtx, glyphWord, curve, letters?.active ? letters.letters : null, textStyle, curveOpts, fontSizePx);
      else if (letters?.active) paintLetters(targetCtx, glyphWord, letters.letters, textStyle, fontSizePx);
      else paintText(targetCtx, word.text, word.centerX + (wordSpacingLetters * (word.scale || 1)) / 2, word.baselineY, textStyle);
      if (mark && !keywordMarkIsBehind(markParams)) withCurveFrame(targetCtx, curve, word, curveOpts, () => drawKeywordMark(targetCtx, markParams, mark));
      // KEYWORD ICONS (V2.8.5): an icon pops in beside the keyword as it is
      // said, in the word's own colour, moving with it.
      const iconName = resolveKeywordIcon(params, sourceWord, rawOverride);
      if (iconName) withCurveFrame(targetCtx, curve, word, curveOpts, () => {
        drawKeywordIcon(targetCtx, params, {
          name: iconName,
          box: { x: glyphWord.x, y: word.y, width: glyphWord.width, height: word.height },
          fontSizePx: word.ownFontSizePx ?? fontSizePx,
          colour: textStyle.color,
          progress: keywordIconProgress(sourceWord, currentTime),
          makePath: makeIconPath
        });
      });

      if (ownLook) targetCtx.restore();
      if (reflowing) targetCtx.restore();
      if (moving) targetCtx.restore();
      if (override) targetCtx.restore();
      });
    });
  });

  targetCtx.restore();
}

/** Whether a word is drawn on this pass: the words behind someone have one of their own (`params.captionDepth`). */
function wordPathInPass(params, path) {
  if (path && !path.shown) return false;
  return !params.captionDepth || !!path?.behind === (params.captionDepth === 'behind');
}

/** A laid-out word with its own move and size counted in: where `draw` really puts it. */
function whereDrawn(params, source, box, currentTime, canvasWidth) {
  const own = resolveWordOverrideAtTime(params, source?.wordIndex, currentTime);
  return {
    ...box,
    centerX: box.centerX + wordOffsetToCanvasPx(own?.offsetXPx || 0, canvasWidth),
    centerY: box.centerY + wordOffsetToCanvasPx(own?.offsetYPx || 0, canvasWidth),
    grow: own?.fontScale || 1
  };
}

/**
 * Draws a word where its journey has it (V2.9.147, shared/wordPath.js):
 * carried from its own place, leaning a little into the way it is going, and
 * while it is fast, streaked along its line as a camera would see it. The
 * streak is the word itself, drawn once and laid down evenly along the way it
 * came. `draw(ctx)` paints the word at its own place.
 */
function paintOnPath(ctx, path, word, canvasWidth, createOffscreenCanvas, draw) {
  if (!path) { draw(ctx); return; }
  const dx = wordOffsetToCanvasPx(path.x, canvasWidth);
  const dy = wordOffsetToCanvasPx(path.y, canvasWidth);
  const trailX = wordOffsetToCanvasPx(path.trail.x, canvasWidth);
  const trailY = wordOffsetToCanvasPx(path.trail.y, canvasWidth);
  const trail = Math.hypot(trailX, trailY);
  const carried = (c, x, y) => {
    c.translate(word.centerX + x, word.centerY + y);
    if (path.lean) c.rotate((path.lean * Math.PI) / 180);
    c.translate(-word.centerX, -word.centerY);
  };
  ctx.save();
  ctx.globalAlpha *= path.alpha;
  if (trail < word.fontSizePx * 0.12 || !createOffscreenCanvas) {
    carried(ctx, dx, dy);
    draw(ctx);
    ctx.restore();
    return;
  }
  // The word alone, with room for its outline, shadow, mark and icon.
  const half = Math.ceil((Math.hypot(word.width, word.height) / 2) * Math.max(1, word.grow) + word.fontSizePx * 1.6);
  const still = createOffscreenCanvas(half * 2, half * 2);
  const sc = still.getContext('2d');
  sc.textBaseline = ctx.textBaseline;
  if (ctx.letterSpacing !== undefined) sc.letterSpacing = ctx.letterSpacing;
  sc.translate(half - word.centerX, half - word.centerY);
  carried(sc, 0, 0);
  draw(sc);
  const copies = Math.min(20, Math.max(3, Math.ceil(trail / (word.fontSizePx * 0.06))));
  const w = half * 2 + Math.ceil(Math.abs(trailX));
  const h = half * 2 + Math.ceil(Math.abs(trailY));
  const streak = createOffscreenCanvas(w, h);
  const st = streak.getContext('2d');
  st.globalCompositeOperation = 'lighter';
  st.globalAlpha = 1 / copies;
  const left = Math.max(0, trailX);
  const top = Math.max(0, trailY);
  for (let i = 0; i < copies; i++) {
    const k = i / (copies - 1);
    st.drawImage(still, left - trailX * k, top - trailY * k);
  }
  ctx.drawImage(streak, word.centerX + dx - half - left, word.centerY + dy - half - top);
  ctx.restore();
}

/**
 * A soft word, or one soft letter, blurs only the part of the frame it can
 * reach (shared/blurClip.js): the word with room for its marks and icon.
 */
function softWordClip(ctx, word, blurPx, sizePx, shadow) {
  const grow = Math.max(1, word.scale || 1);
  const w = word.width * grow;
  const h = word.height * grow;
  clipForBlur(ctx, { x: word.centerX - w / 2, y: word.y + word.height / 2 - h / 2, w, h }, blurPx, {
    room: sizePx * 3, shadowPx: shadowReach(shadow.shadowBlurPx, shadow.shadowOffsetXPx, shadow.shadowOffsetYPx)
  });
}
function softLetterClip(ctx, x, baselineY, width, blurPx, style) {
  const size = style.fontSizePx * Math.max(1, style.scale || 1);
  clipForBlur(ctx, { x, y: baselineY - size, w: width, h: size }, blurPx, {
    room: size + (style.outlineWidthPx || 0), shadowPx: style.hasShadow ? shadowReach(style.shadowBlurPx, style.shadowOffsetXPx, style.shadowOffsetYPx) : 0
  });
}

/** Where on the curve a flat x of this word's line lies (shared/textCurve.js). */
function curveAt(curve, word, x, opts) {
  return curvePoint(curve, {
    s: x - (word.lineCenterX ?? opts.centerX),
    dy: 0,
    width: opts.width,
    fontSizePx: opts.fontSizePx,
    lineIndex: word.lineIndex || 0,
    lineHeightPx: opts.lineHeightPx
  });
}

/**
 * Draws `draw` (something laid out flat around this word — its background,
 * mark or icon) moved and turned onto the curve at the word's centre. Flat
 * text just draws.
 */
function withCurveFrame(ctx, curve, word, opts, draw) {
  if (!curve) { draw(); return; }
  const p = curveAt(curve, word, word.centerX, opts);
  ctx.save();
  ctx.translate((word.lineCenterX ?? opts.centerX) + p.x, word.baselineY + p.y);
  ctx.rotate(p.angle);
  ctx.translate(-word.centerX, -word.baselineY);
  draw();
  ctx.restore();
}

/**
 * A word on a curve (V2.9.19): each letter at its place on the curve, turned
 * to follow it — and, while a letter style is moving the word, with its own
 * motion on top (`letters`, as paintLetters takes them).
 */
function paintCurvedWord(ctx, word, curve, letters, textStyle, opts, unitPx) {
  const chars = Array.from(word.text);
  ctx.save();
  setCanvasFont(ctx, word.font);
  const lefts = chars.map((_, i) => word.x + ctx.measureText(chars.slice(0, i).join('')).width);
  ctx.restore();
  chars.forEach((char, i) => {
    if (!char.trim()) return;
    const { delta, glyph } = letters?.[i] || {};
    if (letters && (!delta || delta.opacity <= 0)) return;
    const right = i + 1 < chars.length ? lefts[i + 1] : word.x + word.width;
    const middle = (lefts[i] + right) / 2;
    const p = curveAt(curve, word, middle, opts);
    ctx.save();
    ctx.translate((word.lineCenterX ?? opts.centerX) + p.x, word.baselineY + p.y);
    ctx.rotate(p.angle);
    // One letter at a time: no trailing letter spacing to centre around.
    applyLetterSpacing(ctx, 0);
    if (delta) {
      applyMotionTransform(ctx, delta, 0, -unitPx * 0.35, unitPx);
      ctx.globalAlpha *= Math.min(1, delta.opacity);
      if (delta.blur > 0) {
        ctx.filter = `blur(${(delta.blur * unitPx).toFixed(2)}px)`;
        softLetterClip(ctx, -(right - lefts[i]) / 2, 0, right - lefts[i], delta.blur * unitPx, textStyle);
      }
    }
    paintText(ctx, glyph ?? char, 0, 0, { ...textStyle, underline: false });
    ctx.restore();
  });
}

/**
 * A word drawn letter by letter (V2.6.1, letter text motion styles). Each
 * letter sits where it does in the whole word — its left edge is the width
 * of the word up to it, measured with the word's own font and letter
 * spacing, so kerning and spacing match the word drawn whole — and moves by
 * its own delta about its own centre (offsets and blur in font sizes). A
 * letter may be drawn as another glyph (Decode's scrambling).
 */
function paintLetters(ctx, word, letters, textStyle, unitPx) {
  const chars = Array.from(word.text);
  ctx.save();
  setCanvasFont(ctx, word.font);
  const lefts = chars.map((_, i) => word.x + ctx.measureText(chars.slice(0, i).join('')).width);
  ctx.restore();
  chars.forEach((char, i) => {
    const { delta, glyph } = letters[i] || {};
    if (!delta || delta.opacity <= 0 || !char.trim()) return;
    const left = lefts[i];
    const right = i + 1 < chars.length ? lefts[i + 1] : word.x + word.width;
    const pivotX = (left + right) / 2;
    ctx.save();
    applyMotionTransform(ctx, delta, pivotX, word.centerY, unitPx);
    ctx.globalAlpha *= Math.min(1, delta.opacity);
    if (delta.blur > 0) {
      ctx.filter = `blur(${(delta.blur * unitPx).toFixed(2)}px)`;
      softLetterClip(ctx, left, word.baselineY, right - left, delta.blur * unitPx, textStyle);
    }
    paintText(ctx, glyph ?? char, left, word.baselineY, { ...textStyle, textAlign: 'left', underline: false });
    ctx.restore();
  });
}

function renderResolvedFrame(ctx, { canvasWidth, canvasHeight, activePhrase, currentTime, cssConfig, params, geometry, createOffscreenCanvas, clearCanvas = true }) {
  // Clearing is caller-controlled so that SEVERAL text blocks — a caption and
  // an independently-timed text overlay, say — can be composited into one
  // frame. Each block is a separate draw with its own params/cssConfig, and
  // only the first may wipe what came before it. Defaults to true so every
  // existing single-block caller behaves exactly as it always has.
  if (clearCanvas) ctx.clearRect(0, 0, canvasWidth, canvasHeight);
  if (!activePhrase || !activePhrase.words || !activePhrase.words.length) return;

  // STYLE KEYFRAMES on individual words (a font that changes part way
  // through a caption) are resolved ONCE here, for this instant, and baked
  // into the params every path below already reads. Doing it at the single
  // point both renderers funnel through is what makes it work everywhere —
  // sentence mode, word mode and Rolling Stack — without threading a time
  // argument through every layout function. A project with no style
  // keyframes gets the very same params object back.
  params = resolveCaptionTransformsAtTime(params, currentTime);

  // SWITCHED-OFF WORDS (captionTransform.js's withoutHiddenWords) leave the
  // phrase here, at the one point both renderers share, so a hidden word is
  // gone from the preview and the export alike — and every word around it
  // keeps its own timing. All of a caption's words switched off: nothing.
  activePhrase = withoutHiddenWords(activePhrase, params);
  if (!activePhrase.words.length) return;

  const computed = computeSentenceLines(ctx, { activePhrase, currentTime, cssConfig, params, geometry });
  if (!computed) return;
  const { lines, centerX, centerY } = computed;

  const shadowMode = resolveShadowMode(params);

  // Entrance animation (shared/motion) — anchored to the whole
  // PHRASE's own [start,end), not any individual word's, so it fires once
  // when the caption block first appears, independent of animationMode's
  // per-word highlight timing. Resolves to the identity transform (no-op)
  // whenever captionAnimationType is 'none', reproducing prior output exactly.
  const anim = evaluateMotions(motionsFromParams(params), currentTime, activePhrase);

  // Phrase-level keyframed scale/opacity (see shared/captionTransform.js's
  // resolvePhraseParams / shared/keyframes.js) — composed MULTIPLICATIVELY
  // with the entrance animation's own scale/alpha, exactly like a second,
  // independent transform axis on the same whole-block target. Both default
  // to the identity (1 / 100) whenever no keyframe/override exists, so this
  // never changes output for a caption that doesn't use this feature.
  const kfScale = params.captionScaleMultiplier != null ? params.captionScaleMultiplier : 1;
  const kfOpacity = params.opacity != null ? params.opacity : 100;
  const totalScale = anim.scale * kfScale;
  const totalAlpha = anim.opacity * (kfOpacity / 100);

  const paintArgs = { lines, centerX, centerY, computed, activePhrase, params, currentTime, canvasWidth, canvasHeight, geometry, createOffscreenCanvas };

  // Unified shadow: the whole block (boxed background + every word, per-word
  // overrides/animations included) is first painted onto an offscreen canvas
  // with no per-glyph shadow, then that ONE offscreen image is drawn onto the
  // real canvas with a single drop-shadow — producing one combined
  // silhouette-shaped shadow behind the entire caption (not one blurred copy
  // per word, which would show visible gaps at larger blur radii). Same
  // technique as Rolling Stack's renderRollingStackResolvedFrame; requires
  // `createOffscreenCanvas` (supplied by the caller — this module has no DOM/
  // Node canvas-construction of its own). Falls back to the direct-paint path
  // (still shadowless, since geometry only sets hasShadow for 'individual')
  // if it isn't provided, rather than silently guessing at a shadow.
  if (shadowMode === 'unified' && createOffscreenCanvas) {
    const offscreen = createOffscreenCanvas(canvasWidth, canvasHeight);
    const offCtx = offscreen.getContext('2d');
    paintSentenceComposite(offCtx, paintArgs);

    // The offscreen canvas already contains the rotated composition (rotation
    // is baked in while painting, above) — drawImage below is a plain,
    // unrotated pixel copy, so the shadow/animation transform it casts/
    // applies is the correctly-rotated silhouette too.
    const uni = resolveUnifiedShadowParams(params);
    const textOpacity = params.textOpacity ?? 100;
    ctx.save();
    applyMotionTransform(ctx, anim, centerX, centerY, geometry.fontSizePx, kfScale);
    ctx.globalAlpha = totalAlpha;
    ctx.shadowColor = applyOpacityToColor(uni.colorHex, (uni.opacity * textOpacity) / 100);
    ctx.shadowBlur = (uni.blurAss / FONT_SIZE_ASS_SCALE) * geometry.pxScale;
    ctx.shadowOffsetX = (uni.offsetXAss / FONT_SIZE_ASS_SCALE) * geometry.pxScale;
    ctx.shadowOffsetY = (uni.offsetYAss / FONT_SIZE_ASS_SCALE) * geometry.pxScale;
    ctx.drawImage(offscreen, 0, 0);
    ctx.restore();
    return;
  }

  // SEE-THROUGH AS ONE PICTURE (V2.9.24): below full opacity the caption is
  // painted whole onto a canvas of its own and laid down once at that
  // opacity — as an editor fades a clip. Faded piece by piece, its outline
  // showed through its letters and the overlaps came out denser than asked.
  if (totalAlpha < 0.999 && createOffscreenCanvas) {
    const offscreen = createOffscreenCanvas(canvasWidth, canvasHeight);
    paintSentenceComposite(offscreen.getContext('2d'), paintArgs);
    ctx.save();
    applyMotionTransform(ctx, anim, centerX, centerY, geometry.fontSizePx, kfScale);
    ctx.globalAlpha = totalAlpha;
    ctx.drawImage(offscreen, 0, 0);
    ctx.restore();
    return;
  }

  // None/Individual shadow mode (byte-for-byte the same output as before the
  // Unified-shadow branch above existed): rotation and the phrase-level
  // entrance animation are applied directly around the live paint, no
  // offscreen composite needed since there's no single silhouette shadow to
  // cast.
  ctx.save();
  // Slide offset is applied in plain screen space, BEFORE rotation, so a
  // manually-rotated caption still slides in along a straight screen-space
  // line rather than along its own tilted axis (see this module's animation
  // integration notes).
  applyMotionTransform(ctx, anim, centerX, centerY, geometry.fontSizePx, kfScale);
  ctx.globalAlpha = totalAlpha;
  // Rotation itself is applied inside paintSentenceComposite (baked around
  // the same center point) — for a uniform scale this commutes with rotation
  // around a shared center, so applying scale here and rotation inside
  // paintSentenceComposite reproduces the prior single-combined-transform
  // output exactly.
  paintSentenceComposite(ctx, paintArgs);
  ctx.restore();
}

/**
 * Reports the sentence-mode caption block's bounding box + rotation, in the
 * SAME pixel space as canvasWidth/canvasHeight (backing-store px for
 * preview, output px for export) — no painting. The on-canvas transform
 * overlay (canvasTransform.js) divides x/y/width/height by
 * canvasWidth/cssPixelWidth (the same pxScale resolveGeometry already
 * computes) to get CSS px for positioning its DOM handles; it never computes
 * geometry a second way.
 *
 * @returns {{x:number,y:number,width:number,height:number,centerX:number,centerY:number,rotationDeg:number}|null}
 */
export function measureSentenceFrame(ctx, opts) {
  const { canvasWidth, canvasHeight, cssPixelWidth, activePhrase, currentTime, cssConfig } = opts;
  if (!activePhrase || !activePhrase.words || !activePhrase.words.length) return null;
  // Keyframed word looks at this instant, as renderResolvedFrame draws them —
  // so a word whose size or font is animated is measured (and hit) as drawn.
  const params = resolveCaptionTransformsAtTime(opts.params, currentTime);
  const geometry = resolveGeometry(cssConfig, params, canvasWidth, canvasHeight, cssPixelWidth);
  const computed = computeSentenceLines(ctx, { activePhrase, currentTime, cssConfig, params, geometry });
  if (!computed) return null;
  // Per-word rects, in the same pre-rotation local coordinate space as the
  // block box below — see src/js/components/canvasTransform.js's word hit
  // testing, which resolves a click to one of these instead of always the
  // whole block. wordIndex is the word's stable, text-edit-proof identity
  // (its position in the ENTIRE flat transcript — see
  // shared/captionTransform.js's getWordTransformKey), not its position
  // within this one phrase/line.
  const s = geometry.stretchX || 1;
  // Curved (V2.9.19): each word's box is the bounds of its curved shape, and
  // the block's the bounds of them all — so selecting and clicking follow the curve.
  const curve = resolveTextCurve(params, currentTime, activePhrase);
  const curveOpts = { width: computed.blockWidth, fontSizePx: geometry.fontSizePx, lineHeightPx: geometry.lineHeightPx, centerX: computed.centerX };
  const onCurve = (w, rect) => {
    if (!curve) return rect;
    const pts = [[rect.x, rect.y], [rect.x + rect.width, rect.y], [rect.x, rect.y + rect.height], [rect.x + rect.width, rect.y + rect.height], [rect.x + rect.width / 2, rect.y]].map(([x, y]) => {
      const q = curvePoint(curve, { s: x - (w.lineCenterX ?? computed.centerX), dy: y - w.baselineY, width: curveOpts.width, fontSizePx: curveOpts.fontSizePx, lineIndex: w.lineIndex || 0, lineHeightPx: curveOpts.lineHeightPx });
      return [(w.lineCenterX ?? computed.centerX) + q.x, w.baselineY + q.y];
    });
    const xs = pts.map((pt) => pt[0]);
    const ys = pts.map((pt) => pt[1]);
    return { ...rect, x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
  };
  const words = computed.lines.flatMap((line) =>
    line.words.filter((w) => w.visible !== false).map((w) => stretchRect(onCurve(w, {
      wordIndex: activePhrase.words[w.originalIndex]?.wordIndex,
      // isKeyword: needed by the on-canvas keyword scope UI (see
      // src/js/components/canvasTransform.js) — read straight off the
      // source word, same indirection as wordIndex above.
      isKeyword: !!activePhrase.words[w.originalIndex]?.isKeyword,
      // The scale already baked into this rect's width (1 when none). The
      // selection overlay applies a word's scale on top of its rect, so it
      // needs this to avoid counting the same scale twice.
      layoutScale: w.layoutScale || 1,
      x: w.x,
      y: w.y,
      width: w.width,
      height: w.height
    }), computed.centerX, s))
  );
  // Boxed background (e.g. Boxed Black): report the PADDED box — the same
  // one fillBoxBackground draws and the user actually sees — so the
  // selection overlay covers the visible box, not just the unpadded text.
  // Per-word rects above stay unpadded (real glyph positions for hit-testing).
  const outerRect = curve && words.length
    ? (() => {
      const x0 = Math.min(...words.map((w) => w.x)); const y0 = Math.min(...words.map((w) => w.y));
      const x1 = Math.max(...words.map((w) => w.x + w.width)); const y1 = Math.max(...words.map((w) => w.y + w.height));
      return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
    })()
    : stretchRect(getBoxFillRect(
      { x: computed.centerX - computed.blockWidth / 2, y: computed.blockTop, width: computed.blockWidth, height: computed.totalHeight },
      geometry
    ), computed.centerX, s);
  return {
    x: outerRect.x,
    y: outerRect.y,
    width: outerRect.width,
    height: outerRect.height,
    centerX: curve ? outerRect.x + outerRect.width / 2 : computed.centerX,
    centerY: curve ? outerRect.y + outerRect.height / 2 : computed.centerY,
    rotationDeg: geometry.rotationDeg,
    // The ON-SCREEN CSS mapping, NOT the authored pxScale — this box is
    // consumed by the DOM overlay (src/js/components/canvasTransform.js),
    // which needs "canvas px per CSS px" to place its selection box and
    // handles. Deliberately a DIFFERENT name from geometry.pxScale: the two
    // are different numbers, and one px-scale name carrying two meanings is
    // exactly what silently broke preview/export parity before.
    cssPxScale: geometry.cssPxScale,
    words
  };
}

/**
 * Low-level paint step for one run of text at one point: outline (if any) +
 * synthetic-bold embolden (if any, see needsSyntheticBold) + fill, with an
 * optional drop-shadow applied to whichever pass paints first (so it reads
 * as one shadow behind the glyph's full rendered shape, matching a single
 * CSS text-shadow layer). Shared by the sentence-mode word loop above and
 * the Rolling Stack line loop below — this is the one place glyphs actually
 * get painted, so the two layouts can never visually diverge in HOW a piece
 * of text is drawn, only in where.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} text
 * @param {number} x - Anchor x per ctx.textAlign (set by the caller via `font`'s caller — textAlign itself is set here to 'center').
 * @param {number} y - Baseline y.
 * @param {object} style - { font, color, scale, syntheticBold, fontSizePx, outlineWidthPx, outlineColor, hasShadow, shadowBlurPx, shadowOffsetXPx, shadowOffsetYPx, shadowColor, textAlign? }
 */
// Synthetic oblique slant, as a canvas horizontal-skew factor (~12deg).
// Negative because canvas y grows DOWNWARD: a glyph's top sits at a smaller
// y than its baseline, so a negative skew is what pushes that top to the
// RIGHT, producing a forward lean rather than a backward one.
const SYNTHETIC_ITALIC_SKEW = -0.21;
// Underline geometry, both as a fraction of the glyph's own font size so an
// underline scales with the word rather than needing its own control.
const UNDERLINE_THICKNESS_RATIO = 0.06;
const UNDERLINE_GAP_RATIO = 0.14;

function paintText(ctx, text, x, y, style) {
  const {
    font, gradient, scale = 1, syntheticBold, syntheticItalic, underline, fontSizePx,
    outlineWidthPx = 0, outlineColor, hasShadow, shadowBlurPx, shadowOffsetXPx, shadowOffsetYPx, shadowColor,
    textAlign = 'center'
  } = style;
  // Two colours run across the whole word, whichever letter of it this is.
  let { color } = style;
  if (gradient) {
    color = ctx.createLinearGradient(gradient.x0, 0, gradient.x1, 0);
    color.addColorStop(0, gradient.colors[0]);
    color.addColorStop(1, gradient.colors[1]);
  }

  ctx.save();
  setCanvasFont(ctx, font);
  ctx.textAlign = textAlign;

  if (scale !== 1) {
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.translate(-x, -y);
  }

  // Stand-in italic for a font with no real italic face bundled (see
  // resolveFontFace / shared/fontRegistry.js) — the same "synthesize what the
  // family doesn't ship" approach syntheticBold already takes below, skewed
  // around this word's own baseline anchor so it leans in place instead of
  // drifting sideways.
  if (syntheticItalic) {
    ctx.translate(x, y);
    ctx.transform(1, 0, SYNTHETIC_ITALIC_SKEW, 1, 0, 0);
    ctx.translate(-x, -y);
  }

  const applyShadow = () => {
    if (!hasShadow) return;
    ctx.shadowColor = shadowColor;
    ctx.shadowBlur = shadowBlurPx;
    ctx.shadowOffsetX = shadowOffsetXPx;
    ctx.shadowOffsetY = shadowOffsetYPx;
  };
  const clearShadow = () => { ctx.shadowColor = 'transparent'; };
  // See needsSyntheticBold's doc comment: an explicit stand-in stroke (in
  // the text's own fill color, drawn UNDER the fill) for a bold weight this
  // font has no real bold file for — thin enough to thicken the glyph
  // rather than distort it, same technique browsers use internally.
  const emboldenWidthPx = syntheticBold ? fontSizePx * 0.04 : 0;

  // Canvas2D has no text-decoration, so an underline is a drawn bar. It is
  // painted inside the SAME transform (and the same outline/shadow passes)
  // as the glyphs, so it inherits this word's scale, rotation and slant
  // automatically instead of needing its own geometry.
  const underlineRect = () => {
    const width = ctx.measureText(text).width;
    const left = textAlign === 'left' ? x : textAlign === 'right' ? x - width : x - width / 2;
    return { left, top: y + fontSizePx * UNDERLINE_GAP_RATIO, width, height: Math.max(1, fontSizePx * UNDERLINE_THICKNESS_RATIO) };
  };

  if (outlineWidthPx > 0) {
    applyShadow();
    ctx.lineWidth = outlineWidthPx;
    ctx.strokeStyle = outlineColor;
    ctx.strokeText(text, x, y);
    if (underline) {
      const r = underlineRect();
      ctx.strokeRect(r.left, r.top, r.width, r.height);
    }
    clearShadow();
    if (emboldenWidthPx > 0) {
      ctx.lineWidth = emboldenWidthPx;
      ctx.strokeStyle = color;
      ctx.strokeText(text, x, y);
    }
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
    if (underline) {
      const r = underlineRect();
      ctx.fillRect(r.left, r.top, r.width, r.height);
    }
  } else {
    applyShadow();
    if (emboldenWidthPx > 0) {
      ctx.lineWidth = emboldenWidthPx;
      ctx.strokeStyle = color;
      ctx.strokeText(text, x, y);
      clearShadow();
    }
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
    if (underline) {
      const r = underlineRect();
      ctx.fillRect(r.left, r.top, r.width, r.height);
    }
    clearShadow();
  }

  ctx.restore();
}

/**
 * Draws one caption frame into a browser <canvas>'s 2D context, in that
 * canvas's own on-screen pixel space (see resolveGeometry).
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} opts
 * @param {number} opts.canvasWidth - Backing-store pixel width (device pixels).
 * @param {number} opts.canvasHeight - Backing-store pixel height (device pixels).
 * @param {number} opts.cssPixelWidth - The canvas element's on-screen CSS width (for devicePixelRatio scaling).
 * @param {object} opts.activePhrase - { words: [{word|text, start, end, isKeyword?}], breakAfterIndices? }
 * @param {number} opts.currentTime - Seconds, same clock as word.start/end.
 * @param {object} opts.cssConfig - Result of getCSSPreviewFromConfig(params).
 * @param {object} opts.params - The same raw params object passed into getCSSPreviewFromConfig.
 * @param {(w:number,h:number)=>*} [opts.createOffscreenCanvas] - Required for Unified shadow mode; see renderResolvedFrame/paintSentenceComposite.
 */
export function drawCaptionFrame(ctx, opts) {
  const { canvasWidth, canvasHeight, activePhrase, currentTime, cssConfig, params, cssPixelWidth, createOffscreenCanvas, clearCanvas } = opts;
  const geometry = resolveGeometry(cssConfig, params, canvasWidth, canvasHeight, cssPixelWidth);
  renderResolvedFrame(ctx, { canvasWidth, canvasHeight, activePhrase, currentTime, cssConfig, params, geometry, createOffscreenCanvas, clearCanvas });
}

/**
 * CAPTIONS IN 3D (V2.9.18, shared/transform3d.js): a caption tilted, turned or
 * pushed back — every caption (params.captionTransform3d) or one
 * (its captionTransforms entry's transform3d, tilts keyframed; resolvePhraseParams).
 * Drawn flat exactly as always, then projected about the caption's own box —
 * the same steps a text element in 3D takes, in the preview and the export.
 * `draw` is one of the caption draw calls and `measure` its matching measure.
 * Returns the projection (null when flat), so the selection box can follow it.
 */
export function drawCaptionWith3d(ctx, opts, draw, measure) {
  const t3d = resolveTransform3d(opts.params?.captionTransform3d);
  if (!t3d || !opts.createOffscreenCanvas) {
    draw(ctx, opts);
    return null;
  }
  if (opts.clearCanvas !== false) ctx.clearRect(0, 0, opts.canvasWidth, opts.canvasHeight);
  const box = measure(ctx, opts);
  if (!box) return null;
  const placed = { centerX: box.centerX, centerY: box.centerY, width: box.width, height: box.height, rotationDeg: box.rotationDeg || 0 };
  // Drawn as large as the tilt shows it (V2.9.78), so it stays sharp.
  return drawWithTransform3d(ctx, t3d, {
    pivot: pivotFor(t3d, placed),
    bounds: textProjectionBounds(box, opts.canvasWidth),
    canvasWidth: opts.canvasWidth,
    canvasHeight: opts.canvasHeight,
    createOffscreenCanvas: opts.createOffscreenCanvas,
    scalable: true
  }, (c, k) => draw(c, textOptsAtScale({ ...opts, clearCanvas: false }, k)));
}

/**
 * Draws one caption frame for server-side export. Uses the exact same
 * resolveGeometry() as drawCaptionFrame, evaluated at the phone-frame's fixed
 * on-screen width (PHONE_FRAME_CSS_WIDTH) instead of a live DOM measurement —
 * see this module's doc comment for why that (not the ASS/libass design
 * canvas) is the correct reference for a preset the graphics renderer now
 * owns end-to-end. Use this instead of drawCaptionFrame whenever ctx is NOT a
 * live browser <canvas> tied to an on-screen preview box.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} opts
 * @param {number} opts.canvasWidth - Output video's pixel width.
 * @param {number} opts.canvasHeight - Output video's pixel height.
 * @param {object} opts.activePhrase
 * @param {number} opts.currentTime
 * @param {object} opts.cssConfig - Result of getCSSPreviewFromConfig(params).
 * @param {object} opts.params
 * @param {(w:number,h:number)=>*} [opts.createOffscreenCanvas] - Required for Unified shadow mode; see renderResolvedFrame/paintSentenceComposite.
 */
export function drawCaptionFrameForExport(ctx, opts) {
  const { canvasWidth, canvasHeight, activePhrase, currentTime, cssConfig, params, createOffscreenCanvas, clearCanvas } = opts;
  const geometry = resolveGeometry(cssConfig, params, canvasWidth, canvasHeight, PHONE_FRAME_CSS_WIDTH);
  renderResolvedFrame(ctx, { canvasWidth, canvasHeight, activePhrase, currentTime, cssConfig, params, geometry, createOffscreenCanvas, clearCanvas });
}

/**
 * Export counterpart of measureSentenceFrame — the same box, at the
 * phone-frame reference width drawCaptionFrameForExport draws at (so a text
 * element's 3D pivot, shared/transform3d.js, sits where the preview's does).
 */
export function measureSentenceFrameForExport(ctx, opts) {
  return measureSentenceFrame(ctx, { ...opts, cssPixelWidth: PHONE_FRAME_CSS_WIDTH });
}

/* =========================================================================
 * ROLLING STACK
 *
 * A compact, bounded composition — not independently-positioned text boxes.
 * Callers resolve WHICH chunks are on screen (shared/rollingStack.js's
 * resolveRollingStackWindow/buildRollingStackWindowSlices — Active-Word
 * Selection) and pass that array in as `windowChunks` (oldest chunk first,
 * the currently-active chunk last); everything below is purely Layout +
 * Graphics: measure each chunk's own typography, size the shared invisible
 * container to fit the widest line, stack lines inside it, paint.
 *
 * Typography per chunk comes from resolveWordStyleMetadata — the SAME
 * function every keyword-driven preset's normal/keyword styling already
 * resolves through — so normal vs keyword font/size/color/shadow/outline
 * stay fully configurable via the existing style controls; nothing about a
 * specific font pairing is hard-coded here (see this module's SCOPE note).
 *
 * No animation: metadata.animation (a transient "pop" scale some keyword
 * tiers configure) is deliberately never read below — only the STATIC
 * fontScale (the real, permanent "keyword is bigger" ratio) is applied.
 * ======================================================================= */

// Fixed "soft emphasis" shadow/outline for a keyword tier that opts into
// them (tier.hasShadow/hasOutline) — same constants
// buildKeywordShadowMetadata/buildKeywordOutlineMetadata in
// captionConfig.js encode (assDepth 3 / assWidth 3, ASS-canvas-domain,
// converted the same way every other ASS-domain number in this file is:
// divide by FONT_SIZE_ASS_SCALE for the CSS-px equivalent, then by pxScale
// for the caller's actual canvas). Re-declared here rather than imported
// because captionConfig.js's versions build CSS strings, not raw numbers.
const KEYWORD_EMPHASIS_ASS_DEPTH = 3;
const KEYWORD_EMPHASIS_BLUR_RATIO = 1.3; // matches buildKeywordShadowMetadata's own blur-vs-depth ratio
const KEYWORD_EMPHASIS_SHADOW_COLOR = 'rgba(0, 0, 0, 0.45)';
const KEYWORD_EMPHASIS_OUTLINE_COLOR = '#000000';

// Vertical gap between stacked layers and horizontal padding for the
// implicit safe area, both expressed as a fraction of the BASE (normal-word)
// font size — mirrors the previous CSS renderer's `gap: 0.15em`, which was
// relative to the container's own (base) font-size.
const ROLLING_STACK_LAYER_GAP_RATIO = 0.15;

/**
 * Resolves one chunk's full draw spec: text, font, size, color, shadow,
 * outline — everything paintText() needs — via resolveWordStyleMetadata,
 * exactly like a keyword-driven sentence-mode preset resolves a single
 * word's style, just applied to a chunk's joined text instead.
 *
 * Shadow/outline precedence matches the CSS/ASS sentence-mode renderer
 * exactly: the keyword tier's own fixed "soft emphasis" shadow/outline
 * (opt-in per preset/user via shadowByDefault/outlineByDefault or the
 * Keyword Shadow/Outline toggles — see resolveWordStyleMetadata) OVERRIDES
 * the real shadow/outline for that one chunk when present; every other
 * chunk uses the real, user-configurable Shadow/Outline sliders
 * (geometry.hasShadow/outlineWidthPx etc., resolved once for the whole
 * frame in resolveGeometry) — never a fixed value. This is what actually
 * wires the Shadow Mode/Size/Color/Offset controls into Rolling Stack;
 * emphasisOffsetPx below is ONLY the small fixed keyword-emphasis effect,
 * not a substitute for those controls.
 */
function resolveRollingStackChunkSpec(chunk, isCurrent, cssConfig, params, geometry) {
  const profile = cssConfig.profile;
  // Same block-level typeface overrides computeSentenceLines resolves — see
  // its doc comment. Rolling Stack has to read them too, or the three
  // controls would silently do nothing in one caption mode out of three.
  const blockFontWeight = cssConfig.text?.fontWeight || profile.fontWeight;
  const blockSyntheticItalic = !!cssConfig.text?.syntheticItalic;
  const blockUnderline = !!cssConfig.text?.underline;
  const keywordsEnabled = !!params.enableKeywordHighlighting && params.enableKeywordHighlighting !== 'false';
  const activeHighlight = cssConfig.highlightColor || '#FEF08A';
  const inactiveColor = cssConfig.inactiveColor || '#FFFFFF';

  const caseForChunk = resolveWordTextCase(chunk.type === 'keyword', keywordsEnabled, params.textCase, cssConfig.keywordTextCase);
  const text = applyCaseTransform(chunkRawText(chunk), caseForChunk, chunk.words?.[0]?.sentenceStart ?? true);

  const metadata = resolveWordStyleMetadata(
    { isKeyword: chunk.type === 'keyword' },
    {
      keywordStyleConfig: cssConfig.keywordStyleConfig,
      keywordsEnabled,
      activeHighlightEnabled: cssConfig.activeHighlightEnabled,
      isWordActive: isCurrent,
      mode: 'karaoke', // never 'pop' — see this section's "No animation" note; metadata.animation is never read below regardless
      activeHighlightColorHex: activeHighlight,
      inactiveColorHex: inactiveColor,
      baseFontFamily: cssConfig.baseFontFamily ?? profile.fontFamily,
      baseFontWeight: blockFontWeight
    }
  );

  // Matches the CSS Rolling Stack renderer's own opacity composition exactly
  // (see preview.js's buildRollingStackLineElement): global text opacity only
  // ever applies to keyword chunks, composed with the dedicated Keyword
  // Opacity control; normal chunks are unaffected by either.
  const opacity = metadata.isKeyword
    ? (params.textOpacity ?? 100) * (cssConfig.keywordStyleConfig.opacity ?? 100) / 100
    : 100;

  const fontFamily = (metadata.fontFamily || profile.fontFamily || 'Poppins').toString();
  const fontWeight = metadata.fontWeight || blockFontWeight;
  const fontSizePx = geometry.fontSizePx * (metadata.fontScale || 1);

  const emphasisOffsetPx = (KEYWORD_EMPHASIS_ASS_DEPTH / FONT_SIZE_ASS_SCALE) * geometry.pxScale;

  const useEmphasisOutline = !!metadata.outline;
  const useEmphasisShadow = !!metadata.shadow;

  return {
    text,
    fontSizePx,
    font: buildFontString({ fontFamily, fontWeight, italic: metadata.italic, fontSizePx }),
    syntheticItalic: blockSyntheticItalic,
    underline: blockUnderline,
    color: applyOpacityToColor(metadata.colorHex, opacity),
    // Registry DISPLAY name + weight this chunk resolved to, so a per-word
    // style override that only changes (say) italic still resolves against
    // the font the chunk was already using — see applyWordStyleOverride.
    baseFontDisplayName: metadata.isKeyword
      ? (params.keywordFont || profile.keywordStyle?.fontFamily || params.fontFamily)
      : params.fontFamily,
    baseFontWeight: fontWeight,
    syntheticBold: needsSyntheticBold(fontFamily, parseInt(fontWeight, 10) || 0),
    outlineWidthPx: useEmphasisOutline ? emphasisOffsetPx : geometry.outlineWidthPx,
    outlineColor: useEmphasisOutline ? KEYWORD_EMPHASIS_OUTLINE_COLOR : geometry.outlineColor,
    // geometry.hasShadow already reflects the real Shadow Mode (only true
    // when Individual mode + Shadow Size > 0 — see resolveGeometry) so this
    // naturally stays off in Unified/None mode unless the keyword-emphasis
    // override kicks in; Unified mode's own whole-composition shadow is
    // applied separately, once, by renderRollingStackResolvedFrame.
    hasShadow: useEmphasisShadow || geometry.hasShadow,
    shadowBlurPx: useEmphasisShadow ? emphasisOffsetPx * KEYWORD_EMPHASIS_BLUR_RATIO : geometry.shadowBlurPx,
    shadowOffsetXPx: useEmphasisShadow ? emphasisOffsetPx : geometry.shadowOffsetXPx,
    shadowOffsetYPx: useEmphasisShadow ? emphasisOffsetPx : geometry.shadowOffsetYPx,
    shadowColor: useEmphasisShadow ? KEYWORD_EMPHASIS_SHADOW_COLOR : geometry.shadowColor
  };
}

/**
 * Resolves each word of a chunk to its OWN paint spec, for the case where
 * some word in that chunk carries a per-word style override.
 *
 * A Rolling Stack chunk joins consecutive same-kind words into one painted
 * line sharing one style (see buildRollingStackChunks). That's still the
 * right LAYOUT unit — a chunk is one line in the stack — but it stops being
 * the right STYLE unit the moment a single word inside it is restyled, since
 * a differently-sized or differently-fonted word changes how wide the line
 * is and where every word after it sits.
 *
 * Returns `null` when no word in the chunk has a style override, so the
 * overwhelmingly common case keeps taking the original single-measure,
 * single-fillText path and is byte-for-byte unchanged by this feature.
 *
 * @returns {{units: object[], totalWidth: number}|null}
 */
function buildChunkWordStyleUnits(ctx, spec, chunk, params, geometry) {
  const rawWords = chunk?.words || [];
  if (!rawWords.length) return null;
  if (!rawWords.some((w) => resolveWordStyleOverride(params, w.wordIndex))) return null;

  // spec.text is the chunk's already case-transformed joined text, always
  // joined with a single space (chunkRawText), so splitting recovers each
  // word's on-screen form without re-deriving the case transform.
  const displayWords = spec.text.split(' ');

  const units = rawWords.map((w, i) => {
    const override = resolveWordStyleOverride(params, w.wordIndex);
    // A word's own case wins here too (see computeSentenceLines).
    const text = override?.textCase
      ? applyWordOwnCase((w.word || w.text || '').trim(), override.textCase)
      : displayWords[i] ?? (w.word || w.text || '').trim();
    const style = applyWordStyleOverride(spec, override, geometry, spec.fontSizePx);
    setCanvasFont(ctx, style.font);
    // Its own letter spacing and stretch take room in the line too (V2.9.20).
    if (style.letterSpacingPx != null) applyLetterSpacing(ctx, style.letterSpacingPx);
    const width = (ctx.measureText(text).width - (style.letterSpacingPx || 0)) * (style.stretchX || 1);
    if (style.letterSpacingPx != null) applyLetterSpacing(ctx, 0);
    return { wordIndex: w.wordIndex, text, style, width };
  });

  setCanvasFont(ctx, spec.font);
  const spaceWidth = ctx.measureText(' ').width;
  const totalWidth = units.reduce((sum, u) => sum + u.width, 0) + spaceWidth * Math.max(0, units.length - 1);

  return { units, totalWidth };
}

/**
 * Computes layout (line widths/heights, container size, per-line x/y) for a
 * window of chunks — pure math, no drawing, shared by both the direct-paint
 * path (None/Individual shadow mode) and the offscreen-composite path
 * (Unified mode, see renderRollingStackResolvedFrame).
 */
function layoutRollingStackLines(ctx, windowChunks, cssConfig, params, geometry, alignment) {
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';

  const layerGapPx = geometry.fontSizePx * ROLLING_STACK_LAYER_GAP_RATIO;

  const lines = windowChunks.map((chunk, idx) => {
    const isCurrent = idx === windowChunks.length - 1;
    const spec = resolveRollingStackChunkSpec(chunk, isCurrent, cssConfig, params, geometry);
    // Per-word styling (if any word in this chunk has been restyled) has to
    // be resolved HERE, before the width is taken: a restyled word can be a
    // different size or font, so the line's own width — which drives the
    // shared container width and therefore every line's x anchor — must be
    // the sum of the real per-word widths, not one measure of the chunk in
    // a single font.
    const styleUnits = buildChunkWordStyleUnits(ctx, spec, chunk, params, geometry);
    let width;
    if (styleUnits) {
      width = styleUnits.totalWidth;
    } else {
      setCanvasFont(ctx, spec.font);
      width = ctx.measureText(spec.text).width;
    }
    const lineHeightPx = spec.fontSizePx * (parseFloat(cssConfig.profile.lineSpacing) || 1.25);
    return { ...spec, width, lineHeightPx, chunk, styleUnits };
  });

  const containerWidth = Math.max(...lines.map((l) => l.width));
  const totalHeight = lines.reduce((sum, l) => sum + l.lineHeightPx, 0) + layerGapPx * (lines.length - 1);

  const { anchorX, anchorY, yEdge } = geometry;
  const blockTop = yEdge === 'top' ? anchorY : yEdge === 'center' ? anchorY - totalHeight / 2 : anchorY - totalHeight;

  const textAlign = alignment === 'left' || alignment === 'right' ? alignment : 'center';
  const lineX = alignment === 'left' ? anchorX - containerWidth / 2
    : alignment === 'right' ? anchorX + containerWidth / 2
    : anchorX;

  let cursorY = blockTop;
  const positionedLines = lines.map((line) => {
    const lineY = cursorY + line.lineHeightPx * 0.8; // ~baseline within the line box
    const lineTop = cursorY;
    cursorY += line.lineHeightPx + layerGapPx;
    const words = computeChunkWordRects(ctx, line, textAlign, lineX, lineTop);
    return { ...line, x: lineX, y: lineY, top: lineTop, textAlign, words };
  });

  // Horizontal bbox center is anchorX regardless of `alignment`: left/right
  // alignment offset lineX by +/- containerWidth/2 from anchorX specifically
  // so the CONTAINER (not the text-drawing anchor) stays centered on anchorX
  // — see this function's lineX branches. That's what makes a single
  // rotation-center formula correct for all three alignments.
  return {
    lines: positionedLines,
    blockWidth: containerWidth,
    blockTop,
    totalHeight,
    centerX: anchorX,
    centerY: blockTop + totalHeight / 2
  };
}

/**
 * Sub-divides one already-measured chunk line into per-word rects — a chunk
 * (shared/rollingStack.js's buildRollingStackChunks) can join several
 * consecutive same-isKeyword words into one rendered line (e.g. "came
 * together"), so word-level selection/transform (see
 * src/js/components/canvasTransform.js) needs each original word's own x
 * position within that joined text, not just the chunk's line as a whole.
 * `line.chunk.words` are the SAME word objects buildRollingStackChunks
 * grouped (each already carrying its own stable, transcript-wide
 * `wordIndex`) — line.text is that chunk's already case-transformed joined
 * text (see resolveRollingStackChunkSpec/chunkRawText, which always joins
 * with a single space), so splitting it back on spaces recovers each word's
 * on-screen text without re-deriving the case transform here.
 */
function computeChunkWordRects(ctx, line, textAlign, lineX, lineTop) {
  const rawWords = line.chunk?.words || [];
  if (!rawWords.length) return [];

  setCanvasFont(ctx, line.font);
  const displayWords = line.text.split(' ');
  const spaceWidth = ctx.measureText(' ').width;
  // When a word in this chunk carries its own style, its width was already
  // measured in ITS OWN font by buildChunkWordStyleUnits — reuse those rather
  // than re-measuring everything in the chunk's font, which would misplace
  // every word after a restyled one.
  const widths = line.styleUnits
    ? line.styleUnits.units.map((u) => u.width)
    : rawWords.map((w, i) =>
      ctx.measureText(displayWords[i] ?? (w.word || w.text || '').trim()).width
    );

  let cursor;
  if (textAlign === 'left') cursor = lineX;
  else if (textAlign === 'right') cursor = lineX - line.width;
  else cursor = lineX - line.width / 2;

  return rawWords.map((w, i) => {
    const rect = {
      wordIndex: w.wordIndex,
      // This word's own resolved paint spec, when it has been individually
      // styled — read by paintRollingStackLines instead of the chunk's.
      styleUnit: line.styleUnits ? line.styleUnits.units[i] : null,
      // isKeyword/start/end: needed by the on-canvas selection layer (keyword
      // scope UI, see src/js/components/canvasTransform.js) and by this
      // word's own per-word animation window (see paintRollingStackLines) —
      // both just read straight off the raw source word, never painted.
      isKeyword: !!w.isKeyword,
      start: w.start,
      end: w.end,
      text: displayWords[i] ?? (w.word || w.text || '').trim(),
      x: cursor,
      y: lineTop,
      width: widths[i],
      height: line.lineHeightPx
    };
    cursor += widths[i] + spaceWidth;
    return rect;
  });
}

/**
 * Keyword-only blend splits the captions into two layers that are drawn with
 * the SAME layout: params.captionWordLayer is 'keywords' for the layer that
 * gets the blend mode and 'normal' for the one that does not. Unset (every
 * caption today), every word is drawn.
 */

function paintRollingStackLines(ctx, positionedLines, params, currentTime, canvasWidth, canvasHeight, { fontSizePx = 0, windowEnd, createOffscreenCanvas = null } = {}) {
  // CURVED (V2.9.20, B1.4): the stack's lines bend along the curve, one line
  // further in each — as a sentence caption's lines do (shared/textCurve.js).
  const starts = positionedLines.flatMap((l) => (l.words || []).map((w) => w.start)).filter((t) => t != null);
  const curve = resolveTextCurve(params, currentTime, { start: starts.length ? Math.min(...starts) : 0 });
  const lineStep = positionedLines.length > 1 ? positionedLines[1].top - positionedLines[0].top : (positionedLines[0]?.lineHeightPx || fontSizePx * 1.25);
  const curveOpts = { width: Math.max(1, ...positionedLines.map((l) => l.width || 0)), fontSizePx, lineHeightPx: lineStep, centerX: positionedLines[0]?.x ?? 0 };
  positionedLines.forEach((line, lineIdx) => {
    const words = line.words || [];
    // BLEND LAYERS (V2.9.20, shared/wordBlend.js): this pass draws only the
    // words of its own blend mode — a whole line at once when all of them are.
    const inLayer = words.filter((w) => wordInLayer(params, w));
    if (words.length && !inLayer.length) return;
    // A line with nobody behind anyone is no part of that pass (shared/wordPath.js).
    const moved = words.length ? saidSpan(words) : null;
    const paths = words.map((w) => wordPathAt(params, w, moved, currentTime));
    if (params.captionDepth === 'behind' && !paths.some((p) => p?.behind)) return;
    const wholeLine = inLayer.length === words.length;
    // A word's entrance may run until the window it sits in moves on; words
    // set to enter together share their own line's start.
    const lineStarts = words.map((w) => w.start).filter((t) => t != null);
    const container = { start: lineStarts.length ? Math.min(...lineStarts) : undefined, end: windowEnd };
    // Style overrides count here too, not just transform ones: a word whose
    // only override is a different colour/font still needs its own paint
    // pass rather than the chunk's single shared one.
    const anyWordOverride = words.some((w) => hasWordOverride(params, w.wordIndex));
    // Marks and icons (the caption's on keywords, or a word's own) and a
    // curve are drawn word by word too (V2.9.20, B1.4).
    const anyMarkOrIcon = words.some((w) => wordMark(params, w) || resolveKeywordIcon(params, w, resolveWordOverride(params, w.wordIndex)));

    // Fast path: identical to the original single fillText call whenever no
    // word in this line has an active override, so ordinary Rolling Stack
    // output (the overwhelming majority of frames, including single-word
    // chunks with no override) is byte-for-byte unchanged by this feature.
    if ((!anyWordOverride && wholeLine && !anyMarkOrIcon && !curve) || !words.length) {
      paintText(ctx, line.text, line.x, line.y, line);
      return;
    }

    // This line's centre (where a curve bends it about) and its words in time.
    const lineCenterX = line.textAlign === 'left' ? line.x + line.width / 2 : line.textAlign === 'right' ? line.x - line.width / 2 : line.x;
    const lineSpan = { start: container.start, end: Math.max(...words.map((w) => w.end ?? 0)), words };

    words.forEach((word, wordIdx) => {
      if (!wordInLayer(params, word)) return;
      const path = paths[wordIdx];
      if (!wordPathInPass(params, path)) return;
      const ownSize = Math.max(fontSizePx, line.fontSizePx || 0, word.styleUnit?.style?.fontSizePx || 0);
      paintOnPath(ctx, path, path && whereDrawn(params, word, { ...word, centerX: word.x + word.width / 2, centerY: word.y + word.height / 2, fontSizePx: ownSize }, currentTime, canvasWidth), canvasWidth, createOffscreenCanvas, (ctx) => {
      const rawOverride = resolveWordOverride(params, word.wordIndex);
      // Keyframe-resolved transform fields — see the matching change in
      // sentence mode's paintSentenceComposite for the full rationale.
      const override = resolveWordOverrideAtTime(params, word.wordIndex, currentTime);
      const pivotX = word.x + word.width / 2;
      const pivotY = word.y + word.height / 2;
      if (override) {
        ctx.save();
        // Same authored-unit conversion as sentence mode's paint step above.
        ctx.translate(
          pivotX + wordOffsetToCanvasPx(override.offsetXPx, canvasWidth),
          pivotY + wordOffsetToCanvasPx(override.offsetYPx, canvasWidth)
        );
        if (override.rotationDeg) ctx.rotate((override.rotationDeg * Math.PI) / 180);
        if (override.fontScale && override.fontScale !== 1) ctx.scale(override.fontScale, override.fontScale);
        ctx.translate(-pivotX, -pivotY);
        if (override.opacity != null && override.opacity !== 100) ctx.globalAlpha *= override.opacity / 100;

        // Per-word entrance animation (keyword editing scope) — see the
        // matching addition in sentence mode's renderResolvedFrame for the
        // full rationale; anchored to this word's own [start,end).
        if (rawOverride.animationType && rawOverride.animationType !== 'none' && word.start != null && !path?.path.enters) {
          const wordMotion = evaluateMotions(motionsFromWordOverride(rawOverride), currentTime, word, container);
          applyMotionTransform(ctx, wordMotion, pivotX, pivotY, fontSizePx);
          ctx.globalAlpha *= wordMotion.opacity;
        }
      }
      // A word's OWN text motion (V2.9.20, shared/motion/wordMotion.js) — the
      // caption's style does not move Rolling Stack lines, a word's own does.
      const ownMotion = wordMotionOwn(params, word);
      const motionParams = ownMotion.textMotion || ownMotion.textMotionExit || ownMotion.textMotionLoop ? { ...params, ...ownMotion } : null;
      const textMotion = motionParams && !path?.path.enters && !(rawOverride?.animationType && rawOverride.animationType !== 'none')
        ? combineMotionDeltas(
          evaluateTextMotion(motionParams.textMotion, word, wordIdx, lineSpan, currentTime),
          evaluateTextMotionExtras(motionParams.textMotionExit, motionParams.textMotionLoop, word, wordIdx, lineSpan, currentTime)
        )
        : null;
      const moving = textMotion && !isIdentityDelta(textMotion);
      if (moving) {
        if (textMotion.opacity <= 0) { if (override) ctx.restore(); return; }
        ctx.save();
        applyMotionTransform(ctx, textMotion, pivotX, pivotY, fontSizePx);
        ctx.globalAlpha *= Math.min(1, textMotion.opacity);
        if (textMotion.blur > 0) {
          ctx.filter = `blur(${(textMotion.blur * fontSizePx).toFixed(2)}px)`;
          const look = word.styleUnit ? word.styleUnit.style : line;
          if (!curve) softWordClip(ctx, word, textMotion.blur * fontSizePx, Math.max(fontSizePx, look.ownFontSizePx || 0, look.fontSizePx || 0), look);
        }
      }

      // Same baseline y (line.y) every word in the line shared before this
      // split — only the per-word x anchor (now the word's own center,
      // textAlign forced to 'center' to match) changes. A word that has been
      // individually styled paints with its OWN resolved spec (font, colour,
      // outline, shadow, slant, underline) instead of the chunk's.
      const style = { ...(word.styleUnit ? word.styleUnit.style : line), textAlign: 'center' };
      // While said (V2.9.17): a word's own colour for its spoken moment.
      const ownStyle = resolveWordStyleOverride(params, word.wordIndex);
      if (ownStyle?.sayingColor && word.start != null && currentTime >= word.start && currentTime <= word.end) style.color = ownStyle.sayingColor;
      const size = style.ownFontSizePx ?? style.fontSizePx ?? fontSizePx;
      // The word as the curve / box / mark helpers read it.
      const placed = { ...word, centerX: pivotX, baselineY: line.y, lineCenterX, lineIndex: lineIdx, font: style.font, ownFontSizePx: size };

      // Its own stretch and letter spacing (V2.9.17), about its centre.
      ctx.save();
      if (style.stretchX) {
        ctx.translate(pivotX, pivotY);
        ctx.scale(style.stretchX, 1);
        ctx.translate(-pivotX, -pivotY);
      }
      if (style.letterSpacingPx != null) applyLetterSpacing(ctx, style.letterSpacingPx);
      const glyphWord = style.stretchX ? { ...placed, x: pivotX - word.width / style.stretchX / 2, width: word.width / style.stretchX } : placed;
      if (style.wordBox) withCurveFrame(ctx, curve, placed, curveOpts, () => paintWordBox(ctx, { ...glyphWord, wordBox: style.wordBox }, size));

      const markId = wordMark(params, word);
      const markParams = markId ? { ...params, keywordMark: markId } : null;
      const mark = markParams
        ? { box: { x: glyphWord.x, y: word.y, width: glyphWord.width, height: word.height }, baselineY: line.y, fontSizePx: size, seed: `mark-${word.wordIndex}`, progress: keywordMarkProgress(word, currentTime) }
        : null;
      if (mark && keywordMarkIsBehind(markParams)) withCurveFrame(ctx, curve, placed, curveOpts, () => drawKeywordMark(ctx, markParams, mark));
      if (curve) paintCurvedWord(ctx, glyphWord, curve, null, style, curveOpts, size);
      else paintText(ctx, word.text, pivotX + (style.letterSpacingPx || 0) / 2, line.y, style);
      if (mark && !keywordMarkIsBehind(markParams)) withCurveFrame(ctx, curve, placed, curveOpts, () => drawKeywordMark(ctx, markParams, mark));
      const iconName = resolveKeywordIcon(params, word, rawOverride);
      if (iconName) withCurveFrame(ctx, curve, placed, curveOpts, () => drawKeywordIcon(ctx, params, {
        name: iconName,
        box: { x: glyphWord.x, y: word.y, width: glyphWord.width, height: word.height },
        fontSizePx: size,
        colour: style.color,
        progress: keywordIconProgress(word, currentTime),
        makePath: makeIconPath
      }));
      ctx.restore();

      if (moving) ctx.restore();
      if (override) ctx.restore();
      });
    });
  });
}

/**
 * Shared layout+paint step: given an already-resolved window of chunks
 * (oldest first, current last), lays them out as one bounded, top-aligned
 * stack — container width = the widest line, lines share a common left
 * edge/center/right edge per `alignment`, vertical position follows the
 * SAME anchor/yEdge geometry (position setting) sentence mode uses — then
 * paints each line via the shared paintText(). Nothing here decides WHICH
 * chunks are active; that's entirely the caller's job (Active-Word
 * Selection, see shared/rollingStack.js), keeping this purely Layout+Graphics.
 *
 * Unified shadow mode is handled here rather than per-line: the whole
 * composition is first painted onto an offscreen canvas with no shadow, then
 * that ONE offscreen image is drawn onto the real canvas with a single
 * drop-shadow — producing one combined silhouette-shaped shadow behind the
 * entire composition (not one blurred copy per line/word, which would show
 * visible gaps at larger blur radii — the same reason burnSubtitles' Unified
 * Shadow composites a whole silhouette track rather than per-glyph, see
 * backend/utils/ffmpeg.js). Requires `createOffscreenCanvas` — supplied by
 * the caller since this module has no DOM/Node canvas-construction of its
 * own (see this file's module doc). Falls back to drawing without a shadow
 * if it isn't provided, rather than silently guessing at one.
 */
function renderRollingStackResolvedFrame(ctx, { canvasWidth, canvasHeight, windowChunks, currentTime, cssConfig, params, geometry, alignment, createOffscreenCanvas }) {
  ctx.clearRect(0, 0, canvasWidth, canvasHeight);
  if (!windowChunks || !windowChunks.length) return;
  // Switched-off words leave Rolling Stack's chunks too — the same rule as
  // renderResolvedFrame's; a chunk left with no words is dropped entirely.
  windowChunks = windowChunks
    .map((chunk) => {
      const words = (chunk.words || []).filter((w) => !isWordHidden(params, w.wordIndex));
      return words.length === (chunk.words || []).length ? chunk : { ...chunk, words };
    })
    .filter((chunk) => chunk.words && chunk.words.length);
  if (!windowChunks.length) return;

  const shadowMode = resolveShadowMode(params);

  const { rotationDeg, stretchX = 1 } = geometry;
  const applyRotation = (targetCtx, centerX, centerY) => {
    if (!rotationDeg && stretchX === 1) return;
    targetCtx.translate(centerX, centerY);
    if (rotationDeg) targetCtx.rotate((rotationDeg * Math.PI) / 180);
    if (stretchX !== 1) targetCtx.scale(stretchX, 1);
    targetCtx.translate(-centerX, -centerY);
  };

  // Entrance animation (shared/motion), anchored to the CURRENT
  // (last/active) chunk's own [start,end) — Rolling Stack's window changes
  // exactly when the active chunk changes (see shared/rollingStack.js), so
  // "this chunk's start" is the moment the composition now on screen first
  // appeared. Per this feature's spec, animation treats the whole composited
  // stack as ONE visual unit (Rolling Stack's own layout is never touched by
  // it) — it fires once per window change, not once per word/line.
  const activeChunk = windowChunks[windowChunks.length - 1];
  const anim = evaluateMotions(motionsFromParams(params), currentTime, activeChunk);

  // Phrase-level keyframed scale/opacity — see the matching addition in
  // sentence mode's renderResolvedFrame for the full rationale. Defaults to
  // the identity (1 / 100) whenever no keyframe/override exists.
  const kfScale = params.captionScaleMultiplier != null ? params.captionScaleMultiplier : 1;
  const kfOpacity = params.opacity != null ? params.opacity : 100;
  const totalScale = anim.scale * kfScale;
  const totalAlpha = anim.opacity * (kfOpacity / 100);
  const animating = totalAlpha !== 1 || totalScale !== 1 || anim.offsetX !== 0 || anim.offsetY !== 0 || anim.rotation !== 0;

  const paintComposite = (targetCtx, drawIntoCtx) => {
    const layout = layoutRollingStackLines(targetCtx, windowChunks, cssConfig, params, geometry, alignment);
    targetCtx.save();
    applyRotation(targetCtx, layout.centerX, layout.centerY);
    // Boxed background (e.g. Boxed Black) — same treatment as sentence
    // mode's renderResolvedFrame (see fillBoxBackground's doc comment):
    // drawn first, inside the rotation transform, so it rotates with the
    // text and (in Unified Shadow mode below) becomes part of the
    // offscreen silhouette the shadow is cast from.
    if (geometry.isBoxed && isBaseLayer(params)) {
      const rawRect = { x: layout.centerX - layout.blockWidth / 2, y: layout.blockTop, width: layout.blockWidth, height: layout.totalHeight };
      fillBoxBackground(targetCtx, getBoxFillRect(rawRect, geometry), geometry);
    }
    drawIntoCtx(targetCtx, layout);
    targetCtx.restore();
    return layout;
  };

  if (shadowMode === 'unified' && createOffscreenCanvas) {
    const offscreen = createOffscreenCanvas(canvasWidth, canvasHeight);
    const offCtx = offscreen.getContext('2d');
    const layout = paintComposite(offCtx, (c, l) => paintRollingStackLines(c, l.lines, params, currentTime, canvasWidth, canvasHeight, { fontSizePx: geometry.fontSizePx, windowEnd: activeChunk.end, createOffscreenCanvas }));

    // The offscreen canvas already contains the rotated composition (rotated
    // while painting, above) — drawImage below is a plain, unrotated pixel
    // copy, so the shadow/animation transform it casts/applies is the
    // correctly-rotated silhouette too.
    const uni = resolveUnifiedShadowParams(params);
    const textOpacity = params.textOpacity ?? 100;
    ctx.save();
    applyMotionTransform(ctx, anim, layout.centerX, layout.centerY, geometry.fontSizePx, kfScale);
    ctx.globalAlpha = totalAlpha;
    ctx.shadowColor = applyOpacityToColor(uni.colorHex, (uni.opacity * textOpacity) / 100);
    ctx.shadowBlur = (uni.blurAss / FONT_SIZE_ASS_SCALE) * geometry.pxScale;
    ctx.shadowOffsetX = (uni.offsetXAss / FONT_SIZE_ASS_SCALE) * geometry.pxScale;
    ctx.shadowOffsetY = (uni.offsetYAss / FONT_SIZE_ASS_SCALE) * geometry.pxScale;
    ctx.drawImage(offscreen, 0, 0);
    ctx.restore();
    return;
  }

  if (animating && createOffscreenCanvas) {
    // Individual/None shadow mode: still composite to an offscreen canvas
    // while animating so the WHOLE stack (already-correct per-chunk
    // shadows/outlines included) moves/fades/scales as one unit rather than
    // each line independently — see this function's animation doc comment.
    // Skipped entirely when not animating (anim === identity), so the
    // ordinary direct-paint path below stays byte-for-byte the same as
    // before this feature existed whenever captionAnimationType is 'none'.
    const offscreen = createOffscreenCanvas(canvasWidth, canvasHeight);
    const offCtx = offscreen.getContext('2d');
    const layout = paintComposite(offCtx, (c, l) => paintRollingStackLines(c, l.lines, params, currentTime, canvasWidth, canvasHeight, { fontSizePx: geometry.fontSizePx, windowEnd: activeChunk.end, createOffscreenCanvas }));

    ctx.save();
    applyMotionTransform(ctx, anim, layout.centerX, layout.centerY, geometry.fontSizePx, kfScale);
    ctx.globalAlpha = totalAlpha;
    ctx.drawImage(offscreen, 0, 0);
    ctx.restore();
    return;
  }

  paintComposite(ctx, (c, l) => paintRollingStackLines(c, l.lines, params, currentTime, canvasWidth, canvasHeight, { fontSizePx: geometry.fontSizePx, windowEnd: activeChunk.end, createOffscreenCanvas }));
}

/**
 * Reports the Rolling Stack composition's bounding box + rotation, in the
 * SAME pixel space as canvasWidth/canvasHeight — no painting. Counterpart to
 * measureSentenceFrame for the on-canvas transform overlay.
 */
export function measureRollingStackFrame(ctx, opts) {
  const { canvasWidth, canvasHeight, cssPixelWidth, windowChunks, cssConfig, params, alignment } = opts;
  if (!windowChunks || !windowChunks.length) return null;
  const geometry = resolveGeometry(cssConfig, params, canvasWidth, canvasHeight, cssPixelWidth);
  const layout = layoutRollingStackLines(ctx, windowChunks, cssConfig, params, geometry, alignment);
  // Per-chunk (line) rects, each carrying its own words' rects — see
  // computeChunkWordRects. A chunk usually IS a single word (a keyword/
  // normal isKeyword flip typically lands on one word at a time), but when
  // several consecutive same-isKeyword words share one chunk/line, `words`
  // still resolves each one individually by its own stable wordIndex.
  const s = geometry.stretchX || 1;
  const chunks = layout.lines.map((line, chunkIndex) => stretchRect({
    chunkIndex,
    x: line.textAlign === 'left' ? line.x : line.textAlign === 'right' ? line.x - line.width : line.x - line.width / 2,
    y: line.top,
    width: line.width,
    height: line.lineHeightPx,
    words: s === 1 ? line.words : (line.words || []).map((w) => (w && Number.isFinite(w.x) && Number.isFinite(w.width) ? stretchRect(w, layout.centerX, s) : w))
  }, layout.centerX, s));
  // Boxed background: report the padded box, same as measureSentenceFrame —
  // per-chunk/word rects above stay unpadded (real glyph positions).
  const outerRect = stretchRect(getBoxFillRect(
    { x: layout.centerX - layout.blockWidth / 2, y: layout.blockTop, width: layout.blockWidth, height: layout.totalHeight },
    geometry
  ), layout.centerX, s);
  return {
    x: outerRect.x,
    y: outerRect.y,
    width: outerRect.width,
    height: outerRect.height,
    centerX: layout.centerX,
    centerY: layout.centerY,
    rotationDeg: geometry.rotationDeg,
    // The ON-SCREEN CSS mapping, NOT the authored pxScale — this box is
    // consumed by the DOM overlay (src/js/components/canvasTransform.js),
    // which needs "canvas px per CSS px" to place its selection box and
    // handles. Deliberately a DIFFERENT name from geometry.pxScale: the two
    // are different numbers, and one px-scale name carrying two meanings is
    // exactly what silently broke preview/export parity before.
    cssPxScale: geometry.cssPxScale,
    chunks
  };
}

/**
 * Draws one Rolling Stack frame into a browser <canvas>, in that canvas's
 * own on-screen pixel space — preview counterpart to drawCaptionFrame.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} opts
 * @param {number} opts.canvasWidth
 * @param {number} opts.canvasHeight
 * @param {number} opts.cssPixelWidth
 * @param {Array} opts.windowChunks - Output of resolveRollingStackWindow (shared/rollingStack.js), oldest first, current last.
 * @param {number} opts.currentTime - Seconds; used to resolve the entrance-animation progress for the active chunk (see shared/motion).
 * @param {object} opts.cssConfig - Result of getCSSPreviewFromConfig(params).
 * @param {object} opts.params
 * @param {'left'|'center'|'right'} [opts.alignment='center']
 * @param {(w:number,h:number)=>*} [opts.createOffscreenCanvas] - Required for Unified shadow mode, and whenever an entrance animation is active; see renderRollingStackResolvedFrame.
 */
export function drawRollingStackFrame(ctx, opts) {
  const { canvasWidth, canvasHeight, cssPixelWidth, windowChunks, currentTime, cssConfig, params, alignment, createOffscreenCanvas } = opts;
  const geometry = resolveGeometry(cssConfig, params, canvasWidth, canvasHeight, cssPixelWidth);
  renderRollingStackResolvedFrame(ctx, { canvasWidth, canvasHeight, windowChunks, currentTime, cssConfig, params, geometry, alignment, createOffscreenCanvas });
}

/**
 * Draws one Rolling Stack frame for server-side export — export counterpart
 * to drawCaptionFrameForExport, same PHONE_FRAME_CSS_WIDTH reference.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} opts
 * @param {number} opts.canvasWidth
 * @param {number} opts.canvasHeight
 * @param {Array} opts.windowChunks - Output of resolveRollingStackWindow/buildRollingStackWindowSlices (shared/rollingStack.js).
 * @param {object} opts.cssConfig
 * @param {object} opts.params
 * @param {'left'|'center'|'right'} [opts.alignment='center']
 * @param {(w:number,h:number)=>*} [opts.createOffscreenCanvas] - Required for Unified shadow mode; see renderRollingStackResolvedFrame.
 */
export function drawRollingStackFrameForExport(ctx, opts) {
  const { canvasWidth, canvasHeight, windowChunks, currentTime, cssConfig, params, alignment, createOffscreenCanvas } = opts;
  const geometry = resolveGeometry(cssConfig, params, canvasWidth, canvasHeight, PHONE_FRAME_CSS_WIDTH);
  renderRollingStackResolvedFrame(ctx, { canvasWidth, canvasHeight, windowChunks, currentTime, cssConfig, params, geometry, alignment, createOffscreenCanvas });
}

/** Export counterpart of measureRollingStackFrame — the same box at the phone-frame reference width. */
export function measureRollingStackFrameForExport(ctx, opts) {
  return measureRollingStackFrame(ctx, { ...opts, cssPixelWidth: PHONE_FRAME_CSS_WIDTH });
}
