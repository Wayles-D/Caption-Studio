/**
 * A PERSON WITH A HOLE IN THE MIDDLE (V2.9.111).
 *
 * Shown only a box, the follow model can take what is round a face (dark hair,
 * a dark coat, a dark room) and leave the face itself out: a lit face against
 * black is the strongest outline in the picture, and it reads as a second
 * thing. The words put behind that person then run straight over them.
 *
 * A person has no large hole all the way round. So: the pixels inside the
 * mask's own bounds that are NOT it, but have it on all four sides. When they
 * are a good share of the bounds, they are the person too, and the points
 * returned say where to tell the model so. The gap under an arm on a hip is
 * far smaller, and is left alone.
 *
 * Pure: the same in the worker and in the tests.
 */
export const HOLLOW_SHARE = 0.12;
const CELLS = 128;

/**
 * @param {ArrayLike<number>} logits  size x size, above 0 is the object.
 * @returns {Array<{x,y}>|null} points (0-1 of the frame) inside the hole, or null when there is none to speak of.
 */
export function hollowPoints(logits, size) {
  const n = Math.min(CELLS, size);
  const cell = size / n;
  const on = (x, y) => logits[Math.floor((y + 0.5) * cell) * size + Math.floor((x + 0.5) * cell)] > 0;
  const left = new Array(n).fill(n); const right = new Array(n).fill(-1);
  const top = new Array(n).fill(n); const bottom = new Array(n).fill(-1);
  let minX = n; let maxX = -1; let minY = n; let maxY = -1;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (!on(x, y)) continue;
      left[y] = Math.min(left[y], x); right[y] = Math.max(right[y], x);
      top[x] = Math.min(top[x], y); bottom[x] = Math.max(bottom[x], y);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
  }
  if (maxX < 0) return null;
  const rows = [];
  let count = 0;
  for (let y = minY; y <= maxY; y++) {
    const xs = [];
    for (let x = minX; x <= maxX; x++) if (!on(x, y) && x > left[y] && x < right[y] && y > top[x] && y < bottom[x]) xs.push(x);
    if (xs.length) rows.push({ y, xs });
    count += xs.length;
  }
  if (count < HOLLOW_SHARE * (maxX - minX + 1) * (maxY - minY + 1)) return null;
  // Three points down the hole, each on the middle of what is missing there.
  const at = (share) => {
    let seen = 0;
    for (const r of rows) { seen += r.xs.length; if (seen >= share * count) return { x: (r.xs[r.xs.length >> 1] + 0.5) / n, y: (r.y + 0.5) / n }; }
    return null;
  };
  return [at(0.5), at(0.2), at(0.8)].filter(Boolean);
}
