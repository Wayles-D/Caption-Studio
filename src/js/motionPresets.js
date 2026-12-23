/**
 * YOUR MOTIONS (V2.9.45): an object's whole move list (entrance, emphasis,
 * exit, loop, with their timing and curves) saved under a name on this device,
 * and applied to any picture, shape or graphic in any project.
 *
 * A saved motion is only the plain list every renderer already reads
 * (shared/motion/motion.js), copied onto the object when it is applied. So it
 * exports exactly as it previews, and deleting one never changes a project.
 *
 * Kept in localStorage as a small JSON list. Everything read is normalized,
 * and storage may be blocked or full: saving then says so (`stored: false`)
 * and the motion lasts until the page closes.
 */
import { normalizeMotionList } from '../../shared/motion/motion.js';

const KEY = 'bhynd.motionPresets.v1';
export const MOTION_PRESET_NAME_MAX = 40;
const listeners = new Set();
let cache = null;

export const cleanPresetName = (name) => String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, MOTION_PRESET_NAME_MAX).trim();
const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();

/** Whatever was stored, as a safe list: named, with an id and at least one known motion. */
export function readMotionPresets(raw) {
  const seen = new Set();
  return (Array.isArray(raw) ? raw : []).flatMap((p) => {
    const name = cleanPresetName(p?.name);
    const motions = normalizeMotionList(p?.motions);
    if (!name || typeof p.id !== 'string' || !p.id || seen.has(p.id) || !motions.length) return [];
    seen.add(p.id);
    return [{ id: p.id, name, motions }];
  });
}

export function listMotionPresets() {
  if (!cache) {
    try { cache = readMotionPresets(JSON.parse(localStorage.getItem(KEY) || '[]')); } catch { cache = []; }
  }
  return cache;
}

function write(list) {
  cache = list;
  let stored = true;
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { stored = false; }
  listeners.forEach((fn) => fn());
  return stored;
}

export function subscribeMotionPresets(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// Another tab saved or deleted one: read it again, so neither tab undoes the other.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY && e.key !== null) return;
    cache = null;
    listeners.forEach((fn) => fn());
  });
}

export const findMotionPreset = (name) => listMotionPresets().find((p) => sameName(p.name, cleanPresetName(name))) || null;

/** Saves a move list; a name already in use replaces that one. Null when there is no name or no motion. */
export function saveMotionPreset(name, motions) {
  const clean = cleanPresetName(name);
  const list = normalizeMotionList(motions);
  if (!clean || !list.length) return null;
  const old = findMotionPreset(clean);
  const preset = { id: old?.id || `mot_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: clean, motions: list };
  const all = listMotionPresets();
  return { preset, stored: write(old ? all.map((p) => (p.id === old.id ? preset : p)) : [...all, preset]) };
}

export function deleteMotionPreset(id) {
  write(listMotionPresets().filter((p) => p.id !== id));
}
