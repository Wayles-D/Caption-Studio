/**
 * LIKE A GIMBAL (V2.9.146): the flying camera's fifth way. The pictures lie on
 * a floor in a ring. The camera looks down on them, comes low as each one
 * stands up, goes round it without ever stopping, rises and looks straight
 * down again, and they lie down side by side.
 *
 * The floor is the scene's own flat plane, seen from straight above; height
 * comes toward you. The `floor` group turns and slides under a camera that
 * tips it: the same as a camera moving over it, and every part stays flat.
 * Its keys are close together, because a smooth path has no corners to key.
 * Pure: what ./flightScenes.js has worked out in, parts out.
 */
import { keys } from './props.js';
import { shape, circle, light } from './fullScenes.js';

const RAD = Math.PI / 180;
const r3 = (v) => Math.round(v * 1000) / 1000 || 0;
const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const mix = (a, b, u) => a + (b - a) * u;
const ease = (u) => (u < 0.5 ? 4 * u * u * u : 1 - ((-2 * u + 2) ** 3) / 2);
const settle = (u) => 1 + 2.1 * (u - 1) ** 3 + 1.1 * (u - 1) ** 2;
/** 0 before `a`, 1 after `b`. */
const ramp = (a, b, f = ease) => (t) => (t <= a ? 0 : t >= b ? 1 : f((t - a) / Math.max(1e-6, b - a)));

/** A curve through [time, value] that never goes past them and never stops on one it is passing. */
export function glide(points) {
  const p = points.filter(([t], i) => i === 0 || t > points[i - 1][0] + 1e-6); const n = p.length; if (n < 2) return () => p[0][1];
  const h = []; const d = []; for (let i = 0; i < n - 1; i++) { h.push(p[i + 1][0] - p[i][0]); d.push((p[i + 1][1] - p[i][1]) / h[i]); }
  const m = p.map((_, i) => { if (i === 0 || i === n - 1 || d[i - 1] * d[i] <= 0) return 0; const a = 2 * h[i] + h[i - 1]; const b = h[i] + 2 * h[i - 1]; return (a + b) / (a / d[i - 1] + b / d[i]); });
  return (t) => {
    if (t <= p[0][0]) return p[0][1]; if (t >= p[n - 1][0]) return p[n - 1][1];
    let i = 0; while (t > p[i + 1][0]) i += 1; const u = (t - p[i][0]) / h[i]; const a = u * u; const b = a * u;
    return (2 * b - 3 * a + 1) * p[i][1] + (b - 2 * a + u) * h[i] * m[i] + (3 * a - 2 * b) * p[i + 1][1] + (b - a) * h[i] * m[i + 1];
  };
}

/** Only the keys that straight lines between the others would miss by more than `slack`. */
function thin(points, slack) {
  const [[t0, a], [t1, b]] = [points[0], points.at(-1)]; let worst = slack; let at = 0;
  for (let i = 1; i < points.length - 1; i++) { const off = Math.abs(a + ((b - a) * (points[i][0] - t0)) / (t1 - t0) - points[i][1]); if (off > worst) { worst = off; at = i; } }
  return at ? [...thin(points.slice(0, at + 1), slack).slice(0, -1), ...thin(points.slice(at), slack)] : [points[0], points.at(-1)];
}

/** Where they stand: a ring, each facing out. */
const ring = (n, m) => { const R = n < 2 ? 0 : Math.max(m.boxW * 0.62, (m.boxW * 1.2) / (2 * Math.sin(Math.PI / n))); return Array.from({ length: n }, (_, i) => { const turn = (i * 360) / n; return { x: -Math.sin(turn * RAD) * R, y: Math.cos(turn * RAD) * R, turn }; }); };

/**
 * @param ctx { D, n, m, width, height, T: [{at, leave}], show, there, all, made: [{parts, w, h}], stops, last: [{x, y}], far, middle, backs, look, lean }
 * @returns the parts; `floor` is the group to put more in
 */
export function gimbal({ D, n, m, T, show, there, all, made, stops, last, far, middle, backs, look, lean }) {
  const places = ring(n, m); const F = m.f; const steps = Math.max(1, Math.ceil(D * 30)); const times = Array.from({ length: steps + 1 }, (_, i) => r3(Math.min(D, i / 30)));
  const baked = (f, slack) => { const k = thin(times.map((t) => [t, r3(f(t))]), slack); return k.every(([, v]) => v === k[0][1]) ? k[0][1] : keys(k.map(([t, v], i) => [t, v, ...(i ? ['linear'] : [])])); };

  // --- Each one stands up as the camera gets to it, and at the end they all lie down.
  const up = T.map(({ at }, i) => { const from = i ? mix(T[i - 1].leave, at, 0.35) : 0; const to = i ? at + Math.min(0.2, (T[i].leave - at) * 0.5) : Math.min(0.7, T[0].leave * 0.6); return ramp(from, Math.max(from + 0.05, to), settle); });
  const down = (i) => (all ? ramp(mix(show, there, 0.1 + (0.35 * i) / n), mix(show, there, 0.55 + (0.35 * i) / n)) : () => 0);
  const gather = (i) => (all ? ramp(mix(show, there, (0.25 * i) / n), mix(show, there, 0.72 + (0.25 * i) / n)) : () => 0);
  const cards = stops.map((s, i) => { const p = places[i]; const fall = down(i); const go = gather(i); const end = all ? 360 : p.turn; const tilt = (t) => 88 * up[i](t) * (1 - fall(t)); const tall = Math.max(made[i].h, 1);
    return { x: (t) => mix(p.x, last[i].x, go(t)), y: (t) => mix(p.y, last[i].y, go(t)), turn: (t) => mix(p.turn, end, go(t)), tilt, high: (t) => (tall / 2) * Math.sin(tilt(t) * RAD) + Math.sin(Math.PI * go(t)) * m.u * 0.12 }; });

  // --- The camera: where it looks, how high, which way round, how low, how far. It never stands still.
  const P = { x: [], y: [], h: [], yaw: [], pitch: [], dist: [], roll: [] }; const put = (t, v) => Object.entries(v).forEach(([k, x]) => P[k].push([t, x]));
  T.forEach(({ at, leave }, i) => {
    const p = places[i]; const s = i % 2 ? -1 : 1; const half = made[i].h / 2; const stay = Math.max(0, leave - at); const mid = at + stay / 2; const here = { x: p.x, y: p.y, h: half };
    if (i === 0) put(0, { ...here, h: 0, yaw: p.turn - 46, pitch: 14, dist: F * 1.06, roll: -4 });
    else put(at, { ...here, yaw: p.turn - 20, pitch: 66, dist: F * 1.04, roll: 2 * s });
    if (stay > 0.1) { put(mid, { ...here, yaw: p.turn + 4, pitch: 80, dist: F * 0.96, roll: 0 }); put(leave, { ...here, yaw: p.turn + 26, pitch: 74, dist: F, roll: -2 * s }); }
    if (i < n - 1) { const q = places[i + 1]; const t = (leave + T[i + 1].at) / 2; const over = i % 2 ? 48 : 26; // Up and over to the next, higher every other time.
      put(t, { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, h: m.u * 0.1, yaw: (p.turn + 26 + q.turn - 20) / 2, pitch: over, dist: F * 1.5, roll: 3 * s }); }
  });
  if (all) {
    put(mix(T[n - 1].leave, there, 0.5), { x: 0, y: 0, h: 0, yaw: mix(places[n - 1].turn + 26, 360, 0.6), pitch: 34, dist: F * Math.max(1.5, far * 1.15), roll: -3 });
    put(there, { x: 0, y: middle, h: 0, yaw: 356, pitch: 4, dist: F * far * 1.06, roll: 0 }); if (there < D - 0.1) put(D, { x: 0, y: middle, h: 0, yaw: 362, pitch: 0, dist: F * far, roll: 0 });
  }
  const C = Object.fromEntries(Object.entries(P).map(([k, v]) => [k, glide(v)]));
  const sway = (t, a, c) => Math.sin(t * 1.1 + c) * a + Math.sin(t * 1.9 + c * 2) * a * 0.5; // A hand holds it.
  const pitch = (t) => clamp(C.pitch(t) + sway(t, 0.3, 1) * clamp(C.pitch(t) / 20), 0, 88); const yaw = (t) => C.yaw(t) + sway(t, 0.4, 0);

  /** Seen or not: gone before it reaches the lens; words with no paper, when their back is turned. */
  const seen = (c, bare) => baked((t) => {
    const [x, y] = [c.x(t) - C.x(t), c.y(t) - C.y(t)]; const a = -yaw(t) * RAD; const side = x * Math.sin(a) + y * Math.cos(a); const tip = pitch(t) * RAD;
    const depth = (C.dist(t) - side * Math.sin(tip) + (C.h(t) - c.high(t)) * Math.cos(tip)) / F; const facing = Math.cos((c.turn(t) - yaw(t)) * RAD);
    return clamp((depth - 0.36) / 0.2) * (bare && c.tilt(t) > 30 ? clamp((facing - 0.05) / 0.3) : 1);
  }, 0.01);

  const nodes = [
    { id: 'middle', name: 'Middle', kind: 'group', transform: { x: m.cx, y: m.cy, rotateX: baked((t) => pitch(t), 0.04) } },
    { id: 'floor', name: 'The floor, under the camera', kind: 'group', parent: 'middle', transform: { x: 0, y: 0, z: baked(C.h, 0.3), anchorX: baked(C.x, 0.3), anchorY: baked(C.y, 0.3), rotation: baked((t) => -yaw(t), 0.04) } },
    { id: 'camera', name: 'Camera', kind: 'camera', camera: { perspective: 80 }, transform: { x: m.cx, y: m.cy, z: baked((t) => F - C.dist(t), 0.5), rotation: baked(C.roll, 0.03) } }
  ];
  const wide = Math.max(m.width, m.height) * 0.5 + Math.hypot(places[0].x, places[0].y) + m.boxW;
  // The light goes where the camera looks, and is never so wide that its near corner is behind the lens: what reaches there is not drawn.
  const reach = (t) => (0.6 * C.dist(t)) / Math.max(0.5, Math.sin(pitch(t) * RAD)) / 1000;
  // What is further away is drawn first, by its group's own spot: the light's is far behind everything, so it never lies over a picture.
  const back = (t) => [Math.sin(yaw(t) * RAD) * m.f * 3, -Math.cos(yaw(t) * RAD) * m.f * 3];
  nodes.push({ id: 'ground', name: 'The ground', kind: 'group', parent: 'floor', transform: { x: baked((t) => C.x(t) + back(t)[0], 1), y: baked((t) => C.y(t) + back(t)[1], 1), z: 9 } },
    shape('floor-light', 'Light on the floor', circle(2000), 0, 0, light('#FFFFFF'), { parent: 'ground', transform: { x: baked((t) => -back(t)[0], 1), y: baked((t) => -back(t)[1], 1), scale: baked(reach, 0.004), opacity: 0.22 } }));
  // Small marks: without them a plain floor hides that the camera moves.
  const arm = m.u * 0.014; for (let i = 0; i < 36; i++) { const a = i * 2.39996; const r = wide * Math.sqrt((i + 0.6) / 36); nodes.push({ ...shape(`mark-${i + 1}`, 'Mark', { type: 'svg', d: `M${r3(-arm)},0H${r3(arm)}M0,${r3(-arm)}V${r3(arm)}` }, r3(Math.cos(a) * r), r3(Math.sin(a) * r), null, { parent: 'floor', transform: { z: 6, rotation: (i % 2) * 45, opacity: 0.32 } }), stroke: { color: '#FFFFFF', width: Math.max(2, r3(m.u * 0.0045)), cap: 'round' } }); }
  const shadows = []; const standing = [];
  stops.forEach((s, i) => {
    const c = cards[i]; const { w, h, parts } = made[i]; const id = `stop-${i + 1}`; const bare = look === 'plain' && !s.source; const on = seen(c, bare); const sin = (t) => Math.sin(c.tilt(t) * RAD);
    const place = { x: baked(c.x, 0.3), y: baked(c.y, 0.3), rotation: baked(c.turn, 0.05) };
    // Its shadow: as big as it is lying down, a soft line under it standing.
    if (!bare) shadows.push({ id: `shadow-${i + 1}`, name: 'Its shadow', kind: 'group', parent: 'floor', transform: { ...place, z: 3, scaleY: baked((t) => mix(1, 0.24, sin(t)), 0.004), opacity: on } }, shape(`shadow-${i + 1}-soft`, 'Shadow', circle(h * 1.5), 0, r3(h * 0.02), light('#0B0C14'), { parent: `shadow-${i + 1}`, transform: { scaleX: r3(w / h), opacity: all ? keys([[show, 0.7], [there, 0.4, 'linear']]) : 0.7 } }));
    const body = parts.find((p) => p.parent === id && p.kind === 'shape');
    standing.push({ id: `spot-${i + 1}`, name: 'Where it stands', kind: 'group', parent: 'floor', transform: place },
      { id, name: s.text.trim() || `Stop ${i + 1}`, kind: 'group', parent: `spot-${i + 1}`, transform: { x: 0, y: 0, z: baked((t) => -c.high(t) - 4 - i * 0.6, 0.3), rotateX: baked((t) => -c.tilt(t), 0.05), rotation: look === 'plain' ? 0 : lean[i % lean.length] * 0.5, opacity: on } },
      // What its back shows, when the camera is behind it.
      ...(body && !bare ? [{ ...shape(`${id}-back`, 'Its back', body.shape, body.transform.x, body.transform.y, backs[i], { parent: id, transform: { z: 5 } }) }] : []),
      // Words with no paper behind them would read backwards from there.
      ...parts.map((p) => (!bare && look === 'plain' && p.kind === 'text' ? { ...p, transform: { ...p.transform, opacity: baked((t) => (c.tilt(t) > 30 ? clamp((Math.cos((c.turn(t) - yaw(t)) * RAD) - 0.05) / 0.3) : 1), 0.01) } } : p)));
  });
  return [...nodes, ...shadows, ...standing];
}
