/**
 * LINING UP A SEPARATE MIC RECORDING (V2.9.128) — the camera and the mic were
 * started at different moments, on different devices; both heard the same
 * voice. Found from the sound itself, with no clap needed:
 *
 *   1. ROUGHLY: how the loudness of each part of the voice rises and falls,
 *      100 times a second, is compared at every possible shift. Rises and
 *      falls survive a cheap camera mic across the room; the waveform doesn't.
 *   2. EXACTLY: at places spread over the shared stretch, the two waveforms
 *      are matched to a fraction of a millisecond (each pitch counted the
 *      same, so the room's colour does not matter).
 *   3. DRIFT: two devices' clocks run a hair apart (a few hundredths of a
 *      second over ten minutes). The places give a straight line; its slope
 *      is the drift.
 *
 * `sure` is false when no shift stands out: a recording of something else.
 */
import { makeFft } from './fft.js';
import { ON_FILE_CLOCK } from './soundClock.js';
import { readSound } from './voicePolish.js';

const RATE = 16000;
const HOP = 160; // 10 ms
const SIZE = 512;
const EDGES = [150, 400, 800, 1600, 3200, 6000];
const PLACE = 32768; // ~2 s of sound compared at each place

async function decode(file) {
  const blocks = [];
  let length = 0;
  for await (const block of readSound(['-loglevel', 'error', '-i', file, '-vn', '-map', '0:a:0', '-af', ON_FILE_CLOCK], 1, RATE)) {
    const small = new Int16Array(block.length);
    for (let i = 0; i < block.length; i++) small[i] = Math.max(-32768, Math.min(32767, Math.round(block[i] * 32767)));
    blocks.push(small);
    length += block.length;
  }
  const all = new Int16Array(length);
  let at = 0;
  for (const b of blocks) { all.set(b, at); at += b.length; }
  return all;
}

/** Per band, how much louder this moment is than the one before (falls count for half). */
function rises(sound) {
  const fft = makeFft(SIZE);
  const count = Math.max(0, Math.floor((sound.length - SIZE) / HOP) + 1);
  const bands = EDGES.slice(0, -1).map((lo, i) => [Math.round((lo * SIZE) / RATE), Math.round((EDGES[i + 1] * SIZE) / RATE)]);
  const out = bands.map(() => new Float32Array(count));
  const re = new Float64Array(SIZE);
  const im = new Float64Array(SIZE);
  const last = bands.map(() => null);
  for (let f = 0; f < count; f++) {
    for (let i = 0; i < SIZE; i++) { re[i] = sound[f * HOP + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE)); im[i] = 0; }
    fft.forward(re, im);
    bands.forEach(([lo, hi], b) => {
      let p = 0;
      for (let k = lo; k < hi; k++) p += re[k] * re[k] + im[k] * im[k];
      const level = Math.log10(p + 1e4);
      const d = last[b] === null ? 0 : level - last[b];
      out[b][f] = Math.max(-0.6, Math.min(1.2, d > 0 ? d : d * 0.5));
      // Against a slow running level: a rise over ~30 ms, not one jump.
      last[b] = last[b] === null ? level : last[b] * 0.7 + level * 0.3;
    });
  }
  out.forEach((row) => {
    let mean = 0;
    for (const v of row) mean += v;
    mean /= row.length || 1;
    let power = 0;
    for (let i = 0; i < row.length; i++) { row[i] -= mean; power += row[i] * row[i]; }
    const scale = 1 / Math.sqrt(power / (row.length || 1) + 1e-12);
    for (let i = 0; i < row.length; i++) row[i] *= scale;
  });
  return out;
}

/** The shift (in 10 ms steps: mic step = video step + shift) that fits best, and how far it stands out. */
function roughShift(video, mic) {
  const nv = video[0].length;
  const nm = mic[0].length;
  let size = 1;
  while (size < nv + nm) size *= 2;
  const fft = makeFft(size);
  const total = new Float64Array(size);
  for (let b = 0; b < video.length; b++) {
    const ar = new Float64Array(size); const ai = new Float64Array(size);
    const br = new Float64Array(size); const bi = new Float64Array(size);
    ar.set(mic[b]); br.set(video[b]);
    fft.forward(ar, ai);
    fft.forward(br, bi);
    for (let i = 0; i < size; i++) {
      const r = ar[i] * br[i] + ai[i] * bi[i];
      const m = ai[i] * br[i] - ar[i] * bi[i];
      ar[i] = r; ai[i] = m;
    }
    fft.inverse(ar, ai);
    for (let i = 0; i < size; i++) total[i] += ar[i];
  }
  // Every shift that leaves at least 1.5 s shared (or most of a short one), judged by how much is shared.
  const least = Math.min(150, Math.floor(Math.min(nv, nm) * 0.6));
  const score = (s) => {
    const shared = Math.min(nv, nm - s) - Math.max(0, -s);
    return shared < least ? -Infinity : total[s < 0 ? s + size : s] / Math.sqrt(shared * video.length);
  };
  let best = 0;
  let top = -Infinity;
  for (let s = -(nv - 1); s < nm; s++) { const v = score(s); if (v > top) { top = v; best = s; } }
  let next = 0;
  let sum = 0;
  let count = 0;
  for (let s = -(nv - 1); s < nm; s++) {
    const v = score(s);
    if (v === -Infinity || Math.abs(s - best) < 30) continue;
    if (v > next) next = v;
    sum += v * v;
    count += 1;
  }
  const spread = Math.sqrt(sum / Math.max(1, count)) || 1;
  return { shift: best, height: top / spread, lead: top / Math.max(next, 1e-9) };
}

const PLACE_FFT = makeFft(PLACE * 2);

/** Around `guess` seconds, the exact shift (mic − video) at video sample `at`; null when it cannot tell. */
function exactShift(video, mic, at, guess, reach) {
  const size = PLACE * 2;
  const from = at + Math.round(guess * RATE);
  const ar = new Float64Array(size); const ai = new Float64Array(size);
  const br = new Float64Array(size); const bi = new Float64Array(size);
  let pa = 0;
  let pb = 0;
  for (let i = 0; i < PLACE; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / PLACE);
    ar[i] = (mic[from + i] || 0) * w;
    br[i] = (video[at + i] || 0) * w;
    pa += ar[i] * ar[i];
    pb += br[i] * br[i];
  }
  if (pa / PLACE < 400 || pb / PLACE < 100) return null; // nothing said here
  PLACE_FFT.forward(ar, ai);
  PLACE_FFT.forward(br, bi);
  const lo = Math.round((120 * size) / RATE);
  const hi = Math.round((5000 * size) / RATE);
  for (let i = 0; i < size; i++) {
    const k = i <= size / 2 ? i : size - i;
    if (k < lo || k > hi) { ar[i] = 0; ai[i] = 0; continue; }
    const r = ar[i] * br[i] + ai[i] * bi[i];
    const m = ai[i] * br[i] - ar[i] * bi[i];
    const w = Math.hypot(r, m) ** 0.8 + 1e-9;
    ar[i] = r / w; ai[i] = m / w;
  }
  PLACE_FFT.inverse(ar, ai);
  const most = Math.round(reach * RATE);
  let best = 0;
  let top = 0;
  let power = 0;
  // A mic can be wired upside down: the match is as good either way up.
  for (let s = -most; s <= most; s++) {
    const v = Math.abs(ar[s < 0 ? s + size : s]);
    power += v * v;
    if (v > top) { top = v; best = s; }
  }
  const clear = top / Math.sqrt(power / (2 * most + 1));
  const y = (s) => Math.abs(ar[s < 0 ? s + size : s]);
  const bend = y(best - 1) - 2 * y(best) + y(best + 1);
  const part = bend < 0 ? (0.5 * (y(best - 1) - y(best + 1))) / bend : 0;
  return { shift: Math.round(guess * RATE) / RATE + (best + part) / RATE, clear };
}

const median = (list) => { const s = [...list].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

/**
 * Where a mic recording belongs on a video.
 * @returns {Promise<{sure: boolean, offset: number, drift: number, videoSeconds: number, micSeconds: number, places: number}>}
 *   a moment t of the video is the moment offset + t × (1 + drift) of the recording.
 */
export async function lineUpMic(videoFile, micFile) {
  const [video, mic] = await Promise.all([decode(videoFile), decode(micFile)]);
  const videoSeconds = video.length / RATE;
  const micSeconds = mic.length / RATE;
  const none = { sure: false, offset: 0, drift: 0, videoSeconds, micSeconds, places: 0 };
  if (videoSeconds < 1 || micSeconds < 1) return none;
  const rough = roughShift(rises(video), rises(mic));
  const guess = (rough.shift * HOP) / RATE;

  // Places over the shared stretch, up to 60, each its own match.
  const start = Math.max(0, -guess);
  const end = Math.min(videoSeconds, micSeconds - guess) - PLACE / RATE;
  const count = Math.max(1, Math.min(60, Math.floor((end - start) / 1.5)));
  const found = [];
  // Long recordings may have drifted apart by the ends: look a little wider.
  const reach = 0.06 + Math.min(0.3, Math.max(0, end - start) * 0.0001);
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? Math.max(start, 0) : start + ((end - start) * i) / (count - 1);
    const hit = exactShift(video, mic, Math.max(0, Math.round(t * RATE)), guess, reach);
    if (hit && hit.clear > 6) found.push({ t: t + PLACE / RATE / 2, shift: hit.shift });
  }
  let offset = guess;
  let drift = 0;
  let kept = [];
  if (found.length) {
    // The line most places agree on (a few always land on an echo), then the best line through those.
    let best = { votes: -1 };
    for (let a = 0; a < found.length; a++) {
      for (let b = a; b < found.length; b++) {
        const gap = found[b].t - found[a].t;
        const slope = a === b || gap < 20 ? 0 : (found[b].shift - found[a].shift) / gap;
        if (Math.abs(slope) > 0.0005) continue;
        const base = found[a].shift - slope * found[a].t;
        const votes = found.filter((p) => Math.abs(base + slope * p.t - p.shift) < 0.0015).length - (slope ? 0.5 : 0);
        if (votes > best.votes) best = { votes, slope, base };
      }
    }
    kept = found.filter((p) => Math.abs(best.base + best.slope * p.t - p.shift) < 0.002);
    const span = kept.length ? kept[kept.length - 1].t - kept[0].t : 0;
    if (kept.length >= 5 && span > 30) {
      const mt = kept.reduce((s, p) => s + p.t, 0) / kept.length;
      const ms = kept.reduce((s, p) => s + p.shift, 0) / kept.length;
      const up = kept.reduce((s, p) => s + (p.t - mt) * (p.shift - ms), 0);
      const down = kept.reduce((s, p) => s + (p.t - mt) ** 2, 0);
      drift = up / down;
      offset = ms - drift * mt;
    } else if (kept.length) offset = median(kept.map((p) => p.shift));
  }
  const agree = found.length ? kept.length / found.length : 0;
  const sure = (kept.length >= 3 && agree >= 0.5 && rough.height > 5) || (rough.height > 9 && rough.lead > 1.5);
  return { sure, offset: +offset.toFixed(5), drift: +drift.toFixed(8), videoSeconds, micSeconds, places: kept.length, height: +rough.height.toFixed(1), lead: +rough.lead.toFixed(2), agree: +agree.toFixed(2) };
}
