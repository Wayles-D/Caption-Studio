/**
 * Runs the object SEGMENTER (MobileSAM via onnxruntime-web) off the main
 * thread: the GPU through WebGPU where the browser has it, otherwise the CPU
 * (WebAssembly, one thread — far slower; see private-notes/object-segmentation.md).
 * The encoder and decoder load once, on the first request; every keyframe
 * after reuses them. Receives one crop (the encoder input) and its prompt,
 * returns the mask logits — or the error, never a crash.
 *
 * The runtime ships with the app (its WebGPU build's .wasm — the 'asyncify'
 * one that build loads; the 'jsep' files are another build's — is imported as an
 * asset URL, so Vite bundles it); the models are the app's own
 * (public/models). Nothing is fetched from a CDN.
 */
import * as ort from 'onnxruntime-web/webgpu';
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import mjsUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url';

ort.env.wasm.wasmPaths = { wasm: wasmUrl, mjs: mjsUrl };
ort.env.wasm.numThreads = 1;
// The runtime notes, as console ERRORS, that a few shape ops stay on the CPU
// under WebGPU — normal, and noise in a console kept for real problems.
ort.env.logLevel = 'error';

let sessions = null;
// The last picture looked at, when the caller names it (V2.9.90: cutting a picture
// out asks about the same one many times; only the first look is slow).
let seen = null; // { key, embeddings }
let backend = null;
// Why the GPU was not used, when it was not — reported with every result.
let gpuNote = null;


/**
 * A GPU that OPENED the model but cannot RUN it (some phones — an iPhone
 * reports "Failed to create a WebGPU compute pipeline"): drop the GPU sessions
 * and use the CPU from here on (V2.9.14). The caller retries the request once.
 */
let forceCpu = false;
let gpuFailed = false;
async function fallBackToCpu(err) {
  forceCpu = true;
  gpuFailed = true;
  seen = null; // half worked out on the GPU that failed
  gpuNote = `this device's GPU could not run the model (${err?.message || err}); using the CPU`;
  const old = sessions;
  sessions = null;
  backend = null;
  for (const s of Object.values(old || {})) { try { await s?.release?.(); } catch { /* already gone */ } }
}

// Development only (the caller sends it in dev builds alone): behave like a
// phone whose GPU opens the model but cannot run it, to exercise the fallback.
let simulateGpuFailure = false;

async function load(encoderUrl, decoderUrl) {
  if (sessions) return sessions;
  const tryCreate = async (providers) => ({
    encoder: await ort.InferenceSession.create(encoderUrl, { executionProviders: providers }),
    // The decoder is small and runs fine on the CPU either way.
    decoder: await ort.InferenceSession.create(decoderUrl, { executionProviders: ['wasm'] })
  });
  if (simulateGpuFailure && !forceCpu) {
    sessions = await tryCreate(['wasm']);
    backend = 'gpu';
    return sessions;
  }
  if (forceCpu) {
    gpuNote = gpuNote || 'the GPU is off for the models on this device';
  } else if (self.navigator?.gpu) {
    try {
      const adapter = await self.navigator.gpu.requestAdapter();
      if (adapter) {
        sessions = await tryCreate(['webgpu']);
        backend = 'gpu';
        return sessions;
      }
      gpuNote = 'no GPU adapter';
    } catch (err) {
      // No usable GPU: the CPU it is.
      gpuNote = err?.message || String(err);
    }
  } else {
    gpuNote = 'WebGPU is not available in this browser';
  }
  sessions = await tryCreate(['wasm']);
  backend = 'cpu';
  return sessions;
}

self.onmessage = async (e) => {
  const { id, encoderUrl, decoderUrl, image, width, height, coords, labels, maskInput, origWidth, origHeight, refine, imageKey } = e.data || {};
  if (e.data?.noGpu) forceCpu = true;
  if (e.data?.simulateGpuFailure) simulateGpuFailure = true;
  try {
    const { encoder, decoder } = await load(encoderUrl, decoderUrl);
    if (simulateGpuFailure && backend === 'gpu') throw new Error('Failed to create a WebGPU compute pipeline (simulated)');
    const t0 = performance.now();
    const known = imageKey && seen?.key === imageKey ? seen.embeddings : null;
    const { image_embeddings } = known ? { image_embeddings: known } : await encoder.run({ input_image: new ort.Tensor('float32', image, [height, width, 3]) });
    // The embeddings come back to the CPU for the decoder.
    const embeddings = image_embeddings.location && image_embeddings.location !== 'cpu'
      ? new ort.Tensor('float32', await image_embeddings.getData(true), image_embeddings.dims)
      : image_embeddings;
    seen = imageKey ? { key: imageKey, embeddings } : null;
    const decode = (mask, has) => decoder.run({
      image_embeddings: embeddings,
      point_coords: new ort.Tensor('float32', Float32Array.from(coords), [1, coords.length / 2, 2]),
      point_labels: new ort.Tensor('float32', Float32Array.from(labels), [1, labels.length]),
      mask_input: new ort.Tensor('float32', mask || new Float32Array(256 * 256), [1, 1, 256, 256]),
      has_mask_input: new ort.Tensor('float32', new Float32Array([has ? 1 : 0]), [1]),
      orig_im_size: new ort.Tensor('float32', new Float32Array([origHeight, origWidth]), [2])
    });
/**
 * SAM REFINEMENT. The encoder is the expensive part and has already run for
 * this crop; the decoder is nearly free. Feeding the first mask BACK to the
 * decoder as its mask_input — the standard SAM refinement step — lets it
 * reconsider with a shape to work from, and is what recovers thin
 * extremities: an outstretched arm, fingers, a carried bag, which a single
 * box-prompted pass routinely leaves out (measured on real footage).
 *
 * The better of the two is kept, by the model's OWN predicted IoU, so a
 * refinement that made things worse is simply not used.
 */
    let out = await decode(maskInput, !!maskInput);
    if (refine) {
      const again = await decode(out.low_res_masks.data, true);
      if (again.iou_predictions.data[0] >= out.iou_predictions.data[0]) out = again;
    }
    // Copies: an output may be a view into the runtime's own memory, which must not be transferred away.
    const logits = new Float32Array(out.masks.data);
    const lowRes = new Float32Array(out.low_res_masks.data);
    self.postMessage({ id, logits, lowRes, iou: out.iou_predictions.data[0], backend, gpuNote, gpuFailed, ms: Math.round(performance.now() - t0) }, [logits.buffer, lowRes.buffer]);
  } catch (err) {
    // The GPU failed at run time: the CPU, and this request once more.
    if (backend === 'gpu' && !e.retried) {
      await fallBackToCpu(err);
      return self.onmessage({ data: e.data, retried: true });
    }
    self.postMessage({ id, error: err?.message || String(err) });
  }
};
