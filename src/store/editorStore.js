/**
 * Editor/style state — Zustand store.
 *
 * Holds every appState field EXCEPT the caption-transform fields (rotation /
 * captionTransforms / transformApplyScope — see transformStore.js), which
 * the migration plan calls out as their own concern. This includes both the
 * undo-tracked "style" fields (typography, colors, shadow, position, caption
 * mode, rolling-stack settings — see STYLE_DEFAULTS) and the non-undo-tracked
 * session fields (upload/processing status, transcript words/phrases —
 * SESSION_DEFAULTS), matching exactly which fields src/js/state.js's
 * pushHistorySnapshot did and didn't snapshot before this store existed.
 *
 * This store is intentionally "dumb" (no actions, no computed values) —
 * src/js/state.js's updateState/undo/redo/getStyleParams functions are the
 * ONE place that decides what a state change means, exactly as before this
 * store existed. Once UI components migrate to React (see the migration
 * plan's Stage 2+), they can start reading this store directly via
 * useEditorStore(selector) instead of going through the compatibility shim.
 */
import { create } from 'zustand';

export const STYLE_DEFAULTS = {
  currentPreset: "bold-yellow",
  fontFamily: "Montserrat",
  fontWeight: null,
  blendScope: "all",
  fontSize: 14,
  wordSpacing: 4,
  lineHeight: 1.2,
  popScale: 118,
  activeWordColor: null,
  inactiveWordColor: null,
  outlineColor: null,
  backgroundColor: null,
  outlineSize: null,
  shadowColor: null,
  shadowSize: null,
  shadowOffsetX: null,
  shadowOffsetY: null,
  // 'individual' (legacy default, matches every existing project/preset),
  // 'unified', or 'none' — see resolveShadowMode in shared/captionConfig.js.
  shadowMode: 'individual',
  unifiedShadowColor: null,
  unifiedShadowOpacity: null,
  unifiedShadowBlur: null,
  unifiedShadowOffsetX: null,
  unifiedShadowOffsetY: null,
  textOpacity: 100,
  backgroundOpacity: null,
  // 'sentence' (existing default — full phrase, per-word highlighting),
  // 'word' (exactly one transcript word visible at a time), or
  // 'rolling-stack' — see resolveCaptionMode in shared/captionConfig.js.
  captionMode: "sentence",
  // Rolling Stack only: max simultaneous layers in the composition (2 or 3
  // — user-controlled, never auto-decided) and how each line is aligned
  // within the shared invisible container. See shared/rollingStack.js.
  rollingStackLayerCount: 2,
  rollingStackAlignment: "center",
  animationMode: "karaoke",
  // Entrance animation for the caption BLOCK as a whole — a separate concept
  // from animationMode above (which only governs per-word highlight timing,
  // e.g. karaoke/pop/instant/typewriter). See shared/captionAnimation.js.
  captionAnimationType: "none",
  captionAnimationDuration: 0.25,
  captionAnimationEasing: "ease-out",
  captionAnimationIntensity: 1,
  textCase: "uppercase",
  // What happens when SCALED text reaches the edge of the frame: 'stack' (the
  // default) wraps it onto another line, 'keep' leaves it on one line to run
  // past the edge. Covers a keyword's scale and the whole caption's scale —
  // see computeSentenceLines in shared/captionGraphics.js.
  scaleOverflow: "stack",
  // How a caption's lines sit within its block (Position tool → Alignment):
  // 'center' (default), 'left', 'right' or 'justify' — shared/captionGraphics.js.
  textAlign: "center",
  // Every caption in 3D (V2.9.18, shared/transform3d.js): null = flat. One
  // caption can have its own (its captionTransforms entry's transform3d).
  captionTransform3d: null,
  // Every caption on a curve (V2.9.19, shared/textCurve.js): its shape and
  // motion, and how far it curves. null = straight.
  textCurve: null,
  textCurveAmount: null,
  // Every caption's whole-object opacity (0–100) and size (×) — the BASIC
  // card's "All captions" (shared/captionTransform.js multiplies a caption's
  // own value by these). Not the text colour's own alpha (textOpacity).
  captionOpacity: 100,
  captionScale: 1,
  // Every caption's fade in / out, in seconds (V2.9.27, the Fades card's
  // "All captions"); a caption's own replaces them.
  captionFadeIn: 0,
  captionFadeOut: 0,
  // Emphasis layout (V2.6.8, shared/emphasisLayout.js): 'flow' (words in
  // lines) or 'emphasis' (each keyword on its own bigger line); its size, and
  // whether a keyword grows onto its line as it is said.
  captionLayout: "flow",
  emphasisSize: "medium",
  emphasisGrow: true,
  // Hierarchy's small lines against the big keyword (V2.7.2): the words
  // before it (above) and after it (below) — 'left' | 'center' | 'right'.
  hierarchyLeadAlign: "left",
  stackAlign: "stagger",
  // The video on each keyword (V2.8.3, shared/motion/focusFlash.js): 'none' |
  // 'mono' | 'dim' | 'blur', for a beat as the word is said.
  focusFlash: "none",
  // The camera on what is said (V2.9.46, shared/cameraMoves.js): 'none' |
  // 'punch' | 'settle' | 'drift', and how far it goes.
  cameraMove: "none",
  cameraStrength: "medium",
  // Icons that pop in on keywords (V2.8.5, shared/motion/keywordIcons.js):
  // 'off' | 'on', placed 'beside' or 'above' the word.
  keywordIcons: "off",
  keywordIconPlace: "beside",
  hierarchyTrailAlign: "right",
  // Build up's captions: how many lines each may take (1, 2 or 3) — see
  // shared/phraseGrouper.js's groupSentences.
  buildUpLines: 2,
  // The Motion tool's text motion style for the captions (V2.6.0) — an id
  // from shared/motion/textMotion.js; 'none' leaves them still.
  textMotion: "none",
  // …and how they leave as each caption ends, and move while on screen (V2.6.2).
  textMotionExit: "none",
  textMotionLoop: "none",
  // Keyword marks (V2.6.4): an underline, circle, highlighter, box or arrow that
  // draws itself on each keyword as it is said (shared/motion/keywordMarks.js).
  keywordMark: "none",
  keywordMarkColor: "#FFD43B",
  // …straight or hand-drawn, and how thick (V2.6.6).
  keywordMarkStyle: "straight",
  keywordMarkThickness: "medium",
  // Auto-motion's last energy (V2.6.5): 'calm' | 'balanced' | 'energetic'.
  autoMotionEnergy: "balanced",
  // Sounds with motion (V2.6.9): gentle sounds placed where auto-motion
  // lands, from the creator's chosen set (shared/motion/motionSounds.js).
  soundsWithMotion: true,
  gentleSounds: ["micro-tick-sharp"],
  // A soft whoosh peaking as each big keyword lands (V2.7.1).
  motionWhoosh: false,
  // The caption template last applied (shared/captionTemplates.js), or null.
  captionTemplate: null,
  // The edit style last applied (shared/editStyles.js), or null.
  editStyle: null,
  // One of the person's own styles last applied (V2.9.59, shared/userStyles.js), or null.
  myStyle: null,
  position: "bottom",
  marginV: 300,
  customPosX: 50,
  customPosY: 85,
  enableKeywordHighlighting: true,
  keywordColor: "#EF4444",
  // A second colour keywords run across to, or null for one plain colour (V2.9.132).
  keywordColor2: null,
  // Keywords' letter case, in every look (V2.6.7): 'auto' lets the look
  // decide; 'uppercase' | 'lowercase' | 'none' (as typed) | 'match' (the caption's).
  keywordCase: "auto",
  keywordFont: null,
  keywordScale: null,
  keywordWeight: null,
  keywordAnimation: null,
  keywordShadowEnabled: null,
  keywordOutlineEnabled: null,
  keywordOpacity: 100,
  enableActiveHighlight: null,
  // null = "unset, defer to the active preset's own textBlendMode" — same
  // convention as activeWordColor/shadowColor/etc. See resolveTextBlendMode
  // in shared/captionConfig.js.
  textBlendMode: null,
  theme: "dark"
};

export const SESSION_DEFAULTS = {
  isProcessing: false,
  isLoaded: false,
  currentStep: 0,
  uploadedFile: null,
  videoDuration: 0,
  baseName: null,
  words: [],
  phrases: [],
  renderedVideoPath: null,
  // The Media panel's imports (V2.9.26, src/js/components/mediaLibrary.js):
  // what was brought into this project, placed or not.
  mediaLibrary: []
};

export const useEditorStore = create(() => ({
  ...STYLE_DEFAULTS,
  ...SESSION_DEFAULTS
}));
