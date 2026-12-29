/**
 * THE PICTURES OF 3D THINGS (V2.9.121). This server has no graphics chip, so
 * the person's own device draws them (src/js/components/solidBake.js) and
 * sends one file: the layout, then a video with colour on one half and
 * see-through-ness on the other, or plain pictures. It is taken apart once,
 * into one squeezed picture a file, and named after its own contents: nobody
 * can put their pictures under someone else's name.
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import zlib from 'zlib';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import ffmpegPath from 'ffmpeg-static';

const DIR = process.env.SOLID_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'solids');
const ID = /^[a-f0-9]{64}$/;
const MOST_SIDE = 2048;
const MOST_PICTURES = 3600;
const MOST_PIXELS = 3e9;
const KEEP_MS = 24 * 3600 * 1000;

const dirOf = (id) => (typeof id === 'string' && ID.test(id) ? path.join(DIR, id) : null);
const infoOf = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'info.json'), 'utf8')); } catch { return null; } };
export function hasSolid(id) {
  const dir = dirOf(id); const info = dir && infoOf(dir);
  if (!info) return false;
  const now = new Date(); try { fs.utimesSync(dir, now, now); } catch { /* being cleared: the export says so */ }
  return true;
}

/** Lets go of pictures nobody has used for a day. */
export function clearOldSolids(now = Date.now()) {
  let names = []; try { names = fs.readdirSync(DIR); } catch { return; }
  names.forEach((name) => { const f = path.join(DIR, name); try { if (now - fs.statSync(f).mtimeMs > KEEP_MS) fs.rmSync(f, { recursive: true, force: true }); } catch { /* gone */ } });
}

const bad = (message) => Object.assign(new Error(message), { status: 400 });
const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const keep = (dir, i, rgba) => fs.promises.writeFile(path.join(dir, `${i}.z`), zlib.deflateSync(rgba, { level: 1 }));

function unpackVideo(file, head, dir) {
  const { w, h, across, count } = head; const size = w * h * 4;
  const cut = (x, y) => `crop=${w}:${h}:${x}:${y}`;
  // Colour in the way the file says it was written; the other half's brightness is how solid each pixel is.
  const graph = `[0:v]split[a][b];[a]${cut(0, 0)},scale=out_range=pc,format=gbrp[c];[b]${across ? cut(w, 0) : cut(0, h)},scale=out_range=pc,format=gray[m];[c][m]alphamerge,format=rgba`;
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, ['-v', 'error', '-f', 'mp4', '-i', file, '-filter_complex', graph, '-fps_mode', 'passthrough', '-frames:v', String(count), '-f', 'rawvideo', '-'], { stdio: ['ignore', 'pipe', 'pipe'] });
    let frame = Buffer.allocUnsafe(size); let filled = 0; let n = 0; let said = ''; const timer = setTimeout(() => proc.kill('SIGKILL'), 5 * 60000);
    proc.stderr.on('data', (d) => { said = (said + d).slice(-600); });
    const work = (async () => {
      for await (const chunk of proc.stdout) {
        let at = 0;
        while (at < chunk.length) { const take = Math.min(size - filled, chunk.length - at); chunk.copy(frame, filled, at, at + take); filled += take; at += take; if (filled === size) { await keep(dir, n, frame); n += 1; filled = 0; frame = Buffer.allocUnsafe(size); } }
      }
    })();
    proc.on('error', reject);
    proc.on('close', (code) => { clearTimeout(timer); work.then(() => { if (code !== 0 || n !== count) reject(bad(`The 3D video could not be read (${n} of ${count} pictures). ${said}`)); else resolve(); }, reject); });
  });
}

/** Stores what a device sent. Resolves its id; throws { status: 400 } for anything that is not what it says. */
export async function storeSolid(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 8) throw bad('Nothing was sent.');
  const id = crypto.createHash('sha256').update(bytes).digest('hex');
  if (hasSolid(id)) return id;
  const n = bytes.readUInt32BE(0); let head = null;
  if (n > 0 && n < 200000 && 4 + n < bytes.length) try { head = JSON.parse(bytes.subarray(4, 4 + n).toString('utf8')); } catch { /* said below */ }
  if (!head || !whole(head.w, 2, MOST_SIDE) || !whole(head.h, 2, MOST_SIDE) || !whole(head.count, 1, MOST_PICTURES) || !['video', 'png'].includes(head.kind)) throw bad('The 3D pictures were not in a form this server knows.');
  if (head.w * head.h * head.count > MOST_PIXELS) throw bad('That 3D is too long to export at this size. Make its motion shorter, or cut it into two.');
  clearOldSolids();
  const own = path.join(DIR, `new-${crypto.randomUUID()}`); fs.mkdirSync(own, { recursive: true });
  try {
    const rest = bytes.subarray(4 + n);
    if (head.kind === 'video') { const file = path.join(own, 'in.mp4'); await fs.promises.writeFile(file, rest); await unpackVideo(file, head, own); await fs.promises.rm(file); }
    else {
      if (!Array.isArray(head.sizes) || head.sizes.length !== head.count || !head.sizes.every((s) => whole(s, 1, 1e8))) throw bad('The 3D pictures were not in a form this server knows.');
      let at = 0;
      for (let i = 0; i < head.count; i++) {
        const png = rest.subarray(at, at + head.sizes[i]); at += head.sizes[i];
        // Its size is read before it is opened: a small file can hold a huge picture.
        if (png.length < 24 || png.readUInt32BE(12) !== 0x49484452 || png.readUInt32BE(16) !== head.w || png.readUInt32BE(20) !== head.h) throw bad('A 3D picture could not be read.');
        const img = await loadImage(Buffer.from(png)).catch(() => { throw bad('A 3D picture could not be read.'); });
        const c = createCanvas(head.w, head.h).getContext('2d'); c.drawImage(img, 0, 0); await keep(own, i, Buffer.from(c.getImageData(0, 0, head.w, head.h).data.buffer));
      }
    }
    fs.writeFileSync(path.join(own, 'info.json'), JSON.stringify({ w: head.w, h: head.h, count: head.count }));
    try { fs.renameSync(own, dirOf(id)); } catch (err) { if (!hasSolid(id)) throw err; fs.rmSync(own, { recursive: true, force: true }); }
    return id;
  } catch (err) { fs.rmSync(own, { recursive: true, force: true }); throw err; }
}

const KEPT = 6;
/**
 * sources.solid for the export's drawing: the picture of a part at a moment.
 * A part whose pictures are missing stops the export with the reason; a video
 * quietly without them would be worse.
 */
export function solidReader(frames) {
  const kept = new Map(); const infos = new Map();
  return (layer) => (ask) => {
    const f = frames?.[`${layer.id}/${ask.id}`]; const dir = f && dirOf(f.id);
    if (dir && !infos.has(f.id)) infos.set(f.id, infoOf(dir));
    const info = dir && infos.get(f.id);
    if (!info || !Array.isArray(f.pictures) || !(f.fps > 0) || !(f.w > 0) || !(f.h > 0)) throw new Error('The 3D in this project was not sent with it. Export again.');
    const at = Math.round((layer.start + ask.at.scene) * f.fps) - f.first; const i = f.pictures[Math.max(0, Math.min(f.pictures.length - 1, at))];
    if (!whole(i, 0, info.count - 1)) return null;
    const key = `${f.id}/${i}`; let image = kept.get(key);
    if (!image) {
      const rgba = zlib.inflateSync(fs.readFileSync(path.join(dir, `${i}.z`)), { maxOutputLength: info.w * info.h * 4 });
      image = createCanvas(info.w, info.h); const c = image.getContext('2d'); const data = c.createImageData(info.w, info.h); data.data.set(rgba); c.putImageData(data, 0, 0);
      kept.set(key, image); if (kept.size > KEPT) kept.delete(kept.keys().next().value);
    }
    return { image, w: f.w, h: f.h };
  };
}
