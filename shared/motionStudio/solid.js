/**
 * REAL 3D THINGS (V2.9.121): words, a logo, a shape, a phone or a laptop with
 * thickness, lit and turning. This file is the plain sums, the same in the
 * preview and the export: what the thing is made of (solidLayout), how it
 * stands at a moment (solidPose) and how much of the picture it takes up
 * (solidBox). The drawing needs a graphics chip, so the person's own device
 * does it (src/js/three/): live in the preview, and frame by frame for the
 * export, which is sent those frames (sources.solid in ./render.js).
 *
 * node = { kind: 'solid', solid: { ...SOLID_DEFAULTS, ... } }; every number
 * can have keyframes. Space here is scene pixels, y UP, z toward the viewer.
 */
import { pathData, boundsOfD } from './paths.js';

export const SOLID_KINDS = ['text', 'picture', 'shape', 'phone', 'laptop'];
export const SOLID_SHAPES = [
  { id: 'ball', label: 'Ball' }, { id: 'box', label: 'Box' }, { id: 'donut', label: 'Donut' }, { id: 'coin', label: 'Coin' }, { id: 'cone', label: 'Cone' },
  { id: 'gem', label: 'Gem' }, { id: 'pill', label: 'Pill' }, { id: 'star', label: 'Star' }, { id: 'heart', label: 'Heart' }, { id: 'ring', label: 'Ring' }
];
export const SOLID_LOOKS = [{ id: 'glossy', label: 'Glossy' }, { id: 'matte', label: 'Matte' }, { id: 'metal', label: 'Metal' }, { id: 'glass', label: 'Glass' }, { id: 'glow', label: 'Glow' }];
/** How it comes in. The ones marked letters go one letter after another. */
export const SOLID_ENTERS = [
  { id: 'none', label: 'Just there' }, { id: 'spin', label: 'Spin in' }, { id: 'door', label: 'Swing open' }, { id: 'grow', label: 'Pop' },
  { id: 'tumble', label: 'Tumble in' }, { id: 'thick', label: 'Fill out' },
  { id: 'stand', label: 'Stand up', letters: true }, { id: 'flip', label: 'Flip over', letters: true }, { id: 'pop', label: 'One by one', letters: true }
];
export const SOLID_STAYS = [{ id: 'still', label: 'Still' }, { id: 'spin', label: 'Spin' }, { id: 'swing', label: 'Swing' }, { id: 'float', label: 'Float' }, { id: 'tumble', label: 'Tumble' }];

export const SOLID_DEFAULTS = {
  type: 'text', content: 'HELLO', font: 'Poppins', weight: 800, size: 200, tracking: 0, lineHeight: 1.1, align: 'center',
  shape: 'ball', d: '', source: '', ratio: 1, cut: true,
  // Thickness and rounded edge, in hundredths of the size.
  depth: 30, edge: 3, look: 'glossy', color: '#FFFFFF', side: '#FF6A1F', open: 105,
  tilt: 8, turn: -24, roll: 0, light: -35,
  enter: 'none', enterTime: 1, stay: 'still', pace: 4, sway: 28, leave: 'none', leaveTime: 0.8
};
export const SOLID_LIMITS = {
  size: [10, 4000], tracking: [-20, 100], lineHeight: [0.6, 3], depth: [1, 300], edge: [0, 12], open: [0, 180], light: [-180, 180], ratio: [0.05, 20],
  enterTime: [0.1, 20], leaveTime: [0.1, 20], pace: [0.5, 60], sway: [0, 180], weight: [100, 900]
};
const MAX_LETTERS = 80;
const pick = (list, v, d) => (list.some((x) => (x.id || x) === v) ? v : d);
const num = (v, d) => (Number.isFinite(Number(v)) && v !== '' && v !== null ? Number(v) : d);
const hex = (v, d) => (/^#[0-9a-f]{6}/i.test(String(v)) ? String(v).slice(0, 7) : d);

/** Settings at one moment (keyframes already read), every one of them usable. */
export function solidSafe(raw = {}) {
  const s = { ...SOLID_DEFAULTS, ...raw };
  Object.entries(SOLID_DEFAULTS).forEach(([k, d]) => { if (typeof d === 'number') { const [lo, hi] = SOLID_LIMITS[k] || [-1e5, 1e5]; s[k] = Math.max(lo, Math.min(hi, num(s[k], d))); } });
  s.type = pick(SOLID_KINDS, s.type, 'text'); s.look = pick(SOLID_LOOKS, s.look, 'glossy');
  s.enter = pick(SOLID_ENTERS, s.enter, 'none'); s.leave = pick(SOLID_ENTERS, s.leave, 'none'); s.stay = pick(SOLID_STAYS, s.stay, 'still');
  if (s.shape !== 'path') s.shape = pick(SOLID_SHAPES, s.shape, 'ball');
  s.color = hex(s.color, '#FFFFFF'); s.side = hex(s.side, '#FF6A1F'); s.cut = s.cut !== false;
  s.content = String(s.content ?? '');
  return s;
}

const HEART = 'M0 42C-18 26 -50 8 -50 -16C-50 -34 -37 -44 -24 -44C-13 -44 -4 -38 0 -28C4 -38 13 -44 24 -44C37 -44 50 -34 50 -16C50 8 18 26 0 42Z';
/** Outlines of the flat-cut shapes, 100 wide (y down, as all paths here). */
export function solidOutline(s) {
  if (s.shape === 'path') return s.d || '';
  if (s.shape === 'heart') return HEART;
  if (s.shape === 'star') return pathData({ type: 'star', points: 5, w: 100, h: 100, inner: 0.5 });
  return '';
}

const LAYOUTS = new Map();
/**
 * What it is made of, at size 100: { w, h, d, pieces: [{ x, y, w, h, d?: outline, cx… }] }.
 * Words need their font read first (sources.glyph / sources.advance): null until then.
 */
export function solidLayout(s, sources = {}) {
  const t = s.depth;
  if (s.type === 'text') {
    if (!sources.glyph || !sources.advance) return null;
    const key = JSON.stringify([s.content, s.font, s.weight, s.tracking, s.lineHeight, s.align]);
    let made = LAYOUTS.get(key);
    if (!made) {
      if (sources.advance('.', s.font, 100, s.weight) == null) return null;
      const pieces = []; const lines = s.content.split('\n').map((line, row) => {
        let x = 0; const mine = [];
        [...line].forEach((ch) => {
          const g = ch.trim() && pieces.length + mine.length < MAX_LETTERS ? sources.glyph(ch, s.font, 100, s.weight) : null;
          if (g?.d && g.w > 0) mine.push({ ch, d: g.d, x: x + g.cx, y: -(row * s.lineHeight * 100 + g.cy), w: g.w, h: g.h });
          x += (sources.advance(ch, s.font, 100, s.weight) || 0) + s.tracking;
        });
        pieces.push(...mine);
        const from = mine.length ? Math.min(...mine.map((p) => p.x - p.w / 2)) : 0; const to = mine.length ? Math.max(...mine.map((p) => p.x + p.w / 2)) : 0;
        return { mine, from, to };
      });
      if (!pieces.length) return { w: 0, h: 0, d: t, pieces: [] };
      const w = Math.max(...lines.map((l) => l.to - l.from));
      lines.forEach((l) => { const dx = s.align === 'left' ? -w / 2 - l.from : s.align === 'right' ? w / 2 - l.to : -(l.from + l.to) / 2; l.mine.forEach((p) => { p.x += dx; }); });
      const top = Math.max(...pieces.map((p) => p.y + p.h / 2)); const low = Math.min(...pieces.map((p) => p.y - p.h / 2));
      pieces.forEach((p) => { p.y -= (top + low) / 2; });
      made = { w, h: top - low, pieces };
      if (LAYOUTS.size > 200) LAYOUTS.clear();
      LAYOUTS.set(key, made);
    }
    return { ...made, d: t };
  }
  const whole = (w, h, d) => ({ w, h, d, pieces: [{ x: 0, y: 0, w, h }] });
  if (s.type === 'picture') return s.ratio >= 1 ? whole(100, 100 / s.ratio, t) : whole(100 * s.ratio, 100, t);
  if (s.type === 'phone') return whole(48, 100, 5);
  if (s.type === 'laptop') return whole(100, 64, 68);
  switch (s.shape) {
    case 'ball': case 'gem': return whole(100, 100, 100);
    case 'box': return whole(100, 100, t * 100 / SOLID_DEFAULTS.depth);
    case 'donut': return whole(100, 100, 32);
    case 'ring': return whole(100, 100, 12);
    case 'coin': return whole(100, 100, Math.max(3, t * 0.4));
    case 'cone': return whole(90, 100, 90);
    case 'pill': return whole(100, 42, 42);
    default: { const b = boundsOfD(solidOutline(s)); return b ? whole(b.w, b.h, t) : whole(0, 0, t); }
  }
}

const ease = (p) => 1 - (1 - p) ** 3;
const back = (p) => { const c = 1.70158; return 1 + (c + 1) * (p - 1) ** 3 + c * (p - 1) ** 2; };
const clamp = (v) => Math.max(0, Math.min(1, v));

/** One way in at share p (0 not here, 1 arrived), put on the pose; leaving is the same, backwards. */
function come(kind, p, pose) {
  if (kind === 'none' || p >= 1) return;
  const whole = ease(p); const soon = clamp(p * 5);
  if (kind === 'spin') { pose.turn -= 360 * (1 - whole); pose.scale *= Math.max(0.001, whole); }
  else if (kind === 'door') { pose.turn -= 95 * (1 - whole); pose.scale *= Math.max(0.001, clamp(p * 8)); }
  else if (kind === 'grow') pose.scale *= Math.max(0.001, back(p));
  else if (kind === 'tumble') { pose.tilt += 360 * (1 - whole); pose.roll += 60 * (1 - whole); pose.scale *= Math.max(0.001, whole); }
  else if (kind === 'thick') { pose.thick *= Math.max(0.01, whole); pose.scale *= Math.max(0.001, soon); }
  else {
    const n = pose.letters.length; const each = n > 1 ? 0.5 : 1; const gap = n > 1 ? 0.5 / (n - 1) : 0;
    pose.letters.forEach((l, i) => {
      const q = clamp((p - i * gap) / each); const e = ease(q); const here = Math.max(0.001, clamp(q * 5));
      if (kind === 'stand') { l.rx -= 90 * (1 - e); l.s *= here; }
      else if (kind === 'flip') { l.ry -= 180 * (1 - e); l.s *= here; }
      else l.s *= Math.max(0.001, q <= 0 ? 0 : back(q));
    });
  }
}

/** How it stands at t seconds after it appears; `life` is how long it is there. Angles in degrees. */
export function solidPose(s, t, life, count = 1) {
  const pose = { tilt: s.tilt, turn: s.turn, roll: s.roll, y: 0, scale: 1, thick: 1, letters: Array.from({ length: Math.max(1, count) }, () => ({ rx: 0, ry: 0, s: 1 })) };
  const round = t / s.pace; const wave = Math.sin(round * 2 * Math.PI);
  if (s.stay === 'spin') pose.turn += 360 * (round % 1);
  else if (s.stay === 'swing') pose.turn += s.sway * wave;
  else if (s.stay === 'float') { pose.y = s.size * 0.06 * wave; pose.tilt += 4 * Math.cos(round * 2 * Math.PI); pose.turn += 6 * wave; }
  else if (s.stay === 'tumble') { pose.turn += 360 * (round % 1); pose.tilt += 25 * wave; }
  if (s.enter !== 'none') come(s.enter, clamp(t / s.enterTime), pose);
  if (s.leave !== 'none' && Number.isFinite(life)) come(s.leave, clamp((life - t) / s.leaveTime), pose);
  return pose;
}

/** Whether its way in, out or meanwhile moves it: the stretches, from when it appears. */
export function solidSpans(raw) {
  const spans = []; const one = (v, d) => (v && typeof v === 'object' ? d : v ?? d);
  if (one(raw?.stay, 'still') !== 'still' || one(raw?.leave, 'none') !== 'none') return [{ start: 0, end: Infinity }];
  if (one(raw?.enter, 'none') !== 'none') { const e = raw.enterTime; spans.push({ start: 0, end: (e && typeof e === 'object' ? 20 : num(e, 1)) + 1 / 60 }); }
  return spans;
}

/** How far the eye is from it: far enough that turning it looks natural, whatever its size. */
export const solidEye = (s, layout) => 2.6 * Math.max(layout.w, layout.h, layout.d, 1) * (s.size / 100);

const rad = (d) => (d * Math.PI) / 180;
const rx = ([x, y, z], a) => { const c = Math.cos(a); const s = Math.sin(a); return [x, y * c - z * s, y * s + z * c]; };
const ry = ([x, y, z], a) => { const c = Math.cos(a); const s = Math.sin(a); return [x * c + z * s, y, -x * s + z * c]; };
const rz = ([x, y, z], a) => { const c = Math.cos(a); const s = Math.sin(a); return [x * c - y * s, x * s + y * c, z]; };
const corners = (w, h, d) => [-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [-1, 1].map((c) => [(a * w) / 2, (b * h) / 2, (c * d) / 2])));

/** The laptop's lid: hinged at the back of its base, `open` degrees up from it. Shared with the drawing. */
export const LAPTOP = { w: 100, base: 68, lid: 64, thick: 2.4, hingeY: -26, hingeZ: -26 };

/** The box round it as it shows, centred on it: { w, h } in scene pixels. */
export function solidBox(s, layout, pose) {
  const k = (s.size / 100) * pose.scale; const eye = solidEye(s, layout);
  let points;
  if (s.type === 'laptop') {
    const L = LAPTOP; const a = rad(s.open);
    points = [...corners(L.w, L.thick, L.base).map(([x, y, z]) => [x, y + L.hingeY, z + L.hingeZ + L.base / 2]),
      ...corners(L.w, L.thick, L.lid).map(([x, y, z]) => { const [, yy, zz] = rx([x, y, z + L.lid / 2], -a); return [x, yy + L.hingeY + L.thick, zz + L.hingeZ]; })];
  } else {
    points = layout.pieces.flatMap((p, i) => {
      const l = pose.letters[i] || pose.letters[0] || { rx: 0, ry: 0, s: 1 };
      return corners(p.w, p.h, layout.d * pose.thick).map((c) => { const [x, y, z] = ry(rx([c[0] * l.s, c[1] * l.s, c[2] * l.s], rad(l.rx)), rad(l.ry)); return [x + p.x, y + p.y, z]; });
    });
  }
  let w = 0; let h = 0;
  points.forEach((p) => {
    const [x, y, z] = rx(ry(rz(p, rad(pose.roll)), rad(pose.turn)), rad(pose.tilt)); const q = eye / Math.max(eye * 0.1, eye - z * k);
    w = Math.max(w, Math.abs(x * k * q)); h = Math.max(h, Math.abs((y * k + pose.y) * q));
  });
  const most = 6 * s.size + 4000;
  return { w: Math.min(most, Math.ceil(w * 2.04 + 6)), h: Math.min(most, Math.ceil(h * 2.04 + 6)) };
}

/** Its front as it faces you, for the frame you drag and for parts laid out round it. */
export function solidFace(s, sources) {
  const l = solidLayout(s, sources); const k = s.size / 100;
  const w = l ? l.w * k : Math.max(1, s.content.length) * s.size * 0.65; const h = l ? l.h * k : s.size * 0.75;
  return { x: -w / 2, y: -h / 2, w, h };
}
