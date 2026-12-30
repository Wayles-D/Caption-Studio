// A person with a hole in the middle (shared/objects/hollow.js, V2.9.111).
import assert from 'assert';
import { hollowPoints } from '../shared/objects/hollow.js';

const N = 256;
const shape = (inside) => { const a = new Float32Array(N * N).fill(-5); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (inside(x / N, y / N)) a[y * N + x] = 5; return a; };
const oval = (x, y, cx, cy, rx, ry) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 < 1;
const body = (x, y) => oval(x, y, 0.5, 0.35, 0.16, 0.22) || (y > 0.5 && x > 0.2 && x < 0.8);

assert.strictEqual(hollowPoints(shape(() => false), N), null, 'nothing found: nothing missing');
assert.strictEqual(hollowPoints(shape(body), N), null, 'a whole person has no hole');
// Dark room, coat and hair taken, the lit face left out.
const face = (x, y) => oval(x, y, 0.5, 0.5, 0.25, 0.3);
const pts = hollowPoints(shape((x, y) => y > 0.1 && !face(x, y)), N);
assert.strictEqual(pts.length, 3);
for (const p of pts) assert(face(p.x, p.y), `a point is on the face: ${JSON.stringify(p)}`);
assert(Math.max(...pts.map((p) => p.y)) - Math.min(...pts.map((p) => p.y)) > 0.15, 'the points are spread down the face');
// Hands on hips: two small gaps under the arms, left alone.
assert.strictEqual(hollowPoints(shape((x, y) => body(x, y) && !oval(x, y, 0.29, 0.7, 0.04, 0.09) && !oval(x, y, 0.71, 0.7, 0.04, 0.09)), N), null, 'gaps under the arms');
// Room between raised arms is open at the top: not a hole.
assert.strictEqual(hollowPoints(shape((x, y) => body(x, y) || (y > 0.05 && y < 0.6 && ((x > 0.12 && x < 0.22) || (x > 0.78 && x < 0.88)))), N), null, 'raised arms');
console.log('hollow: ok');
