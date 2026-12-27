/**
 * Runs "cut a picture out" (shared/objects/pictureCutout.js) in Node with the
 * editor's own models: the detector, the outline model and the edge model, on
 * the CPU. For the tests, and for trying a picture by hand:
 *   node backend/cutoutHarness.js picture.jpg out.png
 */
import path from 'path';
import fs from 'fs';
import { fileURLToPath, pathToFileURL } from 'url';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import * as ort from 'onnxruntime-web';
import { preprocess, postprocess } from '../shared/objects/yolox.js';
import { DETECTION_MODELS, DEFAULT_MODEL_ID, STORE_MIN_CONFIDENCE, makeFrameDetections } from '../shared/objects/detections.js';
import { matteEdge } from '../shared/objects/matteCore.js';
import { OUTLINE_SIDE, fitSize } from '../shared/objects/pictureCutout.js';

const models = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'models');
ort.env.wasm.numThreads = 4;
const sessions = {};
const session = (file) => (sessions[file] ??= ort.InferenceSession.create(path.join(models, file), { executionProviders: ['wasm'] }));

/** A picture opened for cutting: its size, its pixels at the outline model's size, and the three models on it. */
export async function openPicture(source) {
  const img = await loadImage(source);
  const crop = (part, w, h) => { const c = createCanvas(w, h).getContext('2d'); c.imageSmoothingQuality = 'high'; c.drawImage(img, part.x * img.width, part.y * img.height, part.width * img.width, part.height * img.height, 0, 0, w, h); return c.getImageData(0, 0, w, h).data; };
  // The outline model wants its longest side at 1024, enlarged if need be.
  const s = OUTLINE_SIDE / Math.max(img.width, img.height);
  const width = Math.round(img.width * s); const height = Math.round(img.height * s);
  const whole = { x: 0, y: 0, width: 1, height: 1 };
  const frame = { data: crop(whole, width, height), width, height };
  let embedding = null;
  const outline = async ({ coords, labels }) => {
    if (!embedding) {
      const image = new Float32Array(width * height * 3);
      for (let i = 0, j = 0; i < frame.data.length; i += 4, j += 3) { image[j] = frame.data[i]; image[j + 1] = frame.data[i + 1]; image[j + 2] = frame.data[i + 2]; }
      embedding = (await (await session('mobilesam-encoder.onnx')).run({ input_image: new ort.Tensor('float32', image, [height, width, 3]) })).image_embeddings;
    }
    const decoder = await session('mobilesam-decoder.onnx');
    const run = (mask, has) => decoder.run({
      image_embeddings: embedding, point_coords: new ort.Tensor('float32', Float32Array.from(coords), [1, coords.length / 2, 2]), point_labels: new ort.Tensor('float32', Float32Array.from(labels), [1, labels.length]),
      mask_input: new ort.Tensor('float32', mask || new Float32Array(65536), [1, 1, 256, 256]), has_mask_input: new ort.Tensor('float32', new Float32Array([has ? 1 : 0]), [1]), orig_im_size: new ort.Tensor('float32', new Float32Array([height, width]), [2])
    });
    let out = await run(null, false); const again = await run(out.low_res_masks.data, true);
    if (again.iou_predictions.data[0] >= out.iou_predictions.data[0]) out = again;
    return { logits: out.masks.data, iou: out.iou_predictions.data[0] };
  };
  const detect = async () => {
    const model = DETECTION_MODELS[DEFAULT_MODEL_ID]; const small = fitSize(img.width, img.height, 640);
    const f = { data: crop(whole, small.width, small.height), width: small.width, height: small.height };
    const { input, scale } = preprocess(f, model.inputSize); const d = await session(model.file);
    const out = await d.run({ [d.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, model.inputSize, model.inputSize]) });
    return makeFrameDetections(0, postprocess(out[d.outputNames[0]].data, { size: model.inputSize, scale, frameWidth: f.width, frameHeight: f.height, minScore: STORE_MIN_CONFIDENCE }));
  };
  const matte = async (message) => {
    const m = await session('vitmatte/vitmatte-small.onnx');
    return (await matteEdge(message, async (input, w, h) => { const r = await m.run({ [m.inputNames[0]]: new ort.Tensor('float32', input, [1, 4, h, w]) }); return r[m.outputNames[0]].data; })).alpha;
  };
  return { width: img.width, height: img.height, frame, outlineWidth: width, outlineHeight: height, crop, outline, detect, matte };
}

export function toPng({ data, width, height }) {
  const c = createCanvas(width, height); const ctx = c.getContext('2d'); const im = ctx.createImageData(width, height); im.data.set(data); ctx.putImageData(im, 0, 0);
  return c.toBuffer('image/png');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { findSubject, makeCutout } = await import('../shared/objects/pictureCutout.js');
  const [, , from, to, paper] = process.argv; const p = await openPicture(from); let t = Date.now();
  const { mask, how, detections } = await findSubject({ ...p, width: p.outlineWidth, height: p.outlineHeight }); const a = Date.now() - t; t = Date.now();
  const cut = mask && await makeCutout({ ...p, mask, maskWidth: p.outlineWidth, maskHeight: p.outlineHeight, paper: !!paper });
  if (cut) fs.writeFileSync(to, toPng(cut));
  console.log(path.basename(from), how, detections.map((d) => `${d.class} ${d.confidence.toFixed(2)}`).join(', ') || 'nothing known', cut ? `${cut.width}x${cut.height}` : 'NOTHING', `${a} + ${Date.now() - t} ms`);
}
