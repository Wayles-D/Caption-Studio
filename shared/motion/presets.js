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
 *   }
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

/** No change at all. Frozen and shared: returned whenever nothing moves. */
export const IDENTITY_DELTA = Object.freeze({ opacity: 1, scale: 1, offsetX: 0, offsetY: 0, rotation: 0, rotateX: 0, rotateY: 0, blur: 0 });

/** Not drawn: an entrance that has not begun yet. */
export const HIDDEN_DELTA = Object.freeze({ opacity: 0, scale: 1, offsetX: 0, offsetY: 0, rotation: 0, rotateX: 0, rotateY: 0, blur: 0 });

/** How far a slide travels, in object units (font sizes, for text), at intensity 1. */
export const SLIDE_DISTANCE = 1;

const PRESETS = new Map();

/**
 * @param {{id: string, kind: 'entrance'|'exit'|'emphasis'|'loop', label?: string, evaluate: (progress: number, intensity: number) => object}} preset
 *   `evaluate` gets eased progress in [0, 1] (1 = the motion is complete)
 *   and the motion's intensity, and returns a partial delta (unset fields
 *   are unchanged).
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
    evaluate: (progress, intensity) => {
      const d = evaluate(progress, intensity);
      return d && d.opacity !== undefined && d.scale !== undefined && d.offsetX !== undefined && d.offsetY !== undefined && d.rotation !== undefined
        && d.rotateX !== undefined && d.rotateY !== undefined && d.blur !== undefined
        ? d
        : { ...IDENTITY_DELTA, ...d };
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
