/**
 * The fine edge (ViTMatte), in a worker of its own (V2.9.81).
 *
 * It used to share the follow model's worker, so every frame waited for both
 * in turn. On its own, it works on frame N while the follow model is already
 * on frame N+1, and a small pool of these spreads the frames over the
 * device's cores (mattePool.js).
 *
 * The CPU on purpose: measured on Intel integrated graphics, this model ran
 * SLOWER on the GPU (15 s) than on one CPU core (12 s) for the same crop, and
 * the GPU is the follow model's. One thread each: the pool is the parallelism,
 * which needs no cross-origin isolation headers.
 *
 * LICENCE: the ViTMatte weights (Xenova/vitmatte-small-distinctions-646) were
 * trained on a research dataset: fine for personal use; swap for a
 * commercially licensed matting model before BHYND is sold.
 *
 * Protocol: {id, url, rgba, width, height, coarse, coarseWidth, coarseHeight}
 *   -> {id, alpha, ms} | {id, error}
 */
// The same runtime build as the follow model's worker: one download, cached.
import * as ort from 'onnxruntime-web/webgpu';
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import mjsUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url';
import { matteEdge } from '../../../shared/objects/matteCore.js';

ort.env.wasm.wasmPaths = { wasm: wasmUrl, mjs: mjsUrl };
ort.env.wasm.numThreads = 1;
ort.env.logLevel = 'error';

let session = null;
let sessionUrl = null;

async function load(url) {
  if (session && sessionUrl === url) return session;
  session = await ort.InferenceSession.create(url, { executionProviders: ['wasm'] });
  sessionUrl = url;
  return session;
}

// One frame at a time: a frame sent while another is being worked on waits
// its turn (the model is not run twice at once in one worker).
let queue = Promise.resolve();
self.onmessage = (e) => { queue = queue.then(() => handle(e)); };

async function handle(e) {
  const { id, url } = e.data || {};
  try {
    const s = await load(url);
    const t0 = performance.now();
    const run = async (input, w, h) => {
      const result = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', input, [1, 4, h, w]) });
      return result[s.outputNames[0]].data;
    };
    const { alpha } = await matteEdge(e.data, run);
    self.postMessage({ id, alpha, ms: Math.round(performance.now() - t0) }, [alpha.buffer]);
  } catch (err) {
    self.postMessage({ id, error: err?.message || String(err) });
  }
}
