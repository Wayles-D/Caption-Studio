/**
 * 3D IN THE EXPORT (V2.9.121). The server has no graphics chip, so this device
 * draws every different picture of each 3D thing and sends them along: as one
 * small video, its colours on one half and its see-through-ness on the other,
 * or as pictures where the browser cannot write video. A moment that looks
 * like another is drawn once. Kept while the thing has not changed, so a
 * second export sends nothing.
 *
 * styles.solidFrames = { '<layer>/<part>': { id, w, h, fps, first, pictures: [index per frame] } }
 */
import { appState } from '../state.js';
import { motionLayerHasSolids, motionLayerScene, prepareMotionLayer } from '../../../shared/motionLayer.js';
import { evaluateScene } from '../../../shared/motionStudio/scene.js';
import { solidLayout, solidPose, solidBox } from '../../../shared/motionStudio/solid.js';
import { motionGlyphs, canvasSize } from './motionLayers.js';
import { loadSolidRenderer, solidPicture, solidProblem } from './solidSource.js';

/** A failure the person can do something about, said as it is. */
export class SolidError extends Error {}

const MOST_SIDE = 1920;
const MOST_PICTURES = 3600;
const CODECS = ['avc1.640033', 'avc1.4d0033', 'avc1.42e033', 'avc1.640028'];
const sent = new Map(); // what it is → what the server was sent
const even = (v) => Math.max(2, Math.ceil(v / 2) * 2);
const breathe = () => new Promise((r) => { setTimeout(r); });

export const hasSolids = () => (appState.motionLayers || []).some(motionLayerHasSolids);

/** The exported video's frames a second, for drawing exactly the moments it shows. */
let rates = {};
async function frameRate(apiBase) {
  const base = appState.baseName;
  if (!rates[base]) rates = { [base]: await fetch(`${apiBase}/api/upload/info/${encodeURIComponent(base)}`).then((r) => r.json()).then((r) => Number(r.fps)).catch(() => 0) };
  const fps = rates[base] || 30;
  return fps > 31 ? fps / 2 : fps;
}

/** Every different picture of one part, and which one each frame shows. */
async function plan(layer, scene, id, fps) {
  const sources = { glyph: motionGlyphs.glyph, advance: motionGlyphs.advance, duration: layer.end - layer.start };
  const nd = scene.nodes.find((n) => n.id === id);
  const from = layer.start + Math.max(0, nd.in ?? 0); const to = Math.min(layer.end, layer.start + (nd.out ?? Infinity));
  const first = Math.max(0, Math.floor(from * fps)); const last = Math.max(first, Math.ceil(to * fps));
  const seen = new Map(); const pictures = []; const states = []; let scale = 0; let w = 2; let h = 2; let began = performance.now();
  for (let f = first; f <= last; f++) {
    const r = evaluateScene(scene, Math.max(nd.in ?? 0, f / fps - layer.start), sources).resolved.get(id);
    const layout = solidLayout(r.solid, sources);
    if (!layout) throw new SolidError('The font for your 3D words could not be loaded. Check your connection and export again.');
    if (!layout.pieces.length) { pictures.push(-1); continue; }
    const pose = solidPose(r.solid, r.solidAt.t, r.solidAt.life, layout.pieces.length);
    const { enter, leave, stay, enterTime, leaveTime, pace, sway, ...look } = r.solid;
    const key = JSON.stringify([look, pose], (_, v) => (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v));
    if (!seen.has(key)) {
      const box = solidBox(r.solid, layout, pose);
      seen.set(key, states.length); states.push({ key, solid: r.solid, layout, pose }); w = Math.max(w, box.w); h = Math.max(h, box.h);
      if (states.length > MOST_PICTURES) throw new SolidError(`“${nd.name}” moves in 3D for too long to export. Make its motion shorter, or cut it into two.`);
    }
    scale = Math.max(scale, Math.hypot(r.world[0], r.world[1]));
    pictures.push(seen.get(key));
    if (performance.now() - began > 30) { await breathe(); began = performance.now(); }
  }
  return { nd, first, pictures, states, box: { w, h }, scale: Math.min(2, Math.max(0.1, scale)) };
}

/** Straight colour in place of colour already mixed with see-through: its edges must not go dark. */
function solidColour(ctx, from, w, h) {
  ctx.globalCompositeOperation = 'copy'; ctx.drawImage(from, 0, 0, w, h, 0, 0, w, h); ctx.globalCompositeOperation = 'source-over';
  const self = ctx.canvas;
  for (const [x, y] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) { ctx.globalCompositeOperation = 'destination-over'; ctx.drawImage(from, 0, 0, w, h, x * 2, y * 2, w, h); }
  ctx.globalCompositeOperation = 'source-over';
  for (let i = 0; i < 6; i++) ctx.drawImage(self, 0, 0);
}
const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

async function encoderFor(w, h, fps) {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return null;
  for (const codec of CODECS) {
    const cfg = { codec, width: w, height: h, framerate: fps, bitrate: Math.min(40e6, Math.max(6e6, w * h * fps * 0.28)), latencyMode: 'quality' };
    try { if ((await VideoEncoder.isConfigSupported(cfg)).supported) return cfg; } catch { /* the next one */ }
  }
  return null;
}

/** One file: how it is laid out, then the bytes. */
function packed(head, parts) {
  const h = new TextEncoder().encode(JSON.stringify(head)); const n = new DataView(new ArrayBuffer(4)); n.setUint32(0, h.length);
  return new Blob([n, h, ...parts], { type: 'application/octet-stream' });
}

async function draw(work, fps, { signal, onFrame }) {
  const engine = await loadSolidRenderer();
  if (!engine) throw new SolidError(solidProblem());
  let k = Math.min(work.scale, MOST_SIDE / Math.max(work.box.w, work.box.h)); const { states } = work;
  const sizeNow = () => [even(work.box.w * k), even(work.box.h * k)];
  let [w, h] = sizeNow(); const across = () => h > w; let cfg = null;
  // A few still pictures are sent as they are; video needs a size this device can write.
  if (states.length > 3) for (let go = 0; go < 4 && !cfg; go++) { cfg = await encoderFor(across() ? w * 2 : w, across() ? h : h * 2, fps); if (!cfg) { if (typeof VideoEncoder === 'undefined') break; k *= 0.75; [w, h] = sizeNow(); } }
  if (states.length > 3 && !cfg) { k = Math.min(work.scale, 1080 / Math.max(work.box.w, work.box.h)); [w, h] = sizeNow(); }
  const box = { w: w / k, h: h / k };
  const shot = async (i) => {
    if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
    const { solid, layout, pose } = states[i];
    if (solid.source && !solidPicture(solid.source)) { for (let n = 0; n < 60 && !solidPicture(solid.source); n++) await new Promise((r) => { setTimeout(r, 100); }); }
    const made = engine.draw({ solid, layout, pose, box, scale: k, picture: solid.source ? solidPicture(solid.source) : null, pictureKey: solid.source });
    if (!made) throw new SolidError('This device ran out of room for the 3D. Close other apps or tabs and export again.');
    onFrame?.();
    return made;
  };
  if (!cfg) {
    const one = canvasOf(w, h); const c = one.getContext('2d'); const blobs = [];
    for (let i = 0; i < states.length; i++) { const made = await shot(i); c.globalCompositeOperation = 'copy'; c.drawImage(made.image, 0, 0, w, h, 0, 0, w, h); blobs.push(await new Promise((r) => { one.toBlob(r, 'image/png'); })); await breathe(); }
    return { box, file: packed({ kind: 'png', w, h, count: states.length, sizes: blobs.map((b) => b.size) }, blobs) };
  }
  const { Muxer, ArrayBufferTarget } = await import('mp4-muxer').catch(() => { throw new SolidError('Part of the app could not be loaded. Check your connection and export again.'); });
  const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: 'avc', width: cfg.width, height: cfg.height }, fastStart: 'in-memory' }); let failed = null;
  const enc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => { failed = e; } }); enc.configure(cfg);
  const both = canvasOf(cfg.width, cfg.height); const c = both.getContext('2d', { alpha: false }); const pane = canvasOf(w, h); const p = pane.getContext('2d'); const mask = canvasOf(w, h); const m = mask.getContext('2d');
  try {
    for (let i = 0; i < states.length && !failed; i++) {
      const made = await shot(i);
      solidColour(p, made.image, w, h);
      m.globalCompositeOperation = 'copy'; m.drawImage(made.image, 0, 0, w, h, 0, 0, w, h); m.globalCompositeOperation = 'source-in'; m.fillStyle = '#fff'; m.fillRect(0, 0, w, h);
      c.fillStyle = '#000'; c.fillRect(0, 0, cfg.width, cfg.height); c.drawImage(pane, 0, 0); c.drawImage(mask, across() ? w : 0, across() ? 0 : h);
      const frame = new VideoFrame(both, { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) });
      enc.encode(frame, { keyFrame: i % 30 === 0 }); frame.close();
      while (enc.encodeQueueSize > 3 && !failed) await new Promise((r) => { setTimeout(r, 4); });
      if (i % 4 === 3) await breathe();
    }
    if (!failed) await enc.flush();
  } catch (e) { if (e instanceof SolidError || e.name === 'AbortError') throw e; failed = e; } finally { if (enc.state !== 'closed') enc.close(); }
  if (failed) throw new SolidError('This device could not save the 3D for your video. Close other apps or tabs and export again.');
  muxer.finalize();
  return { box, file: packed({ kind: 'video', w, h, across: across(), count: states.length }, [muxer.target.buffer]) };
}

const onServer = (apiBase, id) => fetch(`${apiBase}/api/upload/solid/${id}`).then((r) => r.ok).catch(() => false);

/**
 * The 3D pictures the project needs, on the server: what styles.solidFrames is.
 * `onlyReady` = answer null rather than draw anything (work done behind the editing).
 */
export async function solidFramesForExport(apiBase, { onlyReady = false, signal = null, onProgress = null } = {}) {
  const layers = (appState.motionLayers || []).filter(motionLayerHasSolids);
  if (!layers.length) return undefined;
  if (onlyReady && !sent.size) return null;
  const jobs = [];
  for (const layer of layers) {
    await prepareMotionLayer(layer, motionGlyphs);
    const scene = motionLayerScene(layer, { ...canvasSize(), glyphs: motionGlyphs });
    if (!scene) throw new SolidError('The font for your 3D words could not be loaded. Check your connection and export again.');
    scene.nodes.filter((nd) => nd.kind === 'solid').forEach((nd) => jobs.push({ layer, scene, id: nd.id }));
  }
  const fps = await frameRate(apiBase); const out = {}; const todo = [];
  for (const { layer, scene, id } of jobs) {
    const work = await plan(layer, scene, id, fps); const at = `${layer.id}/${id}`;
    if (!work.states.length) continue;
    const key = JSON.stringify([work.states.map((s) => s.key), work.box, work.scale]);
    const had = sent.get(key);
    if (had && await onServer(apiBase, had.id)) { out[at] = { ...had, fps, first: work.first, pictures: work.pictures }; continue; }
    if (onlyReady) return null;
    todo.push({ at, key, work });
  }
  const total = todo.reduce((n, t) => n + t.work.states.length, 0); let done = 0;
  for (const { at, key, work } of todo) {
    const { box, file } = await draw(work, fps, { signal, onFrame: () => { done += 1; onProgress?.(done, total); } });
    const res = await fetch(`${apiBase}/api/upload/solid`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file, signal });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.id) throw new SolidError(body.message || 'The 3D could not be sent to the server. Try again.');
    const had = { id: body.id, w: box.w, h: box.h };
    sent.set(key, had); if (sent.size > 40) sent.delete(sent.keys().next().value);
    out[at] = { ...had, fps, first: work.first, pictures: work.pictures };
  }
  return out;
}
