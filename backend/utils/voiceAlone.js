/**
 * ONLY THE VOICE (V2.9.131) — everything in a recording that is not somebody
 * speaking is taken out: cocks crowing, dogs, car horns, traffic, a generator.
 *
 * voiceClean.js takes out noise that stays the same. It cannot tell a crow
 * from a word, so what comes and goes stays. This can, with two small trained
 * models that run here, on this server (backend/models/README.md): no
 * recording is sent to any other company.
 *
 *   voiceAlone    takes what is not a voice out of every moment, under the
 *                 words too (DeepFilterNet3), and notes when somebody speaks.
 *   whileSpeaking turns down the moments when nobody does (Silero VAD). The
 *                 first is unsure of a bark on its own; the second is not.
 *
 * They only take away from the recording. They make no voice up, so nothing
 * said can change. The limits: a noise right on top of a word can leave a
 * trace in that word, and another person talking is a voice too, and stays.
 *
 * The sound comes in blocks and goes out in blocks, sample for sample as long
 * and in step, worked on in stretches so an hour costs no more memory than a
 * minute.
 */
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const MODELS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'models');
const SIZE = 960;
const HOP = 480;
const BINS = SIZE / 2 + 1;
/** The pitches it listens in: how many bins each band holds, low to high. */
const BANDS = [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 5, 5, 7, 7, 8, 10, 12, 13, 15, 18, 20, 24, 28, 31, 37, 42, 50, 56, 67];
const NB = BANDS.length;
/** The lowest bins are rebuilt finely, from five moments around each. */
const FINE = 96;
const AROUND = 5;
const BEFORE = 2;
const SMOOTH = 0.99;
/** Frames (10 ms each) worked on at once, and how many before them it hears first. */
const STRETCH = 400;
const LEAD_IN = 200;
const LOOK_AHEAD = 4;

const shape = Float64Array.from({ length: SIZE }, (_, i) => Math.sin((Math.PI / 2) * Math.sin((Math.PI * (i + 0.5)) / SIZE) ** 2));

/**
 * The spectrum of 960 samples (not a power of two, so not fft.js): fifteen
 * interleaved spectra of 64, put together. `into` gets re, im for each bin.
 */
const PARTS = 15;
const PART = SIZE / PARTS;
const cos = Float64Array.from({ length: SIZE }, (_, i) => Math.cos((2 * Math.PI * i) / SIZE));
const sin = Float64Array.from({ length: SIZE }, (_, i) => Math.sin((2 * Math.PI * i) / SIZE));
const flipped = Uint8Array.from({ length: PART }, (_, i) => { let r = 0; for (let b = 0; b < 6; b++) if (i & (1 << b)) r |= 32 >> b; return r; });
const pr = Array.from({ length: PARTS }, () => new Float64Array(PART));
const pi = Array.from({ length: PARTS }, () => new Float64Array(PART));
function transform(re, im, outRe, outIm, bins) {
  for (let p = 0; p < PARTS; p++) {
    const r = pr[p]; const m = pi[p];
    for (let i = 0; i < PART; i++) { const at = p + flipped[i] * PARTS; r[i] = re[at]; m[i] = im ? im[at] : 0; }
    for (let len = 2; len <= PART; len *= 2) {
      const half = len / 2; const step = SIZE / len;
      for (let s = 0; s < PART; s += len) {
        for (let k = 0; k < half; k++) {
          const c = cos[k * step]; const d = -sin[k * step];
          const a = s + k; const b = a + half;
          const tr = r[b] * c - m[b] * d; const ti = r[b] * d + m[b] * c;
          r[b] = r[a] - tr; m[b] = m[a] - ti; r[a] += tr; m[a] += ti;
        }
      }
    }
  }
  for (let k = 0; k < bins; k++) {
    let a = 0; let b = 0;
    const at = k % PART;
    for (let p = 0; p < PARTS; p++) {
      const w = (p * k) % SIZE;
      a += pr[p][at] * cos[w] + pi[p][at] * sin[w];
      b += pi[p][at] * cos[w] - pr[p][at] * sin[w];
    }
    outRe[k] = a; outIm[k] = b;
  }
}

let loading = null;
/** The models, read once and kept. */
function models() {
  loading ||= (async () => {
    const ort = createRequire(import.meta.url)('onnxruntime-web/wasm');
    ort.env.wasm.numThreads = 1;
    ort.env.logLevel = 'error';
    const open = (name) => ort.InferenceSession.create(fs.readFileSync(path.join(MODELS, name)), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
    return { ort, alone: await open('voice-alone.onnx'), heard: await open('voice-heard.onnx') };
  })().catch((err) => { loading = null; throw err; });
  return loading;
}

/** Hears whether somebody speaks: one answer (0 to 1) for each MOMENT samples given to it. */
const MOMENT = 1536;
const THIRD = 3; // it listens at 16 kHz
const soften = (() => {
  // Everything above 8 kHz is taken off first, so it does not fold down into the voice.
  const taps = Array.from({ length: 47 }, (_, i) => {
    const x = i - 23;
    const sinc = x ? Math.sin((Math.PI * x * 0.94) / THIRD) / (Math.PI * x) : 0.94 / THIRD;
    return sinc * (0.54 + 0.46 * Math.cos((Math.PI * x) / 23));
  });
  const sum = taps.reduce((t, v) => t + v, 0);
  return taps.map((v) => v / sum);
})();
function listener(ort, session) {
  const before = 64; const each = MOMENT / THIRD;
  const heard = new Float32Array(before + each);
  const line = new Float32Array(soften.length - 1 + MOMENT); // what the filter still needs, then the new moment
  const rate = new ort.Tensor('int64', BigInt64Array.from([16000n]), []);
  let state = new ort.Tensor('float32', new Float32Array(256), [2, 1, 128]);
  let filled = 0;
  const speaking = [];
  const moment = async () => {
    heard.copyWithin(0, each);
    for (let i = 0; i < each; i++) {
      let v = 0;
      for (let t = 0; t < soften.length; t++) v += line[i * THIRD + t] * soften[t];
      heard[before + i] = v;
    }
    const got = await session.run({ input: new ort.Tensor('float32', heard.slice(), [1, heard.length]), state, sr: rate });
    state = got.stateN;
    speaking.push(got.output.data[0]);
    line.copyWithin(0, MOMENT);
    filled = 0;
  };
  return {
    speaking,
    async hear(block) {
      for (let i = 0; i < block.length;) {
        const take = Math.min(MOMENT - filled, block.length - i);
        line.set(block.subarray(i, i + take), soften.length - 1 + filled);
        filled += take; i += take;
        if (filled === MOMENT) await moment();
      }
    },
    async end() { if (filled) { line.fill(0, soften.length - 1 + filled); await moment(); } }
  };
}

/**
 * Takes everything but the voice out.
 * @param {AsyncIterable<Float32Array>} blocks  one channel at 48 kHz
 * @param {(block: Float32Array) => (void|Promise<void>)} write
 * @returns {Promise<number[]>} how surely somebody speaks in each MOMENT of it, for whileSpeaking
 */
export async function voiceAlone(blocks, write) {
  const { ort, alone, heard } = await models();
  const ears = listener(ort, heard);
  // Kept from frame to frame: the last half window in, the last half out, and the running levels.
  const window = new Float64Array(SIZE);
  const tail = new Float64Array(HOP);
  const bandLevel = Float64Array.from({ length: NB }, (_, i) => -60 - (30 * i) / (NB - 1));
  const fineLevel = Float64Array.from({ length: FINE }, (_, i) => 0.001 - (0.0009 * i) / (FINE - 1));
  const re = new Float64Array(SIZE); const im = new Float64Array(SIZE);
  const outRe = new Float64Array(SIZE); const outIm = new Float64Array(SIZE);

  // Frames waiting: spectrum, and what the model is told about it.
  let frames = []; let done = 0; // frames[0..done) are the lead-in, already written
  let written = 0; let samplesIn = 0; let skip = HOP; // the first half window is the wait of the analysis itself

  const listen = (hop) => {
    window.copyWithin(0, HOP);
    window.set(hop, HOP);
    for (let i = 0; i < SIZE; i++) re[i] = window[i] * shape[i];
    transform(re, null, outRe, outIm, BINS);
    const spec = new Float32Array(BINS * 2);
    for (let k = 0; k < BINS; k++) { spec[k * 2] = outRe[k] / SIZE; spec[k * 2 + 1] = outIm[k] / SIZE; }
    const bands = new Float32Array(NB);
    for (let b = 0, k = 0; b < NB; b++) {
      let e = 0;
      for (let i = 0; i < BANDS[b]; i++, k++) e += spec[k * 2] ** 2 + spec[k * 2 + 1] ** 2;
      const level = 10 * Math.log10(e / BANDS[b] + 1e-10);
      bandLevel[b] = level * (1 - SMOOTH) + bandLevel[b] * SMOOTH;
      bands[b] = (level - bandLevel[b]) / 40;
    }
    const fine = new Float32Array(FINE * 2);
    for (let k = 0; k < FINE; k++) {
      const x = spec[k * 2]; const y = spec[k * 2 + 1];
      fineLevel[k] = Math.hypot(x, y) * (1 - SMOOTH) + fineLevel[k] * SMOOTH;
      const by = Math.sqrt(fineLevel[k]);
      fine[k * 2] = x / by; fine[k * 2 + 1] = y / by;
    }
    frames.push({ spec, bands, fine });
  };

  /** Works on what is waiting and writes `count` frames of it. */
  const work = async (count) => {
    const T = frames.length;
    const bands = new Float32Array(T * NB); const fine = new Float32Array(2 * T * FINE);
    frames.forEach((f, t) => {
      bands.set(f.bands, t * NB);
      for (let k = 0; k < FINE; k++) { fine[t * FINE + k] = f.fine[k * 2]; fine[(T + t) * FINE + k] = f.fine[k * 2 + 1]; }
    });
    const got = await alone.run({ feat_erb: new ort.Tensor('float32', bands, [1, 1, T, NB]), feat_spec: new ort.Tensor('float32', fine, [1, 2, T, FINE]) });
    const mask = got.erb_mask.data; const coefs = got.df_coefs.data;
    for (let t = done; t < done + count; t++) {
      const { spec } = frames[t];
      re.fill(0); im.fill(0);
      for (let b = 0, k = 0; b < NB; b++) {
        const m = mask[t * NB + b];
        for (let i = 0; i < BANDS[b]; i++, k++) { re[k] = spec[k * 2] * m; im[k] = spec[k * 2 + 1] * m; }
      }
      for (let k = 0; k < FINE; k++) {
        let a = 0; let b = 0;
        for (let n = 0; n < AROUND; n++) {
          const from = frames[t + n - BEFORE];
          if (!from) continue;
          const c = (((n * T) + t) * FINE + k) * 2;
          const x = from.spec[k * 2]; const y = from.spec[k * 2 + 1];
          a += x * coefs[c] - y * coefs[c + 1];
          b += x * coefs[c + 1] + y * coefs[c];
        }
        re[k] = a; im[k] = b;
      }
      // Back to sound: the spectrum mirrored, turned the other way round.
      for (let k = 0; k < BINS; k++) im[k] = -im[k];
      for (let k = 1; k < HOP; k++) { re[SIZE - k] = re[k]; im[SIZE - k] = -im[k]; }
      im[0] = 0; im[HOP] = 0;
      transform(re, im, outRe, outIm, SIZE);
      const block = new Float32Array(HOP);
      for (let i = 0; i < HOP; i++) { block[i] = tail[i] + outRe[i] * shape[i]; tail[i] = outRe[HOP + i] * shape[HOP + i]; }
      // The very first half window is before the sound starts.
      if (skip) { skip = 0; continue; }
      const left = Math.min(HOP, samplesIn - written);
      if (left > 0) {
        const out = left === HOP ? block : block.subarray(0, left);
        written += left;
        await ears.hear(out);
        await write(out);
      }
    }
    const next = done + count;
    const from = Math.max(0, next - LEAD_IN);
    frames = frames.slice(from);
    done = next - from;
  };

  let hop = new Float32Array(HOP); let filled = 0;
  const step = async () => {
    listen(hop); filled = 0;
    if (frames.length - done >= STRETCH + LOOK_AHEAD) await work(STRETCH);
  };
  for await (const block of blocks) {
    samplesIn += block.length;
    for (let i = 0; i < block.length;) {
      const take = Math.min(HOP - filled, block.length - i);
      hop.set(block.subarray(i, i + take), filled);
      filled += take; i += take;
      if (filled === HOP) await step();
    }
  }
  // To the end, and the silence it needs to hear past it.
  if (filled) { hop.fill(0, filled); await step(); }
  hop = new Float32Array(HOP);
  for (let i = 0; i < LOOK_AHEAD + 1; i++) await step();
  while (written < samplesIn && frames.length > done) await work(Math.min(STRETCH, frames.length - done));
  await ears.end();
  return ears.speaking;
}

/** Surely speaking; and maybe, which only counts next to surely. */
const SURE = 0.5;
const MAYBE = 0.15;
/** Kept around the words, for soft first sounds, endings and breaths (moments of 32 ms). */
const EARLY = 6;
const LATE = 6;
const QUIET = 10 ** (-40 / 20);

/** For each moment, whether it is kept. */
export function keptMoments(speaking) {
  const kept = new Uint8Array(speaking.length);
  for (let i = 0; i < speaking.length; i++) {
    if (speaking[i] < SURE) continue;
    let a = i; let b = i;
    while (a > 0 && speaking[a - 1] >= MAYBE) a -= 1;
    while (b < speaking.length - 1 && speaking[b + 1] >= MAYBE) b += 1;
    kept.fill(1, Math.max(0, a - EARLY), b + LATE + 1);
    i = b;
  }
  return kept;
}

/** The sound with the moments nobody speaks in turned down, eased in and out. */
export async function* whileSpeaking(blocks, kept) {
  let at = 0;
  let gain = kept[0] ? 1 : QUIET;
  const open = 1 - Math.exp(-1 / (0.012 * 48000));
  const close = 1 - Math.exp(-1 / (0.05 * 48000));
  for await (const block of blocks) {
    const out = new Float32Array(block.length);
    for (let i = 0; i < block.length; i++, at++) {
      const want = kept[Math.min(kept.length - 1, Math.floor(at / MOMENT))] ? 1 : QUIET;
      gain += (want - gain) * (want > gain ? open : close);
      out[i] = block[i] * gain;
    }
    yield out;
  }
}
