/**
 * A FAST FOURIER TRANSFORM for the server's sound work (V2.9.128): the voice
 * clean-up (voiceClean.js) and lining up a separate mic recording
 * (voiceSync.js). Radix-2, in place, tables made once per size.
 */
export function makeFft(size) {
  if (size < 2 || size & (size - 1)) throw new Error(`The size must be a power of two: ${size}`);
  const cos = new Float64Array(size / 2);
  const sin = new Float64Array(size / 2);
  for (let i = 0; i < size / 2; i++) {
    cos[i] = Math.cos((2 * Math.PI * i) / size);
    sin[i] = Math.sin((2 * Math.PI * i) / size);
  }
  const bits = Math.log2(size);
  const flipped = new Uint32Array(size);
  for (let i = 0; i < size; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
    flipped[i] = r;
  }

  /** re + i·im → its spectrum, in place. */
  function forward(re, im) {
    for (let i = 0; i < size; i++) {
      const j = flipped[i];
      if (j > i) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    for (let half = 1; half < size; half *= 2) {
      const step = size / (half * 2);
      for (let start = 0; start < size; start += half * 2) {
        for (let k = 0, w = 0; k < half; k++, w += step) {
          const a = start + k;
          const b = a + half;
          const xr = re[b] * cos[w] + im[b] * sin[w];
          const xi = im[b] * cos[w] - re[b] * sin[w];
          re[b] = re[a] - xr;
          im[b] = im[a] - xi;
          re[a] += xr;
          im[a] += xi;
        }
      }
    }
  }

  /** Back again, in place (the 1/size included). */
  function inverse(re, im) {
    forward(im, re);
    for (let i = 0; i < size; i++) { re[i] /= size; im[i] /= size; }
  }

  return { size, forward, inverse };
}
