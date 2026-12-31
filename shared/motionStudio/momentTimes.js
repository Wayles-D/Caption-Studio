/** The list of a scene's moments (V2.9.135), kept clean. What they mean: ./moments.js. */
import { isEasing } from '../motion/easing.js';

export const MAX_MOMENTS = 40;
export const MOMENT_DEFAULTS = { move: 0.7, stay: 1 };
const DEFAULT = 'cubic-in-out';
const r3 = (v) => Math.round(v * 1000) / 1000;

/** Moments, cleaned: in order, the first at 0, none arriving before the last one has. */
export function normalizeMoments(raw) {
  if (!Array.isArray(raw) || !raw.length) return null;
  const ids = new Set(); const out = [];
  raw.slice(0, MAX_MOMENTS).forEach((m, i) => {
    if (!m || typeof m !== 'object') return;
    let id = typeof m.id === 'string' && m.id ? m.id : `m${i + 1}`; while (ids.has(id)) id += '_'; ids.add(id);
    const last = out.at(-1); const at = last ? r3(Math.max(last.at + 0.1, Number(m.at) || 0)) : 0;
    const move = last ? r3(Math.max(0.05, Math.min(at - last.at, Number(m.move) || MOMENT_DEFAULTS.move))) : 0;
    out.push({ id, at, move, ...(last && isEasing(m.ease) && m.ease !== DEFAULT ? { ease: m.ease } : {}), ...(last && m.apart === true ? { apart: true } : {}), ...(typeof m.said === 'string' && m.said ? { said: m.said.slice(0, 60) } : {}) });
  });
  return out.length ? out : null;
}
