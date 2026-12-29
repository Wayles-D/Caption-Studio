/**
 * PIECES (V2.9.118): parts that can be put down anywhere, in any motion.
 *
 *   your own     what a person picked and kept (src/js/motionPieces.js), with its animation;
 *   ready-made   BLOCKS below: a chat bubble, a button, a pointer, a phone, a card, a search bar.
 *                Built from ordinary parts, so every bit of them can be changed.
 *
 * A piece is { w, h, nodes }: the frame it was made for, and its parts with ONE at the
 * top whose place is the piece's middle. Putting it down (addPiece) sizes it to the new frame and
 * starts its animation at the playhead.
 */
import { isKeyframed, keys } from './props.js';
import { normalizeScene } from './scene.js';
import { findNode, subtreeIds, uniqueId, uniqueName, flatten } from './edit.js';
import { groupParts, topParts, shiftPart, mapProp, boxOnFrame } from './arrange.js';

const r3 = (v) => Math.round(v * 1000) / 1000;
export const MAX_PIECE_PARTS = 200;

/** Every property of a node that can hold keys: fn(raw) puts another in its place. */
function eachProp(node, fn) {
  const out = { ...node };
  ['transform', 'fill', 'stroke', 'text', 'media', 'follow', 'onPath', 'hug', 'flow', 'glass', 'effects', 'looks', 'shatter', 'camera', 'solid'].forEach((g) => {
    if (out[g] && typeof out[g] === 'object') out[g] = Object.fromEntries(Object.entries(out[g]).map(([k, v]) => [k, isKeyframed(v) ? fn(v) : v]));
  });
  if (isKeyframed(out.shape)) out.shape = fn(out.shape);
  return out;
}

/** When a part first does anything, in seconds; Infinity for one that never moves. */
export function startOfNode(node) {
  const times = [Number.isFinite(node.in) ? node.in : Infinity];
  eachProp(node, (p) => { times.push(...p.k.map((k) => k.t)); return p; });
  ['in', 'out'].forEach((w) => { if (node.textAnim?.[w]) times.push(...(node.textAnim[w].at || [node.textAnim[w].start])); });
  (node.wordStyles || []).forEach((s) => { if (Number.isFinite(s.marker?.start)) times.push(s.marker.start); });
  (node.wordMoves || []).forEach((m) => times.push(m.start));
  if (node.kind === 'particles' && !node.particles.already) times.push(node.particles.start);
  if (node.kind === 'solid' && node.solid.enter !== 'none') times.push(node.in ?? 0);
  return Math.min(...times);
}

/** The same part doing everything `by` seconds later. */
export function delayNode(node, by) {
  if (!by) return node;
  const on = (v) => r3(Math.max(0, v + by));
  const out = eachProp(node, (p) => ({ ...p, k: p.k.map((k) => ({ ...k, t: on(k.t) })) }));
  if (Number.isFinite(out.in)) out.in = on(out.in);
  else if (out.kind === 'solid' && out.solid.enter !== 'none') out.in = on(0);
  if (Number.isFinite(out.out)) out.out = on(out.out);
  if (out.textAnim) {
    out.textAnim = { ...out.textAnim };
    ['in', 'out'].forEach((w) => { const e = out.textAnim[w]; if (e) out.textAnim[w] = { ...e, start: on(e.start), ...(e.at ? { at: e.at.map(on) } : {}) }; });
  }
  if (out.wordStyles) out.wordStyles = out.wordStyles.map((s) => (Number.isFinite(s.marker?.start) ? { ...s, marker: { ...s.marker, start: on(s.marker.start) } } : s));
  if (out.wordMoves) out.wordMoves = out.wordMoves.map((m) => ({ ...m, start: on(m.start) }));
  if (out.kind === 'particles' && !out.particles.already) out.particles = { ...out.particles, start: on(out.particles.start), ...(out.particles.until > 0 ? { until: on(out.particles.until) } : {}) };
  return out;
}

/** Picked parts as a piece, or null. Several become one group; paths drawn for them come along. */
export function takePiece(scene, ids, t = 0, sources = {}) {
  let next = scene; let top = topParts(scene, ids).filter((id) => findNode(scene, id).kind !== 'camera');
  if (!top.length) return null;
  const helpers = scene.nodes.filter((nd) => nd.drawnFor && top.some((id) => subtreeIds(scene, id).has(nd.drawnFor))).map((nd) => nd.id);
  top = topParts(scene, [...top, ...helpers]);
  let root = top[0];
  if (top.length > 1) { const r = groupParts(scene, top, t, { sources }); next = r.scene; root = r.id; }
  const mine = subtreeIds(next, root);
  if (mine.size > MAX_PIECE_PARTS) return null;
  const nodes = next.nodes.filter((nd) => mine.has(nd.id)).map((nd) => {
    const out = JSON.parse(JSON.stringify(nd));
    if (nd.id === root) out.parent = null;
    // What it leant on but did not bring is let go.
    if (out.matte && !mine.has(out.matte)) delete out.matte;
    ['follow', 'onPath', 'hug'].forEach((k) => { if (out[k]?.target && !mine.has(out[k].target) && !next.nodes.some((n) => mine.has(n.id) && n.name === out[k].target)) delete out[k]; });
    return out;
  });
  const start = Math.min(...nodes.map(startOfNode));
  const early = Number.isFinite(start) ? nodes.map((nd) => delayNode(nd, -start)) : nodes;
  // Its middle, not where it happened to stand, is its place.
  let piece = { width: scene.width, height: scene.height, nodes: early };
  const box = boxOnFrame({ ...scene, nodes }, root, t, sources);
  if (box) piece = shiftPart(piece, root, -(box.x + box.w / 2), -(box.y + box.h / 2));
  // x, y: where its middle was; at: how far into its animation it was taken (the moment its card shows).
  return { w: scene.width, h: scene.height, x: box ? r3(box.x + box.w / 2) : scene.width / 2, y: box ? r3(box.y + box.h / 2) : scene.height / 2, at: r3(Math.max(0, t - (Number.isFinite(start) ? start : 0))), nodes: piece.nodes };
}

/** A stored piece made safe to use, or null. */
export function readPiece(raw) {
  if (!raw || !Array.isArray(raw.nodes) || !raw.nodes.length || raw.nodes.length > MAX_PIECE_PARTS) return null;
  const s = normalizeScene({ width: raw.w, height: raw.h, nodes: raw.nodes });
  return s.nodes.length && s.nodes.filter((nd) => !nd.parent).length === 1 ? { w: s.width, h: s.height, at: Number.isFinite(raw.at) && raw.at >= 0 ? raw.at : 3, nodes: s.nodes } : null;
}

/** Whether a piece shows pictures of the project it was made in. */
export const pieceHasPictures = (piece) => /"image:/.test(JSON.stringify(piece?.nodes || []));

/**
 * Puts a piece in a scene: in the middle of the frame (or at x, y; or in the group
 * `parent`), its animation starting at t. Returns { scene, id }.
 */
export function addPiece(scene, piece, { x = scene.width / 2, y = scene.height / 2, t = 0, parent = null, name = null } = {}) {
  const clean = readPiece(piece);
  if (!clean) return { scene, id: null };
  const map = new Map(); let working = scene;
  clean.nodes.forEach((nd) => { const id = uniqueId(working, nd.id); map.set(nd.id, id); working = { ...working, nodes: [...working.nodes, { id }] }; });
  const home = parent && findNode(scene, parent)?.kind === 'group' ? parent : null;
  const k = Math.min(scene.width, scene.height) / Math.min(clean.w, clean.h);
  const start = Math.min(...clean.nodes.map(startOfNode));
  const nodes = clean.nodes.map((nd) => {
    const out = delayNode(JSON.parse(JSON.stringify(nd)), Number.isFinite(start) ? t - start : 0);
    out.id = map.get(nd.id);
    ['matte', 'drawnFor'].forEach((f) => { if (out[f]) out[f] = map.get(out[f]) || out[f]; });
    ['follow', 'onPath', 'hug'].forEach((f) => { if (out[f]?.target && map.has(out[f].target)) out[f] = { ...out[f], target: map.get(out[f].target) }; });
    if (nd.parent) { out.parent = map.get(nd.parent); return out; }
    out.parent = home;
    out.name = uniqueName(scene, name || nd.name || 'Piece');
    const place = (raw, by) => mapProp(raw ?? 0, (v) => r3(v * k + by));
    out.transform = { ...out.transform, x: place(out.transform.x, home ? 0 : x), y: place(out.transform.y, home ? 0 : y), scale: mapProp(out.transform.scale ?? 1, (v) => r3(v * k)) };
    return out;
  });
  const id = map.get(clean.nodes.find((nd) => !nd.parent).id);
  const next = { ...scene, nodes: flatten([...scene.nodes, ...nodes]) };
  // One that grows to one side is put with its middle, as it is now, in the middle.
  const box = piece.centre && !home ? boxOnFrame(next, id, t) : null;
  return { scene: box ? shiftPart(next, id, x - box.x - box.w / 2, y - box.y - box.h / 2) : next, id };
}

// --- Ready-made ----------------------------------------------------------------------------

const at = (x = 0, y = 0, extra = {}) => ({ x, y, ...extra });
const words = (id, name, parent, content, size, color, extra = {}) => ({ id, name, kind: 'text', parent, transform: at(...(extra.at || [])), text: { content, font: 'Poppins', size, weight: 500, color, align: 'center', lineHeight: 1.3, ...extra.text }, ...(extra.textAnim ? { textAnim: extra.textAnim } : {}) });
const box = (id, name, parent, w, h, r, color, extra = {}) => ({ id, name, kind: 'shape', parent, transform: at(...(extra.at || [])), shape: { type: 'rect', w, h, r }, fill: { color }, ...extra.more });
const soft = { shadowOpacity: 0.28, shadowBlur: 46, shadowY: 20 };
const bubble = (id, name, parent, text, mine, extra = {}) => [
  box(id, name, parent, 300, 110, 48, mine ? '#2F7DF6' : '#E9EAEE', { more: { hug: { padX: 44, padY: 28 }, ...extra } }),
  words(`${id}-words`, 'Message', id, text, 46, mine ? '#FFFFFF' : '#15161A')
];
const POINTER = 'M0,0 L0,92 L22,73 L37,108 L56,100 L41,66 L70,64 Z';

/** The ready-made pieces, in the order they are shown. Made for a 1080 px wide frame. */
export const BLOCKS = [
  { id: 'bubble', label: 'Chat bubble', hint: 'Grows with its message.', nodes: bubble('chat-bubble', 'Chat bubble', null, 'On my way!', true) },
  { id: 'chat', label: 'Conversation', hint: 'Messages that arrive one by one. Duplicate one to add another.', nodes: [
    { id: 'conversation', name: 'Conversation', kind: 'group', transform: at(), flow: { dir: 'column', gap: 26, align: 'center', cross: 'middle' } },
    ...[['Did you see it?', false, 0], ['See what?', true, 0.9], ['Look at this', false, 1.8]].flatMap(([text, mine, t], i) => {
      const s = keys([[t, 0.5], [t + 0.35, 1, 'back-out']]);
      const [b, w] = bubble(`message-${i + 1}`, `Message ${i + 1}`, 'conversation', text, mine);
      return [{ ...b, in: t, transform: at(mine ? 110 : -110, 0, { scale: s }) }, w];
    })
  ] },
  { id: 'button', label: 'Button', hint: 'As wide as its words.', nodes: [
    box('button', 'Button', null, 420, 130, 65, '#FFFFFF', { more: { hug: { padX: 72, padY: 38 }, effects: soft } }),
    words('button-words', 'Button words', 'button', 'Get started', 54, '#111114', { text: { weight: 600 } })
  ] },
  { id: 'cursor', label: 'Pointer', hint: 'Pick it, then choose what it clicks.', nodes: [
    { id: 'pointer', name: 'Pointer', kind: 'shape', block: 'pointer', transform: at(), shape: { type: 'svg', d: POINTER }, fill: { color: '#111114' }, stroke: { color: '#FFFFFF', width: 6 }, effects: { shadowOpacity: 0.35, shadowBlur: 18, shadowY: 8 } }
  ] },
  { id: 'phone', label: 'Phone', hint: 'Your video plays on its screen.', nodes: [
    box('phone', 'Phone', null, 560, 1140, 88, '#0C0C10', { more: { stroke: { color: '#4A4B55', width: 5 }, effects: { shadowOpacity: 0.4, shadowBlur: 80, shadowY: 40 } } }),
    box('phone-screen', 'Phone screen', 'phone', 516, 1096, 68, '#20222B', { more: { fill: { color: '#20222B', media: 'video' } } }),
    box('phone-island', 'Phone camera', 'phone', 150, 42, 21, '#0C0C10', { at: [0, -500] })
  ] },
  { id: 'card', label: 'Card', centre: true, hint: 'A title and a line, on a card that fits them.', nodes: [
    box('card', 'Card', null, 760, 300, 48, '#17181F', { more: { hug: { padX: 64, padY: 54 }, effects: soft } }),
    { id: 'card-text', name: 'Card text', kind: 'group', parent: 'card', transform: at(), flow: { dir: 'column', gap: 22, align: 'center', cross: 'start' } },
    words('card-title', 'Card title', 'card-text', 'A clear title', 70, '#FFFFFF', { text: { weight: 700 } }),
    words('card-line', 'Card line', 'card-text', 'One short line under it', 42, '#A9ACB8')
  ] },
  { id: 'search', label: 'Search bar', hint: 'Its words type themselves.', nodes: [
    box('search', 'Search bar', null, 820, 130, 65, '#FFFFFF', { more: { effects: soft } }),
    { id: 'search-icon', name: 'Search icon', kind: 'shape', parent: 'search', transform: at(-338, 0), shape: { type: 'icon', name: 'Search', size: 54 }, stroke: { color: '#7B7E8A', width: 5 } },
    words('search-words', 'Search words', 'search', 'how to start', 50, '#111114', { at: [-284, 0], text: { align: 'left' }, textAnim: { in: { style: 'type', by: 'letter', start: 0.2, each: 0.02, gap: 0.07 } } })
  ] }
].map((b) => ({ ...b, w: 1080, h: 1920 }));

export const blockOf = (id) => BLOCKS.find((b) => b.id === id) || null;
