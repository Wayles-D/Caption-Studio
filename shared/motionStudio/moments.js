/**
 * MOMENTS (V2.9.135): animating like a flip book where only the important
 * pages are drawn. A moment is how everything looks at one time; the movement
 * from one to the next is made for you.
 *
 *   scene.moments = [{ id, at, move, ease?, apart?, said? }]
 *     at      scene time it has arrived (the first is always 0)
 *     move    seconds it takes to get there from the one before
 *     ease    how it moves there (shared/motion/easing.js), else DEFAULT
 *     apart   true: one thing after another, not all at once
 *     said    the word it lands on (a label; the time is what counts)
 *
 * The movement itself is ordinary keyframes: two for each setting that differs
 * between two moments, at the time it leaves and the time it arrives. So the
 * preview, the export and an older server draw it with nothing new, and the
 * keyframe timeline can still change it. This file turns "it looks like this
 * here" into those keys, and reads them back.
 *
 * What an edit on moment i means: from i on, until a later moment already says
 * something else. The moments before it stay as they were. A setting with keys
 * of its own between the moments (made on the timeline, or by a ready
 * animation) is left alone.
 *
 * Not there in a moment = see-through in it. Pure: scene in, scene out.
 */
import { isKeyframed, normalizeKeys } from './props.js';
import { MAX_MOMENTS, MOMENT_DEFAULTS, normalizeMoments } from './momentTimes.js';
import { valueAt, findNode, updateNode, removeNode, subtreeIds } from './edit.js';
import { gradientFromColour } from './gradient.js';

export { MAX_MOMENTS, MOMENT_DEFAULTS, normalizeMoments };
export const MOMENT_EASES = [
  { id: 'smooth', label: 'Smooth', ease: 'cubic-in-out', hint: 'Starts and stops gently' },
  { id: 'land', label: 'Quick, soft landing', ease: 'expo-out', hint: 'Shoots off and settles' },
  { id: 'spring', label: 'Springy', ease: 'spring(0.35)', hint: 'Goes a little past and comes back' },
  { id: 'even', label: 'Even', ease: 'linear', hint: 'The same speed all the way' },
  { id: 'jump', label: 'Jump', ease: 'steps(1)', hint: 'No movement: it is simply there' }
];
const DEFAULT = MOMENT_EASES[0].ease;
/** How something comes in or goes out: where it is, and its size, in the moment it is not there. */
export const MOMENT_EDGES = [
  { id: 'grow', label: 'Grow', scale: 0.6 }, { id: 'fade', label: 'Fade' },
  { id: 'below', label: 'From below', y: 0.16 }, { id: 'above', label: 'From above', y: -0.16 },
  { id: 'left', label: 'From the left', x: -0.3 }, { id: 'right', label: 'From the right', x: 0.3 }
];

const EPS = 0.02;
const r3 = (v) => Math.round(v * 1000) / 1000;
const HEX = /^#[0-9a-f]{6}$/i;
const same = (a, b) => a === b || (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-6 : JSON.stringify(a) === JSON.stringify(b));
const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

export const leaves = (moments, i) => r3(moments[i].at - moments[i].move);
/** How long a moment stays as it is; the last one until `length`. */
export const stays = (moments, i, length = 0) => r3(Math.max(0, (moments[i + 1] ? leaves(moments, i + 1) : length) - moments[i].at));

/** The moment that time t belongs to; on the way to one, the one it is going to. */
export function momentAt(moments, t) {
  let i = 0; while (i + 1 < moments.length && t > leaves(moments, i + 1) + EPS) i += 1;
  return i;
}
export const onTheWay = (moments, t) => t < moments[momentAt(moments, t)].at - EPS;

// --- One setting: what it is in each moment, and its keys -------------------------------------

const GROUPS = ['transform', 'camera', 'fill', 'stroke', 'text', 'media', 'effects', 'looks', 'shatter', 'solid', 'glass', 'background'];
const get = (node, path) => (path === 'shape' ? node?.shape : node?.[path.split('.')[0]]?.[path.split('.')[1]]);
const put = (node, path, v) => { if (path === 'shape') return { ...node, shape: v }; const [g, f] = path.split('.'); return { ...node, [g]: { ...node[g], [f]: v } }; };
const pathsOf = (...nodes) => { const out = new Set(); nodes.forEach((nd) => { if (nd?.shape !== undefined) out.add('shape'); GROUPS.forEach((g) => { if (isMap(nd?.[g])) Object.keys(nd[g]).forEach((f) => out.add(`${g}.${f}`)); }); }); return [...out]; };
/** What can differ from moment to moment: sizes, places, colours, outlines and the words; not a font or a switch. */
const canChange = (path, v) => typeof v === 'number' || (typeof v === 'string' && (HEX.test(v) || path === 'text.content')) || (v && typeof v === 'object');

/** Whether a setting's keys are all this file's own: on the way between moments, two at most to a move. */
function ours(raw, moments) {
  if (!isKeyframed(raw)) return true;
  const count = moments.map(() => 0);
  return raw.k.every((key) => {
    const i = moments.findIndex((m, q) => q > 0 && key.t >= leaves(moments, q) - EPS / 2 && key.t <= m.at + EPS / 2);
    if (i < 0) return false;
    // With no rest between two moves, a key where they meet is the first one's end and the next one's start.
    const j = count[i] >= 2 && moments[i + 1] && Math.abs(key.t - leaves(moments, i + 1)) < EPS ? i + 1 : i; count[j] += 1;
    return count[j] <= 2;
  });
}
const readAll = (node, path, moments) => moments.map((m) => valueAt(node, path, m.at));

/** The keys that make a setting be values[i] in moment i. `slot(i)` → [from, to], shares of the move. */
function write(values, moments, slot = () => [0, 1]) {
  const k = [];
  for (let i = 1; i < moments.length; i += 1) {
    const from = values[i - 1]; const to = values[i]; if (same(from, to)) continue;
    const m = moments[i]; const [a, b] = slot(i); const start = r3(leaves(moments, i) + m.move * a); const end = r3(Math.max(start + 0.02, leaves(moments, i) + m.move * b));
    // Words and the like cannot be half way: they change in the middle of it.
    const steps = typeof to === 'string' && !(HEX.test(to) && HEX.test(String(from)));
    if (!k.length || start - k.at(-1).t > 0.005) k.push({ t: start, v: from });
    if (steps) k.push({ t: r3((start + end) / 2), v: to }); else k.push({ t: end, v: to, ...((m.ease || DEFAULT) === 'cubic-in-out' ? {} : { e: m.ease }) });
  }
  return k.length ? normalizeKeys({ k }) : values[0];
}

const backdrop = (scene) => (scene.background ? { id: '', background: scene.background } : null);
const withBackdrop = (scene, nd) => ({ ...scene, background: nd.background });

/** Each thing's keys written again from what it is in each moment (its turn in the line, a new speed). */
function rewrite(scene, was = scene.moments) {
  const now = scene.moments; const things = [...scene.nodes, backdrop(scene)].filter(Boolean);
  const read = things.map((nd) => pathsOf(nd).filter((p) => isKeyframed(get(nd, p)) && ours(get(nd, p), was)).map((p) => [p, readAll(nd, p, was)]));
  // One after another: who moves in it, in the order they are stacked; each has the same share of the time.
  const slots = now.map((m, i) => { if (!i || !m.apart) return null; const movers = things.filter((nd, q) => read[q].some(([, v]) => !same(v[i - 1], v[i]))).map((nd) => nd.id); const n = movers.length; return n > 1 ? new Map(movers.map((id, q) => { const own = Math.max(0.35, 1 / (1 + (n - 1) * 0.4)); const from = ((1 - own) * q) / (n - 1); return [id, [from, from + own]]; })) : null; });
  const done = things.map((nd, q) => read[q].reduce((out, [p, values]) => put(out, p, write(values, now, (i) => slots[i]?.get(nd.id) || [0, 1])), nd));
  const next = { ...scene, nodes: done.slice(0, scene.nodes.length) };
  return scene.background ? withBackdrop(next, done.at(-1)) : next;
}

/** Old scene time → new, when the moments move: what was at one stays at it, the rest in between keeps its place. */
function timeMap(was, now) {
  const marks = [[0, 0]]; was.forEach((m, i) => { if (!i) return; [[leaves(was, i), leaves(now, i)], [m.at, now[i].at]].forEach(([a, b]) => { if (a > marks.at(-1)[0] + 1e-6) marks.push([a, b]); else if (a >= marks.at(-1)[0] - 1e-6) marks.at(-1)[1] = b; }); });
  return (t) => { if (!(t > 0)) return t; const hit = marks.find(([a]) => Math.abs(a - t) < 0.002); if (hit) return hit[1]; const i = marks.findIndex(([a]) => a > t); if (i < 0) return r3(t - marks.at(-1)[0] + marks.at(-1)[1]); const [a0, b0] = marks[i - 1]; const [a1, b1] = marks[i]; return r3(b0 + ((t - a0) / (a1 - a0)) * (b1 - b0)); };
}

/** The scene with its moments at new times. */
function retime(scene, next) {
  const was = scene.moments; const now = normalizeMoments(next); const map = timeMap(was, now); const shift = (nd, old) => {
    let out = nd;
    pathsOf(nd).forEach((p) => { const raw = get(nd, p); if (isKeyframed(raw) && !ours(get(old, p), was)) out = put(out, p, normalizeKeys({ k: raw.k.map((key) => ({ ...key, t: map(key.t) })) })); });
    if (Number.isFinite(nd.in)) out = { ...out, in: map(nd.in) }; if (Number.isFinite(nd.out)) out = { ...out, out: map(nd.out) };
    ['in', 'out'].forEach((w) => { if (Number.isFinite(nd.textAnim?.[w]?.start)) out = { ...out, textAnim: { ...out.textAnim, [w]: { ...out.textAnim[w], start: map(nd.textAnim[w].start) } } }; });
    if (Number.isFinite(nd.particles?.start)) out = { ...out, particles: { ...nd.particles, start: map(nd.particles.start) } };
    return out;
  };
  // Its own keys are read at the old times and written at the new; everything else is carried along.
  const own = rewrite({ ...scene, moments: now }, was); const nodes = own.nodes.map((nd, i) => shift(nd, scene.nodes[i])); const back = backdrop(own);
  return { ...own, nodes, ...(back ? { background: shift(back, backdrop(scene)).background } : {}) };
}

// --- The moments themselves ------------------------------------------------------------------

export const hasMoments = (scene) => !!scene?.moments?.length;
export const startMoments = (scene) => (hasMoments(scene) ? scene : { ...scene, moments: [{ id: 'm1', at: 0, move: 0 }] });
export function stopMoments(scene) { if (!hasMoments(scene)) return scene; const { moments: _gone, ...rest } = scene; return rest; }

/** A new moment after `after`, looking just like it. Returns { scene, index }. */
export function addMoment(scene, after = scene.moments.length - 1, { move = MOMENT_DEFAULTS.move, stay = MOMENT_DEFAULTS.stay } = {}) {
  const list = scene.moments; if (list.length >= MAX_MOMENTS) return { scene, index: after };
  const ids = new Set(list.map((m) => m.id)); let n = list.length + 1; while (ids.has(`m${n}`)) n += 1;
  const here = list[after]; const next = list[after + 1]; const wait = next ? Math.max(0.3, Math.min(stay, stays(list, after))) : stay; const add = r3(wait + move);
  const { ease, apart } = here; const made = { id: `m${n}`, at: r3(here.at + add), move, ...(ease ? { ease } : {}), ...(apart ? { apart } : {}) };
  // The later ones wait for it.
  const later = list.map((m, i) => (i > after ? { ...m, at: r3(m.at + add) } : m)); const moved = next ? retime(scene, later) : scene;
  const at = moved.moments.slice(); at.splice(after + 1, 0, made);
  return { scene: { ...moved, moments: normalizeMoments(at) }, index: after + 1 };
}

/** One moment gone; the ones round it keep their times (the first gone: the next starts at 0). */
export function removeMoment(scene, i) {
  const list = scene.moments; if (list.length < 2 || !list[i]) return scene;
  const left = list.filter((_, q) => q !== i); const here = new Map(scene.nodes.map((nd) => [nd.id, presence(scene, nd.id)]));
  // What was only there in it goes with it.
  let next = scene; scene.nodes.forEach((nd) => { const p = here.get(nd.id); if (p[i] && p.every((on, q) => q === i || !on)) next = findNode(next, nd.id) ? removeNode(next, nd.id) : next; });
  const things = [...next.nodes, backdrop(next)].filter(Boolean); const base = left.map((m, q) => (q ? m : { ...m, at: 0, move: 0 })); const back = i === 0 ? list[1].at : 0;
  const now = normalizeMoments(back ? base.map((m, q) => (q ? { ...m, at: m.at - back } : m)) : base);
  const done = things.map((nd) => {
    let out = nd; const p = here.get(nd.id);
    pathsOf(nd).forEach((path) => { const raw = get(nd, path); if (!isKeyframed(raw)) return; if (ours(raw, list)) out = put(out, path, write(readAll(nd, path, list).filter((_, q) => q !== i), now)); else if (back) out = put(out, path, normalizeKeys({ k: raw.k.map((key) => ({ ...key, t: Math.max(0, r3(key.t - back)) })) })); });
    return p ? edges(out, p.filter((_, q) => q !== i), now, list, back) : out;
  });
  const made = { ...next, moments: now, nodes: done.slice(0, next.nodes.length) };
  return rewrite(next.background ? withBackdrop(made, done.at(-1)) : made);
}

/** Changes how a moment is reached or when: { ease, apart, said, move, stay (of the one before), at }. The later ones keep their waits. */
export function setMoment(scene, i, patch) {
  const list = scene.moments; const m = list[i]; if (!m || !i) return scene;
  let next = { ...m }; let by = 0;
  if (patch.ease !== undefined) next.ease = patch.ease;
  if (patch.apart !== undefined) next.apart = !!patch.apart;
  if (patch.said !== undefined) next.said = patch.said; else if (patch.at !== undefined || patch.stay !== undefined || patch.move !== undefined) delete next.said;
  if (patch.move !== undefined) { const move = Math.max(0.05, patch.move); by = move - m.move; next.move = move; next.at = m.at + by; }
  if (patch.stay !== undefined) { const d = Math.max(0, patch.stay) - stays(list, i - 1); by += d; next.at += d; }
  // Put on a time: the one after gives up some of its wait first, and only then are the rest pushed on.
  if (patch.at !== undefined) { next.at = Math.max(list[i - 1].at + 0.15, patch.at); next.move = Math.min(m.move, next.at - list[i - 1].at); by = list[i + 1] ? Math.max(0, next.at + 0.1 + list[i + 1].move - list[i + 1].at) : 0; }
  return retime(scene, list.map((o, q) => (q < i ? o : q === i ? next : { ...o, at: o.at + by })));
}

/** Everything closer together, so that the last moment arrives by `until`. */
export function fitMoments(scene, until) {
  const last = scene.moments.at(-1); if (!(last.at > until) || !(until > 0)) return scene;
  const k = until / last.at; return retime(scene, scene.moments.map((m) => ({ ...m, at: m.at * k, move: m.move * k })));
}

// --- There or not ------------------------------------------------------------------------------

/** In which moments a part can be seen. */
export function presence(scene, id) {
  const nd = findNode(scene, id); if (!nd) return [];
  return scene.moments.map((m) => (nd.in === undefined || m.at >= nd.in - 0.002) && (nd.out === undefined || m.at < nd.out - 0.002) && Number(valueAt(nd, 'transform.opacity', m.at)) > 0.001);
}

/** A part's own start and end, when they are where a moment is left or reached: from the first it is in to the last. */
function edges(nd, there, now, was = now, back = 0) {
  const out = { ...nd }; const first = there.indexOf(true); const last = there.lastIndexOf(true);
  const mark = (t) => t === undefined || was.some((m, i) => i && (Math.abs(t - m.at) < 0.003 || Math.abs(t - leaves(was, i)) < 0.003));
  if (mark(nd.in)) { if (first > 0) out.in = leaves(now, first); else delete out.in; } else if (back) out.in = r3(Math.max(0, nd.in - back));
  if (mark(nd.out)) { if (last >= 0 && last < now.length - 1) out.out = now[last + 1].at; else delete out.out; } else if (back) out.out = r3(Math.max(0.1, nd.out - back));
  return out;
}

/** Writes in which moments a part is there; where it is not it waits as `edge` says. */
function setThere(scene, id, there, edge = 'grow') {
  const list = scene.moments; const nd = findNode(scene, id); if (!nd) return scene;
  if (!ours(nd.transform?.opacity, list)) return updateNode(scene, id, (o) => edges(o, there, list));
  const old = presence(scene, id); const opacity = readAll(nd, 'transform.opacity', list); const full = opacity.find((v, i) => old[i]) || opacity.find((v) => v > 0.001) || 1;
  // Back in a moment it had left: as it is in the nearest one it is in.
  const near = (i) => { let best = -1; old.forEach((on, q) => { if (on && (best < 0 || Math.abs(q - i) < Math.abs(best - i))) best = q; }); return best < 0 ? i : best; };
  let made = nd; const from = list.map((_, i) => (there[i] && !old[i] ? near(i) : i));
  if (from.some((q, i) => q !== i)) pathsOf(nd).forEach((p) => { const raw = get(nd, p); if (isKeyframed(raw) && ours(raw, list)) { const v = readAll(nd, p, list); made = put(made, p, write(v.map((_, i) => v[from[i]]), list)); } });
  made = put(made, 'transform.opacity', write(there.map((on, i) => (on ? opacity[from[i]] > 0.001 ? opacity[from[i]] : full : 0)), list));
  let next = updateNode(scene, id, () => edges(made, there, list));
  there.forEach((on, i) => { if (on || (old[i] === false && edge === 'grow')) return; const by = there[i + 1] ? i + 1 : there[i - 1] ? i - 1 : -1; if (by >= 0) next = pose(next, id, i, by, edge); });
  return rewrite(next);
}

/** Where a part waits in moment i, in which it is not seen, next to moment `by`, in which it is. */
function pose(scene, id, i, by, edge) {
  const e = MOMENT_EDGES.find((o) => o.id === edge) || MOMENT_EDGES[0]; const list = scene.moments; const u = Math.min(scene.width, scene.height);
  const there = presence(scene, id); const away = []; for (let q = i; list[q] && !there[q]; q += i < by ? -1 : 1) away.push(q);
  return updateNode(scene, id, (nd) => ['x', 'y', 'scale'].reduce((out, f) => {
    const p = `transform.${f}`; if (nd.kind === 'particles' || !ours(get(nd, p), list)) return out;
    const v = readAll(nd, p, list); const at = f === 'scale' ? Math.round(v[by] * (e.scale ?? 1) * 1000) / 1000 : Math.round((v[by] + (e[f] || 0) * u) * 10) / 10; away.forEach((q) => { v[q] = at; });
    return put(out, p, write(v, list));
  }, nd));
}

/** Puts a part in moment i, or takes it out of it (and of those after or before that go with it). */
export function setPresent(scene, id, i, on) {
  const now = presence(scene, id); if (!now.length || now[i] === on) return scene;
  const there = now.slice(); there[i] = on; if (!on) for (let q = i + 1; q < there.length && now[q]; q += 1) there[q] = false;
  if (!there.some(Boolean)) return removeNode(scene, id);
  return setThere(scene, id, there);
}

/** How a part comes into moment i, or leaves after it ('in' / 'out'): its edge's id, or null when it does neither. */
export function edgeOf(scene, id, i, which = 'in') {
  const p = presence(scene, id); const j = which === 'in' ? i - 1 : i + 1; if (!p[i] || p[j] !== false) return null;
  const nd = findNode(scene, id); const u = Math.min(scene.width, scene.height); const at = (path, q) => Number(valueAt(nd, path, scene.moments[q].at));
  const dx = (at('transform.x', j) - at('transform.x', i)) / u; const dy = (at('transform.y', j) - at('transform.y', i)) / u; const k = at('transform.scale', j) / (at('transform.scale', i) || 1);
  if (Math.abs(dx) > 0.02 && Math.abs(dx) >= Math.abs(dy)) return dx < 0 ? 'left' : 'right';
  return Math.abs(dy) > 0.02 ? (dy > 0 ? 'below' : 'above') : k < 0.95 ? 'grow' : 'fade';
}
export function setEdge(scene, id, i, which, edge) {
  if (!edgeOf(scene, id, i, which)) return scene;
  return rewrite(pose(scene, id, which === 'in' ? i - 1 : i + 1, i, edge));
}

/** The parts that change on the way to moment i. */
export function movers(scene, i) {
  if (!i) return [];
  const [a, b] = [scene.moments[i - 1].at, scene.moments[i].at];
  return scene.nodes.filter((nd) => { const p = presence(scene, nd.id); return p[i - 1] || p[i]; }).filter((nd) => pathsOf(nd).some((p) => isKeyframed(get(nd, p)) && !same(valueAt(nd, p, a), valueAt(nd, p, b)))).map((nd) => nd.id);
}

// --- Any edit, on a moment ----------------------------------------------------------------------

/** The one key that differs between two sets, when nothing went and exactly one is new or has a new value. */
function oneKey(before, after) {
  if (before.k.some((b) => !after.k.some((a) => Math.abs(a.t - b.t) < 1e-6))) return null;
  const fresh = after.k.filter((a) => { const b = before.k.find((q) => Math.abs(q.t - a.t) < 1e-6); return !b || !same(a.v, b.v); });
  return fresh.length === 1 ? fresh[0] : null;
}

function keepSetting(b, a, path, moments, here, there = null) {
  const rawA = get(a, path); let rawB = get(b, path); if (rawA === rawB || same(rawA, rawB)) return a;
  if (!ours(rawB, moments)) return a;
  // A tool that moved the whole of it (lining up, spacing): on a moment, that means here.
  const whole = isKeyframed(rawA) && isKeyframed(rawB) && rawA.k.length === rawB.k.length && rawA.k.every((k, i) => Math.abs(k.t - rawB.k[i].t) < 1e-6 && !same(k.v, rawB.k[i].v));
  const v = !isKeyframed(rawA) ? rawA : whole ? valueAt(a, path, moments[here].at) : isKeyframed(rawB) ? oneKey(rawB, rawA)?.v : undefined;
  if (v === undefined || !canChange(path, v)) return a;
  let old = readAll(b, path, moments);
  // A colour that becomes a gradient: a plain gradient of that colour until then.
  if (path === 'fill.gradient' && old[0] === undefined && rawB === undefined) { const c = readAll(b, 'fill.color', moments); if (c.every((x) => HEX.test(String(x)))) old = c.map((x) => ({ ...gradientFromColour(x), ...v, colors: (v.colors || []).map(() => x) })); }
  if (path === 'background.color2' && old[0] === undefined) old = readAll(b, 'background.color', moments);
  if (old.some((x) => x === undefined || x === null) || same(old[here], v)) return a;
  const next = old.slice(); for (let q = here; q < next.length && same(old[q], old[here]); q += 1) next[q] = v;
  // Where it waits unseen, on either side of the moments it is in, it is already what it will be: only its place is still the way in.
  if (there?.[here] && path !== 'transform.opacity') [-1, 1].forEach((d) => {
    let q = here + d; while (there[q] && same(old[q], old[here])) q += d;
    const way = ['transform.x', 'transform.y'].includes(path) ? (x) => Math.round((x + v - old[here]) * 10) / 10 : path === 'transform.scale' && old[here] ? (x) => Math.round(((x * v) / old[here]) * 1000) / 1000 : () => v;
    if (d < 0 && q !== here - 1) return; // it was there before, as it still is
    for (; there[q] === false; q += d) next[q] = way(old[q]);
  });
  return put(a, path, write(next, moments));
}

/**
 * What an edit made on a moment means. `before` → `after` is whatever a tool
 * of the editor did at scene time t (a drag, a colour, a new part, Delete):
 * the settings that changed become keys between the moments; what is new comes
 * in here, what was taken away leaves here (gone altogether when it was not
 * there before). Everything the edit did to nothing but one time is kept.
 */
export function keepMoments(before, after, t) {
  const list = after?.moments; if (!list || list.length < 2 || before?.moments !== list) return after;
  const here = momentAt(list, t); const was = new Map(before.nodes.map((nd) => [nd.id, nd])); const is = new Set(after.nodes.map((nd) => nd.id));
  let next = { ...after, nodes: after.nodes.map((a) => {
    const b = was.get(a.id); if (!b || a === b) return a;
    if ((a.parent || null) !== (b.parent || null)) {
      // Put into a group, or out of one: where it stands now, it stood in every moment.
      return ['transform.x', 'transform.y'].reduce((out, p) => { const [rb, ra] = [get(b, p), get(a, p)]; const key = isKeyframed(rb) && isKeyframed(ra) && oneKey(rb, ra); if (!key) return out; const by = key.v - valueAt(b, p, key.t); return put(out, p, { k: rb.k.map((q) => ({ ...q, v: Math.round((q.v + by) * 10) / 10 })) }); }, a);
    }
    const there = presence(before, a.id);
    return pathsOf(a).reduce((out, p) => keepSetting(b, out, p, list, here, there), a);
  }) };
  // The backdrop: a new one fades in here, one taken away fades out here.
  if (before.background !== after.background && here > 0) {
    if (after.background && !before.background) next = withBackdrop(next, put({ background: after.background }, 'background.opacity', write(list.map((_, i) => (i < here ? 0 : valueAt({ background: after.background }, 'background.opacity', list[i].at) ?? 1)), list)));
    else if (!after.background) next = withBackdrop(next, keepSetting({ background: before.background }, { background: { ...before.background, opacity: 0 } }, 'background.opacity', list, here));
  }
  if (before.background && after.background && before.background !== after.background) next = withBackdrop(next, pathsOf({ background: after.background }).reduce((out, p) => keepSetting({ background: before.background }, out, p, list, here), { background: next.background }));
  if (here > 0) {
    const parents = new Set(after.nodes.filter((nd) => was.has(nd.id)).map((nd) => nd.parent));
    // New here: not there before. (A group made round parts that were there is as old as they are.)
    after.nodes.filter((nd) => !was.has(nd.id) && !parents.has(nd.id) && nd.kind !== 'camera' && nd.visible !== false && (!nd.parent || was.has(nd.parent))).forEach((nd) => {
      const p = presence(next, nd.id); next = setThere(next, nd.id, p.map((on, i) => on && i >= here));
    });
    // Taken away here: it was there until now. (A group taken apart is really gone.)
    const gone = before.nodes.filter((nd) => !is.has(nd.id)); const goneIds = new Set(gone.map((nd) => nd.id));
    gone.filter((nd) => !goneIds.has(nd.parent) && nd.kind !== 'camera').forEach((nd) => {
      const tree = subtreeIds(before, nd.id); const p = presence(before, nd.id);
      if ([...tree].some((id) => is.has(id)) || (nd.parent && !is.has(nd.parent)) || !p.slice(0, here).some(Boolean)) return;
      const back = new Map(next.nodes.map((q) => [q.id, q])); const at = new Set(tree);
      // Back in its place in the stack, and whatever pointed at it still does.
      const nodes = before.nodes.filter((q) => back.has(q.id) || at.has(q.id)).map((q) => { const live = back.get(q.id) || q; let out = live; if (q.matte && at.has(q.matte) && !live.matte) out = { ...out, matte: q.matte }; ['follow', 'onPath', 'hug'].forEach((f) => { if (q[f]?.target && at.has(q[f].target) && !live[f]) out = { ...out, [f]: q[f] }; }); return out; });
      next = { ...next, nodes: [...nodes, ...next.nodes.filter((q) => !was.has(q.id))] };
      if (p[here]) next = setPresent(next, nd.id, here, false);
    });
  }
  return list.some((m) => m.apart) ? rewrite(next) : next;
}
