/**
 * THE FILE'S OWN CLOCK FOR ITS SOUND (V2.9.79) — the one filter every reading
 * of a video's sound goes through, so all of them agree on when a sound is.
 *
 * A file's sound is laid out by its timestamps, and those are what the
 * export plays by: a phone's sound often starts a little after its picture, and a
 * hiccup while recording leaves a stretch the timestamps skip (seen on a
 * user's capture: one packet at 1.28 s stamped 0.336 s long, holding 21 ms
 * of sound). Reading the samples one after another instead runs early by all
 * of that from then on — there, 0.38 s for the rest of the video.
 *
 * `aresample=async=1000:first_pts=0` puts sample n at the file's moment n / rate:
 * silence up to the first timestamp and in any stretch the timestamps skip.
 * A recorder whose sound clock runs a little fast or slow (seen on a user's
 * .mov: 0.3 s over 3.5 minutes) is stretched to the timestamps smoothly, up to
 * 1000 samples a second (inaudible), instead of being left to drift until a
 * 0.1 s chunk of real sound is thrown away or silence put in to catch up —
 * which async=1 (the setting before V2.9.79) did: real dropouts in an export.
 * Used by the transcription audio (word times), the loudness pause
 * detection reads, the export's sound, the sound the editor analyses for
 * beats and sound-driven motion, and the editing proxy's sound. The browser
 * itself plays samples one after another, so a video whose sound strays gets
 * a proxy whose sound is on this clock (proxyVideo.js).
 */
import { spawn } from 'child_process';
import ffmpegPath from 'ffmpeg-static';

export const ON_FILE_CLOCK = 'aresample=async=1000:first_pts=0';

/**
 * Further than this apart, the editor's player and the file's clock are
 * heard to disagree: about one frame of video.
 */
export const SOUND_CLOCK_TOLERANCE = 0.04;

/**
 * How far, at most, the file's sound samples (one after another, from its
 * first timestamp — how a browser plays them, measured in Chrome) stray from
 * its timestamps (V2.9.79), in seconds: 0 for a sound that agrees, a hiccup's
 * length where samples are missing, a drift's worst. One decode of the sound
 * only, no picture. Resolves 0 when the file has no sound.
 */
export function soundClockStray(inputPath) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-i', inputPath, '-vn', '-map', '0:a:0?', '-f', 'framemd5', '-']);
    let tb = null, first = null, played = 0, worst = 0, carry = '';
    const line = (l) => {
      if (l.startsWith('#tb')) { const m = l.match(/(\d+)\/(\d+)/); if (m) tb = +m[1] / +m[2]; return; }
      if (!l || l.startsWith('#') || tb == null) return;
      const f = l.split(',').map((x) => x.trim());
      const pts = +f[2] * tb, dur = +f[3] * tb;
      if (!Number.isFinite(pts) || !Number.isFinite(dur)) return;
      if (first == null) first = pts;
      worst = Math.max(worst, Math.abs(pts - (first + played)));
      played += dur;
    };
    proc.stdout.on('data', (d) => { const parts = (carry + d.toString()).split('\n'); carry = parts.pop(); parts.forEach(line); });
    let tail = '';
    proc.stderr.on('data', (d) => { tail = (tail + d.toString()).slice(-1000); });
    proc.on('error', reject);
    proc.on('close', (code) => {
      line(carry);
      return code === 0 ? resolve(+worst.toFixed(4)) : reject(new Error(`ffmpeg exited ${code}: ${tail.slice(-300)}`));
    });
  });
}
