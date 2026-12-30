/**
 * WHOSE TURN IT IS (renderCache.js, V2.9.83): exports before background work.
 *
 *  1. background passes of several projects run one at a time;
 *  2. an export stops them, finishes first, and they finish afterwards;
 *  3. a newer version of a project stops the drawing of the older one.
 *
 *   node backend/test_render_turns.js
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { makeTestClip } from './testClip.js';
import { renderFromChunks, requestPrerender, prerenderStatus, dropRenderCache } from './utils/renderCache.js';

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'bhynd-turns-'));
const video = makeTestClip(work, { seconds: 6 });
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`); if (!ok) failures += 1; };
const words = Array.from({ length: 14 }, (_, i) => ({ word: `word${i}`, start: 0.2 + i * 0.4, end: 0.5 + i * 0.4 }));
const styles = { currentPreset: 'bold-yellow', preset: 'bold-yellow', fontFamily: 'Montserrat', fontSize: 14, captionMode: 'sentence', animationMode: 'karaoke', position: 'bottom', marginV: 300, captionAnimationType: 'pop' };
const project = (name, extra = {}) => ({ videoPath: video, words, styles: { ...styles, ...extra }, exportSize: 'hd', dir: path.join(work, name) });
const framesFolders = (name) => { try { return fs.readdirSync(path.join(work, name)).filter((f) => /^frames-/.test(f)).length; } catch { return 0; } };
const ready = (name) => { const s = prerenderStatus(name); return !!s && s.upToDate && !s.rendering; };
const until = async (fn, ms = 90000) => { const end = Date.now() + ms; while (!fn()) { if (Date.now() > end) return false; await new Promise((r) => setTimeout(r, 25)); } return true; };

const names = ['a', 'b', 'c'];
let most = 0;
const watch = setInterval(() => { most = Math.max(most, names.filter((n) => framesFolders(n)).length); }, 5);
names.forEach((n, i) => requestPrerender(n, project(n, { marginV: 300 + i })));
await until(() => names.some((n) => framesFolders(n)));
const out = path.join(work, 'export.mp4');
const exported = await renderFromChunks('mine', { ...project('mine', { marginV: 500 }), outputPath: out });
check(exported === true && fs.statSync(out).size > 1000, 'the export is made');
check(!names.some(ready), 'before any of the background work that was ahead of it');
check(await until(() => names.every(ready)), 'the background work finishes afterwards');
clearInterval(watch);
check(most === 1, `background passes ran one at a time (most at once: ${most})`);

requestPrerender('d', project('d', { marginV: 310 }));
await until(() => framesFolders('d'));
requestPrerender('d', project('d', { marginV: 420 }));
check(await until(() => ready('d')), 'a newer version of a project replaces the older one being drawn');
const two = path.join(work, 'two.mp4');
const t0 = Date.now();
check(await renderFromChunks('d', { ...project('d', { marginV: 420 }), outputPath: two }) === true && Date.now() - t0 < 4000, 'and its export only joins');

// A dropped project does not hold the turn.
requestPrerender('e', project('e', { marginV: 330 }));
await until(() => framesFolders('e'));
dropRenderCache('e');
requestPrerender('f', project('f', { marginV: 340 }));
check(await until(() => ready('f')), 'a project let go of does not hold up the next');

fs.rmSync(work, { recursive: true, force: true });
console.log(failures ? `\n${failures} FAILED` : '\nALL PASS');
process.exit(failures ? 1 : 0);
