/**
 * Makes the homepage's "text behind you" cut-out (public/home/) with bhYnd's
 * OWN segmentation — the same MobileSAM model and box prompt the editor uses
 * to put text behind a person (shared/objects/segmentation.js), run in Node
 * through backend/segmentationHarness.js. The homepage then stacks photo,
 * live text and this cut-out, exactly as the editor composites occlusion.
 *
 *   node backend/scripts/showcase-cutout.js <photo> <out.webp> <x> <y> <w> <h>
 *
 * x y w h: the person's box, as fractions of the photo (0–1).
 */
import { spawn, spawnSync } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { cropFor, boxPrompt } from '../../shared/objects/segmentation.js';
import { segmentOnce, grabCrop } from '../segmentationHarness.js';

const [, , input, output, ...boxArgs] = process.argv;
const [x, y, width, height] = boxArgs.map(Number);
if (!input || !output || [x, y, width, height].some((v) => !Number.isFinite(v))) {
  console.error('usage: node backend/scripts/showcase-cutout.js <photo> <out.webp> <x> <y> <w> <h>');
  process.exit(1);
}

function run(args, stdin) {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpegPath, ['-v', 'error', ...args]);
    const chunks = [];
    p.stdout.on('data', (c) => chunks.push(c));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(`ffmpeg exited ${code}`))));
    if (stdin) p.stdin.end(stdin);
  });
}

// A still photo: its size from ffmpeg's description of it.
const [, W, H] = spawnSync(ffmpegPath, ['-i', input], { encoding: 'utf8' }).stderr.match(/, (\d{2,5})x(\d{2,5})/).map(Number);
const box = { x, y, width, height };
const crop = cropFor(box, W, H);
const { data } = await grabCrop(input, 0, crop, { width: W, height: H, duration: 1 });
const { coords, labels } = boxPrompt(box, crop, W, H);
const { logits, iou } = await segmentOnce({
  image: data, width: crop.inputWidth, height: crop.inputHeight, coords, labels,
  origWidth: crop.width, origHeight: crop.height
});
console.log(`MobileSAM: predicted IoU ${iou.toFixed(3)}, crop ${crop.width}x${crop.height}`);

// The photo's own pixels, with the mask as alpha. The edge is the model's
// decision boundary, softened over about a pixel and a half.
const rgb = await run(['-i', input, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
const rgba = Buffer.alloc(W * H * 4);
for (let py = 0; py < H; py++) {
  for (let px = 0; px < W; px++) {
    const i = py * W + px;
    rgba[i * 4] = rgb[i * 3];
    rgba[i * 4 + 1] = rgb[i * 3 + 1];
    rgba[i * 4 + 2] = rgb[i * 3 + 2];
    const cx = px - crop.x;
    const cy = py - crop.y;
    let a = 0;
    if (cx >= 0 && cy >= 0 && cx < crop.width && cy < crop.height) {
      a = Math.round(255 / (1 + Math.exp(-logits[cy * crop.width + cx] * 1.5)));
    }
    rgba[i * 4 + 3] = a;
  }
}
await run(['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-i', '-', '-c:v', 'libwebp', '-lossless', '0', '-quality', '86', '-pix_fmt', 'yuva420p', '-y', output], rgba);
console.log(`wrote ${output}`);
