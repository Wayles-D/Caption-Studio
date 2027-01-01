/** How far the smoother copy is (utils/proxyVideo.js shareDone), read from what ffmpeg prints. */
import assert from 'node:assert/strict';
import { shareDone } from './utils/proxyVideo.js';

assert.equal(shareDone('frame=  10 fps=0.0 q=28.0 size= 1kB time=00:00:03.00 bitrate=1', 12), 0.25);
assert.equal(shareDone('time=00:00:03.00 x\rframe=2 time=00:01:00.00 x', 120), 0.5, 'the latest of two');
assert.equal(shareDone('time=00:00:20.00', 12), 0.99, 'never done before it is');
assert.equal(shareDone('time=-00:00:00.02', 12), null, 'before the first picture');
assert.equal(shareDone('time=N/A', 12), null);
assert.equal(shareDone('time=00:00:03.00', null), null, 'a video with no known length');
console.log('Preview copy: 6 checks passed.');
