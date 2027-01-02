/**
 * THINGS THAT FEEL EACH OTHER (V2.9.150): a part that reacts when another one
 * comes near. Letters get out of a ball's way and spring back; a floor dips
 * under it; a photo leans toward it. No keyframes on the one that reacts: move
 * the other (with a finger, say) and it all follows.
 *
 *   node.react = {
 *     target    the part it feels
 *     how       'away' | 'toward' | 'up' | 'down'
 *     strength  how far it is moved when the other is right there (scene px)
 *     reach     how near it has to come, edge to point (scene px)
 *     bounce    0..1: 0 eases back, 1 wobbles long
 *     tilt      degrees a piece leans as it is moved
 *     rest      whether it feels the other while that sits still too (a floor does;
 *               letters only mind one that is going somewhere)
 *     by        'pieces' (a text's letters, a shape's outline bends) | 'whole'
 *   }
 *
 * There is no simulation to run: where something is now is the pull it has felt
 * over the last second, weighed by how a spring answers, so any frame can be
 * drawn on its own, in any order, and the export matches the preview.
 */
import { svgPathProperties } from 'svg-path-properties';

export const REACT_HOWS = [
  { id: 'away', label: 'Get out of the way' },
  { id: 'toward', label: 'Lean toward it' },
  { id: 'up', label: 'Jump' },
  { id: 'down', label: 'Sink under it' }
];
export const REACT_DEFAULTS = { how: 'away', strength: 70, reach: 200, bounce: 0.5, tilt: 14, by: 'pieces' };
export const REACT_AMOUNTS = [
  { id: 'soft', label: 'A little', strength: 35, reach: 150, tilt: 7 },
  { id: 'normal', label: 'Normal', strength: 70, reach: 200, tilt: 14 },
  { id: 'strong', label: 'A lot', strength: 150, reach: 300, tilt: 28 }
];

/** One going this fast (scene px a second, on a 1080 scene) or faster is felt in full by what minds only moving things. */
const FAST = 700;
/** The moments a pull is looked at. */
const STEP = 1 / 60;
const HERTZ = 2.4;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const num = (v, d, lo, hi) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? clamp(Number(v), lo, hi) : d);

export function normalizeReact(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.target !== 'string' || !raw.target) return null;
  const D = REACT_DEFAULTS;
  return {
    target: raw.target, how: REACT_HOWS.some((h) => h.id === raw.how) ? raw.how : D.how,
    strength: num(raw.strength, D.strength, 0, 2000), reach: num(raw.reach, D.reach, 1, 4000),
    bounce: num(raw.bounce, D.bounce, 0, 1), tilt: num(raw.tilt, D.tilt, 0, 180),
    rest: typeof raw.rest === 'boolean' ? raw.rest : raw.how === 'down' || raw.how === 'toward', by: raw.by === 'whole' ? 'whole' : 'pieces'
  };
}

/** How a spring answers a push: [weight now, one step ago, …], adding up to 1. `late`: how far past a step now is. */
const answers = new Map();
const damping = (bounce) => 1 - bounce * 0.78;
/** Seconds until a push is as good as forgotten. */
export const reactTail = (bounce) => Math.min(1.6, 3.9 / (damping(bounce) * HERTZ * 2 * Math.PI));
function answer(bounce, late) {
  const key = `${bounce}|${late.toFixed(5)}`;
  if (answers.has(key)) return answers.get(key);
  const w = HERTZ * 2 * Math.PI; const z = Math.min(0.995, damping(bounce)); const wd = w * Math.sqrt(1 - z * z);
  const n = Math.ceil(reactTail(bounce) / STEP);
  const list = Array.from({ length: n }, (_, i) => { const s = i * STEP + late; return Math.exp(-z * w * s) * Math.sin(wd * s); });
  const sum = list.reduce((a, b) => a + b, 0) || 1;
  const out = list.map((v) => v / sum);
  if (answers.size > 300) answers.clear();
  answers.set(key, out);
  return out;
}

/** The parts that decide where part `id` is: itself, what carries it, a path it rides. All of them when one is worked out from others. */
export function moversOf(scene, id) {
  const byId = new Map(scene.nodes.map((n) => [n.id, n])); const keep = new Set(); let all = false;
  const up = (nid) => {
    const n = byId.get(nid); if (!n || keep.has(nid)) return;
    keep.add(nid);
    if (n.code || n.flow || n.hug || n.onPath) all = true;
    if (n.parent) up(n.parent);
    if (n.follow?.target) up(n.follow.target);
  };
  const down = (nid) => scene.nodes.forEach((n) => { if (n.parent === nid && !keep.has(n.id)) { up(n.id); down(n.id); } });
  up(id); down(id);
  return scene.nodes.filter((n) => all || keep.has(n.id)).map(({ react, ...n }) => n);
}

/** Whether `id` is part `other`, or sits inside it. */
function within(scene, id, other) {
  const byId = new Map(scene.nodes.map((n) => [n.id, n]));
  for (let n = byId.get(id), hops = 0; n && hops < 64; n = byId.get(n.parent), hops += 1) if (n.id === other) return true;
  return false;
}

const KNOWN = new WeakMap();
/**
 * What part `nd` feels at scene time t: pull(x, y) → { dx, dy, rot } in scene
 * pixels for a point of the scene, or null when nothing has been near.
 * `evaluate` is ./scene.js evaluateScene (handed in: it is what calls this).
 */
export function pullOn(scene, nd, t, sources, evaluate) {
  const r = nd.react;
  if (!r || !(r.strength > 0) || within(scene, r.target, nd.id) || within(scene, nd.id, r.target)) return null;
  if (!KNOWN.has(scene)) KNOWN.set(scene, new Map());
  const known = KNOWN.get(scene);
  if (!known.has(r.target)) known.set(r.target, { scene: { ...scene, handmade: null, nodes: moversOf(scene, r.target) }, at: new Map(), sources: null });
  const other = known.get(r.target);
  if (!other.scene.nodes.length) return null;
  // Letters that have loaded since can change how big it is.
  if (other.sources !== sources.glyph) { other.at.clear(); other.sources = sources.glyph; }
  const whereAt = (i) => {
    if (!other.at.has(i)) {
      if (other.at.size > 4000) other.at.clear();
      const { resolved } = evaluate(other.scene, i * STEP, sources);
      const o = resolved.get(r.target); const b = o && resolved.boxOf(r.target); const m = o?.world;
      const x = b ? b.x + b.w / 2 : 0; const y = b ? b.y + b.h / 2 : 0;
      other.at.set(i, o && (o.visible || o.helperParent) && o.opacity > 0.01 ? {
        x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5],
        size: b ? Math.min(b.w * Math.hypot(m[0], m[1]), b.h * Math.hypot(m[2], m[3])) / 2 : 0
      } : null);
    }
    return other.at.get(i);
  };
  const now = Math.floor(t / STEP + 1e-6);
  const weights = answer(r.bounce, Math.max(0, t - now * STEP));
  const felt = [];
  weights.forEach((w, i) => { const o = now - i >= 0 ? whereAt(now - i) : whereAt(0); if (!o) return;
    if (r.rest) { felt.push([w, o]); return; }
    const was = now - i >= 1 ? whereAt(now - i - 1) : o;
    const speed = was ? (Math.hypot(o.x - was.x, o.y - was.y) + Math.abs(o.size - was.size)) / STEP / (Math.min(scene.width, scene.height) / 1080) : FAST;
    if (speed > 1) felt.push([w * Math.min(1, speed / FAST), o]);
  });
  if (!felt.length) return null;
  const { how, strength, reach, tilt } = r;
  return (px, py) => {
    let dx = 0; let dy = 0; let lean = 0;
    for (const [w, o] of felt) {
      const x = px - o.x; const y = py - o.y; const far = Math.hypot(x, y); const gap = Math.max(0, far - o.size);
      if (gap >= reach) continue;
      const c = Math.cos((gap / reach) * (Math.PI / 2)); const near = c * c * w;
      const ux = far > 0.5 ? x / far : 0; const uy = far > 0.5 ? y / far : -1;
      if (how === 'up' || how === 'down') { dy += (how === 'up' ? -1 : 1) * strength * near; lean += (how === 'up' ? 1 : -1) * ux * near; }
      else { const s = how === 'away' ? strength : -Math.min(strength, far); dx += ux * s * near; dy += uy * s * near; lean += (how === 'away' ? 1 : -1) * ux * near; }
    }
    return { dx, dy, rot: lean * tilt };
  };
}

const PARTS = new Map();
/** An outline's points, close enough together to bend, every corner among them: [[x, y, starts a piece, closes it]]. */
function pointsOf(d, gap) {
  const key = `${gap}|${d}`;
  if (PARTS.has(key)) return PARTS.get(key);
  const out = [];
  d.split(/(?=[Mm])/).filter((s) => s.trim()).forEach((sub) => {
    let parts; try { parts = new svgPathProperties(sub).getParts(); } catch { return; }
    const room = Math.max(1, parts.reduce((s, p) => s + p.length, 0) / 1200);
    const from = out.length;
    parts.forEach((p) => {
      const n = Math.max(1, Math.ceil(p.length / Math.max(gap, room)));
      if (out.length === from) out.push([p.start.x, p.start.y, true]);
      for (let i = 1; i <= n; i += 1) { const q = i === n ? p.end : p.getPointAtLength((p.length * i) / n); out.push([q.x, q.y, false]); }
    });
    if (out.length > from && /z\s*$/i.test(sub)) out[out.length - 1][3] = true;
  });
  if (PARTS.size > 60) PARTS.clear();
  PARTS.set(key, out);
  return out;
}

/** Outline `d`, drawn through `m` into the scene, bent by `pull`; the outline itself when nothing is near. */
export function bendOutline(d, m, pull, reach) {
  const det = m[0] * m[3] - m[1] * m[2]; if (!d || Math.abs(det) < 1e-9) return d;
  const scale = Math.sqrt(Math.abs(det)); const gap = clamp(reach / 16, 3, 14) / scale;
  let most = 0;
  const moved = pointsOf(d, gap).map(([x, y, first, closes]) => {
    const p = pull(m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]);
    most = Math.max(most, Math.abs(p.dx), Math.abs(p.dy));
    return [x + (m[3] * p.dx - m[2] * p.dy) / det, y + (m[0] * p.dy - m[1] * p.dx) / det, first, closes];
  });
  if (most < 0.15) return d;
  return moved.map(([x, y, first, closes]) => `${first ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}${closes ? 'Z' : ''}`).join('');
}
