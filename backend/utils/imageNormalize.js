/**
 * PICTURES ON ARRIVAL — every uploaded picture is decoded once here and
 * stored in a form BOTH drawing sides read the same way: the browser's
 * preview and the exporter's @napi-rs/canvas (shared/imageLayer.js's
 * drawImageLayer is the one draw for both).
 *
 *   KEPT       PNG, JPEG and WebP stills are stored exactly as uploaded
 *              (a JPEG whose camera rotation is only a tag is turned
 *              upright first — the browser honours the tag, the exporter
 *              would not).
 *   CONVERTED  everything else — HEIC/HEIF (iPhone photos), AVIF, TIFF,
 *              BMP, ICO, SVG (drawn at a sensible size), JPEG 2000, a
 *              still GIF — becomes PNG, which keeps transparency; an opaque
 *              photo format (HEIC/HEIF, AVIF, TIFF, JPEG 2000) becomes a
 *              high-quality JPEG instead, a fraction of the size.
 *   ANIMATED   a moving GIF, WebP or APNG keeps its first frame as the
 *              picture (PNG) and gets a SPRITE SHEET beside it — every frame
 *              on a grid in one PNG, `<id>-frames.png` — plus its timing,
 *              returned with the asset and stored on the layer
 *              (shared/imageLayer.js's normalizeImageAnimation).
 *
 * The client draws the server's file whenever it differs from the one it
 * sent (src/js/components/imageLayers.js's importImageAsset), so the preview
 * and the export always draw the same pixels.
 */
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import sharp from 'sharp';
import heicConvert from 'heic-convert';
import ffmpegPath from 'ffmpeg-static';

// A moving picture's sprite sheet stays a size a browser and the exporter
// decode comfortably: at most this many frames (later ones are dropped),
// pixels, and px on a side — its frames are scaled down to fit.
const MAX_FRAMES = 600;
const MAX_SHEET_PIXELS = 36_000_000;
const MAX_SHEET_SIDE = 8192;
// A vector picture (SVG) is drawn so its longer side is at least this, and
// at most the second (it has no size of its own worth keeping).
const SVG_MIN_SIDE = 1024;
const SVG_MAX_SIDE = 4096;
// Browsers play a GIF frame "as fast as possible" (0-10ms) at 100ms; so do we.
const MIN_FRAME_DELAY_MS = 20;
const FALLBACK_FRAME_DELAY_MS = 100;

const CANNOT_READ = 'That picture could not be opened. It may be damaged, or saved in a form we cannot read. Try saving it as a JPG or PNG and adding it again.';

/** An upload that is not a readable picture — its message is written for the person (server.js sends it as is). */
export class ImageReadError extends Error {
  constructor(message = CANNOT_READ) {
    super(message);
    this.status = 415;
    this.expose = true;
  }
}

// --- Recognising the file by its bytes (never its name) ----------------------------

function readChunks(buf) {
  // PNG chunks up to the image data: enough to find an APNG's acTL and fcTLs.
  const chunks = [];
  let at = 8;
  while (at + 8 <= buf.length) {
    const len = buf.readUInt32BE(at);
    const type = buf.toString('latin1', at + 4, at + 8);
    chunks.push({ type, data: buf.subarray(at + 8, Math.min(buf.length, at + 8 + len)) });
    if (type === 'IEND') break;
    at += 12 + len;
  }
  return chunks;
}

function sniff(buf) {
  const ascii = (from, to) => buf.toString('latin1', from, to);
  if (buf.length >= 8 && buf.readUInt32BE(0) === 0x89504e47) {
    const chunks = readChunks(buf);
    const actl = chunks.find((c) => c.type === 'acTL');
    const idat = chunks.findIndex((c) => c.type === 'IDAT');
    const animated = !!actl && chunks.indexOf(actl) < idat && actl.data.readUInt32BE(0) > 1;
    return animated ? { kind: 'apng', chunks } : { kind: 'png' };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) return { kind: 'jpeg' };
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return { kind: 'webp' };
  if (ascii(0, 3) === 'GIF') return { kind: 'gif' };
  if (ascii(4, 8) === 'ftyp') {
    const brands = [];
    const boxLen = Math.min(buf.length, buf.readUInt32BE(0));
    for (let at = 8; at + 4 <= boxLen; at += 4) brands.push(ascii(at, at + 4));
    if (brands.some((b) => b === 'avif' || b === 'avis')) return { kind: 'avif' };
    if (brands.some((b) => ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1'].includes(b))) return { kind: 'heic' };
    if (brands.some((b) => b === 'jp2 ' || b === 'jpx ' || b === 'jpm ')) return { kind: 'jp2' };
  }
  if (buf.length >= 12 && buf.readUInt32BE(0) === 0x0000000c && ascii(4, 8) === 'jP  ') return { kind: 'jp2' };
  if (buf[0] === 0xff && buf[1] === 0x4f && buf[2] === 0xff && buf[3] === 0x51) return { kind: 'jp2' };
  if (ascii(0, 2) === 'BM') return { kind: 'bmp' };
  if (ascii(0, 4) === 'II*\u0000' || ascii(0, 4) === 'MM\u0000*') return { kind: 'tiff' };
  if (buf.length >= 4 && buf.readUInt16LE(0) === 0 && (buf.readUInt16LE(2) === 1 || buf.readUInt16LE(2) === 2)) return { kind: 'ico' };
  if (/<svg[\s>]/i.test(buf.toString('utf8', 0, Math.min(buf.length, 4096)))) return { kind: 'svg' };
  return { kind: 'unknown' };
}

// --- Decoders -------------------------------------------------------------------------

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, ['-hide_banner', '-loglevel', 'error', ...args]);
    const out = [];
    let err = '';
    proc.stdout.on('data', (d) => out.push(d));
    proc.stderr.on('data', (d) => { err += d.toString(); });
    proc.on('error', reject);
    proc.on('close', (code) => (code === 0 ? resolve(Buffer.concat(out)) : reject(new Error(err.slice(-500) || `ffmpeg exited ${code}`))));
  });
}

/** A still picture as a PNG buffer through ffmpeg — for what the image library cannot read (BMP, ICO, JPEG 2000). */
async function ffmpegStill(filePath) {
  const png = await runFfmpeg(['-i', filePath, '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'png', '-pix_fmt', 'rgba', 'pipe:1']);
  if (!png.length) throw new Error('ffmpeg produced no picture');
  return png;
}

/** The sharp pipeline that decodes this file's still picture (its first frame). */
async function decodeStill(buf, kind, filePath) {
  if (kind === 'heic') {
    try {
      return sharp(Buffer.from(await heicConvert({ buffer: buf, format: 'PNG' })));
    } catch { /* not HEVC after all — the generic readers below may know it */ }
  }
  if (kind === 'svg') {
    const meta = await sharp(buf).metadata();
    const side = Math.max(meta.width || 0, meta.height || 0) || SVG_MIN_SIDE;
    const target = Math.min(SVG_MAX_SIDE, Math.max(SVG_MIN_SIDE, side));
    return sharp(buf, { density: Math.min(2400, Math.max(1, (72 * target) / side)) });
  }
  if (kind !== 'bmp' && kind !== 'ico' && kind !== 'jp2') {
    try {
      const s = sharp(buf);
      await s.clone().resize(32).toBuffer(); // a real decode, not just the header
      return s;
    } catch { /* fall through to ffmpeg */ }
  }
  return sharp(await ffmpegStill(filePath));
}

/** A moving picture's frames (RGBA, composed — each frame as it is SEEN) and their delays in ms. */
async function decodeFrames(buf, kind, chunks, filePath) {
  if (kind === 'gif' || kind === 'webp') {
    const meta = await sharp(buf, { animated: true }).metadata();
    const pages = meta.pages || 1;
    if (pages < 2) return null;
    const { data, info } = await sharp(buf, { animated: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const width = info.width;
    const height = meta.pageHeight || Math.round(info.height / pages);
    const frameBytes = width * height * 4;
    const count = Math.min(pages, MAX_FRAMES, Math.floor(data.length / frameBytes));
    const frames = Array.from({ length: count }, (_, i) => data.subarray(i * frameBytes, (i + 1) * frameBytes));
    return { frames, width, height, delays: frames.map((_, i) => meta.delay?.[i]) };
  }
  if (kind === 'apng') {
    const ihdr = chunks.find((c) => c.type === 'IHDR');
    const width = ihdr.data.readUInt32BE(0);
    const height = ihdr.data.readUInt32BE(4);
    // Each frame's delay from its fcTL (a fraction of a second); ffmpeg
    // composes the frames themselves (blend and dispose ops included).
    const delays = chunks.filter((c) => c.type === 'fcTL' && c.data.length >= 24).map((c) => {
      const num = c.data.readUInt16BE(20);
      const den = c.data.readUInt16BE(22) || 100;
      return (num / den) * 1000;
    });
    const data = await runFfmpeg(['-i', filePath, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1']);
    const frameBytes = width * height * 4;
    const count = Math.min(MAX_FRAMES, Math.floor(data.length / frameBytes));
    if (count < 2) return null;
    const frames = Array.from({ length: count }, (_, i) => data.subarray(i * frameBytes, (i + 1) * frameBytes));
    return { frames, width, height, delays: frames.map((_, i) => delays[i]) };
  }
  return null;
}

const frameDelay = (ms) => {
  const v = Number(ms);
  if (!Number.isFinite(v) || v <= 10) return FALLBACK_FRAME_DELAY_MS;
  return Math.max(MIN_FRAME_DELAY_MS, Math.round(v));
};

/** Every frame on one grid, scaled to fit the sheet limits. */
async function buildSpriteSheet({ frames, width, height }) {
  const n = frames.length;
  const columns = Math.ceil(Math.sqrt(n));
  const rows = Math.ceil(n / columns);
  const scale = Math.min(1,
    Math.sqrt(MAX_SHEET_PIXELS / (n * width * height)),
    MAX_SHEET_SIDE / (columns * width),
    MAX_SHEET_SIDE / (rows * height));
  const fw = Math.max(1, Math.floor(width * scale));
  const fh = Math.max(1, Math.floor(height * scale));
  const sheetW = columns * fw;
  const sheet = Buffer.alloc(sheetW * rows * fh * 4);
  for (let i = 0; i < n; i++) {
    const frame = scale < 1
      ? await sharp(frames[i], { raw: { width, height, channels: 4 } }).resize(fw, fh, { fit: 'fill' }).raw().toBuffer()
      : frames[i];
    const ox = (i % columns) * fw;
    const oy = Math.floor(i / columns) * fh;
    for (let y = 0; y < fh; y++) {
      frame.copy(sheet, ((oy + y) * sheetW + ox) * 4, y * fw * 4, (y + 1) * fw * 4);
    }
  }
  const png = await sharp(sheet, { raw: { width: sheetW, height: rows * fh, channels: 4 } }).png({ compressionLevel: 6 }).toBuffer();
  return { png, columns, frameWidth: fw, frameHeight: fh };
}

// --- The one entry point ----------------------------------------------------------------

const PHOTO_KINDS = new Set(['heic', 'avif', 'tiff', 'jp2']);
const KEPT_EXT = { png: '.png', jpeg: '.jpg', webp: '.webp' };

/**
 * Decodes the uploaded file at `tempPath` (in the images directory) and
 * stores the picture the drawing code will use, beside it. The temporary
 * upload is removed unless it IS the stored picture.
 *
 * @returns {Promise<{assetId:string, width:number, height:number, converted:boolean, format:string, animation:object|null}>}
 *   `converted` — the stored picture is not the file that was sent, so the
 *   client must draw the server's copy. `animation` — a moving picture's
 *   sprite sheet asset and timing (shared/imageLayer.js's layer.animation).
 * @throws {ImageReadError} When it is not a picture anything here can read.
 */
export async function normalizeUploadedImage(tempPath) {
  const dir = path.dirname(tempPath);
  const id = path.parse(tempPath).name;
  const buf = await fs.promises.readFile(tempPath);
  const { kind, chunks } = sniff(buf);
  const store = async (name, data) => { await fs.promises.writeFile(path.join(dir, name), data); return name; };
  const dropTemp = () => fs.promises.unlink(tempPath).catch(() => {});

  try {
    // 1. Moving pictures: the first frame as the picture, every frame on a sheet.
    const animated = (kind === 'gif' || kind === 'webp' || kind === 'apng') ? await decodeFrames(buf, kind, chunks, tempPath) : null;
    if (animated) {
      const { width, height, frames } = animated;
      const sheet = await buildSpriteSheet(animated);
      const assetId = await store(`${id}.png`, await sharp(frames[0], { raw: { width, height, channels: 4 } }).png().toBuffer());
      const sheetId = await store(`${id}-frames.png`, sheet.png);
      if (path.basename(tempPath) !== assetId) await dropTemp();
      return {
        assetId, width, height, converted: true, format: kind,
        animation: {
          assetId: sheetId, frameCount: frames.length, columns: sheet.columns,
          frameWidth: sheet.frameWidth, frameHeight: sheet.frameHeight,
          delays: animated.delays.map(frameDelay)
        }
      };
    }

    // 2. Stills both sides already draw: kept as sent (upright).
    const still = await decodeStill(buf, kind, tempPath);
    const meta = await still.metadata();
    if (KEPT_EXT[kind]) {
      const name = `${id}${KEPT_EXT[kind]}`;
      const upright = kind === 'jpeg' && (meta.orientation || 1) > 1;
      if (upright) {
        const out = await still.rotate().jpeg({ quality: 92 }).toBuffer({ resolveWithObject: true });
        await store(name, out.data);
        if (path.basename(tempPath) !== name) await dropTemp();
        return { assetId: name, width: out.info.width, height: out.info.height, converted: true, format: kind, animation: null };
      }
      if (path.basename(tempPath) !== name) await fs.promises.rename(tempPath, path.join(dir, name));
      return { assetId: name, width: meta.width, height: meta.height, converted: false, format: kind, animation: null };
    }

    // 3. Everything else: PNG (keeps transparency), or JPEG for an opaque photo.
    const upright = still.rotate();
    const { isOpaque } = await upright.clone().stats();
    const asJpeg = PHOTO_KINDS.has(kind) && isOpaque;
    const out = asJpeg
      ? await upright.jpeg({ quality: 92 }).toBuffer({ resolveWithObject: true })
      : await upright.png({ compressionLevel: 6 }).toBuffer({ resolveWithObject: true });
    const assetId = await store(`${id}${asJpeg ? '.jpg' : '.png'}`, out.data);
    if (path.basename(tempPath) !== assetId) await dropTemp();
    return { assetId, width: out.info.width, height: out.info.height, converted: true, format: kind, animation: null };
  } catch (err) {
    await dropTemp();
    if (err instanceof ImageReadError) throw err;
    console.warn(`[ImageUpload] Could not read an uploaded ${kind} picture: ${err.message}`);
    throw new ImageReadError();
  }
}
