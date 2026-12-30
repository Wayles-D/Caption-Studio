/**
 * Motion presets — WHAT a named motion does to an object, as a function of
 * its eased progress. Nothing here knows when a motion runs (./motion.js
 * decides that) or what kind of object it is moving (the renderer applies
 * the result): a preset is pure shape.
 *
 * A preset returns a MOTION DELTA — how the object differs from its base
 * (resting) state at that progress:
 *
 *   {
 *     opacity:  multiplier on the base opacity          (1 = unchanged)
 *     scale:    multiplier on the base scale            (1 = unchanged)
 *     offsetX:  added to the base position, in OBJECT UNITS
 *     offsetY:  added to the base position, in OBJECT UNITS
 *     rotation: degrees added to the base rotation      (0 = unchanged)
 *     rotateX:  3D tilt added about the X axis, degrees (0 = unchanged; V2.4.0)
 *     rotateY:  3D tilt added about the Y axis, degrees (0 = unchanged)
 *     blur:     added blur, in OBJECT UNITS (0 = sharp; V2.6.0) — drawn by
 *               the text renderer; others may ignore it, as with 3D
 *     scaleX:   stretch across, on top of scale         (1 = unchanged; V2.9.31)
 *     scaleY:   stretch up and down, on top of scale    (1 = unchanged)
 *     skewX:    lean sideways, degrees                  (0 = unchanged)
 *     skewY:    lean up and down, degrees               (0 = unchanged)
 *   }
 *
 * Every 2D renderer draws a delta through ONE function, ./canvas.js's
 * applyMotionToCanvas, so a channel added here reaches captions, text,
 * pictures, shapes and graphics at once.
 *
 * The 3D tilts are drawn by shared/transform3d.js; an object whose renderer
 * has no 3D path simply ignores them (and a preset that only tilts then
 * shows as its fade).
 *
 * Offsets are in object units — a length the object's renderer supplies
 * (for text, its font size) — so a slide travels a distance measured
 * against the thing that slides, at any resolution, on any kind of object.
 *
 * The delta never replaces the base state; it is applied on top of it at
 * render time (applyMotionDelta), so editing, undo and keyframes always see
 * the object's real, unanimated values.
 *
 * Adding a preset — a bounce, a wipe, an exit, a pulse — is one
 * registerMotionPreset() call; no evaluator or renderer changes.
 */

import { wiggle } from './noise.js';

/** No change at all. Frozen and shared: returned whenever nothing moves. */
export const IDENTITY_DELTA = Object.freeze({ opacity: 1, scale: 1, offsetX: 0, offsetY: 0, rotation: 0, rotateX: 0, rotateY: 0, blur: 0, scaleX: 1, scaleY: 1, skewX: 0, skewY: 0 });

/** Not drawn: an entrance that has not begun yet. */
export const HIDDEN_DELTA = Object.freeze({ ...IDENTITY_DELTA, opacity: 0 });

/** How far a slide travels, in object units (font sizes, for text), at intensity 1. */
export const SLIDE_DISTANCE = 1;

const PRESETS = new Map();
const FIELDS = Object.keys(IDENTITY_DELTA);

/**
 * @param {{id: string, kind: 'entrance'|'exit'|'emphasis'|'loop', label?: string, evaluate: (progress: number, intensity: number, ctx?: {elapsed: number, duration: number, seed: number}) => object}} preset
 *   `evaluate` gets eased progress in [0, 1] (1 = the motion is complete)
 *   and the motion's intensity, and returns a partial delta (unset fields
 *   are unchanged). A third argument (V2.9.31) gives the seconds since the
 *   motion began, its duration and a per-object seed — for moves driven by
 *   time or noise rather than progress (Wiggle).
 */
export function registerMotionPreset(preset) {
  if (!preset || typeof preset.id !== 'string' || typeof preset.evaluate !== 'function') {
    throw new Error('registerMotionPreset: an id and an evaluate function are required');
  }
  const evaluate = preset.evaluate;
  PRESETS.set(preset.id, {
    kind: 'entrance',
    label: preset.id,
    ...preset,
    // Whatever a preset leaves out is unchanged, so every caller always gets
    // a complete delta.
    evaluate: (progress, intensity, ctx) => {
      const d = evaluate(progress, intensity, ctx);
      return d && FIELDS.every((k) => d[k] !== undefined) ? d : { ...IDENTITY_DELTA, ...d };
    }
  });
}

export function getMotionPreset(id) {
  return PRESETS.get(id) || null;
}

/** Preset ids of one kind, in registration order. */
export function listMotionPresets(kind) {
  return [...PRESETS.values()].filter((p) => (!kind || p.kind === kind) && !p.internal).map((p) => p.id);
}

const delta = (fields) => ({ ...IDENTITY_DELTA, ...fields });

// A slide fades in over the first part of its travel, so the object is never
// seen standing still at its start offset: invisible at progress 0, opaque
// once it is 40% of the way there (eased) — with the default ease-out, the
// first ~60ms of a 0.25s entrance.
const slideOpacity = (p) => Math.min(1, p / 0.4);

// ---------------------------------------------------------------------------
// ENTRANCES — how an object arrives at its base state. Directions name the
// way the object MOVES: Slide Up rises into place from below, Slide Left
// travels leftwards into place from the right.
// ---------------------------------------------------------------------------

registerMotionPreset({ id: 'fade', kind: 'entrance', label: 'Fade', evaluate: (p) => delta({ opacity: p }) });

registerMotionPreset({
  id: 'pop', kind: 'entrance', label: 'Pop',
  // Starts noticeably smaller and snaps up to full size — punchier than Scale.
  evaluate: (p, intensity) => {
    const start = Math.max(0.05, 1 - 0.4 * intensity);
    return delta({ scale: start + (1 - start) * p });
  }
});

registerMotionPreset({
  id: 'scale', kind: 'entrance', label: 'Scale',
  // Starts modestly larger and settles down to full size — softer than Pop.
  evaluate: (p, intensity) => {
    const start = 1 + 0.35 * intensity;
    return delta({ scale: start + (1 - start) * p });
  }
});

const SLIDES = [
  ['slide-up', 'Slide Up', 0, 1],
  ['slide-down', 'Slide Down', 0, -1],
  ['slide-left', 'Slide Left', 1, 0],
  ['slide-right', 'Slide Right', -1, 0]
];
SLIDES.forEach(([id, label, dirX, dirY]) => registerMotionPreset({
  id, kind: 'entrance', label,
  // The START offset is (dirX, dirY) away from the base position; it closes
  // to nothing as progress reaches 1.
  evaluate: (p, intensity) => {
    const remaining = SLIDE_DISTANCE * intensity * (1 - p);
    return delta({ opacity: slideOpacity(p), offsetX: dirX ? dirX * remaining : 0, offsetY: dirY ? dirY * remaining : 0 });
  }
}));

// ---------------------------------------------------------------------------
// 3D ENTRANCES (V2.4.0) — the object turns into place in depth, about its 3D
// pivot (shared/transform3d.js), fading in over the first part of the turn.
// On top of whatever 3D placement the object already has, so text laid on a
// floor flips up FROM the floor into its resting tilt.
// ---------------------------------------------------------------------------

const turnOpacity = (p) => Math.min(1, p / 0.35);

registerMotionPreset({
  id: 'flip-up', kind: 'entrance', label: 'Flip Up',
  // Lying flat back (top far away), standing up into place.
  evaluate: (p, intensity) => delta({ opacity: turnOpacity(p), rotateX: 80 * Math.min(1, intensity) * (1 - p) })
});

registerMotionPreset({
  id: 'flip-down', kind: 'entrance', label: 'Flip Down',
  // Tipped towards the viewer (bottom far away), falling back into place.
  evaluate: (p, intensity) => delta({ opacity: turnOpacity(p), rotateX: -80 * Math.min(1, intensity) * (1 - p) })
});

registerMotionPreset({
  id: 'swing-in', kind: 'entrance', label: 'Swing In',
  // Turned edge-on like a door, swinging round to face the viewer.
  evaluate: (p, intensity) => delta({ opacity: turnOpacity(p), rotateY: -75 * Math.min(1, intensity) * (1 - p) })
});

registerMotionPreset({
  id: 'tilt-in', kind: 'entrance', label: 'Tilt In',
  // Leaning away at an angle, settling level — a softer 3D arrival.
  evaluate: (p, intensity) => {
    const k = Math.min(1, intensity) * (1 - p);
    return delta({ opacity: turnOpacity(p), rotateX: 35 * k, rotateY: 25 * k, scale: 1 + 0.08 * k });
  }
});

// ---------------------------------------------------------------------------
// TEXT MOTION (V2.6.0) — the trending kinetic-type moves, as plain presets so
// any object can use them (shared/motion/textMotion.js bundles them into the
// caption styles). Their life comes as much from the EASING a style pairs
// them with (back-out, spring: ./easing.js) as from the shape here.
// ---------------------------------------------------------------------------

registerMotionPreset({
  id: 'pop-in', kind: 'entrance', label: 'Pop In',
  // From small to full size; with back-out easing it overshoots and lands.
  evaluate: (p, intensity) => {
    const start = Math.max(0.05, 1 - 0.7 * intensity);
    return delta({ opacity: Math.min(1, p / 0.25), scale: start + (1 - start) * p });
  }
});

registerMotionPreset({
  id: 'rise', kind: 'entrance', label: 'Rise',
  // A short lift into place — half a slide, quieter.
  evaluate: (p, intensity) => delta({ opacity: Math.min(1, p / 0.5), offsetY: 0.45 * intensity * (1 - p) })
});

registerMotionPreset({
  id: 'drop-in', kind: 'entrance', label: 'Drop In',
  // Falls in from above; with spring easing it bounces to rest.
  evaluate: (p, intensity) => delta({ opacity: Math.min(1, p / 0.3), offsetY: -0.9 * intensity * (1 - p) })
});

registerMotionPreset({
  id: 'blur-in', kind: 'entrance', label: 'Blur In',
  // Comes into focus: blurred, a touch larger and faint, settling sharp.
  evaluate: (p, intensity) => {
    const k = 1 - p;
    return delta({ opacity: Math.min(1, 0.15 + p), blur: 0.35 * intensity * k, scale: 1 + 0.12 * intensity * k });
  }
});

/** How faint a word is while it waits to be said, in styles that show it early. */
export const GHOST_OPACITY = 0.3;

registerMotionPreset({
  // Internal: only meaningful for a word already shown faint, so it is kept
  // out of the Entrance menus (listMotionPresets).
  id: 'brighten', kind: 'entrance', label: 'Brighten', internal: true,
  // From waiting (faint) to lit, with a small swell — for words already on
  // screen before they are said (textMotion.js's 'early').
  evaluate: (p, intensity) => delta({ opacity: GHOST_OPACITY + (1 - GHOST_OPACITY) * p, scale: 1 + 0.1 * intensity * Math.sin(Math.PI * p) })
});

// EMPHASIS — plays while the object is ALREADY on screen and returns to rest:
// identity before it begins and once it ends (./motion.js).

registerMotionPreset({
  id: 'punch', kind: 'emphasis', label: 'Punch',
  // Grows and settles back — the word hits as it is said.
  evaluate: (p, intensity) => delta({ scale: 1 + 0.3 * intensity * Math.sin(Math.PI * p) })
});

registerMotionPreset({
  id: 'flash', kind: 'emphasis', label: 'Flash',
  // Flickers twice and swells — "this is what I'm saying".
  evaluate: (p, intensity) => delta({
    opacity: 1 - 0.65 * Math.min(1, intensity) * Math.abs(Math.sin(2 * Math.PI * p)) * (1 - p),
    scale: 1 + 0.18 * intensity * Math.sin(Math.PI * p)
  })
});

// ---------------------------------------------------------------------------
// EXITS (V2.6.2) — how an object LEAVES, over its last moments on screen.
// Progress runs 0 (still at rest) → 1 (gone): the mirror of an entrance.
// ---------------------------------------------------------------------------

registerMotionPreset({ id: 'fade-out', kind: 'exit', label: 'Fade Out', evaluate: (p) => delta({ opacity: 1 - p }) });

registerMotionPreset({
  id: 'sink', kind: 'exit', label: 'Sink',
  // Drops a little and fades — the quiet way out.
  evaluate: (p, intensity) => delta({ opacity: 1 - p, offsetY: 0.45 * intensity * p })
});

registerMotionPreset({
  id: 'fly-up', kind: 'exit', label: 'Fly Up',
  // Lifts away upwards, gathering speed.
  evaluate: (p, intensity) => delta({ opacity: 1 - p * p, offsetY: -0.9 * intensity * p * p })
});

registerMotionPreset({
  id: 'shrink', kind: 'exit', label: 'Shrink',
  evaluate: (p, intensity) => delta({ opacity: 1 - p, scale: 1 - 0.6 * Math.min(1, intensity) * p })
});

registerMotionPreset({
  id: 'blur-out', kind: 'exit', label: 'Blur Out',
  // Goes soft and dissolves — the reverse of Blur In.
  evaluate: (p, intensity) => delta({ opacity: 1 - p, blur: 0.35 * intensity * p, scale: 1 + 0.1 * intensity * p })
});

// ---------------------------------------------------------------------------
// LOOPS (V2.6.2) — gentle motion that repeats while the object is on screen.
// `cycle` runs 0 → 1 once per repeat; every loop is back at rest at 0 and 1,
// so it starts and repeats without a jump.
// ---------------------------------------------------------------------------

const wave = (cycle) => Math.sin(2 * Math.PI * cycle);

registerMotionPreset({
  id: 'float', kind: 'loop', label: 'Float',
  evaluate: (cycle, intensity) => delta({ offsetY: -0.07 * intensity * wave(cycle) })
});

registerMotionPreset({
  id: 'pulse', kind: 'loop', label: 'Pulse',
  evaluate: (cycle, intensity) => delta({ scale: 1 + 0.05 * intensity * (1 - Math.cos(2 * Math.PI * cycle)) / 2 })
});

registerMotionPreset({
  id: 'sway', kind: 'loop', label: 'Sway',
  evaluate: (cycle, intensity) => delta({ rotation: 3 * intensity * wave(cycle) })
});

registerMotionPreset({
  id: 'shake', kind: 'loop', label: 'Shake',
  // A nervous jitter: a few fast, uneven shakes per cycle.
  evaluate: (cycle, intensity) => delta({
    offsetX: 0.035 * intensity * Math.sin(2 * Math.PI * cycle * 5) * Math.sin(2 * Math.PI * cycle * 2),
    rotation: 1.5 * intensity * Math.sin(2 * Math.PI * cycle * 3)
  })
});

// ---------------------------------------------------------------------------
// MOTION ENGINE V2 (V2.9.31) — the wider library. Four more channels let
// these moves squash, stretch and lean (scaleX / scaleY / skewX / skewY,
// drawn by ./canvas.js's applyMotionToCanvas on every 2D object), and loops
// get a context ({ elapsed, duration, seed }) so Wiggle can follow smooth,
// seeded noise (./noise.js) instead of a fixed wave: deterministic, so the
// preview and the export draw the same frame.
//
// The names and shapes follow the moves motion designers already know
// (Animate.css, GSAP, After Effects, CapCut): an emphasis returns to rest at
// both ends, an entrance ends at rest, an exit starts at rest.
// ---------------------------------------------------------------------------

const clamp01 = (v) => Math.max(0, Math.min(1, v));
// A decaying wobble over an emphasis: n swings that die away to nothing.
const decay = (p, swings) => Math.sin(2 * Math.PI * swings * p) * (1 - p);

// --- Entrances --------------------------------------------------------------

registerMotionPreset({
  id: 'zoom-in', kind: 'entrance', label: 'Zoom In',
  // From far away (tiny) to full size, fading in as it comes close.
  evaluate: (p, intensity) => {
    const start = Math.max(0.01, 1 - 0.95 * Math.min(1, intensity));
    return delta({ opacity: clamp01(p / 0.3), scale: start + (1 - start) * p });
  }
});

registerMotionPreset({
  id: 'zoom-out-in', kind: 'entrance', label: 'Zoom Down',
  // From huge (close to the lens) down into place.
  evaluate: (p, intensity) => delta({ opacity: clamp01(p / 0.4), scale: 1 + 1.5 * intensity * (1 - p) })
});

registerMotionPreset({
  id: 'stretch-in', kind: 'entrance', label: 'Stretch In',
  // Opens out sideways from a sliver, like a band of light.
  evaluate: (p, intensity) => delta({ opacity: clamp01(p / 0.25), scaleX: Math.max(0.02, 1 - Math.min(1, intensity) * (1 - p)) })
});

registerMotionPreset({
  id: 'unfold', kind: 'entrance', label: 'Unfold',
  // Opens out top to bottom from a line.
  evaluate: (p, intensity) => delta({ opacity: clamp01(p / 0.25), scaleY: Math.max(0.02, 1 - Math.min(1, intensity) * (1 - p)) })
});

registerMotionPreset({
  id: 'skew-in', kind: 'entrance', label: 'Skew In',
  // Arrives from the right leaning back, and straightens as it stops.
  evaluate: (p, intensity) => {
    const k = intensity * (1 - p);
    return delta({ opacity: slideOpacity(p), offsetX: 0.8 * k, skewX: -25 * Math.min(1, intensity) * (1 - p) });
  }
});

registerMotionPreset({
  id: 'spin-in', kind: 'entrance', label: 'Spin In',
  // Turns into place from a half-turn, growing as it comes.
  evaluate: (p, intensity) => delta({ opacity: clamp01(p / 0.3), rotation: -180 * intensity * (1 - p), scale: 0.3 + 0.7 * p })
});

registerMotionPreset({
  id: 'whip-left', kind: 'entrance', label: 'Whip Left',
  // A fast swipe in from the right: blurred and stretched while it moves.
  evaluate: (p, intensity) => {
    const k = 1 - p;
    return delta({ opacity: clamp01(p / 0.2), offsetX: 2 * intensity * k, scaleX: 1 + 0.35 * intensity * k, blur: 0.25 * intensity * k });
  }
});

registerMotionPreset({
  id: 'whip-right', kind: 'entrance', label: 'Whip Right',
  evaluate: (p, intensity) => {
    const k = 1 - p;
    return delta({ opacity: clamp01(p / 0.2), offsetX: -2 * intensity * k, scaleX: 1 + 0.35 * intensity * k, blur: 0.25 * intensity * k });
  }
});

registerMotionPreset({
  id: 'shoot-up', kind: 'entrance', label: 'Shoot Up',
  // Shot up from well below, long and soft while it is fast (V2.9.132).
  evaluate: (p, intensity) => {
    const k = 1 - p;
    return delta({ opacity: clamp01(p / 0.15), offsetY: 3.4 * intensity * k, scaleY: 1 + 0.6 * intensity * k, blur: 0.22 * intensity * k });
  }
});

registerMotionPreset({
  id: 'squash-in', kind: 'entrance', label: 'Squash In',
  // Drops in, squashes on landing and springs back up (cartoon physics).
  evaluate: (p, intensity) => {
    const fall = Math.min(1, p / 0.55);
    const land = p > 0.55 ? Math.sin(Math.PI * (p - 0.55) / 0.45) * (1 - p) * 2.2 : 0;
    return delta({
      opacity: clamp01(p / 0.15),
      offsetY: -1.2 * intensity * (1 - fall * fall),
      scaleX: 1 + 0.25 * intensity * land,
      scaleY: 1 - 0.25 * intensity * land
    });
  }
});

registerMotionPreset({
  id: 'roll-in', kind: 'entrance', label: 'Roll In',
  // Rolls in from the left like a wheel, turning as it travels.
  evaluate: (p, intensity) => {
    const k = intensity * (1 - p);
    return delta({ opacity: clamp01(p / 0.3), offsetX: -1.5 * k, rotation: -120 * k });
  }
});

// --- Exits ------------------------------------------------------------------

registerMotionPreset({
  id: 'zoom-out', kind: 'exit', label: 'Zoom Out',
  // Shrinks away into the distance.
  evaluate: (p, intensity) => delta({ opacity: 1 - p, scale: Math.max(0.01, 1 - 0.95 * Math.min(1, intensity) * p) })
});

registerMotionPreset({
  id: 'zoom-past', kind: 'exit', label: 'Zoom Past',
  // Rushes towards the lens and is gone.
  evaluate: (p, intensity) => delta({ opacity: 1 - p, scale: 1 + 1.5 * intensity * p })
});

registerMotionPreset({
  id: 'spin-out', kind: 'exit', label: 'Spin Out',
  evaluate: (p, intensity) => delta({ opacity: 1 - p, rotation: 180 * intensity * p, scale: 1 - 0.7 * p })
});

const SLIDE_OUTS = [
  ['slide-out-up', 'Slide Out Up', 0, -1],
  ['slide-out-down', 'Slide Out Down', 0, 1],
  ['slide-out-left', 'Slide Out Left', -1, 0],
  ['slide-out-right', 'Slide Out Right', 1, 0]
];
SLIDE_OUTS.forEach(([id, label, dirX, dirY]) => registerMotionPreset({
  id, kind: 'exit', label,
  // The mirror of a slide in: leaves the way it is named, fading near the end.
  evaluate: (p, intensity) => {
    const gone = SLIDE_DISTANCE * intensity * p;
    return delta({ opacity: clamp01((1 - p) / 0.4), offsetX: dirX ? dirX * gone : 0, offsetY: dirY ? dirY * gone : 0 });
  }
}));

registerMotionPreset({
  id: 'blink-out', kind: 'exit', label: 'Blink Out',
  // Gone, back, gone: a light being switched off (V2.9.132).
  evaluate: (p) => delta({ opacity: p < 0.12 || (p >= 0.42 && p < 0.75) ? 1 : 0 })
});

registerMotionPreset({
  id: 'whip-out', kind: 'exit', label: 'Whip Out',
  // A fast swipe away to the left, blurred and stretched.
  evaluate: (p, intensity) => delta({ opacity: clamp01((1 - p) / 0.2), offsetX: -2 * intensity * p, scaleX: 1 + 0.35 * intensity * p, blur: 0.25 * intensity * p })
});

registerMotionPreset({
  id: 'squeeze-out', kind: 'exit', label: 'Squeeze Out',
  // Closes up to a line, the reverse of Stretch In.
  evaluate: (p, intensity) => delta({ opacity: clamp01((1 - p) / 0.25), scaleX: Math.max(0.02, 1 - Math.min(1, intensity) * p) })
});

// --- Emphasis (identity at both ends) ----------------------------------------

registerMotionPreset({
  id: 'wobble', kind: 'emphasis', label: 'Wobble',
  // Rocks side to side, each swing smaller.
  evaluate: (p, intensity) => {
    const w = decay(p, 2.5);
    return delta({ offsetX: 0.25 * intensity * w, rotation: -5 * intensity * w });
  }
});

registerMotionPreset({
  id: 'jello', kind: 'emphasis', label: 'Jello',
  // Shears back and forth like set jelly.
  evaluate: (p, intensity) => {
    const w = decay(p, 3);
    return delta({ skewX: 12 * intensity * w, skewY: 12 * intensity * w });
  }
});

registerMotionPreset({
  id: 'rubber-band', kind: 'emphasis', label: 'Rubber Band',
  // Stretches wide while squashing, then snaps back with a wobble.
  evaluate: (p, intensity) => {
    const w = decay(p, 2);
    return delta({ scaleX: 1 + 0.25 * intensity * w, scaleY: 1 - 0.2 * intensity * w });
  }
});

registerMotionPreset({
  id: 'tada', kind: 'emphasis', label: 'Tada',
  // Shrinks a touch, then grows and shimmies — "ta-da!".
  evaluate: (p, intensity) => {
    const swell = p < 0.2 ? -0.1 * (p / 0.2) : -0.1 + 0.2 * Math.min(1, (p - 0.2) / 0.1);
    const scale = p > 0.85 ? 1 + 0.1 * (1 - p) / 0.15 : 1 + swell;
    const shimmy = p > 0.2 && p < 0.9 ? Math.sin(2 * Math.PI * 4 * (p - 0.2) / 0.7) : 0;
    return delta({ scale: 1 + (scale - 1) * intensity, rotation: (p < 0.2 ? -3 * (p / 0.2) : 3 * shimmy) * intensity * (p < 0.9 ? 1 : 0) });
  }
});

registerMotionPreset({
  id: 'heartbeat', kind: 'emphasis', label: 'Heartbeat',
  // Two beats: lub-dub.
  evaluate: (p, intensity) => {
    const beat = (c, w) => Math.max(0, 1 - Math.abs(p - c) / w);
    return delta({ scale: 1 + 0.22 * intensity * Math.max(beat(0.2, 0.15), 0.8 * beat(0.55, 0.15)) });
  }
});

registerMotionPreset({
  id: 'swing', kind: 'emphasis', label: 'Swing',
  // Swings from its top like a hanging sign.
  evaluate: (p, intensity) => delta({ rotation: 12 * intensity * decay(p, 2) })
});

registerMotionPreset({
  id: 'shake-x', kind: 'emphasis', label: 'Head Shake',
  // A quick "no": side to side, fast, settling.
  evaluate: (p, intensity) => delta({ offsetX: 0.12 * intensity * decay(p, 4) })
});

registerMotionPreset({
  id: 'bounce', kind: 'emphasis', label: 'Bounce',
  // Hops up twice, the second hop lower, squashing on each landing.
  evaluate: (p, intensity) => {
    const hop = p < 0.55 ? Math.sin(Math.PI * p / 0.55) : 0.45 * Math.sin(Math.PI * (p - 0.55) / 0.45);
    const squash = Math.max(0, 1 - Math.min(Math.abs(p - 0.55), p, 1 - p) / 0.08) * (p > 0.02 && p < 0.98 ? 1 : 0);
    return delta({ offsetY: -0.45 * intensity * hop, scaleX: 1 + 0.12 * intensity * squash, scaleY: 1 - 0.12 * intensity * squash });
  }
});

// --- Loops (seamless: rest at cycle 0 and 1) ---------------------------------

registerMotionPreset({
  id: 'wiggle', kind: 'loop', label: 'Wiggle',
  // Restless, organic drift — After Effects' wiggle(): smooth seeded noise,
  // never repeating, the same on every render. `duration` sets its pace.
  evaluate: (cycle, intensity, ctx) => {
    const t = ctx ? ctx.elapsed / Math.max(0.05, ctx.duration) : cycle;
    const seed = ctx ? ctx.seed : 0;
    const opts = { frequency: 1.6, seed, octaves: 2 };
    // Eased in over its first half cycle, so it starts from rest, not with a jump.
    const ramp = Math.min(1, t / 0.5);
    const k = intensity * ramp * ramp * (3 - 2 * ramp);
    return delta({
      offsetX: 0.06 * k * wiggle(t, { ...opts, channel: 0 }),
      offsetY: 0.06 * k * wiggle(t, { ...opts, channel: 1 }),
      rotation: 2.5 * k * wiggle(t, { ...opts, channel: 2 })
    });
  }
});

registerMotionPreset({
  id: 'spin', kind: 'loop', label: 'Spin',
  // A steady, full turn every cycle.
  evaluate: (cycle, intensity) => delta({ rotation: 360 * cycle })
});

registerMotionPreset({
  id: 'bob', kind: 'loop', label: 'Bob',
  // Bounces on the spot with a little squash at the bottom.
  evaluate: (cycle, intensity) => {
    const up = Math.abs(Math.sin(Math.PI * cycle));
    const squash = Math.max(0, 1 - up / 0.25);
    return delta({ offsetY: -0.12 * intensity * up, scaleX: 1 + 0.05 * intensity * squash * (cycle > 0 && cycle < 1 ? 1 : 0), scaleY: 1 - 0.05 * intensity * squash * (cycle > 0 && cycle < 1 ? 1 : 0) });
  }
});

registerMotionPreset({
  id: 'breathe', kind: 'loop', label: 'Breathe',
  // Slow swell and fade, like breathing.
  evaluate: (cycle, intensity) => {
    const b = (1 - Math.cos(2 * Math.PI * cycle)) / 2;
    return delta({ scale: 1 + 0.06 * intensity * b, opacity: 1 - 0.15 * Math.min(1, intensity) * b });
  }
});

registerMotionPreset({
  id: 'pendulum', kind: 'loop', label: 'Pendulum',
  // A wide, even swing to each side.
  evaluate: (cycle, intensity) => delta({ rotation: 10 * intensity * Math.sin(2 * Math.PI * cycle) })
});

registerMotionPreset({
  id: 'heartbeat-loop', kind: 'loop', label: 'Heartbeat',
  // Lub-dub, then a pause, over and over.
  evaluate: (cycle, intensity) => {
    const beat = (c, w) => Math.max(0, 1 - Math.abs(cycle - c) / w);
    return delta({ scale: 1 + 0.12 * intensity * Math.max(beat(0.15, 0.1), 0.75 * beat(0.4, 0.1)) });
  }
});

registerMotionPreset({
  id: 'jelly-loop', kind: 'loop', label: 'Jelly',
  // Keeps squashing and stretching, soft and springy.
  evaluate: (cycle, intensity) => {
    const w = Math.sin(2 * Math.PI * cycle);
    return delta({ scaleX: 1 + 0.06 * intensity * w, scaleY: 1 - 0.06 * intensity * w });
  }
});
