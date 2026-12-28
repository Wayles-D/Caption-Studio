/**
 * CUT A PICTURE OUT (V2.9.90): takes the background off a picture in Media, on
 * the video or in a motion scene, on this device (nothing is sent anywhere
 * until the finished picture is stored like any other).
 *
 * openCutout({ item, whole, onDone }) opens the sheet (CutoutSheet.jsx), which
 * finds the subject by itself; taps add or take away; useCutout() makes the
 * picture, puts it in Media ("cutFrom" remembers the original) and hands it to
 * `onDone`. The rules are shared/objects/pictureCutout.js; the models are the
 * ones the Objects tools already use, in workers of their own that are closed
 * with the sheet.
 */
import { create } from 'zustand';
import { appState } from '../state.js';
import { getImagePicture, updateImageLayer, getImageLayer } from './imageLayers.js';
import { importMediaFiles, getMediaItems } from './mediaLibrary.js';
import { matteFrame, releaseMattePool } from '../objects/mattePool.js';
import { isModelGpuOff, rememberModelGpuOff } from '../objects/gpuPreference.js';
import { DETECTION_MODELS, DEFAULT_MODEL_ID, STORE_MIN_CONFIDENCE, makeFrameDetections } from '../../../shared/objects/detections.js';
import { OUTLINE_SIDE, fitSize, findSubject, tapSubject, loopMask, loopSubject, addMask, makeCutout, isEmptyMask } from '../../../shared/objects/pictureCutout.js';

/**
 * state: 'finding' (looking for the subject) | 'choosing' (a tap being worked
 * out) | 'ready' | 'saving' | 'failed'. `fine` is the finished cut-out for what
 * is chosen now, once its edge has been worked out.
 */
const CLOSED = { open: false, state: 'finding', name: '', picture: null, width: 0, height: 0, mask: null, maskWidth: 0, maskHeight: 0, past: [], paper: false, fine: null, problem: null };
export const useCutout = create(() => ({ ...CLOSED }));
const set = (patch) => useCutout.setState(patch);
const get = () => useCutout.getState();

const WHOLE = { x: 0, y: 0, width: 1, height: 1 };
let session = null; // what the open sheet works with: one per opening
let seq = 0;

function ask(worker, message, transfer) {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    const done = () => { worker.removeEventListener('message', onMessage); worker.removeEventListener('error', onError); };
    const onMessage = (e) => { if (e.data?.id !== id) return; done(); if (e.data.error) reject(new Error(e.data.error)); else resolve(e.data); };
    const onError = (e) => { done(); reject(new Error(e?.message || 'it stopped')); };
    worker.addEventListener('message', onMessage); worker.addEventListener('error', onError);
    worker.postMessage({ id, ...message }, transfer);
  });
}

/** The picture once it is decoded; a saved one takes a moment to load. */
async function pictureOf(assetId) {
  for (let i = 0; i < 80; i++) {
    const img = getImagePicture(assetId);
    if (img) return img;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('This picture is not on this device. Import it again to cut it out here.');
}

function cropper(img, W, H) {
  return (part, w, h) => {
    const c = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
    c.imageSmoothingQuality = 'high';
    c.drawImage(img, part.x * W, part.y * H, part.width * W, part.height * H, 0, 0, w, h);
    return c.getImageData(0, 0, w, h).data;
  };
}

function start(img, item, whole, onDone) {
  const width = img.naturalWidth || item.width; const height = img.naturalHeight || item.height;
  const scale = OUTLINE_SIDE / Math.max(width, height);
  const ow = Math.max(1, Math.round(width * scale)); const oh = Math.max(1, Math.round(height * scale));
  const crop = cropper(img, width, height);
  const frame = { data: crop(WHOLE, ow, oh), width: ow, height: oh };
  const image = new Float32Array(ow * oh * 3);
  for (let i = 0, j = 0; i < frame.data.length; i += 4, j += 3) { image[j] = frame.data[i]; image[j + 1] = frame.data[i + 1]; image[j + 2] = frame.data[i + 2]; }
  const me = { width, height, ow, oh, crop, frame, whole, onDone, item, detections: [], workers: [], edges: new WeakMap(), exact: new WeakMap(), made: new Map(), closed: false };
  const worker = (make) => { const w = make(); me.workers.push(w); return w; };
  let outliner = null;
  me.outline = async ({ coords, labels }) => {
    outliner ||= worker(() => new Worker(new URL('../objects/segmenterWorker.js', import.meta.url), { type: 'module' }));
    const got = await ask(outliner, {
      refine: true, noGpu: isModelGpuOff(), encoderUrl: '/models/mobilesam-encoder.onnx', decoderUrl: '/models/mobilesam-decoder.onnx',
      imageKey: item.assetId, image, width: ow, height: oh, coords, labels, origWidth: ow, origHeight: oh
    });
    if (got.gpuFailed) rememberModelGpuOff();
    return got;
  };
  me.detect = async () => {
    const model = DETECTION_MODELS[DEFAULT_MODEL_ID]; const small = fitSize(width, height, 640);
    const w = worker(() => new Worker(new URL('../objects/detectorWorker.js', import.meta.url), { type: 'module' }));
    const data = crop(WHOLE, small.width, small.height);
    // Not knowing what is in it is no reason to stop: the outline model can still be asked.
    const got = await ask(w, { modelUrl: `/models/${model.file}`, inputSize: model.inputSize, frame: { data, width: small.width, height: small.height }, minScore: STORE_MIN_CONFIDENCE }, [data.buffer]).catch(() => ({ detections: [] }));
    w.terminate();
    return makeFrameDetections(0, got.detections);
  };
  return me;
}

/** The finished cut-out for a mask (kept, so the same one is never worked out twice). */
function make(me, mask, paper) {
  if (!me.made.has(mask)) me.made.set(mask, {});
  const kept = me.made.get(mask);
  kept[paper] ||= makeCutout({
    mask, maskWidth: me.ow, maskHeight: me.oh, width: me.width, height: me.height, crop: me.crop, exact: me.exact.get(mask), paper, whole: me.whole,
    matte: (message) => {
      // The edge is the slow part, and the same with or without the paper border.
      if (!me.edges.has(mask)) me.edges.set(mask, matteFrame(message).then((r) => r.alpha, (err) => { console.warn('[Cut-out] The fine edge could not be worked out; the plain outline is used:', err); return message.coarse; }));
      return me.edges.get(mask);
    }
  }).then(async (cut) => {
    if (!cut) return null;
    const canvas = new OffscreenCanvas(cut.width, cut.height);
    canvas.getContext('2d').putImageData(new ImageData(cut.data, cut.width, cut.height), 0, 0);
    return { canvas, width: cut.width, height: cut.height, place: cut.place };
  });
  // Only what is on screen and the step before it: these are big pictures.
  while (me.made.size > 2) me.made.delete(me.made.keys().next().value);
  return kept[paper];
}

let settle = null;
/** Works out the fine edge for what is chosen now, once the tapping has stopped. */
function refine(me, wait = 500) {
  clearTimeout(settle);
  settle = setTimeout(async () => {
    const { mask, paper } = get();
    if (me.closed || !mask) return;
    const cut = await make(me, mask, paper).catch(() => null);
    if (!me.closed && get().mask === mask && get().paper === paper) set({ fine: cut });
  }, wait);
}

function fail(me, err) {
  console.warn('[Cut-out]', err);
  if (!me?.closed) set({ state: 'failed', problem: err?.message || 'The picture could not be cut out. Please try again.' });
}

/**
 * Opens the sheet on a picture ({ assetId, name, width, height, animation }).
 * `whole` keeps the original's size and shape round the cut-out (for a picture
 * already placed); otherwise it is trimmed to the subject. `onDone(item)` gets
 * the new Media item.
 */
export async function openCutout({ item, whole = false, onDone = null }) {
  closeCutout();
  const token = {}; session = token;
  set({ ...CLOSED, open: true, name: item.name || 'Picture' });
  if (item.animation) { set({ state: 'failed', problem: 'This picture moves. Only a still picture can be cut out.' }); return; }
  let me = null;
  try {
    const img = await pictureOf(item.assetId);
    if (session !== token) return;
    me = start(img, item, whole, onDone); session = me;
    set({ picture: img, width: me.width, height: me.height, maskWidth: me.ow, maskHeight: me.oh });
    const found = await findSubject({ frame: me.frame, width: me.ow, height: me.oh, detect: me.detect, outline: me.outline });
    if (me.closed) return;
    me.detections = found.detections;
    set({ state: 'ready', mask: found.mask });
    refine(me, 0);
  } catch (err) { if (me ? !me.closed : session === token) fail(me, err); }
}

/** A tap on the picture (0-1 of it): adds what is there, or, inside the chosen area, takes it away. */
export async function tapCutout(point) {
  const me = session; const { state, mask, past } = get();
  if (state !== 'ready' || !me) return;
  set({ state: 'choosing', problem: null });
  try {
    const next = await tapSubject({ mask, point, detections: me.detections, width: me.ow, height: me.oh, outline: me.outline });
    if (me.closed) return;
    if (next === mask) { set({ state: 'ready' }); return; }
    if (next && mask && me.exact.has(mask)) me.exact.set(next, me.exact.get(mask));
    set({ state: 'ready', mask: next && !isEmptyMask(next) ? next : null, past: [...past, mask].slice(-20), fine: null });
    refine(me);
  } catch (err) { if (!me.closed) set({ state: 'ready', problem: 'That tap did not work. Please try again.' }); console.warn('[Cut-out]', err); }
}

/** A line drawn round something ([{ x, y }], 0-1): what is inside is kept, exactly as drawn. */
export function drawCutout(points) {
  const me = session; const { state, mask, past } = get();
  if (state !== 'ready' || !me) return;
  const loop = loopMask(points, me.ow, me.oh); const next = loopSubject({ mask, loop });
  if (next === mask) return;
  const before = mask && me.exact.get(mask);
  me.exact.set(next, before ? addMask(before, loop) : loop);
  set({ mask: isEmptyMask(next) ? null : next, past: [...past, mask].slice(-20), fine: null, problem: null });
  refine(me);
}

export function undoCutout() {
  const { past, state } = get();
  if (!past.length || state !== 'ready') return;
  set({ mask: past[past.length - 1], past: past.slice(0, -1), fine: null });
  refine(session);
}

export function setCutoutPaper(paper) {
  if (get().paper === paper || !session) return;
  set({ paper, fine: null });
  refine(session, 0);
}

/** Makes the picture, puts it in Media and hands it on. */
export async function saveCutout() {
  const me = session; const { mask, paper, state } = get();
  if (!me || !mask || state !== 'ready') return;
  set({ state: 'saving', problem: null });
  try {
    const cut = await make(me, mask, paper);
    if (me.closed) return;
    if (!cut) throw new Error('Nothing is chosen. Tap what you want to keep, or draw round it.');
    const blob = await cut.canvas.convertToBlob({ type: 'image/png' });
    const base = (me.item.name || 'Picture').replace(/\.[^.]+$/, '');
    const { assetId, name, width, height } = me.item;
    const file = new File([blob], `${base} (cut out).png`, { type: 'image/png' });
    const [made] = await importMediaFiles([file], { details: { cutFrom: { assetId, name: name || 'Picture', width: width || me.width, height: height || me.height }, ...(me.whole ? { cutWhole: true } : {}) } });
    if (me.closed) return;
    // importMediaFiles has already said why in plain words.
    if (!made) { set({ state: 'ready' }); return; }
    closeCutout();
    me.onDone?.(made);
  } catch (err) { if (!me.closed) set({ state: 'ready', problem: err?.message || 'The cut-out could not be saved. Please try again.' }); }
}

export function closeCutout() {
  clearTimeout(settle);
  if (session?.workers) { session.closed = true; session.workers.forEach((w) => w.terminate()); releaseMattePool(); }
  session = null;
  if (get().open) set({ ...CLOSED });
}

// --- A picture on the video ------------------------------------------------------

/** Swaps a layer's picture for one of the same shape, everything else as it was. One Undo. */
const swap = (id, a) => updateImageLayer(id, { assetId: a.assetId, name: a.name, naturalWidth: a.width, naturalHeight: a.height });

export function cutOutLayer(id) {
  const layer = getImageLayer(id);
  if (!layer) return;
  const item = { assetId: layer.assetId, name: layer.name, width: layer.naturalWidth, height: layer.naturalHeight, animation: layer.animation };
  openCutout({ item, whole: true, onDone: (made) => { if (getImageLayer(id)) swap(id, made); } });
}

/** The picture a layer was cut from, when it can take its place again. */
export function originalOfLayer(layer) {
  const item = (appState.mediaLibrary || []).find((i) => i.assetId === layer?.assetId);
  return item?.cutWhole && item.cutFrom ? item.cutFrom : null;
}
export function putBackgroundBack(id) {
  const original = originalOfLayer(getImageLayer(id));
  if (original) swap(id, original);
}

/** Whether a picture in Media still has its background to take off. */
export const canCutOut = (item) => item?.kind === 'image' && !item.animation && !item.cutFrom;
export const mediaItemOf = (assetId) => getMediaItems().find((i) => i.assetId === assetId) || null;
