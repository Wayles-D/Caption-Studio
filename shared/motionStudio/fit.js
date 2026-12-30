/**
 * PARTS THAT KNOW EACH OTHER'S SIZE (V2.9.116).
 *
 *   group.flow = { dir: 'row' | 'column', gap, align: 'start' | 'center' | 'end', cross: 'start' | 'middle' | 'end' }
 *     its parts stand one after another by their real size, `gap` px apart. `align`: which end of
 *     the row stays put; `cross`: how they line up the other way. A part's own x and y move it from
 *     its place. A part that comes on (its in point) makes room for itself; one that leaves gives it back.
 *   shape.hug = { target, padX, padY, minW, minH }
 *     the shape is as big as what is inside it (or as `target`, a part's id or name) plus the space
 *     round it. A bubble round a message, a button round its word, a box that grows as you type.
 *     A shape that hugs another part (`target`) is not given a place in a row: it goes where that part is.
 *
 * Pure sums; ./scene.js evaluateScene asks them for every frame.
 */

/** Seconds a row takes to make room for a part, and to close up after one. */
export const FLOW_EASE = 0.35;
export const FLOW_DEFAULTS = { dir: 'row', gap: 24, align: 'center', cross: 'middle' };
export const HUG_DEFAULTS = { padX: 40, padY: 24, minW: 0, minH: 0 };

const pick = (v, list, fallback) => (list.includes(v) ? v : fallback);
const number = (v, fallback) => (v && typeof v === 'object' && Array.isArray(v.k) ? v : Number.isFinite(v) ? v : fallback);

export function normalizeFlow(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return {
    dir: pick(raw.dir, ['row', 'column'], FLOW_DEFAULTS.dir),
    gap: number(raw.gap, FLOW_DEFAULTS.gap),
    align: pick(raw.align, ['start', 'center', 'end'], FLOW_DEFAULTS.align),
    cross: pick(raw.cross, ['start', 'middle', 'end'], FLOW_DEFAULTS.cross)
  };
}

/** `true` hugs what is inside; a name or id hugs that part. */
export function normalizeHug(raw) {
  if (!raw) return null;
  const h = raw === true ? {} : typeof raw === 'string' ? { target: raw } : typeof raw === 'object' ? raw : null;
  if (!h) return null;
  return {
    ...(typeof h.target === 'string' && h.target ? { target: h.target } : {}),
    padX: number(h.padX, HUG_DEFAULTS.padX), padY: number(h.padY, HUG_DEFAULTS.padY),
    minW: number(h.minW, HUG_DEFAULTS.minW), minH: number(h.minH, HUG_DEFAULTS.minH)
  };
}

/** The box round some boxes; null when there are none. */
export function unionBox(boxes) {
  const all = boxes.filter(Boolean);
  if (!all.length) return null;
  const x = Math.min(...all.map((b) => b.x)); const y = Math.min(...all.map((b) => b.y));
  return { x, y, w: Math.max(...all.map((b) => b.x + b.w)) - x, h: Math.max(...all.map((b) => b.y + b.h)) - y };
}

/** A box seen through a matrix: the upright box round it. */
export function mapBox(m, b, apply) {
  const pts = [[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]].map(([x, y]) => apply(m, x, y));
  return unionBox(pts.map(([x, y]) => ({ x, y, w: 0, h: 0 })));
}

/**
 * Where each part of a row goes. `items`: [{ id, share, box }] in order, `share` how much of it has
 * come on. Gives { at: Map(id → [x, y] to add to its place), box: what the row takes up }.
 */
export function flowOffsets(flow, items) {
  const row = flow.dir !== 'column';
  const [main, cross, mainSize, crossSize] = row ? ['x', 'y', 'w', 'h'] : ['y', 'x', 'h', 'w'];
  const gap = Number(flow.gap) || 0;
  const sized = items.filter((it) => it.box);
  let at = 0; let before = 0; let across = 0;
  const starts = sized.map((it) => {
    at += gap * Math.min(it.share, before);
    const start = at;
    at += it.box[mainSize] * it.share;
    before = Math.max(before, it.share);
    across = Math.max(across, it.box[crossSize] * it.share);
    return start;
  });
  const shift = flow.align === 'start' ? 0 : flow.align === 'end' ? -at : -at / 2;
  const line = flow.cross === 'start' ? 0 : flow.cross === 'end' ? -1 : -0.5;
  const places = new Map(sized.map((it, i) => {
    // While it is still coming it is wider than its room: what is over hangs to the side the row grows to.
    const over = it.box[mainSize] * (1 - it.share) * (flow.align === 'start' ? 0 : flow.align === 'end' ? 1 : 0.5);
    const m = shift + starts[i] - over - it.box[main]; const c = line * it.box[crossSize] - it.box[cross];
    return [it.id, row ? [m, c] : [c, m]];
  }));
  return { at: places, box: { [main]: shift, [cross]: line * across, [mainSize]: at, [crossSize]: across } };
}
