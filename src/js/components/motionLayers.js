/**
 * MOTION LAYERS in the editor (Motion Studio, V2.10) — adding, editing,
 * moving, trimming, removing and selecting motion scenes. The model and the
 * drawing live in shared/motionLayer.js (the scene engine in
 * shared/motionStudio/); their place in the layer stack is
 * shared/visualLayers.js. Every write is undoable and saved with the project,
 * as for graphics (graphicLayers.js).
 *
 * The letters a scene is built from come from the same font files the
 * export reads (backend/fonts, served at /fonts), through one shared glyph
 * source, so a full stop's outline is identical in the preview and the file.
 */
import { appState, updateState, subscribe } from '../state.js';
import { createMotionLayer, normalizeMotionLayer, MOTION_RECIPES, prepareMotionLayer, motionLayerScene, motionSceneSize } from '../../../shared/motionLayer.js';
import { findNode } from '../../../shared/motionStudio/edit.js';
import { keepMoments, startMoments } from '../../../shared/motionStudio/moments.js';
import { BACKGROUND_DEFAULTS } from '../../../shared/motionStudio/scene.js';
import { createGlyphSource } from '../../../shared/motionStudio/index.js';
import { runSceneScript } from '../../../shared/motionStudio/code.js';
import { SCRIPT_EXAMPLES } from '../../../shared/motionStudio/codeApi.js';
import { buildPlan, PLAN_FONT, PLAN_WEIGHT } from '../../../shared/motionStudio/ai/plan.js';
import { getMediaItems } from './mediaLibrary.js';
import { getPlayheadTime } from './textElements.js';
import { getTimelineDuration } from '../timelineClock.js';
import { getComposition, getSourceSize } from './compositionView.js';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';

const MIN_DURATION = 0.1;

/** The one glyph source for the editor: font files fetched from the backend's /fonts. */
export const motionGlyphs = createGlyphSource((file) => fetch(`${API_BASE_URL}/fonts/${encodeURIComponent(file)}`)
  .then((res) => { if (!res.ok) throw new Error(`font ${file}: ${res.status}`); return res.arrayBuffer(); }));

function videoDuration() {
  const d = getTimelineDuration();
  return d > 0 ? d : (appState.videoDuration || 0);
}

function clampToTimeline(time) {
  const d = videoDuration();
  return Math.max(0, d > 0 ? Math.min(d, time) : time);
}

export function getMotionLayers() {
  return appState.motionLayers || [];
}

export function getMotionLayer(id) {
  return getMotionLayers().find((m) => m.id === id) || null;
}

/** A new motion from a recipe at the playhead, on top of the stack, selected. */
export function addMotionLayer(recipe = 'ball', { start = getPlayheadTime(), params } = {}) {
  const def = MOTION_RECIPES[recipe];
  if (!def) return null;
  const at = clampToTimeline(start);
  const d = videoDuration();
  const room = d > 0 ? d - at : def.duration;
  // Too close to the end for the whole motion: it starts earlier rather than being cut short.
  const from = d > 0 && room < def.duration ? Math.max(0, d - def.duration) : at;
  const layer = createMotionLayer({ recipe, params, start: from, duration: d > 0 ? Math.min(def.duration, d - from) : def.duration });
  updateState({ motionLayers: [...getMotionLayers(), layer] }, { recordHistory: true });
  selectMotionLayer(layer.id);
  prepareMotionLayer(layer, motionGlyphs);
  return layer;
}

/** Replaces top-level fields (start, end, enabled, name, params…). */
export function updateMotionLayer(id, patch, { recordHistory = true } = {}) {
  const layers = getMotionLayers();
  const idx = layers.findIndex((m) => m.id === id);
  if (idx === -1) return null;
  const next = layers.slice();
  next[idx] = normalizeMotionLayer({ ...layers[idx], ...patch });
  updateState({ motionLayers: next }, { recordHistory });
  return next[idx];
}

/** Merges into the recipe's settings (its text, its colours). */
export function patchMotionLayerParams(id, fields, options) {
  const layer = getMotionLayer(id);
  if (!layer) return null;
  return updateMotionLayer(id, { params: { ...layer.params, ...fields } }, options);
}

export function moveMotionLayer(id, start, options) {
  const layer = getMotionLayer(id);
  if (!layer) return null;
  const length = layer.end - layer.start;
  const d = videoDuration();
  const maxStart = d > 0 ? Math.max(0, d - length) : Number.MAX_SAFE_INTEGER;
  const nextStart = Math.max(0, Math.min(maxStart, start));
  return updateMotionLayer(id, { start: nextStart, end: nextStart + length }, options);
}

/**
 * Trimming a motion cuts it, it does not stretch it: the scene keeps its own
 * timing from the layer's start (trim the start and the motion begins later,
 * from its beginning).
 */
export function trimMotionLayer(id, edge, time, options) {
  const layer = getMotionLayer(id);
  if (!layer) return null;
  const t = clampToTimeline(time);
  if (edge === 'start') return updateMotionLayer(id, { start: Math.min(t, layer.end - MIN_DURATION) }, options);
  return updateMotionLayer(id, { end: Math.max(t, layer.start + MIN_DURATION) }, options);
}

export function removeMotionLayer(id) {
  const layers = getMotionLayers();
  if (!layers.some((m) => m.id === id)) return;
  updateState({
    motionLayers: layers.filter((m) => m.id !== id),
    ...(appState.selectedMotionLayerId === id ? { selectedMotionLayerId: null } : {})
  }, { recordHistory: true });
}

export function removeSelectedMotionLayer() {
  const id = appState.selectedMotionLayerId;
  if (!id) return false;
  removeMotionLayer(id);
  return true;
}

/** Makes a motion THE selection — every other selection is released in the same write. */
export function selectMotionLayer(id) {
  if (!id) {
    if (appState.selectedMotionLayerId) updateState({ selectedMotionLayerId: null, selectedMotionNodeId: null, motionPathDrawing: null }, { recordHistory: false });
    return;
  }
  const samePick = appState.selectedMotionLayerId === id;
  updateState({
    selectedMotionLayerId: id,
    ...(samePick ? {} : { selectedMotionNodeId: null, motionPathDrawing: null }),
    selectedGraphicLayerId: null,
    selectedShapeLayerId: null,
    selectedObjectEffectId: null,
    selectedImageLayerId: null,
    selectedTextElementId: null,
    selectedCaptionEventId: null,
    selectedAudioClipId: null,
    selectedVideoSoundId: null,
    selectedVideoSegmentId: null
  }, { recordHistory: false });
}

export function getSelectedMotionLayer() {
  return getMotionLayer(appState.selectedMotionLayerId);
}

// --- Building by hand (Stage 3) ------------------------------------------------------------

/** The frame's size (a new scene is made in its shape): the export's frame, else the preview canvas. */
export function canvasSize() {
  // The frame the export renders (the composition), once the video's size is known: right
  // after an import the on-screen canvas can still be mid-layout and the wrong shape.
  if (getSourceSize()) {
    const comp = getComposition();
    if (comp.width > 0 && comp.height > 0) return { canvasWidth: comp.width, canvasHeight: comp.height };
  }
  const c = document.getElementById('text-elements-canvas');
  return c && c.width ? { canvasWidth: c.width, canvasHeight: c.height } : { canvasWidth: 1080, canvasHeight: 1920 };
}

/**
 * Changes a motion's scene through fn(scene) → scene (shared/motionStudio/edit.js),
 * one Undo unless { recordHistory: false } (a live drag, folded on release).
 */
export function editMotionScene(id, fn, { recordHistory = true } = {}) {
  const layer = getMotionLayer(id);
  if (!layer?.scene) return null;
  const made = fn(layer.scene);
  if (!made || made === layer.scene) return layer;
  // On a moment (V2.9.135), an edit says how things look in it: the way there is made for them.
  const next = made.moments ? keepMoments(layer.scene, made, Math.max(0, getPlayheadTime() - layer.start)) : made;
  const layers = getMotionLayers().slice();
  const idx = layers.findIndex((m) => m.id === id);
  // Already a clean scene (every edit keeps it so): replaced as is, no re-normalising per drag step.
  layers[idx] = { ...layer, scene: next };
  updateState({ motionLayers: layers }, { recordHistory });
  // A part that is gone is no longer picked.
  if (appState.selectedMotionNodeId && !findNode(next, appState.selectedMotionNodeId)) selectMotionNode(null);
  return layers[idx];
}

/**
 * Turns a ready-made motion into its parts, so each can be changed by hand.
 * Its quick settings go (they only describe the ready-made version); Undo
 * brings them back.
 */
export function convertMotionToParts(id) {
  const layer = getMotionLayer(id);
  if (!layer || layer.scene) return layer;
  const scene = motionLayerScene(layer, { ...canvasSize(), glyphs: motionGlyphs });
  if (!scene) return null; // its letters are still loading
  return updateMotionLayer(id, { recipe: null, params: {}, scene: JSON.parse(JSON.stringify(scene)) });
}

/**
 * Makes sure a motion is made of parts (Motion Studio opens every motion this
 * way, V2.9.33): a ready-made one is turned into its parts as soon as its
 * letters are in, so nothing in it is locked. One Undo brings the ready-made
 * version (and its quick settings) back. Resolves with the layer.
 */
export function unlockMotionParts(id) {
  const layer = getMotionLayer(id);
  if (!layer || layer.scene) return Promise.resolve(layer || null);
  return prepareMotionLayer(layer, motionGlyphs).then(() => convertMotionToParts(id) || getMotionLayer(id));
}

/**
 * A motion's background: a colour behind every part, at an opacity (both can
 * be keyframed by code or AI). `null` takes it away, so the video shows behind.
 */
export function setMotionBackground(id, background, options) {
  return editMotionScene(id, (scene) => {
    if (!background) {
      if (!scene.background) return scene;
      const { background: _gone, ...rest } = scene;
      return rest;
    }
    // A field set to null is taken away (the second colour, the picture).
    const next = { ...BACKGROUND_DEFAULTS, ...(scene.background || {}), ...background };
    Object.keys(next).forEach((k) => { if (next[k] === null) delete next[k]; });
    return { ...scene, background: next };
  }, options);
}

/** A blank motion at the playhead: an empty scene to build in. */
export function addBlankMotion({ start = getPlayheadTime(), moments = false } = {}) {
  const at = clampToTimeline(start);
  const d = videoDuration();
  const length = d > 0 ? Math.max(MIN_DURATION, Math.min(5, d - at)) : 5;
  const size = motionSceneSize(canvasSize().canvasWidth, canvasSize().canvasHeight);
  const layer = normalizeMotionLayer({ name: 'My motion', start: at, end: at + length, scene: moments ? startMoments({ ...size, nodes: [] }) : { ...size, nodes: [] } });
  updateState({ motionLayers: [...getMotionLayers(), layer] }, { recordHistory: true });
  selectMotionLayer(layer.id);
  return layer;
}

// --- Motion written as code (Stage 4) -------------------------------------------------------

// The scene each motion's code last built (this session): a scene that is no
// longer that one was changed by hand, and Run asks before replacing it.
const builtByScript = new Map();

/** Whether running the motion's code again would replace parts changed by hand. */
export function sceneChangedSinceRun(layer) {
  return !!layer?.scene?.nodes?.length && builtByScript.get(layer.id) !== JSON.stringify(layer.scene);
}

/**
 * Runs a motion's scene code and puts the parts it builds in place of the old
 * ones (one Undo). Resolves { ok, count, logs } or { ok: false, error, logs }.
 */
export async function runMotionScript(id, script) {
  const layer = getMotionLayer(id);
  if (!layer) return { ok: false, error: 'This motion is no longer there.', logs: [] };
  const size = layer.scene ? { width: layer.scene.width, height: layer.scene.height } : motionSceneSize(canvasSize().canvasWidth, canvasSize().canvasHeight);
  const result = await runSceneScript(script, { ...size, duration: layer.end - layer.start });
  if (!result.ok) return result;
  if (!getMotionLayer(id)) return { ok: false, error: 'This motion was deleted while its code ran.', logs: result.logs };
  const next = updateMotionLayer(id, { recipe: null, params: {}, scene: result.scene, script, plan: undefined });
  builtByScript.set(id, JSON.stringify(next.scene));
  if (appState.selectedMotionNodeId && !findNode(next.scene, appState.selectedMotionNodeId)) selectMotionNode(null);
  return { ...result, count: next.scene.nodes.length };
}

/** Keeps the parts and lets go of the code they were built from. */
export function stopUsingMotionScript(id) {
  builtByScript.delete(id);
  return updateMotionLayer(id, { script: undefined });
}

/**
 * A new motion at the playhead built from code (the first example), in one
 * Undo. Resolves the layer, or { error } when the code engine cannot start.
 */
export async function addCodeMotion({ start = getPlayheadTime() } = {}) {
  const at = clampToTimeline(start);
  const d = videoDuration();
  const length = d > 0 ? Math.max(MIN_DURATION, Math.min(5, d - at)) : 5;
  const size = motionSceneSize(canvasSize().canvasWidth, canvasSize().canvasHeight);
  const script = SCRIPT_EXAMPLES[0].code;
  const result = await runSceneScript(script, { ...size, duration: length });
  if (!result.ok) return { error: result.error };
  const layer = normalizeMotionLayer({ name: 'Code motion', start: at, end: at + length, scene: result.scene, script });
  updateState({ motionLayers: [...getMotionLayers(), layer] }, { recordHistory: true });
  builtByScript.set(layer.id, JSON.stringify(layer.scene));
  selectMotionLayer(layer.id);
  return layer;
}

// --- Motion from plain words (Describe it, V2.9.86) ------------------------------------------

/** The person's pictures, in the order the AI is told of them. */
export const describePictures = () => getMediaItems().filter((i) => i.kind === 'image').slice(0, 8);

/** What Describe it needs to know about where the motion goes: the frame, and the time left after the playhead. */
export function describeContext(id = null) {
  const layer = id ? getMotionLayer(id) : null;
  const { canvasWidth, canvasHeight } = canvasSize();
  const d = videoDuration();
  // A ready-made one carries the settings it has now, so changes made by hand are kept.
  const plan = layer?.plan ? (layer.recipe ? { ...layer.plan, ready: layer.recipe, settings: layer.params } : layer.plan) : null;
  return { ...motionSceneSize(canvasWidth, canvasHeight), room: d > 0 ? Math.max(1, d - (layer ? layer.start : clampToTimeline(getPlayheadTime()))) : null, plan };
}

/**
 * Builds a plan (shared/motionStudio/ai/plan.js) as a new motion at the
 * playhead, or in place of the motion `id`; one Undo either way. Resolves the
 * layer, or null when there was nothing to build.
 */
export async function applyMotionPlan(plan, { id = null } = {}) {
  await motionGlyphs.ready(PLAN_FONT, PLAN_WEIGHT);
  const old = id ? getMotionLayer(id) : null;
  if (id && !old) return null;
  const { canvasWidth, canvasHeight } = canvasSize();
  const made = buildPlan(plan, { ...motionSceneSize(canvasWidth, canvasHeight), glyphs: motionGlyphs, pictures: describePictures() });
  if (!made) return null;
  const d = videoDuration();
  let start = old ? old.start : clampToTimeline(getPlayheadTime());
  // Too close to the end for all of it: it starts earlier rather than being cut short.
  if (!old && d > 0 && d - start < made.duration) start = Math.max(0, d - made.duration);
  const name = (made.recipe ? MOTION_RECIPES[made.recipe].label : (made.plan.items.find((i) => i.kind === 'words')?.text || 'Described motion').replace(/\n/g, ' ')).slice(0, 40);
  const layer = normalizeMotionLayer({
    ...(old ? { id: old.id, enabled: old.enabled } : {}), name, start, end: d > 0 ? Math.min(d, start + made.duration) : start + made.duration, plan: made.plan,
    ...(made.recipe ? { recipe: made.recipe, params: made.params } : { scene: made.scene })
  });
  const layers = getMotionLayers();
  updateState({ motionLayers: old ? layers.map((m) => (m.id === old.id ? layer : m)) : [...layers, layer] }, { recordHistory: true });
  if (layer.scene) builtByScript.set(layer.id, JSON.stringify(layer.scene)); else builtByScript.delete(layer.id);
  selectMotionNode(null);
  selectMotionLayer(layer.id);
  prepareMotionLayer(layer, motionGlyphs);
  return layer;
}

/** Picks one part of the selected motion (null lets go). */
export function selectMotionNode(nodeId) {
  if ((appState.selectedMotionNodeId || null) === (nodeId || null) && !appState.motionPickedIds?.length) return;
  updateState({ selectedMotionNodeId: nodeId || null, motionPickedIds: [], motionPathDrawing: null }, { recordHistory: false });
}

/**
 * Every picked part (V2.9.118): the one, or several, the last picked at the end. Read this,
 * not the state: a list left from another pick, or a part that is gone, never counts.
 */
export function pickedMotionNodes(layer = getMotionLayer(appState.selectedMotionLayerId)) {
  const one = appState.selectedMotionNodeId;
  if (!one || !findNode(layer?.scene, one)) return [];
  const many = appState.motionPickedIds || [];
  return many.length > 1 && many.includes(one) ? many.filter((id) => findNode(layer.scene, id)) : [one];
}

/** Picks several parts at once. */
export function selectMotionNodes(ids) {
  const list = [...new Set(ids)].filter(Boolean);
  if (list.length < 2) { selectMotionNode(list[0] || null); return; }
  updateState({ selectedMotionNodeId: list[list.length - 1], motionPickedIds: list, motionPathDrawing: null }, { recordHistory: false });
}

/** Adds a part to the picked ones, or lets it go. */
export function toggleMotionNode(id) {
  const now = pickedMotionNodes();
  selectMotionNodes(now.includes(id) ? now.filter((x) => x !== id) : [...now, id]);
}

/** The scene time of the playhead inside a motion (0 at its start). */
export function sceneTimeOf(layer) {
  return Math.max(0, getPlayheadTime() - (layer?.start || 0));
}

// Picking anything else lets go of a picked motion.
const OTHER_SELECTIONS = ['selectedGraphicLayerId', 'selectedShapeLayerId', 'selectedImageLayerId', 'selectedTextElementId', 'selectedCaptionEventId', 'selectedAudioClipId', 'selectedObjectEffectId', 'selectedVideoSoundId', 'selectedVideoSegmentId'];
OTHER_SELECTIONS.forEach((key) => subscribe(key, () => {
  if (appState[key] && appState.selectedMotionLayerId) updateState({ selectedMotionLayerId: null, selectedMotionNodeId: null, motionPathDrawing: null }, { recordHistory: false });
}));
