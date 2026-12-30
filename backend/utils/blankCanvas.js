/**
 * AN EMPTY CANVAS (V2.9.91): a plain black, silent video of the shape and
 * length asked for, so a project can start from a script and pictures with no
 * video at all. It then goes through the app like any other video.
 */
import { spawn } from 'child_process';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import ffmpegPath from 'ffmpeg-static';

/** The shapes on offer: nothing else is made, so nobody can ask the server for a giant. */
const SIZES = new Set(['1920x1080', '1080x1920', '1080x1080', '1080x1350']);
const MAX_SECONDS = 180;

/** Ones made since the server started: the last few shapes and lengths, about a megabyte each. */
const made = new Map();

const run = (args) => new Promise((resolve, reject) => {
  const proc = spawn(ffmpegPath, ['-v', 'error', '-y', ...args]); let said = '';
  proc.stderr.on('data', (d) => { said += d; });
  proc.on('error', reject);
  proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(said.trim() || `ffmpeg ended with ${code}`))));
});

/** Two seconds are drawn, then repeated without drawing again: quick however long it is. */
async function makeBlank(size, seconds) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'blank-'));
  try {
    const piece = path.join(dir, 'piece.mp4'); const whole = path.join(dir, 'whole.mp4');
    await run(['-f', 'lavfi', '-i', `color=c=black:s=${size}:r=30`, '-t', '2', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '30', '-g', '30', '-pix_fmt', 'yuv420p', piece]);
    await run(['-stream_loop', '-1', '-i', piece, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', String(seconds), '-c:v', 'copy', '-c:a', 'aac', '-b:a', '64k', '-movflags', '+faststart', whole]);
    return await fs.readFile(whole);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
}

export function blankCanvas(req, res) {
  const size = `${req.body?.width}x${req.body?.height}`; const seconds = Number(req.body?.seconds);
  if (!SIZES.has(size) || !(seconds >= 1 && seconds <= MAX_SECONDS)) return res.status(400).json({ error: 'That canvas size or length is not one we make.' });
  const send = (video) => { if (!res.headersSent && !res.destroyed) res.type('video/mp4').send(video); };
  const key = `${size}/${seconds}`;
  if (made.has(key)) { send(made.get(key)); return undefined; }
  makeBlank(size, seconds).then((video) => { if (made.size >= 8) made.delete(made.keys().next().value); made.set(key, video); send(video); }).catch((err) => {
    console.warn('[Blank canvas]', err.message);
    if (!res.headersSent) res.status(500).json({ error: 'The empty canvas could not be made. Please try again.' });
  });
  return undefined;
}
