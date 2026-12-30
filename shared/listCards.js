/**
 * LIST CARDS (V2.8.6) — "here are FIVE home office hacks": five cards pop up
 * on "five", one after another, with a sound you can hear land. Each fills in
 * as its item is said — its title, and your picture or icon if it has one —
 * while the cards still to come wait (dimmed, blurred, or hidden), the one
 * being talked about stands out (a glow, a pulse, a lift), and the ones
 * already said stay, fade back, or leave after the seconds you set.
 * Connectors can join them in order, behind or in front.
 *
 * A list is ITS OWN LAYER (type 'list' in shared/visualLayers.js), drawn by
 * drawListLayer below in the preview and the export alike. Each card is drawn
 * by the shape library's own drawing (shared/shapeLayer.js) — any shape, any
 * corner, a colour, a picture or an icon — so a card and a shape can never
 * look different.
 *
 * Times: `items[].at` and `announceAt` are SOURCE time (they follow the
 * speech through cuts); `t` holds them on the timeline, written by the editor
 * whenever the list is (src/js/components/listCards.js).
 */
import { setCanvasFont } from './canvasFont.js';
import { normalizeShapeLayer, drawShapeLayer, SHAPE_KINDS } from './shapeLayer.js';
import { isKeywordIcon } from './motion/keywordIcons.js';
import { isAnnotationKind } from './annotationStrokes.js';
import { MAX_LIST_ITEMS } from './listDetection.js';
import { evaluatePropertyAtTime, upsertKeyframeEntry, normalizeKeyframeList, getInterpolatedKeyframeTimeRange } from './keyframes.js';

export { MAX_LIST_ITEMS };

export const LIST_ARRANGEMENTS = [
  { id: 'row', label: 'Row' },
  { id: 'column', label: 'Column' },
  { id: 'grid', label: 'Grid' },
  { id: 'scatter', label: 'Scatter' }
];
export const LIST_ALIGNS = [{ id: 'left', label: 'Left' }, { id: 'center', label: 'Center' }, { id: 'right', label: 'Right' }];
export const UPCOMING_LOOKS = [
  { id: 'dim', label: 'Dimmed' }, { id: 'blur', label: 'Blurred' }, { id: 'plain', label: 'Plain' }, { id: 'hidden', label: 'Hidden' }
];
export const CURRENT_LOOKS = [
  { id: 'glow', label: 'Glow' }, { id: 'pulse', label: 'Pulse' }, { id: 'grow', label: 'Grow' }, { id: 'plain', label: 'Plain' }
];
export const DONE_LOOKS = [
  { id: 'stay', label: 'Stay' }, { id: 'dim', label: 'Fade back' }, { id: 'leave', label: 'Leave' }
];
export const LIST_ENTRANCES = [
  { id: 'pop-in', label: 'Pop' }, { id: 'rise', label: 'Rise' }, { id: 'flip-up', label: 'Flip' }, { id: 'fade', label: 'Fade' }
];
export const CONNECTOR_STYLES = [{ id: 'solid', label: 'Line' }, { id: 'dashed', label: 'Dashed' }, { id: 'dotted', label: 'Dotted' }];
export const LIST_CARD_COLOURS = ['#FFFFFF', '#111114', '#FFD43B', '#C8FF3D', '#4DA3FF', '#FF6B6B'];
export const DEFAULT_POP_SOUND = 'micro-tick-sharp';
/** The shapes a card can be: every filled shape (not lines or hand-drawn marks). */
export const CARD_SHAPES = SHAPE_KINDS.filter((k) => k !== 'line' && k !== 'arrow' && !isAnnotationKind(k));

const POP_SECONDS = 0.45;
const REVEAL_SECONDS = 0.4;
const LEAVE_SECONDS = 0.35;
const REFERENCE_WIDTH = 330;

const HEX = /^#[0-9a-f]{6}$/i;
const hex = (v, fallback) => (typeof v === 'string' && HEX.test(v) ? v.toUpperCase() : fallback);
const num = (v, fallback, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback; };
const pick = (v, options, fallback) => (options.some((o) => o.id === v) ? v : fallback);

const isDark = (c) => {
  const n = parseInt(String(c).slice(1), 16);
  return ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114 < 140;
};
/** Readable text on a card of this colour. */
export const textColourFor = (cardColour) => (isDark(cardColour) ? '#FFFFFF' : '#111114');

let counter = 0;
export const createListId = () => `lst_${Date.now().toString(36)}${(counter++).toString(36)}`;

/** A complete, safe list — or null. */
export function normalizeList(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const count = Math.round(num(raw.count ?? raw.items?.length, 0, 1, MAX_LIST_ITEMS));
  if (!count) return null;
  const rawItems = Array.isArray(raw.items) ? raw.items : [];
  const items = Array.from({ length: count }, (_, i) => {
    const it = rawItems[i] || {};
    return {
      id: typeof it.id === 'string' && it.id ? it.id : `itm${i}`,
      title: typeof it.title === 'string' ? it.title.slice(0, 40) : '',
      at: Number.isFinite(Number(it.at)) && it.at !== null ? Math.max(0, Number(it.at)) : null,
      ...(typeof it.imageAssetId === 'string' && it.imageAssetId
        ? { imageAssetId: it.imageAssetId, imageWidth: num(it.imageWidth, 1, 1, 1e5), imageHeight: num(it.imageHeight, 1, 1, 1e5) }
        : isKeywordIcon(it.icon) ? { icon: it.icon } : {}),
      dx: num(it.dx, 0, -100, 100),
      dy: num(it.dy, 0, -100, 100),
      // THIS CARD'S OWN LOOK (V2.9.4) — absent: the list's. Its size, turn
      // and opacity on top of the list's own; its keyframes animate any of
      // them (and its nudge) over time.
      ...(typeof it.cardColour === 'string' && /^#[0-9a-f]{6}$/i.test(it.cardColour) ? { cardColour: it.cardColour.toUpperCase() } : {}),
      ...(typeof it.textColour === 'string' && /^#[0-9a-f]{6}$/i.test(it.textColour) ? { textColour: it.textColour.toUpperCase() } : {}),
      // Its own shape (V2.9.5) — absent: the list's.
      ...(CARD_SHAPES.includes(it.shape) ? { shape: it.shape } : {}),
      scale: num(it.scale, 1, 0.2, 3),
      rotation: num(it.rotation, 0, -360, 360),
      opacity: num(it.opacity, 100, 0, 100),
      ...listKeyframesField(it.keyframes)
    };
  });
  const cardColour = hex(raw.cardColour, '#FFFFFF');
  const layout = raw.layout && typeof raw.layout === 'object' ? raw.layout : {};
  const states = raw.states && typeof raw.states === 'object' ? raw.states : {};
  const sounds = raw.sounds && typeof raw.sounds === 'object' ? raw.sounds : {};
  const connectors = raw.connectors && typeof raw.connectors === 'object' ? raw.connectors : {};
  const firstAt = items.find((it) => it.at != null)?.at ?? 0;
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : createListId(),
    name: typeof raw.name === 'string' ? raw.name.slice(0, 80) : '',
    count,
    announceAt: Number.isFinite(Number(raw.announceAt)) ? Math.max(0, Number(raw.announceAt)) : Math.max(0, firstAt - 0.6),
    items,
    shape: CARD_SHAPES.includes(raw.shape) ? raw.shape : 'rounded',
    cornerRadius: num(raw.cornerRadius, 18, 0, 50),
    cardColour,
    textColour: hex(raw.textColour, textColourFor(cardColour)),
    numbers: raw.numbers !== false,
    layout: {
      arrangement: pick(layout.arrangement, LIST_ARRANGEMENTS, 'row'),
      columns: Math.round(num(layout.columns, 3, 1, MAX_LIST_ITEMS)),
      // Card width (% of the frame's width) — null: fitted to the arrangement.
      size: layout.size == null ? null : num(layout.size, 24, 6, 90),
      ratio: num(layout.ratio, 1, 0.3, 3),
      gap: num(layout.gap, 3, 0, 20),
      align: pick(layout.align, LIST_ALIGNS, 'center'),
      x: num(layout.x, 50, 0, 100),
      y: num(layout.y, 42, 0, 100),
      // The whole set larger or smaller (V2.9.1) — what its keyframes grow and shrink.
      scale: num(layout.scale, 1, 0.2, 3)
    },
    states: {
      upcoming: pick(states.upcoming, UPCOMING_LOOKS, 'dim'),
      current: pick(states.current, CURRENT_LOOKS, 'glow'),
      glowColour: hex(states.glowColour, '#C8FF3D'),
      done: pick(states.done, DONE_LOOKS, 'stay'),
      doneAfter: num(states.doneAfter, 3, 0.5, 30)
    },
    entrance: pick(raw.entrance, LIST_ENTRANCES, 'pop-in'),
    stagger: num(raw.stagger, 0.15, 0, 1),
    hold: num(raw.hold, 3, 0.5, 30),
    sounds: {
      pop: sounds.pop === null ? null : typeof sounds.pop === 'string' && sounds.pop ? sounds.pop : DEFAULT_POP_SOUND,
      reveal: typeof sounds.reveal === 'string' && sounds.reveal ? sounds.reveal : null
    },
    connectors: {
      enabled: !!connectors.enabled,
      style: pick(connectors.style, CONNECTOR_STYLES, 'solid'),
      arrows: !!connectors.arrows,
      place: connectors.place === 'front' ? 'front' : 'behind',
      colour: hex(connectors.colour, '#FFFFFF'),
      width: num(connectors.width, 3, 1, 12)
    },
    enabled: raw.enabled !== false,
    // On the timeline (seconds), written by the editor: announce, each item, the end.
    t: raw.t && typeof raw.t === 'object' && Number.isFinite(Number(raw.t.announce))
      ? { announce: Number(raw.t.announce), items: (raw.t.items || []).map((v) => (Number.isFinite(Number(v)) && v !== null ? Number(v) : null)), end: Number(raw.t.end) }
      : null,
    // V2.9.1: its keyframes — position and size over time, counted from its announcement.
    ...listKeyframesField(raw.keyframes)
  };
}

// ── Keyframes (V2.9.1) ───────────────────────────────────────────────────
// The set moving and growing as the list goes on — the shared engine
// (shared/keyframes.js), times counted from the announcement (a list sits on
// the words that announce it, so that is its own start).

const LIST_KEYFRAME_FIELDS = { positionX: 'x', positionY: 'y', scale: 'scale' };

// ONE CARD's keyframes (V2.9.4): its colours, its nudge, size, turn and
// opacity — the shared engine, times from the list's announcement.
export const CARD_KEYFRAME_FIELDS = { fillColor: 'cardColour', textColor: 'textColour', positionX: 'dx', positionY: 'dy', scale: 'scale', rotation: 'rotation', opacity: 'opacity' };
const CARD_RANGES = { dx: [-100, 100], dy: [-100, 100], scale: [0.2, 3], rotation: [-360, 360], opacity: [0, 100] };
/** A card's value for a keyframed field: its own, else the list's (its colours). */
const cardValue = (list, item, field) => item[field] ?? (field === 'cardColour' ? list.cardColour : field === 'textColour' ? list.textColour : undefined);

/** The lists on the video that make their own sounds, as { start, end } — their moments are theirs (shared/audioTimeline.js silencedSoundIds). */
export const soundingListSpans = (lists) => (Array.isArray(lists) ? lists : [])
  .filter((l) => l && l.enabled !== false && l.t && (l.sounds?.pop !== null || l.sounds?.reveal))
  .map((l) => ({ start: l.t.announce, end: Number.isFinite(l.t.end) ? l.t.end : 1e9 }));
export const hasCardKeyframes = (item) => Array.isArray(item?.keyframes) && item.keyframes.length > 0;

/** One card as it is at timeline `time`. The same card back when it has no keyframes. */
export function cardAtTime(list, item, time) {
  if (!hasCardKeyframes(item) || !Number.isFinite(time)) return item;
  const t = time - listOrigin(list);
  const out = { ...item };
  Object.entries(CARD_KEYFRAME_FIELDS).forEach(([property, field]) => {
    const v = evaluatePropertyAtTime(item.keyframes, property, t);
    if (v === undefined) return;
    out[field] = CARD_RANGES[field] ? Math.max(CARD_RANGES[field][0], Math.min(CARD_RANGES[field][1], v)) : v;
  });
  return out;
}

/** ◆ on one card: a keyframe at `time` holding how that card looks now. */
export function keyframeCardNow(list, item, time) {
  const shown = cardAtTime(list, item, time);
  const values = {};
  Object.entries(CARD_KEYFRAME_FIELDS).forEach(([property, field]) => { values[property] = cardValue(list, shown, field); });
  return upsertKeyframeEntry(item.keyframes, time - listOrigin(list), values);
}

/** A change to a keyframed card's look becomes a keyframe at `time`; its own resting look stays. */
export function routeCardEdit(list, item, next, time) {
  if (!hasCardKeyframes(item) || !next) return next;
  const shown = cardAtTime(list, item, time);
  const changed = {};
  Object.entries(CARD_KEYFRAME_FIELDS).forEach(([property, field]) => {
    if (!(field in next)) return;
    const now = next[field];
    if (now !== undefined && now !== item[field] && now !== shown[field]) changed[property] = now;
  });
  if (!Object.keys(changed).length) return next;
  const out = { ...next };
  Object.entries(CARD_KEYFRAME_FIELDS).forEach(([property, field]) => {
    if (!(property in changed)) return;
    if (field in item) out[field] = item[field]; else delete out[field];
  });
  return { ...out, keyframes: upsertKeyframeEntry(item.keyframes, time - listOrigin(list), changed) };
}
const LIST_KEYFRAME_RANGES = { x: [0, 100], y: [0, 100], scale: [0.2, 3] };

function listKeyframesField(raw) {
  const { list } = normalizeKeyframeList(raw);
  return Array.isArray(list) && list.length ? { keyframes: list } : {};
}

export const hasListKeyframes = (list) => Array.isArray(list?.keyframes) && list.keyframes.length > 0;
const listOrigin = (list) => list?.t?.announce ?? list?.announceAt ?? 0;

/** The list's layout as it is at timeline `time` (the same list back when it has no keyframes). */
export function listAtTime(list, time) {
  if (!hasListKeyframes(list) || !Number.isFinite(time)) return list;
  const t = time - listOrigin(list);
  const layout = { ...list.layout };
  Object.entries(LIST_KEYFRAME_FIELDS).forEach(([property, field]) => {
    const v = evaluatePropertyAtTime(list.keyframes, property, t);
    if (v !== undefined) layout[field] = Math.max(LIST_KEYFRAME_RANGES[field][0], Math.min(LIST_KEYFRAME_RANGES[field][1], v));
  });
  return { ...list, layout };
}

/** ◆ — a keyframe at timeline `time` holding where the set is and how big, now. */
export function keyframeListNow(list, time) {
  const shown = listAtTime(list, time);
  return upsertKeyframeEntry(list.keyframes, time - listOrigin(list), { positionX: shown.layout.x, positionY: shown.layout.y, scale: shown.layout.scale });
}

/** A layout change on a keyframed list becomes a keyframe at `time` (its resting layout stays). */
export function routeListLayoutEdit(before, next, time) {
  if (!hasListKeyframes(before) || !next?.layout) return next;
  const shown = listAtTime(before, time);
  const changed = {};
  Object.entries(LIST_KEYFRAME_FIELDS).forEach(([property, field]) => {
    const now = next.layout[field];
    if (now !== undefined && now !== before.layout[field] && now !== shown.layout[field]) changed[property] = now;
  });
  if (!Object.keys(changed).length) return next;
  const layout = { ...next.layout };
  Object.keys(changed).forEach((p) => { layout[LIST_KEYFRAME_FIELDS[p]] = before.layout[LIST_KEYFRAME_FIELDS[p]]; });
  return { ...next, layout, keyframes: upsertKeyframeEntry(before.keyframes, time - listOrigin(before), changed) };
}

export function normalizeListList(raw) {
  return (Array.isArray(raw) ? raw : []).map(normalizeList).filter(Boolean);
}

/** A list from a found one (shared/listDetection.js or the AI pass): `count` cards, the found items in place. */
export function listFromFound(found, look = {}) {
  const items = Array.from({ length: Math.max(found.count || 0, found.items.length) }, (_, i) => {
    const it = found.items[i];
    return { id: `itm${i}`, title: it?.title || '', at: it?.at ?? null };
  });
  return normalizeList({ ...look, id: createListId(), name: found.announce, count: items.length, announceAt: found.start, items });
}

/** Lays the list on the timeline: `toTimeline` maps a source time; `end` caps it to the video. */
export function withTimeline(list, toTimeline = (t) => t, videoEnd = Infinity) {
  const announce = toTimeline(list.announceAt) ?? 0;
  const items = list.items.map((it) => (it.at == null ? null : toTimeline(it.at)));
  const said = items.filter((v) => v != null);
  const last = said.length ? Math.max(...said) : announce + list.count * list.stagger;
  return { ...list, t: { announce, items, end: Math.min(videoEnd, Math.max(last, announce + 0.5) + list.hold) } };
}

// ── Where the cards are ──────────────────────────────────────────────────

/** A card width (% of the frame's width) that suits the arrangement and count. */
function fittedSize(layout, n) {
  const gap = layout.gap;
  if (layout.arrangement === 'row') return Math.min(30, (92 - gap * (n - 1)) / n);
  if (layout.arrangement === 'column') return 34;
  if (layout.arrangement === 'grid') { const c = Math.min(n, layout.columns); return Math.min(34, (88 - gap * (c - 1)) / c); }
  return Math.min(30, 70 / Math.ceil(Math.sqrt(n)));
}

// A fixed pseudo-random sequence per list, so a scatter is the same every frame.
function seeded(seed) {
  let h = 2166136261;
  for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
}

/**
 * Each card's box in canvas px: [{ cx, cy, w, h, rotation }], from the
 * layout — like a CSS flex row, column or wrapping grid (justified left,
 * centre or right), or scattered — plus each card's own nudge (dx, dy).
 */
export function cardBoxes(list, W, H) {
  const n = list.count;
  const L = list.layout;
  let size = L.size ?? fittedSize(L, n);
  const gapPx = (L.gap / 100) * W;
  // A row that would run off the frame shrinks to fit it.
  if (L.arrangement === 'row') size = Math.min(size, ((0.96 * W - gapPx * (n - 1)) / n / W) * 100);
  // ...and a column or grid that would run off the top and bottom shrinks to fit the height.
  const rowCount = L.arrangement === 'column' ? n : L.arrangement === 'grid' ? Math.ceil(n / Math.max(1, Math.min(n, L.columns))) : 1;
  if (rowCount > 1) size = Math.min(size, ((0.92 * H - gapPx * (rowCount - 1)) / rowCount / L.ratio / W) * 100);
  // Then the whole set larger or smaller, on purpose (V2.9.1 — keyframed, it grows).
  size *= L.scale ?? 1;
  const w = (size / 100) * W;
  const h = w * L.ratio;
  const cx0 = (L.x / 100) * W;
  const cy0 = (L.y / 100) * H;
  const margin = 0.04 * W;
  const boxes = [];
  const place = (rows) => {
    // rows: [[i, ...], ...] — each row laid left to right, justified, rows stacked about the centre.
    const totalH = rows.length * h + (rows.length - 1) * gapPx;
    const widest = Math.max(...rows.map((r) => r.length)) * (w + gapPx) - gapPx;
    // The block stays inside the frame, however high or low it is placed.
    const cy = Math.min(Math.max(cy0, totalH / 2 + 0.04 * H), H - totalH / 2 - 0.04 * H);
    rows.forEach((row, r) => {
      const rowW = row.length * (w + gapPx) - gapPx;
      const left = L.align === 'left' ? margin
        : L.align === 'right' ? W - margin - rowW
          : cx0 - widest / 2 + (widest - rowW) / 2;
      row.forEach((i, k) => boxes[i] = { cx: left + w / 2 + k * (w + gapPx), cy: cy - totalH / 2 + h / 2 + r * (h + gapPx), w, h, rotation: 0 });
    });
  };
  const all = Array.from({ length: n }, (_, i) => i);
  if (L.arrangement === 'row') place([all]);
  else if (L.arrangement === 'column') place(all.map((i) => [i]));
  else if (L.arrangement === 'grid') {
    const c = Math.max(1, Math.min(n, L.columns));
    const rows = [];
    for (let i = 0; i < n; i += c) rows.push(all.slice(i, i + c));
    place(rows);
  } else {
    // SCATTER: a loose grid, each card nudged and turned a little — the same every time.
    const rand = seeded(list.id);
    const c = Math.ceil(Math.sqrt(n));
    const rows = [];
    for (let i = 0; i < n; i += c) rows.push(all.slice(i, i + c));
    place(rows);
    boxes.forEach((b) => { b.cx += (rand() - 0.5) * w * 0.6; b.cy += (rand() - 0.5) * h * 0.6; b.rotation = (rand() - 0.5) * 18; });
    // ...never pushed off the frame.
    boxes.forEach((b) => { b.cx = Math.min(Math.max(b.cx, w / 2), W - w / 2); b.cy = Math.min(Math.max(b.cy, h / 2), H - h / 2); });
  }
  return boxes.map((b, i) => ({ ...b, cx: b.cx + (list.items[i].dx / 100) * W, cy: b.cy + (list.items[i].dy / 100) * H }));
}

// ── When, and how each card looks ────────────────────────────────────────

const popTime = (list, i) => list.t.announce + i * list.stagger;

/**
 * Card `i` at `time`: null when it is not on screen; else its state —
 * 'upcoming' (not said yet), 'current' (being talked about), 'done' — with
 * how far it has popped in, been revealed and (when leaving) faded out.
 */
export function cardStateAt(list, i, time) {
  const t = list.t;
  if (!t || list.enabled === false || time >= t.end) return null;
  const reveal = t.items[i];
  const appears = list.states.upcoming === 'hidden' && reveal != null ? reveal : popTime(list, i);
  if (list.states.upcoming === 'hidden' && reveal == null) return null;
  if (time < appears) return null;
  const nextReveal = t.items.slice(i + 1).find((v) => v != null);
  let state = 'upcoming';
  if (reveal != null && time >= reveal) state = nextReveal != null && time >= nextReveal ? 'done' : 'current';
  let leave = 1;
  if (reveal != null && list.states.done === 'leave') {
    const goes = reveal + list.states.doneAfter;
    if (time >= goes + LEAVE_SECONDS) return null;
    if (time >= goes) leave = 1 - (time - goes) / LEAVE_SECONDS;
  }
  return {
    state,
    appears,
    revealed: reveal != null && time >= reveal,
    revealProgress: reveal != null ? Math.min(1, Math.max(0, (time - reveal) / REVEAL_SECONDS)) : 0,
    leave
  };
}

export const isListActive = (list, time) => !!list?.t && list.enabled !== false && time >= list.t.announce && time < list.t.end;

/** Every instant the list changes outright — what the exporter cuts at. */
export function listBoundaryTimes(list) {
  if (!list?.t || list.enabled === false) return [];
  const times = [list.t.announce, list.t.end];
  list.items.forEach((_, i) => {
    times.push(popTime(list, i));
    const r = list.t.items[i];
    if (r != null) { times.push(r); if (list.states.done === 'leave') times.push(r + list.states.doneAfter, r + list.states.doneAfter + LEAVE_SECONDS); }
  });
  return times;
}

/** Where the list is MOVING — pops, reveals, pulses, leaving — what the exporter samples densely. */
export function listMotionSpans(list) {
  if (!list?.t || list.enabled === false) return [];
  const spans = [];
  // Its keyframes move it (V2.9.1).
  const kf = hasListKeyframes(list) ? getInterpolatedKeyframeTimeRange(list) : null;
  if (kf) spans.push({ start: list.t.announce + kf.min, end: list.t.announce + kf.max });
  // ...and each card's own keyframes (V2.9.4).
  list.items.forEach((item) => {
    const r = hasCardKeyframes(item) ? getInterpolatedKeyframeTimeRange(item) : null;
    if (r) spans.push({ start: list.t.announce + r.min, end: list.t.announce + r.max });
  });
  list.items.forEach((_, i) => {
    const p = popTime(list, i);
    spans.push({ start: p, end: p + POP_SECONDS });
    const r = list.t.items[i];
    if (r == null) return;
    spans.push({ start: r, end: r + REVEAL_SECONDS });
    if (list.states.current === 'pulse') {
      const next = list.t.items.slice(i + 1).find((v) => v != null) ?? list.t.end;
      spans.push({ start: r, end: next });
    }
    if (list.states.done === 'leave') spans.push({ start: r + list.states.doneAfter, end: r + list.states.doneAfter + LEAVE_SECONDS });
  });
  return spans.map((s) => ({ start: Math.max(list.t.announce, s.start), end: Math.min(list.t.end, s.end) })).filter((s) => s.end > s.start);
}

/** The pictures the list's cards use (for the export to decode). */
export const listImageAssets = (list) => (list?.items || []).filter((it) => it.imageAssetId).map((it) => ({ assetId: it.imageAssetId }));

/** Its sounds, on the timeline: a pop as each card lands, and a sound as each is revealed. */
export function listSoundPlan(list) {
  if (!list?.t || list.enabled === false) return [];
  const plan = [];
  list.items.forEach((_, i) => {
    const r = list.t.items[i];
    const appears = list.states.upcoming === 'hidden' ? r : popTime(list, i);
    if (list.sounds.pop && appears != null) plan.push({ soundId: list.sounds.pop, at: appears, key: `list:${list.id}:pop:${i}` });
    if (list.sounds.reveal && r != null) plan.push({ soundId: list.sounds.reveal, at: r, key: `list:${list.id}:reveal:${i}` });
  });
  return plan;
}

// ── Drawing ──────────────────────────────────────────────────────────────

/** Words into lines that fit `maxW` at the largest size (≤ `maxSize`) whose lines also fit `maxH`. */
function fitText(ctx, text, maxW, maxH, maxSize, font) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  // Down to 2 px: the floor must not depend on the canvas size, or a small
  // preview would overflow where the full-size export fits.
  for (let size = Math.floor(maxSize); size >= 2; size -= 0.5) {
    setCanvasFont(ctx, `${font.weight} ${size}px ${font.family}`);
    const lines = [];
    let line = '';
    let fits = true;
    words.forEach((w) => {
      const tryLine = line ? `${line} ${w}` : w;
      if (ctx.measureText(tryLine).width <= maxW) line = tryLine;
      else { if (line) lines.push(line); line = w; if (ctx.measureText(w).width > maxW) fits = false; }
    });
    if (line) lines.push(line);
    if (fits && lines.length <= 3 && lines.length * size * 1.12 <= maxH) return { size, lines };
  }
  setCanvasFont(ctx, `${font.weight} 2px ${font.family}`);
  return { size: 2, lines: words };
}

function drawLines(ctx, lines, size, cx, cy, colour, font, shadow = false) {
  ctx.save();
  setCanvasFont(ctx, `${font.weight} ${size}px ${font.family}`);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = colour;
  if (shadow) { ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = size * 0.35; ctx.shadowOffsetY = size * 0.06; }
  const lh = size * 1.12;
  lines.forEach((line, k) => ctx.fillText(line, cx, cy + (k - (lines.length - 1) / 2) * lh));
  ctx.restore();
}

const FONT = { family: 'Poppins, "Arial Black", sans-serif', weight: '700' };

function connectorPoints(boxes, visible) {
  const pts = [];
  boxes.forEach((b, i) => { if (visible[i]) pts.push({ i, x: b.cx, y: b.cy, r: Math.min(b.w, b.h) / 2 }); });
  return pts;
}

function drawConnectors(ctx, list, boxes, visible, W) {
  const c = list.connectors;
  const pts = connectorPoints(boxes, visible);
  if (pts.length < 2) return;
  const lw = (c.width * W) / REFERENCE_WIDTH;
  ctx.save();
  ctx.strokeStyle = c.colour;
  ctx.fillStyle = c.colour;
  ctx.lineWidth = lw;
  ctx.lineCap = c.style === 'dotted' ? 'round' : 'butt';
  ctx.setLineDash(c.style === 'dashed' ? [lw * 3.5, lw * 2.5] : c.style === 'dotted' ? [0.1, lw * 2.6] : []);
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = lw * 2;
  for (let k = 0; k + 1 < pts.length; k++) {
    const a = pts[k]; const b = pts[k + 1];
    const dx = b.x - a.x; const dy = b.y - a.y; const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len; const uy = dy / len;
    // In front, the line runs between the cards' edges; behind, centre to centre (the cards cover it).
    const trimA = list.connectors.place === 'front' ? a.r * 1.04 : 0;
    const trimB = list.connectors.place === 'front' || c.arrows ? b.r * 1.04 : 0;
    const x1 = a.x + ux * trimA; const y1 = a.y + uy * trimA;
    const x2 = b.x - ux * trimB; const y2 = b.y - uy * trimB;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    if (c.arrows) {
      const head = lw * 3.2;
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - ux * head - uy * head * 0.6, y2 - uy * head + ux * head * 0.6);
      ctx.lineTo(x2 - ux * head + uy * head * 0.6, y2 - uy * head - ux * head * 0.6);
      ctx.closePath();
      ctx.fill();
      ctx.setLineDash(c.style === 'dashed' ? [lw * 3.5, lw * 2.5] : c.style === 'dotted' ? [0.1, lw * 2.6] : []);
    }
  }
  ctx.restore();
}

/**
 * Draws list `list` at timeline `time`: connectors (behind or in front), and
 * every card on screen in its state. `getPicture(assetId)` reads a picture.
 * Returns the cards' boxes (for the editor's selection), or null.
 */
export function drawListLayer(ctx, list, { canvasWidth: W, canvasHeight: H, time, createOffscreenCanvas, getPicture = null }) {
  if (!isListActive(list, time) || !createOffscreenCanvas) return null;
  // Where the set is and how big at this moment of its keyframes (V2.9.1).
  list = listAtTime(list, time);
  // ...and each card as it is now (V2.9.4): its own colours, nudge, size, turn, opacity.
  list = { ...list, items: list.items.map((item) => cardAtTime(list, item, time)) };
  const boxes = cardBoxes(list, W, H);
  const states = list.items.map((_, i) => cardStateAt(list, i, time));
  const visible = states.map((s) => !!s);
  if (list.connectors.enabled && list.connectors.place === 'behind') drawConnectors(ctx, list, boxes, visible, W);
  // One title size for the whole set (the largest every title fits), so the cards read as a set.
  const titleSize = Math.min(...list.items.map((item, i) => {
    if (!item.title) return Infinity;
    const b = boxes[i];
    const numberSize = list.numbers ? Math.min(b.w, b.h) * 0.16 : 0;
    return fitText(ctx, item.title, b.w * 0.8, b.h * 0.72 - numberSize * 1.3, Math.min(b.w, b.h) * 0.3, FONT).size;
  }));

  list.items.forEach((item, i) => {
    const s = states[i];
    if (!s) return;
    const b = { ...boxes[i], rotation: (boxes[i].rotation || 0) + (item.rotation || 0) };
    // This card's own colours, else the list's.
    const cardColour = item.cardColour || list.cardColour;
    const textColour = item.textColour || list.textColour;
    const revealedFill = s.revealed && (item.imageAssetId || item.icon);
    const fill = revealedFill && item.imageAssetId
      ? { enabled: true, color: cardColour, kind: 'image', assetId: item.imageAssetId, naturalWidth: item.imageWidth, naturalHeight: item.imageHeight }
      : revealedFill && item.icon
        ? { enabled: true, color: cardColour, kind: 'icon', icon: item.icon, iconColor: textColour }
        : { enabled: true, color: cardColour };
    const current = s.state === 'current';
    const glow = current && list.states.current === 'glow';
    // The current card stands out: a lift, or a slow pulse.
    let scale = item.scale ?? 1;
    if (current && list.states.current === 'grow') scale *= 1 + 0.12 * s.revealProgress;
    if (current && list.states.current === 'pulse') scale *= 1 + 0.05 * (0.5 - 0.5 * Math.cos(((time - list.t.items[i]) / 1.1) * Math.PI * 2));
    const shape = normalizeShapeLayer({
      id: `${list.id}-card${i}`,
      kind: item.shape || list.shape,
      start: s.appears,
      end: list.t.end,
      transform: { x: (b.cx / W) * 100, y: (b.cy / H) * 100, width: (b.w / W) * 100, height: (b.h / W) * 100, rotation: b.rotation, scale },
      appearance: {
        fill,
        border: { enabled: false },
        cornerRadius: list.cornerRadius,
        shadow: glow
          ? { enabled: true, color: list.states.glowColour, blur: 26, offsetX: 0, offsetY: 0, opacity: Math.round(95 * s.revealProgress) }
          : { enabled: true, color: '#000000', blur: 16, offsetX: 0, offsetY: 5, opacity: 32 }
      },
      motions: [{ preset: list.entrance, duration: POP_SECONDS }]
    });
    if (!shape) return;
    ctx.save();
    let alpha = s.leave * ((item.opacity ?? 100) / 100);
    if (s.state === 'upcoming' && list.states.upcoming === 'dim') alpha *= 0.42;
    if (s.state === 'done' && list.states.done === 'dim') alpha *= 0.55;
    ctx.globalAlpha *= alpha;
    const blurred = s.state === 'upcoming' && list.states.upcoming === 'blur';
    if (blurred) ctx.filter = `blur(${(b.w * 0.045).toFixed(2)}px)`;
    drawShapeLayer(ctx, shape, { canvasWidth: W, canvasHeight: H, time, createOffscreenCanvas, getPicture });

    // The words: the number while it waits; its title (and number) once said.
    const pop = Math.min(1, Math.max(0, (time - s.appears) / POP_SECONDS));
    const textAlpha = Math.min(1, pop * 1.6);
    if (textAlpha > 0) {
      ctx.globalAlpha *= textAlpha;
      ctx.translate(b.cx, b.cy);
      if (b.rotation) ctx.rotate((b.rotation * Math.PI) / 180);
      ctx.scale(scale, scale);
      const inside = { w: b.w * 0.8, h: b.h * 0.72 };
      const titled = s.revealed && item.title;
      if (!titled) {
        if (list.numbers) {
          const fit = fitText(ctx, `${i + 1}`, inside.w, inside.h, Math.min(b.w, b.h) * 0.5, FONT);
          drawLines(ctx, fit.lines, fit.size, 0, 0, textColour, FONT);
        }
      } else if (revealedFill) {
        // A picture or an icon fills the card: the title goes beneath it.
        const label = list.numbers ? `${i + 1}. ${item.title}` : item.title;
        const fit = fitText(ctx, label, b.w * 1.25, b.h * 0.42, b.w * 0.2, FONT);
        drawLines(ctx, fit.lines, fit.size, 0, b.h / 2 + fit.size * (0.4 + fit.lines.length * 0.56), '#FFFFFF', FONT, true);
      } else {
        ctx.globalAlpha *= Math.max(0.15, s.revealProgress);
        const numberSize = list.numbers ? Math.min(b.w, b.h) * 0.16 : 0;
        const fit = fitText(ctx, item.title, inside.w, inside.h - numberSize * 1.3, Math.min(titleSize, Math.min(b.w, b.h) * 0.3), FONT);
        const block = fit.lines.length * fit.size * 1.12 + (numberSize ? numberSize * 1.3 : 0);
        if (numberSize) drawLines(ctx, [`${i + 1}`], numberSize, 0, -block / 2 + numberSize * 0.55, textColour, FONT);
        drawLines(ctx, fit.lines, fit.size, 0, numberSize ? -block / 2 + numberSize * 1.3 + (fit.lines.length * fit.size * 1.12) / 2 : 0, textColour, FONT);
      }
    }
    ctx.restore();
  });

  if (list.connectors.enabled && list.connectors.place === 'front') drawConnectors(ctx, list, boxes, visible, W);
  // Which card each box is, turned as drawn, and whether it is on screen now — the editor taps cards by these (V2.9.5).
  return boxes.map((b, i) => ({ ...b, rotation: (b.rotation || 0) + (list.items[i].rotation || 0), scale: list.items[i].scale ?? 1, itemId: list.items[i].id, onScreen: visible[i] }));
}
