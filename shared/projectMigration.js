/**
 * MAKING A PROJECT'S ANIMATION DATA SAFE AND CURRENT — run on every project
 * the editor opens (src/js/state.js's restoreProjectSnapshot) and on every
 * project an export receives (backend/utils/graphicsExport.js), so old or
 * damaged data can never crash a render or quietly lose its owner.
 *
 *  1. Caption overrides move from their old start-time keys to their caption
 *     events' stable ids (shared/captionTransform.js's
 *     migrateCaptionTransformKeys).
 *  2. Every keyframe list — a caption's, a caption word's, a text element's,
 *     a text element word's, the video's — is checked
 *     (shared/keyframes.js's normalizeKeyframeList): entries that cannot be
 *     evaluated are repaired or dropped; valid lists are left as they are.
 *
 * Pure and idempotent: a document that needs nothing comes back as the SAME
 * object, so a project already up to date is not rewritten.
 */
import { normalizeKeyframeList } from './keyframes.js';
import { migrateCaptionTransformKeys } from './captionTransform.js';

/** An override map (captionTransforms, or a text element's wordTransforms) with every entry's keyframes checked. */
function sanitizeOverrideMap(map, counter) {
  if (!map || typeof map !== 'object' || Array.isArray(map)) return map;
  let next = null;
  Object.entries(map).forEach(([key, entry]) => {
    if (!entry || typeof entry !== 'object' || entry.keyframes === undefined) return;
    const { list, repaired } = normalizeKeyframeList(entry.keyframes);
    if (!repaired) return;
    counter.repaired += repaired;
    next = next || { ...map };
    next[key] = { ...entry, keyframes: list };
  });
  return next || map;
}

function sanitizeTextElements(elements, counter) {
  if (!Array.isArray(elements)) return elements;
  let changed = false;
  const out = elements.map((el) => {
    if (!el || typeof el !== 'object') return el;
    let next = el;
    if (el.keyframes !== undefined) {
      const { list, repaired } = normalizeKeyframeList(el.keyframes);
      if (repaired) { counter.repaired += repaired; next = { ...next, keyframes: list }; }
    }
    const words = sanitizeOverrideMap(el.wordTransforms, counter);
    if (words !== el.wordTransforms) next = { ...next, wordTransforms: words };
    if (next !== el) changed = true;
    return next;
  });
  return changed ? out : elements;
}

/**
 * @param {object} doc - a project document or an export's style params:
 *   any of captionTransforms, captionEvents, textElements, videoTransform.
 * @returns {{ doc: object, migratedCaptionKeys: number, repairedKeyframes: number }}
 */
export function migrateProjectDocument(doc) {
  if (!doc || typeof doc !== 'object') return { doc, migratedCaptionKeys: 0, repairedKeyframes: 0 };
  const counter = { repaired: 0 };
  const updates = {};

  const events = Array.isArray(doc.captionEvents) ? doc.captionEvents : [];
  let transforms = doc.captionTransforms;
  const migrated = migrateCaptionTransformKeys(transforms, events);
  const migratedCaptionKeys = migrated === transforms ? 0
    : Object.keys(migrated).filter((k) => !(k in (transforms || {}))).length;
  transforms = sanitizeOverrideMap(migrated, counter);
  if (transforms !== doc.captionTransforms) updates.captionTransforms = transforms;

  let elements = doc.textElements;
  if (typeof elements === 'string') {
    try { elements = JSON.parse(elements); } catch { elements = doc.textElements; }
  }
  const cleanElements = sanitizeTextElements(elements, counter);
  if (cleanElements !== elements) updates.textElements = cleanElements;

  const video = doc.videoTransform;
  if (video && typeof video === 'object' && video.keyframes !== undefined) {
    const { list, repaired } = normalizeKeyframeList(video.keyframes);
    if (repaired) { counter.repaired += repaired; updates.videoTransform = { ...video, keyframes: list }; }
  }

  if (!Object.keys(updates).length) return { doc, migratedCaptionKeys, repairedKeyframes: 0 };
  return { doc: { ...doc, ...updates }, migratedCaptionKeys, repairedKeyframes: counter.repaired };
}
