/**
 * SCENE CLIPS (b-roll, shared/scene.js) — where they are stored, how a
 * client-supplied asset id becomes a path safely, and turning whatever was
 * uploaded into one file every browser plays and the exporter reads.
 *
 * The same arrangement as pictures (imageAssets.js): a directory of its own,
 * UUID names, never the user's. Every clip is re-encoded on upload to H.264
 * MP4, no sound, at most 1920 px on its long side and MAX_CLIP_SECONDS long:
 * the editor plays exactly the frames the exporter draws, a phone's HEVC or a
 * 4K clip plays in any browser, and the file stays small enough to keep on
 * the device for reopening the project.
 */
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { v4 as uuidv4 } from 'uuid';
import ffmpegPath from 'ffmpeg-static';
import { probeVideo } from './proxyVideo.js';
import { MAX_CLIP_SECONDS } from '../../shared/uploadLimits.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const CLIP_UPLOADS_DIR = process.env.CLIP_UPLOADS_DIR || path.join(__dirname, '..', 'clips');
if (!fs.existsSync(CLIP_UPLOADS_DIR)) fs.mkdirSync(CLIP_UPLOADS_DIR, { recursive: true });

/** A stored clip's id: a bare UUID file name, always .mp4. */
export const CLIP_ASSET_ID = /^[A-Za-z0-9_-]+\.mp4$/;

/** The file for a clip id, or null — validated, and kept inside the clips directory. */
export function resolveClipAssetPath(assetId) {
  if (typeof assetId !== 'string' || !CLIP_ASSET_ID.test(assetId)) return null;
  const filePath = path.join(CLIP_UPLOADS_DIR, assetId);
  if (path.dirname(path.resolve(filePath)) !== path.resolve(CLIP_UPLOADS_DIR)) return null;
  return fs.existsSync(filePath) ? filePath : null;
}

/** A clip the server could not read — its message is for the person. */
export class ClipReadError extends Error {
  constructor(message, status = 415) {
    super(message);
    this.status = status;
  }
}

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, args);
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr = (stderr + d.toString()).slice(-4000); });
    proc.on('error', reject);
    proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}: ${stderr}`))));
  });
}

/**
 * Re-encodes an uploaded clip (removing the upload either way) and returns
 * what the editor stores: { assetId, width, height, duration, trimmed }.
 */
export async function normalizeUploadedClip(uploadPath) {
  const assetId = `${uuidv4()}.mp4`;
  const target = path.join(CLIP_UPLOADS_DIR, assetId);
  try {
    let info;
    try {
      info = await probeVideo(uploadPath);
    } catch {
      throw new ClipReadError('That file could not be read as a video. Try another clip, such as an MP4 or MOV.');
    }
    await runFfmpeg([
      '-y', '-hide_banner', '-loglevel', 'error',
      '-i', uploadPath,
      '-t', String(MAX_CLIP_SECONDS),
      '-an',
      // Fit inside 1920 px (rotation is applied by ffmpeg), even sizes for H.264.
      '-vf', "scale=w='min(1920,iw)':h='min(1920,ih)':force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p",
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22',
      '-movflags', '+faststart',
      target
    ]);
    const out = await probeVideo(target);
    return {
      assetId,
      width: out.width,
      height: out.height,
      duration: out.duration,
      trimmed: Number(info.duration) > MAX_CLIP_SECONDS + 0.05
    };
  } catch (err) {
    try { if (fs.existsSync(target)) fs.unlinkSync(target); } catch { /* best effort */ }
    throw err;
  } finally {
    try { if (fs.existsSync(uploadPath)) fs.unlinkSync(uploadPath); } catch { /* best effort */ }
  }
}
