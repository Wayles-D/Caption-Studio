/**
 * 3D SCENES (V2.9.91) — pictures and words standing in a real room: a floor
 * that reflects them, a camera that travels past them, things nearer moving
 * more than things farther away (./space3d.js).
 *
 * Rules they all keep, because they are what makes them look made by a person:
 *   - words have their own clear space and never lie over a picture;
 *   - one typeface, one size of line, and at most one colour besides ink;
 *   - only real pictures are shown (a soft plain card until one is picked);
 *   - the room is the same in every scene of a look, and the camera leaves one
 *     scene the way it enters the next, so a row of them is one long move.
 *
 * Each fits itself to its clip's length, and to the voice when it follows one
 * (./voice.js). A level camera keeps upright things upright, so only what is
 * turned has to be put in perspective.
 */
import { keys } from './props.js';
import { mixColours } from '../keyframes.js';
import { perspectiveDistance } from '../transform3d.js';
import { cue, timesFor } from './voice.js';
import { fit, shape, rect, circle, cover, light, frame, sceneOf } from './fullScenes.js';

const FACE = { font: 'Instrument Sans Narrow', weight: 700, track: -0.022 };
const LENS = 90;
/** Slows into place; speeds away. The two ends match, so one scene's exit is the next one's entrance. */
const LAND = 'cubic-bezier(0.12, 0.9, 0.24, 1)';
const GO = 'cubic-bezier(0.72, 0, 0.9, 0.35)';
const GLIDE = 'cubic-bezier(0.45, 0.05, 0.3, 1)';
const r1 = (v) => Math.round(v * 10) / 10;
/** How light a colour is, 0–1. */
const lumOf = (hex) => { const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255); return v[0] * 0.21 + v[1] * 0.72 + v[2] * 0.07; };

/** The rooms: wall above, light behind the subject, floor; the ink, and the quieter ink. */
export const ROOMS = {
  gallery: { label: 'White room', wall: '#CDD1D6', glow: '#FBFBFC', floor: '#DFE2E6', ink: '#0E0F11', quiet: '#5E646C', shade: 0.34, mirror: 0.2 },
  night: { label: 'Dark room', wall: '#050607', glow: '#2B2F36', floor: '#0C0E10', ink: '#F7F8F9', quiet: '#949BA5', shade: 0.75, mirror: 0.26 },
  green: { label: 'Green room', wall: '#03211A', glow: '#14614B', floor: '#07352A', ink: '#F4F8F5', quiet: '#9CC4B4', shade: 0.6, mirror: 0.24 },
  blue: { label: 'Blue room', wall: '#0A1E63', glow: '#3F6BFF', floor: '#142E8C', ink: '#FFFFFF', quiet: '#BCCBFF', shade: 0.55, mirror: 0.24 }
};
const roomOf = (id) => ROOMS[id] || ROOMS.gallery;

// --- The room ---------------------------------------------------------------------------------

/** Measures every scene shares. `floor` is the line things stand on. */
function setOut(width, height) {
  const m = frame(width, height); const f = perspectiveDistance(LENS, width);
  return { ...m, f, floor: height * (m.tall ? 0.56 : 0.8), back: width * 2.2, edge: width * (m.tall ? 0.08 : 0.075) };
}

/** Wall, light and floor: one far, wide sheet, so the camera can travel along it. */
function room(m, width, height, look, at = 0, long = 0) {
  const c = roomOf(look); const k = (m.f + m.back) / m.f; const W = width * 14 + long * 2; const H = height * k * 1.7;
  // Where the floor meets the wall, on that far sheet.
  const seam = (0.5 + (m.floor - height / 2) / H + 0.012) || 0.5; const wall = mixColours(c.wall, c.glow, 0.42);
  const top = rect(W, H * seam); const low = rect(W, H * (1 - seam) + height); const y0 = height / 2 - H / 2;
  return [
    shape('wall', 'Wall', top, m.cx, y0 + (H * seam) / 2, { gradient: { type: 'linear', angle: 90, colors: [c.wall, wall, mixColours(wall, c.glow, 0.35)] } }, { transform: { z: m.back + 4 } }),
    shape('ground', 'Floor', low, m.cx, y0 + H * seam + (H * (1 - seam) + height) / 2, { gradient: { type: 'linear', angle: 90, colors: [mixColours(c.floor, c.glow, 0.45), c.floor, mixColours(c.floor, c.wall, 0.55)] } }, { transform: { z: m.back + 3 } }),
    shape('glow', 'Light on the wall', circle(Math.max(width, height) * 2.1 * (m.tall ? 1 : 0.95)), m.cx + at, height * 0.42, light(c.glow), { transform: { z: m.back + 2, scaleY: 0.78 } }),
    shape('pool', 'Light on the floor', circle(width * 2.1), m.cx + at, y0 + H * seam + height * 0.2, light(mixColours(c.floor, c.glow, 0.85)), { transform: { z: m.back + 1, scaleY: 0.2, opacity: 0.8 } })
  ];
}

/**
 * The camera. Between arriving and leaving it is never quite still: it goes on
 * from `from` to `to` (each { x, y, z } off the middle; z + is closer).
 */
function camera(m, width, seconds, flow, from = {}, to = {}, ease = GLIDE) {
  const comes = flow === 'both' || flow === 'in'; const goes = flow === 'both' || flow === 'out';
  const settle = Math.min(0.85, seconds * 0.4); const leave = Math.max(settle, seconds - Math.min(0.42, seconds * 0.22));
  const way = (key, rest, off) => {
    const a = rest + (from[key] || 0); const b = rest + (to[key] || 0);
    // How far along the slow move it is when it has settled, so nothing jumps.
    const k = [[0, comes ? a - off * 0.8 : a]];
    if (comes) k.push([settle, a + (b - a) * 0.12, LAND]);
    k.push([goes ? leave : seconds, b, comes ? 'sine-in-out' : ease]);
    if (goes) k.push([seconds, b + off, GO]);
    return keys(k);
  };
  return { id: 'camera', name: 'Camera', kind: 'camera', camera: { perspective: LENS }, transform: { x: way('x', m.cx, width * 1.05), y: way('y', m.cy, 0), z: way('z', 0, 0) } };
}
/**
 * The words' own place: they go along with the camera's slow move, so they
 * stay where they can be read, and are left behind when it travels on.
 * Everything in it is placed from the middle of the frame.
 */
function beside(m, cam, seconds, flow) {
  const leaves = flow === 'both' || flow === 'out'; const comes = flow === 'both' || flow === 'in';
  const calm = (prop, sign) => {
    let k = prop.k.slice(); if (comes && k.length > 2) k = [{ ...k[1], t: 0, e: undefined }, ...k.slice(1)]; if (leaves) k = [...k.slice(0, -1)];
    return { k: k.map((e) => ({ t: e.t, v: e.v * sign, ...(e.e ? { e: e.e } : {}) })) };
  };
  return { id: 'words', name: 'Words', kind: 'group', transform: { x: calm(cam.transform.x, 1), y: calm(cam.transform.y, 1), z: calm(cam.transform.z, 1) } };
}
/** Parts placed on the frame, moved into the words' place. */
const into = (m, nodes) => nodes.map((n) => ({ ...n, parent: 'words', transform: { ...n.transform, x: n.transform.x - m.cx, y: n.transform.y - m.cy } }));

// --- Things in it -----------------------------------------------------------------------------

/** Words, set from their left edge; (x, y) is the left of their middle line. */
function line(id, name, look, set, x, y, { anim, quiet = false, align = 'left', transform = {}, weight = FACE.weight, ...rest } = {}) {
  const c = roomOf(look);
  return {
    id, name, kind: 'text', ...rest, transform: { x, y: y + set.size * 0.34, ...transform },
    text: { content: set.content, font: FACE.font, size: set.size, weight, color: quiet ? c.quiet : c.ink, align, tracking: weight === 400 ? -0.005 : FACE.track, lineHeight: 1.02, italic: false },
    ...(anim ? { textAnim: { in: { style: 'rise', by: 'word', order: 'start', each: 0.55, gap: 0.09, ...anim } } } : {})
  };
}
const setIn = (glyphs, text, w, max, lines, maxH) => fit(glyphs, text, w, max, { ...FACE, lines, maxH });
const small = (glyphs, text, w, size) => fit(glyphs, text, w, size, { font: FACE.font, weight: 400, track: -0.005, lines: 2 });

/** A picture, or a plain card standing in for it until one is picked. */
function face(id, name, source, w, h, look, rest = {}) {
  const { transform = {}, ...more } = rest;
  if (source) return { id, name, kind: 'media', ...more, transform, media: { source, w: r1(w), h: r1(h), fit: 'cover' } };
  const c = roomOf(look);
  return { ...shape(id, `${name} (pick one)`, rect(w, h, Math.min(w, h) * 0.012), 0, 0, { gradient: { type: 'linear', angle: 65, colors: [mixColours(c.floor, c.ink, 0.12), mixColours(c.floor, c.ink, 0.26)] } }, more), transform: { x: 0, y: 0, ...transform } };
}

/**
 * Something upright on the floor with its reflection and the shadow it stands
 * in. `place` moves the lot (x, z, rotateY…); its feet are at `floor`.
 */
function standing(id, name, source, w, h, m, look, place, { cutout = false, ...rest } = {}) {
  const c = roomOf(look); const { opacity, ...where } = place;
  const media = (part, extra) => { const n = face(part, name, source, w, h, look, extra); if (cutout && n.media) n.media.fit = 'contain'; return n; };
  return [
    { id, name, kind: 'group', ...rest, transform: { y: m.floor, ...where, ...(opacity !== undefined ? { opacity } : {}) } },
    shape(`${id}-shade`, 'Shadow it stands in', circle(w * 1.12), 0, h * 0.004, light('#000000'), { parent: id, transform: { scaleY: Math.min(0.12, (h * 0.075) / w), opacity: c.shade } }),
    // The floor's reflection: the same thing upside down, fading as it goes from the feet.
    media(`${id}-mirror`, { parent: id, transform: { y: h / 2 + h * 0.004, scaleY: -1, opacity: c.mirror } }),
    shape(`${id}-fade`, 'Reflection fades', rect(w * 1.04, h * 1.02), 0, h * 0.515, { gradient: { type: 'linear', angle: 90, colors: [`${c.floor}00`, `${c.floor}C8`, `${c.floor}FF`, `${c.floor}FF`] } }, { parent: id }),
    media(`${id}-face`, { parent: id, transform: { y: -h / 2 } })
  ];
}

const ratioOf = (r, lo = 0.62, hi = 1.9) => (r > 0 ? Math.max(lo, Math.min(hi, r)) : 1.25);
const sized = (ratio, maxW, maxH) => { const h = Math.min(maxH, maxW / ratio); return { w: h * ratio, h }; };
/** The words' own column, away from the picture: { x, y, w, h } (x its left edge, y its middle). */
function column(m, width, height, side) {
  if (m.tall) return { x: m.edge, y: height * 0.76, w: width - m.edge * 2, h: height * 0.24 };
  const w = width * 0.33;
  return { x: side === 'left' ? m.edge : width - m.edge - w, y: height * 0.47, w, h: height * 0.52 };
}
/** A line and, under it, a smaller one, together about the column's middle. */
function twoLines(glyphs, look, at, text, under, m, heard, start) {
  const a = setIn(glyphs, text, at.w, m.u * (m.tall ? 0.115 : 0.125), 4, at.h * (under ? 0.78 : 1));
  const ah = a.size * (a.lines * 1.02); const b = under ? small(glyphs, under, at.w, Math.max(m.u * 0.034, a.size * 0.34)) : null;
  const gap = m.u * 0.035; const all = ah + (b ? gap + b.size * b.lines : 0); const top = at.y - all / 2;
  const when = cue(text, heard, start); const later = when + 0.35 + a.content.split(/\s+/).length * 0.09;
  // Never before the line it sits under, whichever is said first ("a photographer named Muybridge").
  const said = cue(under, heard, later); const done = Math.max(when, ...(timesFor(text, heard) || []).filter((t) => t != null)) + 0.3;
  const under1 = { start: Math.max(said, done), gap: 0.05, ...(said < done ? { at: under.split(/\s+/).filter(Boolean).map((_, i) => done + i * 0.08) } : {}) };
  return [
    line('line', 'Line', look, a, at.x, top + ah / 2, { anim: { start: when } }),
    ...(b ? [line('under', 'Small line', look, b, at.x, top + ah + gap + (b.size * b.lines) / 2, { quiet: true, weight: 400, anim: under1 })] : [])
  ];
}

// --- The scenes -------------------------------------------------------------------------------

/** A picture slides in across the floor, turning to face you, and stops beside your words. */
export function photoSlide({ width, height, glyphs, seconds, heard, line: text, under, picture, pictureRatio, look, side, flow }) {
  const m = setOut(width, height); const { w, h } = sized(ratioOf(pictureRatio), width * (m.tall ? 0.8 : 0.44), height * (m.tall ? 0.42 : 0.68));
  const right = side !== 'left'; const sign = right ? 1 : -1;
  const out = Math.max(width * 0.27, m.edge + w / 2);
  const px = m.tall ? m.cx : right ? width - out : out;
  const land = Math.min(1.35, seconds * 0.5); const at = 0.05;
  const cam = camera(m, width, seconds, flow, { x: -sign * width * 0.05, z: 0 }, { x: sign * width * (w > width * 0.36 ? 0.02 : 0.05), z: width * 0.08 });
  return sceneOf(width, height, roomOf(look).wall, [
    cam, ...room(m, width, height, look, m.tall ? 0 : px - m.cx),
    ...standing('photo', 'Picture', picture, w, h, m, look, {
      x: keys([[at, px + sign * width * 1.25], [at + land, px, LAND]]),
      z: keys([[at, -width * 0.35], [at + land, 0, LAND]]),
      rotateY: keys([[at, sign * 70], [at + land, sign * 27, LAND], [Math.max(at + land + 0.1, seconds), sign * 15, 'linear']])
    }, { motionBlur: { shutter: 150, samples: 14 } }),
    beside(m, cam, seconds, flow), ...into(m, twoLines(glyphs, look, column(m, width, height, right ? 'left' : 'right'), text, under, m, heard, 0.55))
  ]);
}

/** A row of pictures stands along the floor and the camera walks past every one. */
export function photoWalk({ width, height, glyphs, seconds, heard, line: text, under, pictures, picturesRatio, look, numbers, flow }) {
  const m = setOut(width, height); const list = pictures?.length ? pictures : ['', '', '', '']; const n = list.length;
  const { w, h } = sized(ratioOf(picturesRatio, 0.7, 1.9), width * (m.tall ? 0.66 : 0.4), height * (m.tall ? 0.36 : 0.5));
  const step = w * 1.12; const far = width * 0.42; const first = m.cx + (m.tall ? 0 : width * 0.12);
  const at = { x: m.edge, y: m.tall ? height * 0.76 : height * 0.15, w: m.tall ? width - m.edge * 2 : width * 0.7, h: height * (m.tall ? 0.22 : 0.2) };
  const s = setIn(glyphs, text, at.w, m.u * (m.tall ? 0.11 : 0.1), m.tall ? 3 : 1, at.h); const when = cue(text, heard, 0.35);
  const c = roomOf(look); const run = step * (n - 1);
  // The words travel with the camera, so they stay where they can be read.
  const cam = camera(m, width, seconds, flow, {}, { x: run }, 'sine-in-out');
  const kept = beside(m, cam, seconds, flow);
  const b = under ? small(glyphs, under, at.w, m.u * 0.04) : null;
  return sceneOf(width, height, c.wall, [
    cam, ...room(m, width, height, look, 0, run),
    ...list.flatMap((source, i) => [
      ...standing(`photo-${i + 1}`, `Picture ${i + 1}`, source, w, h, m, look, { x: first + i * step, z: i % 2 ? far * 0.6 : 0, rotateY: 32 }),
      ...(numbers === 'on' ? [line(`number-${i + 1}`, `Number ${i + 1}`, look, { content: String(i + 1), size: r1(h * 0.13) }, 0, h * 0.1, { parent: `photo-${i + 1}`, quiet: true, align: 'center', transform: { x: -w * 0.44 } })] : [])
    ]),
    kept,
    line('line', 'Line', look, s, at.x - m.cx, at.y - m.cy, { parent: 'words', anim: { start: when } }),
    ...(b ? [line('under', 'Small line', look, b, at.x - m.cx, at.y - m.cy + s.size * s.lines * 0.52 + m.u * 0.045, { parent: 'words', quiet: true, weight: 400, anim: { start: cue(under, heard, when + 0.6), gap: 0.05 } })] : [])
  ]);
}

/** One frame on the floor: your pictures turn over in it, slowly, then so fast that they move. */
export function comeAlive({ width, height, glyphs, seconds, heard, line: text, under, pictures, picturesRatio, look, pace, flow }) {
  const m = setOut(width, height); const list = pictures?.length ? pictures : [''];
  const { w, h } = sized(ratioOf(picturesRatio, 0.62, 2.2), width * (m.tall ? 0.84 : 0.47), height * (m.tall ? 0.4 : 0.6));
  const px = m.tall ? m.cx : width - m.edge * 0.8 - w / 2; const fps = pace === 'slow' ? 6 : 13;
  // Each picture stays a little less long than the last until it runs.
  const turns = []; let t = 0.15; let i = 0; let hold = pace === 'run' ? 1 / fps : Math.min(0.5, seconds * 0.12);
  while (t < seconds && turns.length < 900) { turns.push([Math.round(t * 1000) / 1000, list[i++ % list.length]]); t += hold; hold = Math.max(1 / fps, hold * 0.8); }
  const nodes = standing('photo', 'Pictures', list[0], w, h, m, look, { x: px, rotateY: keys([[0, 34], [seconds, 12, 'sine-in-out']]) });
  if (list[0] && turns.length > 1) nodes.forEach((n) => { if (n.media) n.media = { ...n.media, source: keys([[0, list[0]], ...turns.filter(([x]) => x > 0)]) }; });
  const cam = camera(m, width, seconds, flow, { x: -width * 0.04 }, { x: m.tall ? 0 : width * 0.03, z: width * 0.05 });
  return sceneOf(width, height, roomOf(look).wall, [
    cam, ...room(m, width, height, look, m.tall ? 0 : px - m.cx), ...nodes,
    beside(m, cam, seconds, flow), ...into(m, twoLines(glyphs, look, column(m, width, height, 'left'), text, under, m, heard, 0.4))
  ]);
}

/** A cut-out stands on the floor before one big word, its place far behind; the camera moves and they come apart. */
export function standOut({ width, height, glyphs, seconds, heard, word, line: text, front, frontRatio, back, backRatio, look, flow }) {
  const m = setOut(width, height); const c = roomOf(look); const feet = height * (m.tall ? 0.8 : 0.93); const here = { ...m, floor: feet };
  const fr = frontRatio > 0 ? frontRatio : 0.75; const { w, h } = sized(fr, width * (m.tall ? 0.86 : 0.6), height * (m.tall ? 0.5 : 0.78));
  const px = m.tall ? m.cx : width * 0.68; const deep = width * 0.55; const k = (m.f + deep) / m.f;
  // The word stands behind: made larger, so from here it still fills what it should.
  // On a wide frame it stops just behind the shoulder, so it can always be read.
  const clear = m.tall ? width * 0.92 : px - w * 0.3 - m.edge;
  const big = setIn(glyphs, word, clear, m.u * (m.tall ? 0.42 : 0.5), m.tall ? 1 : 2);
  const wy = height * (m.tall ? 0.2 : 0.36); const when = cue(word, heard, 0.35);
  const s = text ? setIn(glyphs, text, width * (m.tall ? 0.8 : 0.3), m.u * 0.07, 3) : null;
  const B = back && backRatio > 0 ? backRatio : 1.6; const bk = (m.f + m.back) / m.f; const bh = Math.max(height, width / B) * bk * 1.25;
  return sceneOf(width, height, c.wall, [
    camera(m, width, seconds, flow, { x: width * 0.07, z: 0 }, { x: -width * 0.06, z: width * 0.12 }),
    ...room(m, width, height, look, px - m.cx),
    ...(back ? [{ id: 'back', name: 'Back picture', kind: 'media', transform: { x: m.cx, y: m.cy, z: m.back - 10 }, media: { source: back, w: r1(bh * B), h: r1(bh), fit: 'cover' } },
      shape('haze', 'Haze in front of it', cover(width * bk * 2.4, height * bk * 1.4), m.cx, m.cy, c.wall, { transform: { z: m.back - 20, opacity: 0.45 } })] : []),
    line('word', 'Big word', look, { ...big, size: big.size * k }, m.tall ? m.cx : m.cx + (m.edge - m.cx) * k, m.cy + (wy - m.cy) * k, { align: m.tall ? 'center' : 'left', transform: { z: deep }, anim: { by: 'letter', start: when, gap: 0.03, each: 0.6 } }),
    ...standing('front', 'Cut-out', front, w, h, here, look, { x: keys([[0, px + width * 0.5], [Math.min(1.2, seconds * 0.45), px, LAND]]), z: 0 }, { cutout: true }),
    ...(s ? [line('line', 'Small line', look, s, m.tall ? m.cx : m.edge, height * (m.tall ? 0.9 : 0.74), { align: m.tall ? 'center' : 'left', anim: { start: cue(text, heard, when + 0.6) } })] : [])
  ]);
}

/** Your words stand on the floor, or lie along it, and the camera goes to them. */
export function wordsStand({ width, height, glyphs, seconds, heard, line: text, under, look, lie, flow }) {
  const m = setOut(width, height); const c = roomOf(look); const flat = lie === 'floor'; const lines = m.tall ? 5 : 2;
  const s = setIn(glyphs, text, width * (m.tall ? 0.84 : 0.76), m.u * (m.tall ? 0.17 : 0.2), lines, height * 0.46);
  const when = cue(text, heard, 0.3); const block = s.size * s.lines * 1.02; const foot = m.cy + block / 2 + (m.tall ? 0 : height * 0.02);
  const b = under ? small(glyphs, under, width * 0.8, m.u * 0.042) : null;
  const anim = { start: when };
  const said = flat
    ? [line('line', 'Line', look, { ...s, size: s.size * 1.15 }, m.cx, height * 0.6, { align: 'center', anim, transform: { rotateX: 48 } })]
    : [
      // In a mirror each line is upside down, the last one first.
      { id: 'mirror', name: 'Reflection', kind: 'group', transform: { x: m.cx, y: foot, scaleY: -1, opacity: c.mirror * 0.62 }, effects: { blur: r1(m.u * 0.004) } },
      line('mirror-line', 'Line, reflected', look, s, 0, -block / 2, { parent: 'mirror', align: 'center', anim }),
      shape('mirror-fade', 'Reflection fades', rect(width * 3, block * 1.1), m.cx, foot + block * 0.55, { gradient: { type: 'linear', angle: 90, colors: [`${c.floor}30`, `${c.floor}E8`, `${c.floor}FF`] } }, { transform: { opacity: 0.0 } }),
      line('line', 'Line', look, s, m.cx, foot - block / 2, { align: 'center', anim })
    ];
  return sceneOf(width, height, c.wall, [
    camera(m, width, seconds, flow, { z: -width * 0.04 }, { z: width * 0.12 }), ...room({ ...m, floor: foot }, width, height, look), ...said,
    ...(b ? [line('under', 'Small line', look, b, m.cx, flat ? height * 0.22 : foot - block - m.u * 0.07, { quiet: true, weight: 400, align: 'center', anim: { start: cue(under, heard, when + 0.5), gap: 0.05 } })] : [])
  ]);
}

const SPOTS = { whole: [0, 0, 1], middle: [0, 0, 1.7], left: [-0.26, -0.1, 1.9], right: [0.26, -0.1, 1.9], top: [0, -0.24, 1.8], bottom: [0, 0.25, 1.8] };
/** A screen, or your video, stands turned away; it swings to face you, then you go in to what matters. */
export function screenShow({ width, height, glyphs, seconds, heard, line: text, picture, pictureRatio, shows, spot, look, flow }) {
  const m = setOut(width, height); const c = roomOf(look); const video = shows === 'video';
  const R = video ? (m.tall ? 0.5625 : 1.7778) : ratioOf(pictureRatio, 0.45, 2.4); const { w, h } = sized(R, width * (m.tall ? 0.86 : 0.6), height * (m.tall ? 0.5 : 0.66));
  const px = m.tall ? m.cx : width - m.edge * 0.7 - w / 2; const py = m.tall ? height * 0.36 : height * 0.48; const [sx, sy, near] = SPOTS[spot] || SPOTS.whole;
  // Going in: as close as makes that part of the screen fill the frame.
  const fill = Math.max(width / w, height / h) * (spot === 'whole' ? 0.94 : near * 0.72); const z = m.f * (1 - 1 / fill); const swing = Math.min(1.5, seconds * 0.42); const inAt = Math.min(seconds * 0.5, seconds - 0.8);
  const cam = camera(m, width, seconds, flow);
  const goes = flow === 'both' || flow === 'out'; const settle = Math.min(0.85, seconds * 0.4); const comes = flow === 'both' || flow === 'in'; const last = goes ? seconds - Math.min(0.42, seconds * 0.22) : seconds;
  const aim = (from, to, off) => keys([...(comes ? [[0, from - off * 0.8], [settle, from, LAND]] : [[0, from]]), [Math.max(settle + 0.05, inAt), from], [Math.max(settle + 0.1, Math.min(last, inAt + 1.2)), to, GLIDE], ...(goes ? [[seconds, to + off / fill, GO]] : [])]);
  cam.transform = { x: aim(m.cx, px + sx * w, width * 1.05), y: aim(m.cy, py + sy * h, 0), z: aim(0, z, 0) };
  const s = setIn(glyphs, text, m.tall ? width - m.edge * 2 : width - w - m.edge * 2.1, m.u * (m.tall ? 0.11 : 0.115), 4, height * 0.5); const when = cue(text, heard, 0.45);
  const rim = m.u * 0.012;
  return sceneOf(width, height, c.wall, [
    cam, ...room(m, width, height, look, px - m.cx),
    { id: 'screen', name: 'Screen', kind: 'group', transform: { x: px, y: py, rotateY: keys([[0, m.tall ? -30 : -46], [swing, m.tall ? -12 : -17, LAND], [Math.max(swing + 0.1, inAt), m.tall ? -10 : -14, 'linear'], [Math.max(swing + 0.2, Math.min(seconds, inAt + 1)), 0, GLIDE]]) } },
    shape('screen-shade', 'Shadow', rect(w * 1.02, h * 1.02, rim * 2), 0, h * 0.03, '#000000', { parent: 'screen', transform: { opacity: c.shade * 0.8 }, effects: { blur: r1(m.u * 0.05) } }),
    shape('screen-rim', 'Edge', rect(w + rim * 1.4, h + rim * 1.4, rim * 1.6), 0, 0, mixColours('#15171A', c.wall, 0.12), { parent: 'screen' }),
    video ? shape('screen-face', 'The video', rect(w, h, rim), 0, 0, { color: '#101418', media: 'video', fit: 'cover' }, { parent: 'screen' }) : face('screen-face', 'Screen picture', picture, w, h, look, { parent: 'screen' }),
    line('line', 'Line', look, s, m.edge, m.tall ? height * 0.77 : py, { anim: { start: when }, transform: { opacity: keys([[Math.max(0, inAt), 1], [inAt + 0.35, 0]]) } })
  ]);
}

/** Everything you made, side by side at different depths: the camera backs away until it is all in. */
export function pictureWall({ width, height, glyphs, seconds, heard, line: text, pictures, picturesRatio, look, flow }) {
  const m = setOut(width, height); const c = roomOf(look); const list = pictures?.length ? pictures : ['', '', '', '', '', '']; const R = ratioOf(picturesRatio, 0.55, 1.9);
  const across = m.tall ? 3 : 5; const rows = m.tall ? 5 : 3; const h = m.tall ? (width * 0.44) / R : height * 0.42; const w = h * R; const gap = m.u * 0.045; const nodes = [];
  const mid = Math.floor(across / 2); const midRow = Math.floor(rows / 2); let n = 0;
  // From the middle outwards, so the first picture is the one it starts on.
  const spots = []; for (let r = 0; r < rows; r++) for (let q = 0; q < across; q++) spots.push([q - mid, r - midRow]);
  spots.sort((a, b) => Math.hypot(a[0], a[1] * 1.2) - Math.hypot(b[0], b[1] * 1.2));
  spots.forEach(([q, r]) => {
    const i = n++; const deep = i ? ((i * 37) % 5) * width * 0.018 : 0; const k = (m.f + deep) / m.f; 
    nodes.push(face(`photo-${i + 1}`, `Picture ${i + 1}`, list[i % list.length], w * k * 0.98, h * k * 0.98, look, { transform: { x: m.cx + q * (w + gap) * k, y: m.cy - height * 0.1 + r * (h + gap) * k, z: deep }, effects: { shadowOpacity: c.shade * 0.7, shadowBlur: r1(m.u * 0.04), shadowY: r1(m.u * 0.02) } }));
  });
  const start = m.f * (1 - 1 / (Math.max(width / w, height / h) * 0.98)); const end = m.f * (1 - 1 / (Math.min(width / ((across - 0.6) * (w + gap)), height / ((rows - 0.5) * (h + gap)))));
  // The words have the foot of the frame to themselves: the wall melts into the room before it reaches them.
  const s = setIn(glyphs, text, width * 0.86, m.u * (m.tall ? 0.12 : 0.13), m.tall ? 3 : 1, height * 0.2); const when = cue(text, heard, Math.min(seconds * 0.3, 1));
  const goes = flow === 'both' || flow === 'out'; const last = goes ? seconds - Math.min(0.42, seconds * 0.22) : seconds;
  const z = keys([[0, start], [Math.max(0.6, Math.min(last - 0.1, seconds * 0.62)), end * 0.92, GLIDE], [last, end, 'linear']]);
  const x = keys([[0, m.cx], [last, m.cx], ...(goes ? [[seconds, m.cx + width * 1.6, GO]] : [])]);
  return sceneOf(width, height, c.wall, [
    { id: 'camera', name: 'Camera', kind: 'camera', camera: { perspective: LENS }, transform: { x, y: m.cy, z } },
    ...room(m, width, height, look), ...nodes,
    // Held close to the camera, in front of every picture however far in it has gone.
    { id: 'words', name: 'Words', kind: 'group', transform: { x, y: m.cy, z: { k: z.k.map((e) => ({ ...e, v: e.v - m.f * 0.6 })) }, scale: 0.4 } },
    shape('foot', 'Room for the words', rect(width * 1.1, height * 0.62), 0, height * 0.21, { gradient: { type: 'linear', angle: 90, colors: [`${c.wall}00`, `${c.wall}F0`, `${c.wall}FF`, `${c.wall}FF`] } }, { parent: 'words' }),
    line('line', 'Line', look, s, 0, height * (m.tall ? 0.34 : 0.355), { parent: 'words', align: 'center', anim: { start: when } })
  ]);
}

/**
 * A case file lands on a table seen at an angle, slides to a stop and opens;
 * then your pictures are thrown down on it, one by one. Everything lies flat on
 * the table (it is the table that is tilted), so it all shares one perspective.
 *
 * Nearer parts are drawn on top, and lower on a tilted table is nearer. So each
 * thing sits in its own layer at the table's middle, a hair above the last: what
 * was put down later is on top, wherever on the table it is.
 */
export function caseFile({ width, height, glyphs, seconds, heard, line: text, under, tag: label, pictures, picturesRatio, file: fileColor, surface, surfaceRatio, look, side, flow }) {
  const m = setOut(width, height); const c = roomOf(look); const u = m.u; const list = pictures?.length ? pictures : ['', '', '']; const n = list.length;
  const file = /^#[0-9a-f]{6}$/i.test(fileColor || '') ? fileColor : '#8C9BA8'; const sign = side === 'left' ? -1 : 1;
  const px = m.tall ? 0 : sign * width * 0.19; const py = m.tall ? -height * 0.13 : height * 0.03;
  const fw = m.tall ? width * 0.66 : width * 0.33; const fh = fw * 0.76; const cam = camera(m, width, seconds, flow, { z: -width * 0.02 }, { z: width * 0.07 });
  // A tall frame gets a longer lens: with a wide one its near edge would run off the frame.
  const lens = m.tall ? 30 : LENS; cam.camera = { perspective: lens };
  const nodes = []; let k = 0;
  const layer = (id, name) => { nodes.push({ id, name, kind: 'group', parent: 'table', transform: { z: -(k += 1) * u * 0.0006 } }); return id; };
  /** Thrown from (fx, fy): it falls, touches down, then slides a little further, its shadow closing under it. */
  const thrown = (id, name, w, h, at, [fx, fy], [x, y], [turned, lies], parts) => {
    const down = at + 0.4; const rest = at + 0.72; const below = layer(`${id}-under`, 'Its shadow'); const mine = layer(`${id}-layer`, name);
    const gx = keys([[at, fx], [rest, x, LAND]]); const gy = keys([[at, fy], [rest, y, LAND]]); const turn = keys([[at, turned], [rest, lies, LAND]]);
    const fall = 'cubic-bezier(0.5, 0, 0.9, 0.6)'; const high = u * 0.5;
    nodes.push(
      { ...shape(`${id}-shade`, 'Shadow', rect(w, h, u * 0.01), 0, 0, '#000000', { parent: below, in: at, transform: { rotation: turn, x: { k: gx.k.map((e, i) => ({ ...e, v: e.v + (i ? u * 0.008 : u * 0.16) })) }, y: { k: gy.k.map((e, i) => ({ ...e, v: e.v + (i ? u * 0.012 : u * 0.2) })) }, opacity: keys([[at, 0], [down, c.shade * 0.85, fall]]) }, effects: { blur: keys([[at, r1(u * 0.06)], [down, r1(u * 0.013), fall]]) } }) },
      { id, name, kind: 'group', parent: mine, in: at, motionBlur: { shutter: 170, samples: 8 }, transform: { x: gx, y: gy, rotation: turn, z: keys([[at, -high], [down, -u * 0.001, fall]]), rotateX: keys([[at, 16], [down, 0, fall]]) } },
      ...parts.map((q) => ({ ...q, parent: q.parent || id }))
    );
  };
  // The file: its back, a page in it, then a cover that turns away over the top edge.
  const t0 = 0.05; const open = Math.min(0.95, seconds * 0.24); const tab = fh * 0.12; const deep = mixColours(file, '#000000', 0.16); const lit = mixColours(file, '#FFFFFF', 0.12);
  const bars = [0.5, 0.78, 0.7, 0.34, 0.74, 0.62, 0.8, 0.45]; const pw = fw * 0.86; const ph = fh * 0.86;
  const turning = { id: 'cover-turn', name: 'Cover turns', kind: 'group', parent: 'cover-way', transform: { rotateY: keys([[open, 0], [open + 0.62, -176, 'cubic-bezier(0.5, 0, 0.2, 1)']]) } };
  const named = label ? setIn(glyphs, label, fw * 0.62, fh * 0.17, 1) : null;
  // Gone once the cover is edge-on to the eye: from there its other side is seen.
  const printed = named && line('label', 'Name on the file', look, named, 0, fh * 0.5, { parent: 'cover', align: 'center', transform: { opacity: keys([[open + 0.17, 1], [open + 0.19, 0]]) } });
  if (printed) printed.text.color = lumOf(file) > 0.45 ? '#0E0F11' : '#FFFFFF';
  thrown('file', 'The file', fw, fh, t0, [px + sign * width * 0.75, py + height * 0.75], [px, py], [sign * 46, sign * 5], [
    shape('file-tab', 'Tab', rect(fw * 0.3, tab * 2, tab * 0.3), -fw * 0.3, -fh / 2, deep),
    shape('file-back', 'Back of the file', rect(fw, fh, u * 0.008), 0, 0, { gradient: { type: 'linear', angle: 70, colors: [file, deep] } }),
    shape('page', 'Page', rect(pw, ph), 0, 0, { gradient: { type: 'linear', angle: 75, colors: ['#FFFFFF', '#E9ECEF'] } }),
    { id: 'page-lines', name: 'Typed lines', kind: 'group', transform: { z: -u * 0.0002 } },
    ...bars.map((b, i) => shape(`page-${i + 1}`, 'Blacked-out line', rect(pw * b, ph * 0.036), -pw * 0.42 + (pw * b) / 2, -ph * 0.36 + i * ph * 0.1, i % 3 === 1 ? '#14171B' : '#B4BBC2', { parent: 'page-lines' })),
    // Tilts stop short of edge-on, turns do not: so the cover is turned sideways inside a quarter turn.
    { id: 'cover-over', name: 'Cover', kind: 'group', transform: { z: -u * 0.0004 } },
    { id: 'cover-way', name: 'Along its top edge', kind: 'group', parent: 'cover-over', transform: { y: -fh / 2, rotation: 90 } }, turning,
    { id: 'cover', name: 'Cover', kind: 'group', parent: 'cover-turn', transform: { rotation: -90 } },
    shape('cover-face', 'Cover', rect(fw, fh, u * 0.008), 0, fh / 2, { gradient: { type: 'linear', angle: 70, colors: [lit, file] } }, { parent: 'cover' }),
    ...(printed ? [printed] : [])
  ]);
  // The pictures: white-edged prints, each left in view by the ones after it.
  const R = ratioOf(picturesRatio, 0.62, 1.7); const area = fw * fw * (n === 1 ? 0.5 : n < 4 ? 0.34 : 0.27) * (m.tall ? 0.85 : 1); const w = Math.sqrt(area * R); const h = w / R; const rim = u * 0.014;
  const SPOT = n === 1 ? [[0.02, 0.04, -4]] : n === 2 ? [[-0.24, -0.08, -9], [0.26, 0.16, 6]] : [[-0.3, -0.2, -10], [0.34, -0.1, 8], [-0.06, 0.26, -3], [0.42, 0.42, 13], [-0.46, 0.3, -15], [0.06, -0.34, 4]];
  const first = open + 0.35; const gap = n > 1 ? Math.max(0.12, Math.min(0.55, (seconds * 0.72 - first) / (n - 1))) : 0;
  list.forEach((source, i) => {
    const [sx, sy, r] = SPOT[i % SPOT.length]; const from = i % 2 ? -1 : 1; const id = `photo-${i + 1}`;
    thrown(id, `Picture ${i + 1}`, w + rim * 2, h + rim * 2, first + i * gap, [px + from * width * 0.5, py + height * 0.85], [px + sx * fw * (m.tall ? 0.7 : 1), py + sy * fh * (m.tall ? 1.25 : 1)], [r + from * 70, r], [
      shape(`${id}-edge`, 'White edge', rect(w + rim * 2, h + rim * 2, u * 0.003), 0, 0, '#FBFCFD'), face(`${id}-face`, `Picture ${i + 1}`, source, w, h, look)
    ]);
  });
  // The words are on the table too, in their own clear half of it.
  const wy = height * 0.29; const f = perspectiveDistance(lens, width); const near = f / (f - wy * 0.75 - width * 0.07); // How much larger things are drawn down there.
  const at = m.tall ? { x: (-width * 0.42) / near, y: wy, w: (width * 0.84) / near, h: height * 0.24 } : { x: (sign > 0 ? -width * 0.385 : width * 0.1) / 1.3, y: height * 0.02, w: (width * 0.31) / 1.3, h: (height * 0.7) / 1.3 };
  const said = text?.trim() || under ? twoLines(glyphs, look, at, text, under, m, heard, 0.5) : [];
  if (said.length) { const id = layer('words-layer', 'Words'); nodes[nodes.length - 1].transform.scale = m.tall ? 1 : 1.3; nodes.push(...said.map((q) => ({ ...q, parent: id }))); }
  return sceneOf(width, height, mixColours(c.floor, c.wall, 0.45), [
    cam,
    { id: 'table', name: 'Table', kind: 'group', transform: { x: m.cx, y: m.cy, rotateX: keys([[0, 52], [seconds, 40, 'sine-in-out']]), rotation: keys([[0, -sign * 5], [seconds, -sign * 1.5, 'sine-in-out']]) } },
    ...(surface ? [{ id: 'surface', name: 'Table top', kind: 'media', parent: 'table', transform: { x: 0, y: 0, z: u * 0.004, opacity: 0.66 }, media: { source: surface, w: r1(Math.max(width * 2.1, height * 2.6 * (surfaceRatio || 1.5))), h: r1(Math.max(width * 2.1 / (surfaceRatio || 1.5), height * 2.6)), fit: 'cover' } }] : []),
    { ...shape('lamp', 'Lamp light on the table', circle(width * 1.9), px * 0.6, 0, light(mixColours(mixColours(c.floor, c.glow, 0.85), '#FFFFFF', 0.1)), { parent: 'table' }), transform: { x: px * 0.6, y: 0, z: u * 0.002, opacity: surface ? 0.35 : 1 } },
    ...nodes
  ]);
}

/** A quiet ending: your logo or a picture, and one small line, in the light. */
export function quietEnd({ width, height, glyphs, seconds, heard, line: text, picture, pictureRatio, look }) {
  const m = setOut(width, height); const c = roomOf(look); const { w, h } = sized(ratioOf(pictureRatio, 0.3, 4), width * (m.tall ? 0.34 : 0.2), m.u * 0.2);
  const s = setIn(glyphs, text, width * 0.7, m.u * 0.062, 2); const gap = m.u * 0.055; const all = (picture ? h + gap : 0) + s.size * s.lines; const top = m.cy - all / 2; const out = Math.max(1, seconds - 0.7);
  const fade = (from) => keys([[from, 0], [from + 0.7, 1, 'sine-in-out'], [out, 1], [seconds, 0, 'sine-in-out']]);
  return sceneOf(width, height, c.wall, [
    camera(m, width, seconds, 'none', {}, { z: width * 0.05 }, 'linear'), ...room(m, width, height, look),
    ...(picture ? [{ id: 'logo', name: 'Logo', kind: 'media', transform: { x: m.cx, y: top + h / 2, opacity: fade(0.1) }, media: { source: picture, w: r1(w), h: r1(h), fit: 'contain' } }] : []),
    line('line', 'Line', look, s, m.cx, top + all - (s.size * s.lines) / 2, { align: 'center', transform: { opacity: fade(cue(text, heard, 0.45)) } })
  ]);
}

// --- What the gallery offers --------------------------------------------------------------------

const say = (key, label, value) => ({ key, label, type: 'text', value });
/** A line that may be left out. */
const maybe = (key, label, value = '') => ({ key, label, type: 'text', value, optional: true });
const pic = (key, label, hint) => ({ key, label, type: 'picture', value: '', hint });
const many = (label, max, hint) => ({ key: 'pictures', label, type: 'pictures', value: [], max, hint });
const LOOK = { key: 'look', label: 'Room', type: 'choice', value: 'gallery', columns: 2, options: Object.entries(ROOMS).map(([id, r]) => [id, r.label]) };
const FLOW = { key: 'flow', label: 'Camera', type: 'choice', value: 'none', columns: 2, options: [['none', 'Stays with it'], ['both', 'Travels in and on'], ['in', 'Travels in'], ['out', 'Travels on']] };

export const SPACE_SCENES = {
  photoSlide: { label: 'Photo slides in', description: 'A picture slides in across the floor and stops beside your words.', duration: 4.5, build: photoSlide,
    fields: [say('line', 'Line', 'Someone worth knowing'), maybe('under', 'Small line (optional)', 'Name, place or date'), pic('picture', 'Picture'), LOOK, { key: 'side', label: 'Picture on the', type: 'choice', value: 'right', options: [['left', 'Left'], ['right', 'Right']] }, FLOW] },
  photoWalk: { label: 'Walk past pictures', description: 'Your pictures stand in a row and the camera walks past them.', duration: 5, build: photoWalk,
    fields: [say('line', 'Line', 'One after another'), maybe('under', 'Small line (optional)'), many('Pictures, in order', 24), LOOK, { key: 'numbers', label: 'Number them', type: 'choice', value: 'off', options: [['off', 'No'], ['on', 'Yes']] }, FLOW] },
  comeAlive: { label: 'Pictures start to move', description: 'Pictures turn over one by one, faster and faster, until they move like a film.', duration: 4.5, build: comeAlive,
    fields: [say('line', 'Line', 'Still pictures, moving'), maybe('under', 'Small line (optional)'), many('Pictures, in order', 24, 'Pictures taken one after another work best: a run, a jump, a sunset.'), LOOK, { key: 'pace', label: 'Speed', type: 'choice', value: 'build', columns: 3, options: [['build', 'Speeds up'], ['run', 'Fast'], ['slow', 'Slow']] }, FLOW] },
  standOut: { label: 'Cut-out and big word', description: 'Someone stands before one big word, and the camera moves between them.', duration: 4.5, build: standOut,
    fields: [say('word', 'Big word', 'BEGIN'), maybe('line', 'Small line (optional)'), pic('front', 'Cut-out in front', 'Pick a picture, then press "Cut out its background".'), pic('back', 'Picture far behind (optional)'), LOOK, FLOW] },
  wordsStand: { label: 'Words on the floor', description: 'Your words stand on a shining floor, or lie along it.', duration: 4, build: wordsStand,
    fields: [say('line', 'Line', 'Say one thing well'), maybe('under', 'Small line (optional)'), { key: 'lie', label: 'The words', type: 'choice', value: 'stand', options: [['stand', 'Stand'], ['floor', 'Lie down']] }, LOOK, FLOW] },
  screenShow: { label: 'Your screen in 3D', description: 'Your screen or video swings round to face you, then you go in to what matters.', duration: 5, build: screenShow, showsVideo: 'shows',
    fields: [say('line', 'Line', 'See how it works'), { key: 'shows', label: 'On the screen', type: 'choice', value: 'picture', options: [['picture', 'A picture'], ['video', 'Your video']] }, pic('picture', 'Picture of the screen'),
      { key: 'spot', label: 'Go in to', type: 'choice', value: 'whole', columns: 3, options: [['whole', 'All of it'], ['middle', 'Middle'], ['left', 'Left'], ['right', 'Right'], ['top', 'Top'], ['bottom', 'Bottom']] }, LOOK, FLOW] },
  pictureWall: { label: 'Wall of pictures', description: 'The camera backs away from one picture until a whole wall is in view.', duration: 4.5, build: pictureWall,
    fields: [say('line', 'Line', 'All of it, yours'), many('Pictures (the first is the one it starts on)', 15), LOOK, FLOW] },
  caseFile: { label: 'Case file on a table', description: 'A file opens, pictures drop in.', duration: 5, build: caseFile,
    fields: [say('line', 'Line', 'Here is what we know'), maybe('under', 'Small line (optional)'), maybe('tag', 'Name on the file (optional)', 'CASE FILE'), many('Pictures, in the order they land', 6), LOOK, { key: 'file', label: 'File', type: 'colour', value: '#8C9BA8' }, pic('surface', 'Table top (optional)', 'Any picture: a map, wood, a photo.'), { key: 'side', label: 'File on the', type: 'choice', value: 'right', options: [['left', 'Left'], ['right', 'Right']] }, FLOW] },
  quietEnd: { label: 'Quiet ending', description: 'Your logo and one small line, in the light.', duration: 3.5, build: quietEnd,
    fields: [say('line', 'Line', 'Made with care'), pic('picture', 'Logo (optional)'), LOOK] }
};
export const SPACE_SCENE_FONT = { font: FACE.font, weight: FACE.weight, fonts: [{ font: FACE.font, weight: 700, face: 'bold' }, { font: FACE.font, weight: 400, face: 'regular' }] };
