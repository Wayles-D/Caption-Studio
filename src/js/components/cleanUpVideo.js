/**
 * CLEAN UP THE TALKING in the editor (V2.9.137): asks the server where each
 * planned cut (shared/cleanUp.js) shows least, and makes the cuts — one edit,
 * one Undo, each with a Smooth join (shared/smoothJoin.js).
 *
 * Without an answer (an older server, no connection, a video no longer there)
 * the cuts are still made in the silence, with a plain short fade.
 */
import { appState, updateState, captureDocument, commitAsOneUndo } from '../state.js';
import { getPictureSegments } from '../timelineClock.js';
import { removeSourceRanges } from './videoEditing.js';
import { normalizeCutEffects, normalizeCutEffect } from '../../../shared/cutEffects.js';
import { JOIN_SECONDS } from '../../../shared/smoothJoin.js';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';
// What the server answered, per project and join: ticking a box asks only for what changed.
const answers = new Map();
const keyOf = (baseName, j) => `${baseName}|${[...j.out, ...j.in, j.target].map((v) => v.toFixed(3)).join('|')}`;

/** Where a join falls with nobody to look at the picture: the silence that stays, shared between its sides. */
function unmatched(j, exact) {
  if (j.kind !== 'join' || exact) return { ...j, cut: [j.out[0], j.in[1]] };
  const out = Math.min(j.out[1], j.endsAt + j.target / 2);
  return { ...j, cut: [out, Math.max(j.in[0], j.startsAt - j.target / 2)] };
}

/**
 * The joins with `cut: [from, to]` (source seconds), and `warp` and `shows` where matched.
 * `exact`: the ends were chosen by hand and stay as they are.
 * @returns {Promise<{ joins, matched: boolean }>}
 */
export async function matchCuts(baseName, joins, { exact = false } = {}) {
  const middle = joins.filter((j) => j.kind === 'join');
  const missing = middle.filter((j) => !answers.has(keyOf(baseName, j)));
  let matched = true;
  if (missing.length) {
    try {
      const res = await fetch(`${API_BASE_URL}/api/upload/joins/${encodeURIComponent(baseName)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ joins: missing.map(({ id, out, in: into, endsAt, startsAt, target }) => ({ id, out, in: into, endsAt, startsAt, target })) })
      });
      const body = await res.json();
      if (!res.ok || !Array.isArray(body.joins)) throw new Error(body.message || `status ${res.status}`);
      const byId = new Map(body.joins.map((a) => [a.id, a]));
      missing.forEach((j) => { if (byId.has(j.id)) answers.set(keyOf(baseName, j), byId.get(j.id)); });
    } catch (err) {
      console.warn('[CleanUp] the cuts could not be matched to the picture:', err.message);
      matched = false;
    }
  }
  return {
    matched,
    joins: joins.map((j) => {
      const a = j.kind === 'join' ? answers.get(keyOf(baseName, j)) : null;
      if (!a) return unmatched(j, exact);
      return { ...j, cut: exact ? [j.out[0], j.in[1]] : [a.out, a.in], warp: a.warp, shows: a.shows };
    })
  };
}

/**
 * Makes the cuts. `preview`: no Undo step (restore with the document captured before).
 * @returns {number} how many were made
 */
export function applyJoins(joins, { preview = false } = {}) {
  const cuts = joins.filter((j) => j.cut && j.cut[1] - j.cut[0] > 0.05);
  if (!cuts.length) return 0;
  const before = captureDocument();
  const n = removeSourceRanges(cuts.map((j) => j.cut), { recordHistory: false });
  if (!n) return 0;
  // Each join's piece is found by where it starts in the file (cutting gives pieces new ids).
  const segments = getPictureSegments();
  const fx = normalizeCutEffects(appState.cutEffects) || { all: null, bySegment: {} };
  const bySegment = { ...fx.bySegment };
  const near = (a, b) => Math.abs(a - b) < 0.02;
  cuts.forEach((j) => {
    if (j.kind !== 'join') return;
    const i = segments.findIndex((s, k) => k > 0 && !s.blank && !segments[k - 1].blank && near(s.sourceIn, j.cut[1]) && near(segments[k - 1].sourceOut, j.cut[0]));
    if (i < 1) return;
    bySegment[segments[i].id] = normalizeCutEffect({ type: 'tr-smooth', duration: JOIN_SECONDS, ...(j.warp ? { warp: { ...j.warp, out: j.cut[0], in: j.cut[1] } } : {}) });
  });
  updateState({ cutEffects: normalizeCutEffects({ all: fx.all, bySegment }) }, { recordHistory: false });
  if (!preview) commitAsOneUndo(before);
  return n;
}
