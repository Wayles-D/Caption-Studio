/**
 * A MADE-UP VOICE for the voice tests (V2.9.128): buzzing vocal cords through
 * moving mouth shapes, in syllables, words and pauses that never repeat, with
 * S sounds. Nobody's recording; the same every time for the same seed.
 */
export const VOICE_RATE = 48000;

function random(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

/** @returns {Float32Array} `seconds` of voice, mono, 48 kHz, its loud words near -12 dBFS */
export function madeUpVoice(seconds, seed = 7, pitch = 118) {
  const r = random(seed);
  const n = Math.round(seconds * VOICE_RATE);
  const out = new Float32Array(n);
  let t = 0.4 + r() * 0.3;
  let phase = 0;
  while (t < seconds - 0.4) {
    const syllables = 1 + Math.floor(r() * 4);
    for (let s = 0; s < syllables && t < seconds - 0.4; s++) {
      const length = 0.09 + r() * 0.17;
      const loud = 0.45 + r() * 0.55;
      const mouths = [300 + r() * 500, 900 + r() * 1300, 2300 + r() * 700, 3400];
      const wide = [90, 120, 170, 260];
      const y = mouths.map(() => [0, 0]);
      const hiss = r() < 0.35;
      const f0 = pitch * (0.85 + r() * 0.35);
      const from = Math.round(t * VOICE_RATE);
      const count = Math.round(length * VOICE_RATE);
      let last = 0;
      for (let i = 0; i < count && from + i < n; i++) {
        const u = i / count;
        phase += (f0 * (1 - 0.12 * u)) / VOICE_RATE;
        if (phase >= 1) phase -= 1;
        const cords = (phase < 0.6 ? 0.5 - 0.5 * Math.cos((2 * Math.PI * phase) / 0.6) : 0) + (r() - 0.5) * 0.03;
        const push = cords - last;
        last = cords;
        let v = cords * 0.02;
        for (let m = 0; m < 4; m++) {
          const rad = Math.exp((-Math.PI * wide[m]) / VOICE_RATE);
          const next = push + 2 * rad * Math.cos((2 * Math.PI * mouths[m]) / VOICE_RATE) * y[m][0] - rad * rad * y[m][1];
          y[m] = [next, y[m][0]];
          v += next * [0.9, 0.5, 0.25, 0.12][m] * 0.06;
        }
        const shape = Math.min(1, u / 0.12) * Math.min(1, (1 - u) / 0.3);
        out[from + i] += v * shape * loud;
      }
      t += length;
      if (hiss) {
        const c = Math.round((0.05 + r() * 0.06) * VOICE_RATE);
        const at = Math.round(t * VOICE_RATE);
        let a = 0; let b = 0;
        for (let i = 0; i < c && at + i < n; i++) { const w = r() - 0.5; const h = w - 2 * a + b; b = a; a = w; out[at + i] += h * 0.06 * loud * Math.sin((Math.PI * i) / c); }
        t += c / VOICE_RATE;
      }
      t += 0.01 + r() * 0.04;
    }
    t += r() < 0.25 ? 0.45 + r() * 0.6 : 0.06 + r() * 0.16;
  }
  let top = 0;
  for (let i = 0; i < n; i++) top = Math.max(top, Math.abs(out[i]));
  for (let i = 0; i < n; i++) out[i] *= 0.35 / (top || 1);
  return out;
}

/** The same voice as another device heard it: across the room, with its noise. */
export function acrossTheRoom(voice, { level = 0.25, noise = 0.004, seed = 3 } = {}) {
  const r = random(seed);
  const echoes = Array.from({ length: 60 }, () => ({ at: Math.round((0.004 + r() * 0.35) * VOICE_RATE), by: 0 }));
  echoes.forEach((e) => { e.by = (r() - 0.5) * 0.7 * Math.exp((-e.at / VOICE_RATE) * 14); });
  const out = new Float32Array(voice.length);
  let dull = 0;
  for (let i = 0; i < voice.length; i++) {
    let v = voice[i];
    for (const e of echoes) if (i >= e.at) v += voice[i - e.at] * e.by;
    dull += (v - dull) * 0.5; // a small microphone
    out[i] = dull * level + (r() - 0.5) * 2 * noise;
  }
  return out;
}

/** 16-bit mono WAV bytes. */
export function wavOf(samples, rate = VOICE_RATE) {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + samples.length * 2, 4); buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
  return buf;
}
