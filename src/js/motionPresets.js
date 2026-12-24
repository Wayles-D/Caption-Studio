/**
 * YOUR MOTIONS (V2.9.45): an object's whole move list (entrance, emphasis,
 * exit, loop, with their timing and curves) saved under a name on this device,
 * and applied to any picture, shape or graphic in any project.
 *
 * A saved motion is only the plain list every renderer already reads
 * (shared/motion/motion.js), copied onto the object when it is applied. So it
 * exports exactly as it previews, and deleting one never changes a project.
 *
 * Kept (V2.9.59) in the device library with your styles and colour looks
 * (deviceLibrary.js). Motions saved before then, in this browser's small
 * localStorage, are moved there the first time the list is read, and the old
 * copy is removed only once every one of them has been kept. Everything read
 * is normalized; storage that refuses is said (`stored: false`), and the
 * motion lasts until the page closes.
 */
import { normalizeMotionList } from '../../shared/motion/motion.js';
import { deviceCollection } from './deviceLibrary.js';

/** Where motions were kept before V2.9.59. */
export const OLD_MOTION_PRESETS_KEY = 'bhynd.motionPresets.v1';
export const MOTION_PRESET_NAME_MAX = 40;

export const cleanPresetName = (name) => String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, MOTION_PRESET_NAME_MAX).trim();
const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();

/** One stored motion made safe: named, with an id and at least one known motion; else null. */
export function readMotionPreset(p) {
  const name = cleanPresetName(p?.name);
  const motions = normalizeMotionList(p?.motions);
  if (!name || typeof p.id !== 'string' || !p.id || !motions.length) return null;
  return { id: p.id, name, motions, created: Number(p.created) || 0 };
}

/** Whatever was stored, as a safe list: damaged, unknown and repeated entries dropped. */
export function readMotionPresets(raw) {
  const seen = new Set();
  return (Array.isArray(raw) ? raw : []).flatMap((p) => {
    const read = readMotionPreset(p);
    if (!read || seen.has(read.id)) return [];
    seen.add(read.id);
    return [read];
  });
}

const motions = deviceCollection('motion', readMotionPreset);

/** Moves motions saved before V2.9.59 into the device library, once. */
async function moveOldMotions() {
  let raw = null;
  try { raw = localStorage.getItem(OLD_MOTION_PRESETS_KEY); } catch { return; }
  if (!raw) return;
  let old = [];
  try { old = readMotionPresets(JSON.parse(raw)); } catch { old = []; }
  const have = motions.list();
  let all = true;
  for (const [i, p] of old.entries()) {
    // Already there (moved on an earlier visit that was interrupted), or a name in use: kept as it is.
    if (have.some((h) => h.id === p.id || sameName(h.name, p.name))) continue;
    if (!(await motions.put({ ...p, created: Date.now() + i }))) all = false;
  }
  if (all) {
    try { localStorage.removeItem(OLD_MOTION_PRESETS_KEY); } catch { /* moved; the old copy just stays */ }
  }
}

let moved = null;
/** Read from the device (and the old motions moved), for screens and tests. */
export function motionPresetsReady() {
  if (!moved) moved = motions.ready().then(moveOldMotions).catch(() => {});
  return moved;
}

export function listMotionPresets() {
  motionPresetsReady();
  return motions.list();
}

export const subscribeMotionPresets = (fn) => motions.subscribe(fn);

export const findMotionPreset = (name) => listMotionPresets().find((p) => sameName(p.name, cleanPresetName(name))) || null;

/**
 * Saves a move list; a name already in use replaces that one. Resolves to
 * { preset, stored }, or null when there is no name or no motion.
 */
export async function saveMotionPreset(name, list) {
  const clean = cleanPresetName(name);
  const moves = normalizeMotionList(list);
  if (!clean || !moves.length) return null;
  const old = findMotionPreset(clean);
  const preset = { id: old?.id || `mot_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: clean, motions: moves, created: old?.created || Date.now() };
  return { preset, stored: await motions.put(preset) };
}

export function deleteMotionPreset(id) {
  return motions.remove(id);
}
