/**
 * SUBJECT FLICKER REVEAL (V2.9.68) — the timing of the object effect
 * 'reveal' (shared/objects/effects.js). Pure: given how far into the effect
 * we are, it says what the frame looks like; the drawing is the subject
 * flash's (drawSubjectFlashes), so the person is cut out by the same
 * segmentation and nothing new is segmented.
 *
 *   0 ─── flicker ───┬── hold ──┬── reveal ──┤
 *   the person strobes │ the person │ the dark lifts:
 *   on and off over a  │ stays, the │ the room comes
 *   dark frame, lit    │ light dies │ up around them
 *
 * In seconds from the effect's start:
 *   flicker  [0, flickerLength)     on/off at `speed` flickers a second; on,
 *                                   the person shows, lit white by `flash`;
 *                                   off, the frame is all dark
 *   hold     [.., + revealAt)       the person shows, the light fading out
 *   reveal   [.., + revealLength)   the dark fades away (ease in-out)
 *   after                           nothing: the video as filmed
 *
 * The background is covered by `backColor` at `darkness` the whole time
 * until the reveal; `rhythm` 'uneven' makes the flicker irregular, the way
 * a failing light flickers, instead of a steady strobe.
 */

export const REVEAL_PRESETS = [
  { id: 'rapid', label: 'Rapid strobe', description: 'Fast, hard flashes, then the room snaps in.',
    values: { speed: 16, flickerLength: 0.6, flash: 0.9, darkness: 1, revealAt: 0, revealLength: 0.25, glow: 0, rhythm: 'even' } },
  { id: 'cinematic', label: 'Cinematic flicker', description: 'An uneven flicker like a failing light, a pause, then a slow reveal.',
    values: { speed: 8, flickerLength: 1, flash: 0.5, darkness: 0.95, revealAt: 0.3, revealLength: 0.8, glow: 0.3, rhythm: 'uneven' } },
  { id: 'slow', label: 'Slow reveal', description: 'A few soft flickers, then the room fades up slowly.',
    values: { speed: 4, flickerLength: 1.2, flash: 0.2, darkness: 0.9, revealAt: 0.5, revealLength: 1.5, glow: 0, rhythm: 'even' } },
  { id: 'burst', label: 'Light burst', description: 'The person bursts in bright and glowing, then the room appears.',
    values: { speed: 10, flickerLength: 0.5, flash: 1, darkness: 1, revealAt: 0.15, revealLength: 0.4, glow: 0.8, rhythm: 'even' } }
];
export const REVEAL_PRESET_IDS = REVEAL_PRESETS.map((p) => p.id);
export const REVEAL_RHYTHMS = ['even', 'uneven'];

/** How long the whole reveal takes: flicker, hold and reveal. */
export function revealTotal(a) {
  return (a.flickerLength || 0) + (a.revealAt || 0) + (a.revealLength || 0);
}

/** A steady number in [0, 1) for flicker step `i` (the same every time, preview and export alike). */
function unit(i) {
  const x = Math.sin((i + 1) * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Whether the person shows at `t` seconds into the flicker. Each flicker is
 * an on and an off, so a half-step is 1 / (2 × speed). Uneven: each
 * half-step is stretched or squeezed (0.45× to 1.75×) so it stutters.
 * The first step is always on, so the person is seen at once.
 */
export function flickerOnAt(t, speed, rhythm = 'even') {
  const half = 1 / (2 * Math.max(0.5, speed || 1));
  if (rhythm !== 'uneven') return Math.floor(t / half) % 2 === 0;
  let at = 0;
  for (let i = 0; i < 10000; i++) {
    at += half * (0.45 + 1.3 * unit(i));
    if (t < at) return i % 2 === 0;
  }
  return true;
}

const easeInOut = (p) => (p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2);

/**
 * The look at `t` seconds into the effect, or null when it draws nothing:
 *   phase   'flicker' | 'hold' | 'reveal'
 *   on      the person shows through the dark
 *   cover   how dark the rest of the frame is (0 to 1)
 *   fill    how far the person is lit with the flash colour (1 = solid)
 *   glow    the halo thrown off the person (0 to 1)
 */
export function revealStateAt(t, a) {
  if (!(t >= 0)) return null;
  const flicker = Math.max(0, a.flickerLength || 0);
  const hold = Math.max(0, a.revealAt || 0);
  const reveal = Math.max(0, a.revealLength || 0);
  const darkness = Math.min(1, Math.max(0, a.darkness ?? 1));
  const flash = Math.min(1, Math.max(0, a.flash ?? 0));
  const glow = Math.min(1, Math.max(0, a.glow ?? 0));
  if (t < flicker) {
    const on = flickerOnAt(t, a.speed, a.rhythm);
    return { phase: 'flicker', on, cover: darkness, fill: on ? flash : 0, glow: on ? glow : 0 };
  }
  if (t < flicker + hold) {
    const p = (t - flicker) / hold;
    return { phase: 'hold', on: true, cover: darkness, fill: flash * (1 - p), glow: glow * (1 - p) };
  }
  if (t < flicker + hold + reveal) {
    const p = (t - flicker - hold) / reveal;
    return { phase: 'reveal', on: true, cover: darkness * (1 - easeInOut(p)), fill: 0, glow: 0 };
  }
  return null;
}
