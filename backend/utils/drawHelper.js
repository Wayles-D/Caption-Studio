/**
 * One drawing helper (drawHelpers.js starts these): told a run of layers or a caption track, then
 * frame after frame of it to draw and save, with the exporter's own painter.
 * Ends with the server.
 */
import { loadImageSources } from './imageAssets.js';
import { createFrameWriter } from './frameCanvas.js';
import { createRunPainter, createCaptionPainter } from './graphicsFrameGenerator.js';

const frames = createFrameWriter({ concurrency: 2 });
const pictures = new Map();
let painter = null;
let work = Promise.resolve();

async function open(task) {
  if (task.captions) { painter = createCaptionPainter(task); return; }
  const missing = task.pictureIds.filter((id) => !pictures.has(id));
  (await loadImageSources(missing.map((assetId) => ({ assetId })))).forEach((img, id) => pictures.set(id, img));
  if (!task.pictureIds.every((id) => pictures.has(id))) throw new Error('a picture could not be read');
  painter = await createRunPainter({ ...task, imageSources: pictures });
}

async function draw(run, shots) {
  for (const shot of shots) {
    const canvas = await frames.canvas(painter.canvasWidth, painter.canvasHeight);
    await painter.paint(canvas, shot);
    frames.write(canvas, shot.file).then((saved) => { if (saved) process.send?.({ run, drawn: shot.index }); });
  }
}

process.on('message', (m) => {
  work = work.then(() => (m.task ? open(m.task) : draw(m.run, m.shots)))
    .catch((err) => { process.send?.({ failed: err.message }); return new Promise(() => {}); });
});
process.on('disconnect', () => process.exit(0));
