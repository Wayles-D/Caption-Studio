/**
 * CLEANING A VOICE (V2.9.128) — bhYnd's own, no outside service or model.
 *
 * Two passes over the sound, streamed, so an hour costs no more memory than a
 * minute:
 *
 *   studyVoice    listens to the whole recording first: how loud the voice is,
 *                 how loud the room is between words and what it sounds like
 *                 (its level at every pitch), how the voice is balanced, how
 *                 long the room rings, and where they drift near and far.
 *   cleanVoice    then takes the room's noise out from under the voice, damps
 *                 the ringing, softens sharp S sounds, and evens near and far.
 *
 * Every one of these is a gain on the recording itself, bounded: nothing is
 * made up, and a clean recording passes through almost untouched. The tone,
 * the closeness and the level come after, in FFmpeg (voicePolish.js).
 *
 * The output is sample for sample as long as the input, and in step with it.
 */
import { makeFft } from './fft.js';

export const RATE = 48000;
const SIZE = 2048;
const HOP = 512;
const BINS = SIZE / 2 + 1;
const HOP_SECONDS = HOP / RATE;
const hz = (bin) => (bin * RATE) / SIZE;
const binOf = (f) => Math.max(1, Math.min(BINS - 1, Math.round((f * SIZE) / RATE)));
const dB = (p) => 10 * Math.log10(p + 1e-20);
const fromDb = (d) => 10 ** (d / 20);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** The balance is read in these bands (Hz). */
export const BANDS = [[90, 180], [180, 355], [355, 710], [710, 1400], [1400, 2800], [2800, 5600], [5600, 11200]];

const windowShape = Float64Array.from({ length: SIZE }, (_, i) => Math.sqrt(0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE)));
/** Four overlapping squared windows add up to 2. */
const OVERLAP_SUM = 2;
/** Turns a bin's power into mean square, so a frame's level reads in dBFS. */
const POWER_SCALE = 2 / (SIZE * SIZE * 0.5);

/** Cuts a stream of blocks into overlapping frames, the first centred on sample 0. */
function framer(onFrame) {
  const held = new Float32Array(SIZE);
  let fill = SIZE - HOP; // silence before the start
  return {
    push(block) {
      let at = 0;
      while (at < block.length) {
        const take = Math.min(SIZE - fill, block.length - at);
        held.set(block.subarray(at, at + take), fill);
        fill += take;
        at += take;
        if (fill === SIZE) {
          onFrame(held);
          held.copyWithin(0, HOP);
          fill = SIZE - HOP;
        }
      }
    }
  };
}

const percentile = (sorted, p) => (sorted.length ? sorted[clamp(Math.floor(p * (sorted.length - 1)), 0, sorted.length - 1)] : -120);

/**
 * How long the room rings, from how fast the voice falls away where it stops:
 * in a dead room it drops off a cliff, in a hard one it slides. Seconds for
 * 60 dB (0 = not heard).
 */
function ringTime(levels, floor, voice) {
  const falls = [];
  const span = 9; // ~96 ms
  for (let i = 0; i + span < levels.length; i++) {
    const top = levels[i];
    const end = levels[i + span];
    // A real stop: from near the voice's level, falling all the way, still clear of the noise.
    if (top < voice - 8 || end < floor + 8 || top - end < 6) continue;
    let falling = true;
    for (let k = 1; k <= span; k++) if (levels[i + k] > levels[i + k - 1] + 0.7) { falling = false; break; }
    if (falling) falls.push((top - end) / (span * HOP_SECONDS));
  }
  if (falls.length < 6) return 0;
  falls.sort((a, b) => a - b);
  return 60 / percentile(falls, 0.75);
}

/** @param {AsyncIterable<Float32Array>} blocks mono, 48 kHz */
export async function studyVoice(blocks) {
  const fft = makeFft(SIZE);
  const re = new Float64Array(SIZE);
  const im = new Float64Array(SIZE);
  const levels = [];
  // Every frame's spectrum added into the level it was heard at, so what the
  // room and the voice sound like can be read once both levels are known.
  const FLOOR_DB = -110;
  const slots = Array.from({ length: 111 }, () => null);
  let samples = 0;
  let clipped = 0;
  let peak = 0;
  const frames = framer((held) => {
    for (let i = 0; i < SIZE; i++) { re[i] = held[i] * windowShape[i]; im[i] = 0; }
    fft.forward(re, im);
    let total = 0;
    const slotPower = new Float64Array(BINS);
    for (let k = 0; k < BINS; k++) {
      const p = (re[k] * re[k] + im[k] * im[k]) * POWER_SCALE;
      slotPower[k] = p;
      if (k >= 4) total += p; // below 90 Hz is rumble, not voice
    }
    const level = dB(total);
    levels.push(level);
    if (level <= FLOOR_DB) return;
    const at = clamp(Math.round(level - FLOOR_DB), 0, 110);
    const slot = slots[at] || (slots[at] = { count: 0, power: new Float64Array(BINS) });
    slot.count += 1;
    for (let k = 0; k < BINS; k++) slot.power[k] += slotPower[k];
  });
  for await (const block of blocks) {
    samples += block.length;
    for (let i = 0; i < block.length; i++) {
      const a = Math.abs(block[i]);
      if (a > peak) peak = a;
      if (a >= 0.999) clipped += 1;
    }
    frames.push(block);
  }
  frames.push(new Float32Array(SIZE)); // the last samples

  const heard = levels.filter((l) => l > -85).sort((a, b) => a - b);
  const loud = percentile(heard, 0.95);
  const floor = heard.length ? percentile(heard, 0.05) : -120;
  // The voice: everything within 25 dB of its loud words, and clear of the room.
  const voiceGate = Math.max(loud - 25, Math.min(floor + 8, loud - 8));
  let voicePower = 0;
  let voiceCount = 0;
  const voiceSpectrum = new Float64Array(BINS);
  const roomSpectrum = new Float64Array(BINS);
  let roomCount = 0;
  slots.forEach((slot, i) => {
    if (!slot) return;
    const level = FLOOR_DB + i;
    if (level >= voiceGate) {
      voiceCount += slot.count;
      for (let k = 0; k < BINS; k++) { voiceSpectrum[k] += slot.power[k]; if (k >= 4) voicePower += slot.power[k]; }
    }
    // The room: the quietest moments, well under the voice.
    if (level > -85 && level <= Math.min(floor + 4, loud - 12)) {
      roomCount += slot.count;
      for (let k = 0; k < BINS; k++) roomSpectrum[k] += slot.power[k];
    }
  });
  const seconds = samples / RATE;
  const hasVoice = voiceCount * HOP_SECONDS > 0.3 && loud > -65;
  if (voiceCount) for (let k = 0; k < BINS; k++) voiceSpectrum[k] /= voiceCount;
  if (roomCount >= 8) for (let k = 0; k < BINS; k++) roomSpectrum[k] /= roomCount;
  else roomSpectrum.fill(0);
  const voice = voiceCount ? dB(voicePower / voiceCount) : -120;
  const roomLevel = dB(roomSpectrum.reduce((s, p, k) => (k >= 4 ? s + p : s), 0));

  // The voice's own balance: the room taken off, each band against the whole.
  const bandPower = BANDS.map(([lo, hi]) => {
    let p = 0;
    for (let k = binOf(lo); k < binOf(hi); k++) p += Math.max(0, voiceSpectrum[k] - roomSpectrum[k]);
    return p;
  });
  const all = bandPower.reduce((a, b) => a + b, 0);
  const balance = bandPower.map((p) => +(dB(p) - dB(all)).toFixed(2));

  return {
    seconds, hasVoice, voice, loud, floor: roomCount >= 8 ? roomLevel : -120, voiceGate, balance, peak,
    clipped: clipped / Math.max(1, samples), ring: ringTime(levels, floor, loud), roomSpectrum, levels
  };
}

/** Near and far evened out: a slow gain in dB per frame, held where nobody speaks. */
function evenness(study, most) {
  const { levels, voiceGate, voice } = study;
  const half = Math.round(1.2 / HOP_SECONDS);
  const power = levels.map((l) => (l >= voiceGate ? 10 ** (l / 10) : 0));
  const gains = new Float32Array(levels.length);
  let sum = 0;
  let count = 0;
  for (let i = 0; i < Math.min(half, levels.length); i++) { sum += power[i]; count += power[i] > 0; }
  const wanted = new Float32Array(levels.length).fill(NaN);
  for (let i = 0; i < levels.length; i++) {
    if (i + half < levels.length) { sum += power[i + half]; count += power[i + half] > 0; }
    if (i - half - 1 >= 0) { sum -= power[i - half - 1]; count -= power[i - half - 1] > 0; }
    if (count * HOP_SECONDS > 0.35) wanted[i] = clamp((voice - dB(Math.max(0, sum) / count)) * 0.7, -most, most);
  }
  let last = 0;
  for (let i = 0; i < wanted.length; i++) if (!Number.isNaN(wanted[i])) { last = wanted[i]; break; }
  const ease = 1 - Math.exp(-HOP_SECONDS / 0.4);
  let g = last;
  for (let i = 0; i < wanted.length; i++) {
    if (!Number.isNaN(wanted[i])) last = wanted[i];
    g += (last - g) * ease;
    gains[i] = g;
  }
  return gains;
}

/**
 * @param {AsyncIterable<Float32Array>} blocks the same sound studied
 * @param {(block: Float32Array) => Promise<void>|void} write
 * @param {object} study what studyVoice found
 * @param {object} look { noise (dB taken off the room), even (dB) }
 */
export async function cleanVoice(blocks, write, study, look) {
  const fft = makeFft(SIZE);
  const re = new Float64Array(SIZE);
  const im = new Float64Array(SIZE);
  const out = new Float64Array(SIZE);
  const least = fromDb(-look.noise);
  const room = Float64Array.from(study.roomSpectrum, (p) => (p / POWER_SCALE) * 1.6);
  const even = evenness(study, look.even ?? 5);

  // The ringing: what is left now of what was said a moment ago.
  const wait = 4; // frames, ~43 ms: the first reflections belong to the voice
  const ring = study.ring > 0.37 && study.voice - study.floor > 25 ? Math.min(study.ring, 1) : 0;
  const ringPower = ring ? 1.6 * Math.min(1, (ring - 0.34) / 0.12) * 10 ** ((-6 * wait * HOP_SECONDS) / ring) : 0;
  const ringLeast = fromDb(-14);
  const past = Array.from({ length: wait }, () => new Float64Array(BINS));
  const before = new Float64Array(BINS);
  const held = new Float64Array(BINS).fill(1);

  // S sounds: how much of the voice is up there, usually; only what sticks out is softened.
  const sLow = binOf(4800);
  const sHigh = binOf(11000);
  const vLow = binOf(200);
  const vHigh = binOf(3500);
  let softened = 0;

  let frame = 0;
  let skip = SIZE - HOP; // the silence put before the start
  let left = Math.round(study.seconds * RATE);
  const ready = [];
  const frames = framer((input) => {
    for (let i = 0; i < SIZE; i++) { re[i] = input[i] * windowShape[i]; im[i] = 0; }
    fft.forward(re, im);
    const late = past[frame % wait];
    let sPower = 0;
    let vPower = 0;
    const gains = new Float64Array(BINS);
    for (let k = 0; k < BINS; k++) {
      const p = re[k] * re[k] + im[k] * im[k];
      const n = room[k];
      let g = 1;
      if (n > 0) {
        // How far the voice stands out here, leaning on the moment before so the noise doesn't sparkle.
        const now = Math.max(0, p / n - 1);
        const stands = 0.92 * (before[k] / n) + 0.08 * now;
        g = Math.max(least, stands / (1 + stands));
      }
      if (ringPower) {
        const tail = ringPower * late[k];
        const clear = Math.max(0, 1 - tail / (p + 1e-20));
        g = Math.max(least * 0.7, g * Math.max(ringLeast, clear));
      }
      gains[k] = g;
      late[k] = 0.5 * late[k] + 0.5 * p;
      if (k >= sLow && k < sHigh) sPower += p * g * g;
      if (k >= vLow && k < vHigh) vPower += p * g * g;
    }
    // Neighbouring pitches together, falling a little slower than rising: no chirps left behind.
    const smooth = new Float64Array(BINS);
    for (let k = 0; k < BINS; k++) {
      const g = (gains[Math.max(0, k - 1)] + 2 * gains[k] + gains[Math.min(BINS - 1, k + 1)]) / 4;
      held[k] = g > held[k] ? g : 0.6 * held[k] + 0.4 * g;
      smooth[k] = held[k];
    }
    const over = dB(sPower) - dB(vPower) - (look.sharp ?? 0);
    const wantSoft = over > 0 && dB(sPower * POWER_SCALE) > study.voice - 22 ? Math.min(7, over * 0.6) : 0;
    softened += (wantSoft - softened) * (wantSoft > softened ? 0.7 : 0.35);
    const soft = fromDb(-softened);
    const level = fromDb(even[Math.min(frame, even.length - 1)] || 0);
    for (let k = 0; k < BINS; k++) {
      const p = re[k] * re[k] + im[k] * im[k];
      before[k] = p * smooth[k] * smooth[k];
      const edge = k <= sLow ? 1 : Math.min(1, (k - sLow) / 30);
      const g = smooth[k] * level * (k > sLow ? 1 - edge * (1 - soft) : 1);
      re[k] *= g;
      im[k] *= g;
      if (k > 0 && k < SIZE / 2) { re[SIZE - k] = re[k]; im[SIZE - k] = -im[k]; }
    }
    fft.inverse(re, im);
    for (let i = 0; i < SIZE; i++) out[i] += (re[i] * windowShape[i]) / OVERLAP_SUM;
    const done = new Float32Array(HOP);
    for (let i = 0; i < HOP; i++) done[i] = out[i];
    out.copyWithin(0, HOP);
    out.fill(0, SIZE - HOP);
    frame += 1;
    if (skip >= HOP) { skip -= HOP; return; }
    if (left <= 0) return;
    ready.push(left < HOP ? done.subarray(0, left) : done);
    left -= HOP;
  });
  const flush = async () => { while (ready.length) await write(ready.shift()); };
  for await (const block of blocks) { frames.push(block); await flush(); }
  frames.push(new Float32Array(SIZE * 2));
  await flush();
}
