/**
 * COMPOSITION GUIDES AND SNAPPING (V2.9.42, shared/guides.js): the lines, the
 * safe area by the frame's shape, and a snapped move.
 */
import assert from 'assert';
import { safeAreaFor, snapLines, snapBox } from '../shared/guides.js';

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };
const near = (a, b, e = 1e-9) => Math.abs(a - b) <= e;

ok(safeAreaFor(9 / 16).kind === 'social' && safeAreaFor(9 / 16).bottom > safeAreaFor(9 / 16).top, 'a tall video: the social apps\' safe area, more room at the bottom');
ok(safeAreaFor(9 / 16).right > safeAreaFor(9 / 16).left, 'and on the right, where the buttons are');
ok(safeAreaFor(16 / 9).kind === 'margin' && safeAreaFor(16 / 9).top === 0.05, 'a wide one: a 5% margin');
const plain = snapLines();
ok(plain.x.join() === '0,50,100' && plain.y.join() === '0,50,100', 'always: the centre and the edges');
const all = snapLines({ thirds: true, safe: true, aspect: 9 / 16 });
ok(all.x.length === 7 && all.x.some((v) => near(v, 100 / 3)) && all.x.includes(95 - 9), 'thirds and safe edges while shown');
const th = { x: 1, y: 1 };
// A box 20% wide whose middle is at 50.6%: lands on the centre.
let r = snapBox({ left: 40.6, right: 60.6, top: 10, bottom: 20 }, plain, th);
ok(near(r.dx, -0.6) && r.guides.x[0] === 50, 'its middle lands on the centre line');
ok(r.dy === 0 && !r.guides.y.length, 'nothing near on the other axis: not moved, no line');
// Its left edge near the frame's edge.
r = snapBox({ left: 0.7, right: 30.7, top: 40, bottom: 60.4 }, plain, th);
ok(near(r.dx, -0.7) && r.guides.x[0] === 0, 'its edge lands on the frame\'s edge');
ok(near(r.dy, -0.2) && r.guides.y[0] === 50, 'the nearer of the two: its middle on the centre');
r = snapBox({ left: 10, right: 20, top: 70, bottom: 80 }, plain, th);
ok(r.dx === 0 && r.dy === 0, 'far from every line: free');
r = snapBox({ left: 30, right: 36, top: 0, bottom: 0 }, snapLines({ thirds: true }), th);
ok(near(r.dx, 100 / 3 - 33) && near(r.guides.x[0], 100 / 3), 'onto a third while thirds are shown');

console.log(`test_guides: ${checks} checks passed`);
