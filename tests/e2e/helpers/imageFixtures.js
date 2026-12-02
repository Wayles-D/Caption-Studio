/**
 * Small test pictures in every format a picker accepts, generated on the
 * fly (nothing binary checked in): solid colours, so a pixel check knows
 * exactly what to expect. Uses the backend's own sharp and ffmpeg-static.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const backendRequire = createRequire(path.join(ROOT, 'backend', 'package.json'));
const sharp = backendRequire('sharp');
const ffmpegPath = backendRequire('ffmpeg-static');

export const COLOURS = { red: [230, 30, 30], green: [30, 200, 60], blue: [30, 60, 230] };

const raw = (rgb, w, h) => {
  const buf = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) buf.set([...rgb, 255], i * 4);
  return { buf, opts: { raw: { width: w, height: h, channels: 4 } } };
};
const solid = (rgb, w, h) => { const r = raw(rgb, w, h); return sharp(r.buf, r.opts); };

/** A 24-bit BMP written by hand (sharp does not write BMP). */
function bmp(rgb, w, h) {
  const row = Math.ceil((w * 3) / 4) * 4;
  const out = Buffer.alloc(54 + row * h);
  out.write('BM', 0, 'latin1');
  out.writeUInt32LE(out.length, 2);
  out.writeUInt32LE(54, 10);
  out.writeUInt32LE(40, 14);
  out.writeInt32LE(w, 18);
  out.writeInt32LE(h, 22);
  out.writeUInt16LE(1, 26);
  out.writeUInt16LE(24, 28);
  out.writeUInt32LE(row * h, 34);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.set([rgb[2], rgb[1], rgb[0]], 54 + y * row + x * 3);
  return out;
}

function ffmpeg(args) {
  const r = spawnSync(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
  if (r.status !== 0) throw new Error(String(r.stderr));
}

const hex = (rgb) => rgb.map((v) => v.toString(16).padStart(2, '0')).join('');

/**
 * Writes the named test picture into a temp folder and returns its path.
 * Stills are `rgb` (red by default), W×H; moving ones step through red →
 * green → blue, `delay` ms each, looping.
 */
export async function makeTestImage(kind, { rgb = COLOURS.red, w = 160, h = 120, delay = 400 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-imgfmt-'));
  const frames = [COLOURS.red, COLOURS.green, COLOURS.blue];
  const file = (ext) => path.join(dir, `test-${kind}.${ext}`);
  switch (kind) {
    case 'png': { const f = file('png'); await solid(rgb, w, h).png().toFile(f); return f; }
    case 'jpeg': { const f = file('jpg'); await solid(rgb, w, h).jpeg().toFile(f); return f; }
    case 'webp': { const f = file('webp'); await solid(rgb, w, h).webp({ lossless: true }).toFile(f); return f; }
    case 'tiff': { const f = file('tiff'); await solid(rgb, w, h).tiff().toFile(f); return f; }
    case 'avif': { const f = file('avif'); await solid(rgb, w, h).avif({ quality: 90 }).toFile(f); return f; }
    case 'bmp': { const f = file('bmp'); fs.writeFileSync(f, bmp(rgb, w, h)); return f; }
    case 'svg': {
      const f = file('svg');
      fs.writeFileSync(f, `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#${hex(rgb)}"/></svg>`);
      return f;
    }
    case 'ico': case 'jp2': {
      const png = file('png');
      await solid(rgb, Math.min(w, 128), Math.min(h, 128)).png().toFile(png);
      const f = file(kind);
      ffmpeg(['-i', png, ...(kind === 'jp2' ? ['-c:v', 'jpeg2000'] : []), f]);
      return f;
    }
    case 'gif-still': { const f = file('gif'); await solid(rgb, w, h).gif().toFile(f); return f; }
    case 'gif': case 'animated-webp': {
      const pngs = await Promise.all(frames.map((c) => solid(c, w, h).png().toBuffer()));
      const anim = sharp(pngs, { join: { animated: true } });
      const f = file(kind === 'gif' ? 'gif' : 'webp');
      await (kind === 'gif' ? anim.gif({ delay: frames.map(() => delay), loop: 0 }) : anim.webp({ delay: frames.map(() => delay), loop: 0, lossless: true })).toFile(f);
      return f;
    }
    case 'apng': {
      const pattern = path.join(dir, 'f%d.png');
      await Promise.all(frames.map((c, i) => solid(c, w, h).png().toFile(path.join(dir, `f${i}.png`))));
      const f = file('png');
      ffmpeg(['-framerate', String(1000 / delay), '-start_number', '0', '-i', pattern, '-plays', '0', '-f', 'apng', f]);
      return f;
    }
    case 'text': { const f = file('txt'); fs.writeFileSync(f, 'not a picture'); return f; }
    case 'fake-png': { const f = file('png'); fs.writeFileSync(f, 'this is not really a png'); return f; }
    default: throw new Error(`unknown test image kind ${kind}`);
  }
}
