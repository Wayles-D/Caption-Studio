/**
 * THE COLOUR A PICTURE IS REMEMBERED BY (V2.9.144): the strongest hue that
 * covers the most of it, not the average (which is always some brown). A
 * picture with no real colour gives a soft grey as light as itself.
 * Pure: RGBA bytes in, '#RRGGBB' out. The browser reads them in
 * src/js/components/pictureTone.js.
 */
const BINS = 36;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const hex = (rgb) => `#${rgb.map((c) => Math.round(clamp(c, 0, 1) * 255).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
const fromHsv = (h, s, v) => [5, 3, 1].map((n) => { const k = (n + h * 6) % 6; return v - v * s * clamp(Math.min(k, 4 - k), 0, 1); });

export function mainColour(data) {
  const bins = Array.from({ length: BINS }, () => [0, 0, 0, 0]); let light = 0; let seen = 0;
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const [r, g, b] = [data[i] / 255, data[i + 1] / 255, data[i + 2] / 255]; const max = Math.max(r, g, b); const d = max - Math.min(r, g, b);
    light += max; seen += 1;
    if (max < 0.25 || d / max < 0.25) continue;
    const h = (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) / 6;
    const w = (d / max) * max * max; const bin = bins[Math.min(BINS - 1, Math.floor(h * BINS))];
    bin[0] += w; bin[1] += w * r; bin[2] += w * g; bin[3] += w * b;
  }
  if (!seen) return '';
  // A hue and its neighbours are one colour to the eye.
  const near = bins.map((_, i) => [-1, 0, 1].reduce((sum, o) => sum + bins[(i + o + BINS) % BINS][0], 0)); const top = near.indexOf(Math.max(...near));
  if (near[top] < seen * 0.025) { const v = clamp(light / seen, 0.3, 0.86); return hex([v, v * 0.99, v * 0.97]); }
  const sum = [0, 0, 0]; [-1, 0, 1].forEach((o) => { const bin = bins[(top + o + BINS) % BINS]; for (let c = 0; c < 3; c += 1) sum[c] += bin[c + 1]; });
  const [r, g, b] = sum.map((c) => c / near[top]); const max = Math.max(r, g, b); const d = max - Math.min(r, g, b);
  const h = d ? (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) / 6 : 0;
  // Clear and bright enough to fill a screen behind it.
  return hex(fromHsv(h, clamp(d / max, 0.5, 0.88), clamp(max, 0.68, 0.96)));
}
