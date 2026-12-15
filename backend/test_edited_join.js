/**
 * THE EDITED PICTURE'S JOIN (backend/utils/editedSource.js videoJoinStages):
 * every piece is trimmed a quarter frame short of its end — and a sliver
 * shorter than that (the last chunk of a variable-rate video can end a hair
 * past the edit) never gets a negative length, which ffmpeg refuses.
 */
import assert from 'assert';
import { videoJoinStages } from './utils/editedSource.js';

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };
const durations = (stages) => stages.filter((s) => s.includes('trim=duration=')).map((s) => Number(s.match(/trim=duration=(-?[\d.]+)/)[1]));

const fps = 28.53;
let d = durations(videoJoinStages([{ sourceIn: 0, sourceOut: 2 }, { sourceIn: 5, sourceOut: 6 }], [0, 1], '[v]', fps));
ok(Math.abs(d[0] - (2 - 0.25 / fps)) < 1e-5 && Math.abs(d[1] - (1 - 0.25 / fps)) < 1e-5, 'a normal piece: a quarter frame short of its end');
d = durations(videoJoinStages([{ sourceIn: 19.9790, sourceOut: 19.9813 }], [0], '[v]', fps));
ok(d[0] > 0, `a sliver shorter than the guard keeps a positive length (${d[0]})`);
d = durations(videoJoinStages([{ sourceIn: 0, sourceOut: 3 }], [0], '[v]', null));
ok(d[0] === 3, 'no frame rate known: the whole piece');
console.log(`test_edited_join: ${checks} checks passed`);
