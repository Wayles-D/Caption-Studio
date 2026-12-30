/**
 * Stories from a script, 3D scenes and following the voice (V2.9.91):
 * shared/story.js, shared/motionStudio/voice.js, spaceScenes.js, drawn as the
 * export draws them.
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import canvasPkg from '@napi-rs/canvas';
import { scriptWords, readingTimes, timesFromVoice, timesFromPauses, speechSpans, splitBeats, planStory, storyScenes, keyWords, bigWord } from '../shared/story.js';
import { timesFor, followVoice, cue, LEAD } from '../shared/motionStudio/voice.js';
import { SPACE_SCENES, TABLE_SCENES, FILM_SCENES, ALIVE_SCENES, AD_SCENES, ROOMS } from '../shared/motionStudio/index.js';
import { createMotionLayer, normalizeMotionLayer, drawMotionLayer, motionLayerScene, motionLayerPictureAssets, motionLayerShowsVideo, motionPictureSource } from '../shared/motionLayer.js';
import { exportGlyphs } from './utils/motionGlyphs.js';

const { createCanvas, GlobalFonts, Path2D } = canvasPkg;
globalThis.Path2D = Path2D;
const fonts = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fonts');
['InstrumentSansNarrow-Regular.ttf', 'InstrumentSansNarrow-Bold.ttf'].forEach((f) => GlobalFonts.registerFromPath(path.join(fonts, f)));
[400, 700].forEach((w) => exportGlyphs.readySync('Instrument Sans Narrow', w));
GlobalFonts.registerFromPath(path.join(fonts, 'Kalam-Regular.ttf')); exportGlyphs.readySync('Kalam', 400); GlobalFonts.registerFromPath(path.join(fonts, 'Anton-Regular.ttf')); exportGlyphs.readySync('Anton', 400);

let passed = 0;
const ok = (is, name) => check(name, () => assert.ok(is, name));
const check = (name, fn) => { fn(); passed += 1; console.log(`  ok  ${name}`); };

const SCRIPT = `[thoughtful] For centuries, artists painted horses galloping… but nobody really knew what happened.

Then, in 1878, a photographer named Eadweard Muybridge decided to find out.

He set up twelve cameras along a racetrack in California. All four hooves left the ground at once.

And just like that, still pictures could bring movement to life.`;
const words = scriptWords(SCRIPT); const times = readingTimes(words);
const pic = (name, width = 1600, height = 900, more = {}) => ({ assetId: name, name, width, height, ...more });
const run = Array.from({ length: 6 }, (_, i) => pic(`run ${i + 1}.png`, 600, 400));

console.log('Story: the script');
check('notes to the voice are never words', () => { assert.equal(words[0].word, 'For'); assert.ok(!words.some((w) => /thoughtful|\[/.test(w.word))); });
check('a lone dash joins the word before it', () => assert.deepEqual(scriptWords('one — two').map((w) => w.word), ['one—', 'two']));
check('nothing said, nothing planned', () => { assert.deepEqual(scriptWords(' [calm] \n\n … '), []); assert.deepEqual(planStory({ words: [], times: [] }), []); });
check('scenes hold every word once, in order, at a watchable length', () => {
  const beats = splitBeats(words, times); assert.equal(beats[0].from, 0); assert.equal(beats.at(-1).to, words.length);
  beats.slice(1).forEach((b, i) => assert.equal(b.from, beats[i].to));
  beats.forEach((b) => assert.ok(times[b.to - 1].e - times[b.from].t < 8));
});
check('words on screen are always words that are said, in order', () => {
  planStory({ words, times }).forEach((b) => assert.ok(b.said.toLowerCase().replace(/[^\w ]/g, '').includes(b.line.toLowerCase().replace(/[^\w ]/g, '')), `${b.line} / ${b.said}`));
});
check('a line never ends on a small word, and keeps numbers', () => {
  assert.equal(keyWords('He set up twelve cameras along a racetrack in California.'.split(' ')), 'Twelve cameras along a racetrack');
  assert.equal(bigWord('Then, in 1878,'.split(' ')), '1878'); assert.equal(bigWord('a photographer named Eadweard Muybridge'.split(' ')), 'Muybridge');
});

console.log('Story: when each word is said');
const voice = words.map((w, i) => ({ word: w.word, start: 1 + i * 0.4, end: 1.3 + i * 0.4 }));
check('times come from the voice, word by word', () => timesFromVoice(words, voice).forEach((t, i) => assert.ok(Math.abs(t.t - voice[i].start) < 1e-9)));
check('a word the voice left out sits between its neighbours', () => {
  const t = timesFromVoice(words, voice.filter((_, i) => i !== 5)); assert.ok(t[5].t >= t[4].t && t[5].e <= t[6].t + 1e-9);
});
check('a voice saying something else is refused', () => assert.equal(timesFromVoice(words, 'cooking rice takes water salt and patience today'.split(' ').map((word, i) => ({ word, start: i, end: i + 1 }))), null));
check('a recording with no words: pauses land on the sentences', () => {
  // Spoken at a steady pace with a gap after each sentence and comma.
  const spans = []; const truth = []; let t = 0.5; let s = t;
  words.forEach(({ word }) => { const long = (1.4 + word.replace(/\W/g, '').length) * 0.06; truth.push(t); t += long; if (/[.,…]$/.test(word)) { spans.push({ s, e: t }); t += /[.…]$/.test(word) ? 0.6 : 0.3; s = t; } });
  const got = timesFromPauses(words, spans); const worst = Math.max(...got.map((g, i) => Math.abs(g.t - truth[i]))); assert.ok(worst < 0.25, `worst ${worst}`);
});
check('speech is found over a quiet room, silence is not', () => {
  const levels = [...Array(50).fill(0.002), ...Array(50).fill(0.2), ...Array(30).fill(0.003), ...Array(40).fill(0.15)]; const spans = speechSpans(levels, 0.02);
  assert.equal(spans.length, 2); assert.ok(Math.abs(spans[0].s - 1) < 0.03 && Math.abs(spans[1].s - 2.6) < 0.03); assert.deepEqual(speechSpans(Array(50).fill(0), 0.02), []);
});

console.log('Story: pictures');
const plan = planStory({ words, times, pictures: [pic('Eadweard Muybridge.jpg', 700, 1000), pic('Horse painting.jpg'), ...run] });
check('a picture goes where its name is said', () => { assert.ok(plan.find((b) => b.pictures[0]?.name === 'Eadweard Muybridge.jpg').said.includes('Muybridge')); assert.ok(plan.find((b) => b.pictures[0]?.name === 'Horse painting.jpg').said.includes('painted horses')); });
check('a run of pictures is walked past, then moves', () => { assert.ok(plan.find((b) => b.kind === 'photoWalk').said.includes('cameras')); assert.ok(plan.find((b) => b.kind === 'comeAlive').said.includes('movement')); assert.deepEqual(plan.find((b) => b.kind === 'photoWalk').pictures.map((p) => p.name), run.map((p) => p.name)); });
check('a cut-out stands before one big word', () => { const b = planStory({ words, times, pictures: [pic('Muybridge.png', 700, 900, { cutFrom: {} })] }).find((x) => x.kind === 'standOut'); assert.equal(b.line, '1878'); });
check('scenes follow one another with no gap, then the ending', () => {
  const scenes = storyScenes(plan, { ending: 'Made by me', source: (p) => motionPictureSource(p.assetId) });
  scenes.slice(1).forEach((s, i) => assert.ok(Math.abs(s.start - scenes[i].end) < 1e-9)); assert.equal(scenes[0].start, 0); assert.equal(scenes.at(-1).recipe, 'quietEnd'); assert.equal(scenes.at(-1).params.line, 'Made by me');
  assert.equal(scenes[0].params.flow, 'out'); assert.equal(scenes[1].params.flow, 'both');
});

console.log('Following the voice');
const heard = 'then in the end all four hooves left the ground at once'.split(' ').map((w, i) => ({ w, t: i * 0.5, e: i * 0.5 + 0.4 }));
check('words are found as said, commas and capitals aside', () => assert.deepEqual(timesFor('All four hooves, left', heard), [2, 2.5, 3, 3.5]));
check('the best run wins over an earlier common word', () => assert.deepEqual(timesFor('the ground', heard), [4, 4.5]));
check('words not said keep the scene\'s own timing', () => { assert.equal(timesFor('something else entirely', heard), null); assert.equal(cue('something else entirely', heard, 0.7), 0.7); });
check('each word of a scene comes in at its moment', () => {
  const scene = { nodes: [{ id: 'a', kind: 'text', text: { content: 'All four\nhooves' }, textAnim: { in: { style: 'rise', by: 'word', start: 0, gap: 0.1, each: 0.5 } } }, { id: 'b', kind: 'shape' }] };
  const out = followVoice(scene, heard); assert.deepEqual(out.nodes[0].textAnim.in.at, [2 - LEAD, 2.5 - LEAD, 3 - LEAD]); assert.equal(out.nodes[1], scene.nodes[1]); assert.equal(followVoice(scene, []), scene);
});
check('a motion keeps what it heard, and only when it follows', () => {
  const l = normalizeMotionLayer({ recipe: 'wordsStand', start: 0, end: 6, params: { line: 'All four hooves' }, follow: true, heard }); assert.equal(l.heard.length, heard.length); assert.equal(normalizeMotionLayer({ ...l, follow: false }).heard, undefined);
  const node = motionLayerScene(l, { canvasWidth: 640, canvasHeight: 360, glyphs: exportGlyphs }).nodes.find((n) => n.id === 'line'); assert.ok(Math.abs(node.textAnim.in.at[0] - 1.9) < 1e-6);
});

console.log('3D scenes');
const card = createCanvas(300, 200); { const c = card.getContext('2d'); c.fillStyle = '#ff0000'; c.fillRect(0, 0, 300, 200); }
const draw = (layer, time, W, H) => { const c = createCanvas(W, H); drawMotionLayer(c.getContext('2d'), layer, { canvasWidth: W, canvasHeight: H, time, glyphs: exportGlyphs, createCanvas: (w, h) => createCanvas(w, h), media: () => ({ image: card, width: 300, height: 200 }) }); return c.getContext('2d').getImageData(0, 0, W, H).data; };
const isRed = (d, i) => d[i] > 200 && d[i + 1] < 60 && d[i + 2] < 60;
const source = motionPictureSource('abc123'); const pictured = { picture: source, pictureRatio: 1.5, front: source, frontRatio: 1.5, surface: source, surfaceRatio: 1.5, back: source, backRatio: 1.5, pictures: [source, source, source], picturesRatio: 1.5 };
const { smallCaptions, ...ALIVE } = ALIVE_SCENES; const { cuedTitle, ...ADS } = AD_SCENES; const FILLING = { ...FILM_SCENES, ...ALIVE, ...ADS }; // captions lie over the video: they never fill
for (const [id, def] of Object.entries({ ...SPACE_SCENES, ...TABLE_SCENES, ...FILLING })) {
  check(`${def.label}: fills every frame, wide and tall, short and long, in every room`, () => {
    [[320, 180], [180, 320], [240, 240]].forEach(([W, H]) => [1.2, def.duration, 11].forEach((duration, q) => {
      const l = createMotionLayer({ recipe: id, duration, params: { ...pictured, look: Object.keys(ROOMS)[q], flow: 'both' } });
      [0, duration / 2, duration - 0.02].forEach((t) => { const d = draw(l, t, W, H); for (let i = 3; i < d.length; i += 4 * 17) assert.equal(d[i], 255, `${id} ${W}x${H} at ${t}: a hole`); });
    }));
  });
}
const said = (list) => list.map(([w, t]) => ({ w, t, e: t + 0.3 })); const lit = (d, W, H, is) => { let [n, x0, x1, y0, y1] = [0, W, 0, H, 0]; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (is(d, (y * W + x) * 4)) { n += 1; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return { n, x0, x1, y0, y1 }; };
check('a title that listens: not there before its word, bigger on the next, moved on the next, inside the frame, clear around it', () => {
  [[640, 360], [360, 640]].forEach(([W, H]) => {
    const l = normalizeMotionLayer({ recipe: 'cuedTitle', start: 0, end: 6, follow: true, heard: said([['title', 1], ['bigger', 2.5], ['lower', 4]]), params: { line: 'SNOW', when: 'title, bigger, lower', stops: '50 30 10 pop; 50 30 24 pop; 50 70 24 glide', color: '#FFFFFF' } });
    const at = (t) => lit(draw(l, t, W, H), W, H, (d, i) => d[i + 3] > 200); assert.equal(at(0.6).n, 0, 'before'); const [a, b, c] = [at(2.2), at(3.7), at(5.6)];
    assert.ok(a.n > 40 && b.x1 - b.x0 > (a.x1 - a.x0) * 1.5, `bigger ${JSON.stringify([a, b])}`); assert.ok((c.y0 + c.y1) / 2 > (b.y0 + b.y1) / 2 + H * 0.3, 'lower'); [a, b, c].forEach((q) => assert.ok(q.x0 > 2 && q.x1 < W - 3)); assert.equal(draw(l, 5.6, W, H)[3], 0, 'see-through');
  });
});
check('cut-outs on a see-through page let what is behind them show', () => {
  const d = draw(createMotionLayer({ recipe: 'comesAlive', duration: 4, params: { page: 'none', pictures: [source], picturesRatio: 1.5, spots: '50 80 40 there' } }), 2, 320, 180); assert.equal(d[3], 0); assert.ok(lit(d, 320, 180, isRed).n > 2000);
});
check('Follow is pressed when it is said, its two colours change places, and the comment is typed after', () => {
  [[640, 360], [360, 640]].forEach(([W, H]) => ['grey', 'night'].forEach((page) => {
    const l = normalizeMotionLayer({ recipe: 'followUs', start: 0, end: 7, follow: true, heard: said([['follow', 2], ['comment', 4]]), params: { line: 'follow, comment', name: 'Us', under: 'Soon', button: 'Follow', pressed: 'Following', comment: 'Hello there', page } });
    const dark = (d, i) => d[i] < 60 && d[i + 1] < 60 && d[i + 2] < 60; const mid = (t, is) => lit(draw(l, t, W, H), W, H, is).n; const [before, after] = [mid(1.8, dark), mid(3, dark)];
    if (page === 'grey') assert.ok(before > after * 1.4, `black, then white (${before}, ${after})`); const white = (d, i) => d[i] > 250 && d[i + 1] > 250 && d[i + 2] > 250; assert.ok(mid(6.5, white) > mid(3, white) * 1.5, 'a box to type in');
    const c = draw(l, 3, W, H); for (let i = 0; i < c.length; i += 4) assert.ok(!(c[i + 1] > c[i] + 45), 'nothing green');
  }));
});
check('a picture that has settled can be seen, beside the words and not under them', () => {
  const l = createMotionLayer({ recipe: 'photoSlide', params: { ...pictured, line: 'Beside it', under: '' } }); const d = draw(l, 3, 640, 360); let left = 640; let red = 0;
  for (let y = 0; y < 360; y++) for (let x = 0; x < 640; x++) if (isRed(d, (y * 640 + x) * 4)) { red += 1; left = Math.min(left, x); }
  assert.ok(red > 12000, `${red}`); let ink = 0; for (let y = 0; y < 300; y++) for (let x = 0; x < 640; x++) { const i = (y * 640 + x) * 4; if (d[i] < 60 && d[i + 1] < 60) { ink = Math.max(ink, x); } } assert.ok(ink > 50 && ink < left - 10, `words to ${ink}, picture from ${left}`);
});
check('a case file: closed, then open, then the pictures on it at full brightness, words in the frame and clear of them', () => {
  [[640, 360], [360, 640]].forEach(([W, H]) => {
    const l = createMotionLayer({ recipe: 'caseFile', duration: 5, params: { ...pictured, line: 'What we know', under: '', look: 'night' } }); const count = (d, is) => { let n = 0; for (let i = 0; i < d.length; i += 4) if (is(d, i)) n += 1; return n; };
    const white = (d, i) => d[i] > 215 && d[i + 1] > 215 && d[i + 2] > 215; const page = (t) => count(draw({ ...l, params: { ...l.params, line: ' ' } }, t, W, H), white);
    assert.ok(page(0.85) < 60, 'the page is hidden while it is closed'); assert.ok(page(1.45) > 3000, 'and seen once open');
    const d = draw(l, 4.6, W, H); let red = 0; let first = W; let low = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (isRed(d, (y * W + x) * 4)) { red += 1; first = Math.min(first, x); low = Math.max(low, y); }
    assert.ok(red > 9000, `pictures ${red}`); let ink = 0; let edge = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (white(d, (y * W + x) * 4)) { if (W > H ? x < first - 12 : y > low + 14) { ink += 1; if (x < W * 0.03 || x > W * 0.97) edge += 1; } }
    assert.ok(ink > 700, `words ${ink}`); assert.equal(edge, 0, 'words run off the frame');
  });
});
check('a trail: each clue is in view when it is said, and its photo is not hidden by its shadow', () => {
  const heard2 = [['first', 0.5], ['then', 3], ['photo', 3.2], ['last', 6]].map(([w, t]) => ({ w, t, e: t + 0.3 }));
  [[640, 360], [360, 640]].forEach(([W, H]) => {
    const l = normalizeMotionLayer({ recipe: 'trail', start: 0, end: 8, follow: true, heard: heard2, params: { stops: 'First, + Then photo, Last', pictures: [source], picturesRatio: 1.5 } });
    const red = (t) => { const d = draw(l, t, W, H); let n = 0; let edge = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (isRed(d, (y * W + x) * 4)) { n += 1; if (x < W * 0.04 || x > W * 0.96) edge += 1; } return [n, edge]; };
    assert.ok(red(1.2)[0] < 200, 'not there before it is said'); const [n, edge] = red(4.2); assert.ok(n > 9000, `the photo, bright (${n})`); assert.equal(edge, 0, 'inside the frame'); assert.ok(red(7.6)[0] < 1500, 'and left behind after');
  });
});
check('the swap: the first thing until the second is said, then the second in the same spot, and never both', () => {
  const [one, two, far] = ['aaa111', 'bbb222', 'ccc333'].map(motionPictureSource); const art = Object.fromEntries([[one, '#ff0000'], [two, '#00ff00'], [far, '#0000ff']].map(([k, colour]) => { const c = createCanvas(300, 200); const g = c.getContext('2d'); g.fillStyle = colour; g.fillRect(0, 0, 300, 200); return [k, c]; }));
  const look = (l, time, W, H) => { const c = createCanvas(W, H); drawMotionLayer(c.getContext('2d'), l, { canvasWidth: W, canvasHeight: H, time, glyphs: exportGlyphs, createCanvas: (w, h) => createCanvas(w, h), media: (k) => ({ image: art[k], width: 300, height: 200 }) }); const d = c.getContext('2d').getImageData(0, 0, W, H).data; const n = { red: 0, green: 0, x: 0 }; for (let i = 0; i < d.length; i += 4) { if (d[i] > 180 && d[i + 1] < 60) { n.red += 1; n.x += (i / 4) % W; } if (d[i + 1] > 180 && d[i] < 60) { n.green += 1; n.x += (i / 4) % W; } } n.x /= Math.max(1, n.red + n.green); return n; };
  [[640, 360], [360, 640]].forEach(([W, H]) => { const l = normalizeMotionLayer({ recipe: 'swapTrick', start: 0, end: 4, follow: true, heard: [{ w: 'bus', t: 0.6, e: 0.8 }, { w: 'hearse', t: 2, e: 2.4 }], params: { line: 'Bus, Hearse', back: far, backRatio: 1.5, pictures: [one, two], picturesRatio: 1.5 } });
    const [a, b] = [look(l, 1.7, W, H), look(l, 2.3, W, H)]; assert.ok(a.red > W * H * 0.1 && a.green < 30, JSON.stringify(a)); assert.ok(b.green > W * H * 0.1 && b.red < 30, JSON.stringify(b)); assert.ok(Math.abs(a.x - b.x) < W * 0.03, 'in the same spot'); });
});
check('film: a frame named is centred in view and cropped to itself; it jams when the word is said', () => {
  const l = createMotionLayer({ recipe: 'filmStrip', duration: 4, params: { how: 'slide', line: 'One, two', pictures: [source, source], picturesRatio: 1.5 } }); const d = draw(l, 1.3, 640, 360); let [top, low] = [360, 0]; for (let y = 0; y < 360; y++) if (isRed(d, (y * 640 + 320) * 4)) { if (y > 20 && y < 340) { top = Math.min(top, y); low = Math.max(low, y); } }
  assert.ok(low - top > 290, 'nearly fills the height'); let gap = 0; for (let y = 0; y < 360; y++) if (!isRed(d, (y * 640 + 320) * 4)) gap += 1; assert.ok(gap >= 6, 'and there is a line between it and the next');
  const j = normalizeMotionLayer({ recipe: 'filmStrip', start: 0, end: 4, follow: true, heard: [{ w: 'jammed', t: 2, e: 2.4 }], params: { how: 'jam', line: 'jammed', pictures: [source], picturesRatio: 1.5 } }); const moved = (p, q) => { const [m, n] = [draw(j, p, 320, 180), draw(j, q, 320, 180)]; let c = 0; for (let i = 0; i < m.length; i += 4) if (Math.abs(m[i] - n[i]) > 40) c += 1; return c; }; assert.ok(moved(3.2, 3.3) < 900, 'stuck'); assert.ok(moved(1, 1.03) > 900, 'running before');
});
check('a tour of a screen reads its stops, and nonsense stops do no harm', () => {
  for (const stops of ['20 30 3; 80 70 4', '', 'x y z;;; 9 9', '-50 900 99']) { const d = draw(createMotionLayer({ recipe: 'screenTour', duration: 4, params: { line: 'One, Two', stops } }), 2, 160, 90); for (let i = 3; i < d.length; i += 4 * 13) assert.equal(d[i], 255); }
});
check('a stamp comes down when its word is said; a desk is cleared to the one thing', () => {
  const ink = (d) => { let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 150 && d[i + 1] < 70 && d[i + 2] < 80) n += 1; return n; };
  const s = normalizeMotionLayer({ recipe: 'stampIt', start: 0, end: 3, follow: true, heard: [{ w: 'go', t: 1.5, e: 1.8 }], params: { words: 'Go' } }); assert.ok(ink(draw(s, 1.3, 640, 360)) < 20); assert.ok(ink(draw(s, 1.9, 640, 360)) > 2500);
  const c = createMotionLayer({ recipe: 'clearDesk', duration: 4, params: { line: 'The one', others: 'x' } }); const yellow = (d) => { let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] > 180 && d[i + 2] < 150) n += 1; return n; }; assert.ok(yellow(draw(c, 0.2, 640, 360)) > 5000); assert.equal(yellow(draw(c, 3.8, 640, 360)), 0);
  const pen = draw(c, 3.8, 640, 360); let blue = 0; for (let i = 0; i < pen.length; i += 4) if (pen[i] < 70 && pen[i + 2] > 60 && pen[i + 2] > pen[i] + 25) blue += 1; assert.ok(blue > 600, `its words are there (${blue})`);
});
check('the pictures they show are kept for the export', () => assert.deepEqual(motionLayerPictureAssets([createMotionLayer({ recipe: 'photoWalk', params: { pictures: [motionPictureSource('one'), motionPictureSource('two')] } })]).map((a) => a.assetId), ['one', 'two']));
check('small captions: each word as it is said, one phrase at a time, inside the frame, one colour, the video seen behind', () => {
  assert.ok(smallCaptions); const heard = 'In 1896 a bus turned into a funeral carriage'.split(' ').map((w, i) => ({ w, t: 0.3 + i * 0.4, e: 0.6 + i * 0.4 }));
  const lit = (d, W) => { let n = 0; let edge = 0; let tint = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 190 && d[i + 3] > 200) { const x = (i / 4) % W; n += 1; if (x < W * 0.05 || x > W * 0.95) edge += 1; if (d[i] - d[i + 2] > 20) tint += 1; } return [n, edge, tint]; };
  for (const line of ['In 1896 a bus / turned into a funeral carriage', '']) for (const [W, H] of [[640, 360], [360, 640]]) for (const place of ['bottom', 'top', 'middle', 'left', 'right']) for (const moves of ['still', 'drift', 'turn', 'steps']) {
    const l = { ...createMotionLayer({ recipe: 'smallCaptions', duration: 5, params: { line, place, moves } }), follow: true, heard };
    const [none] = lit(draw(l, 0.05, W, H), W); const [some, e1] = lit(draw(l, 0.95, W, H), W); const [more, e2, tint] = lit(draw(l, 1.65, W, H), W);
    assert.equal(none, 0, `${place}: nothing before it is said`); assert.ok(some > 10 && more > some, `${place} ${W}: ${some} then ${more}`); assert.equal(e1 + e2 + tint, 0, 'inside the frame, and white');
    assert.equal(draw(l, 1.65, W, H)[place === 'top' ? (W * H - 1) * 4 + 3 : 3], 0, 'the video is seen');
  }
});
check('captions that fall leave the frame, and ones that climb back end in their place', () => {
  const heard = [{ w: 'thrown', t: 0.5, e: 0.8 }, { w: 'away', t: 0.9, e: 1.2 }]; const count = (moves, t) => { const d = draw({ ...createMotionLayer({ recipe: 'smallCaptions', duration: 4, params: { line: 'thrown away', moves } }), follow: true, heard }, t, 640, 360); let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 190 && d[i + 3] > 200) n += 1; return n; };
  assert.ok(count('fall', 1.15) > 40); assert.equal(count('fall', 2.3), 0); assert.ok(Math.abs(count('back', 1.5) - count('still', 1.5)) < 8);
});
check('comes alive: an empty page, then each thing on its word; one turns white and back; one takes the place of the nearest', () => {
  const heard = [{ w: 'one', t: 1, e: 1.2 }, { w: 'two', t: 3, e: 3.2 }]; const make = (line, spots, n = 1) => ({ ...createMotionLayer({ recipe: 'comesAlive', duration: 5, params: { pictures: Array(n).fill(source), line, spots, camera: 'still', page: 'night' } }), follow: true, heard });
  const tally = (l, t) => { const d = draw(l, t, 640, 360); let red = 0; let white = 0; for (let i = 0; i < d.length; i += 4) { if (isRed(d, i)) red += 1; if (d[i] > 235 && d[i + 1] > 235 && d[i + 2] > 235) white += 1; } return [red, white]; };
  const plain = make('one', '50 95 60 up'); assert.deepEqual(tally(plain, 0.8), [0, 0]); const full = tally(plain, 2.5)[0]; assert.ok(full > 5000, `${full}`);
  const lit = make('*one*', '50 95 60 up'); assert.equal(tally(lit, 1.36)[0], 0); assert.ok(tally(lit, 1.36)[1] > full * 0.6, 'only its shape, in white'); assert.ok(Math.abs(tally(lit, 2.5)[0] - full) < full * 0.02, 'its own colours again');
  const swapped = make('one, two', '50 95 60 up; 50 95 60 swap', 2); assert.ok(Math.abs(tally(swapped, 4.5)[0] - full) < full * 0.08); const thrown = make('one', '50 95 60 toss'); assert.ok(tally(thrown, 0.9)[0] > 5000); assert.equal(tally(thrown, 2.6)[0], 0);
});
check('paper: it waves on its way in and lies flat at the end; away: it drives out of the frame', () => {
  const make = (way) => ({ ...createMotionLayer({ recipe: 'comesAlive', duration: 5, params: { pictures: [source], line: 'one', spots: `50 90 60 ${way}`, camera: 'still', page: 'night' } }), follow: true, heard: [{ w: 'one', t: 1, e: 1.2 }] });
  const red = (l, t) => { const d = draw(l, t, 640, 360); const tops = []; let n = 0; for (let x = 0; x < 640; x += 4) for (let y = 0, first = true; y < 360; y += 1) if (isRed(d, (y * 640 + x) * 4)) { n += 1; if (first) { tops.push(y); first = false; } } return [n, tops]; };
  const [flat] = red(make('up'), 4.5); const p = make('paper'); assert.equal(red(p, 0.8)[0], 0); const [some, tops] = red(p, 1.9); assert.ok(some > flat * 0.3, `${some} of ${flat}`); assert.ok(Math.max(...tops) - Math.min(...tops) > 14, 'its top edge is a wave');
  const [end] = red(p, 4.5); assert.ok(Math.abs(end - flat) < flat * 0.02, `${end} ${flat}`); const a = make('away'); assert.ok(red(a, 0.7)[0] > flat * 0.9); assert.equal(red(a, 2.6)[0], 0);
});
check('rise: the pieces of one picture flow up, the front one first, and end exactly in place', () => {
  const at = '25 60 30 rise; 75 95 30 rise'; const l = createMotionLayer({ recipe: 'comesAlive', duration: 5, params: { pictures: [source, source], line: '', spots: at, camera: 'still', page: 'night' } });
  const half = (t) => { const d = draw(l, t, 640, 360); const n = [0, 0]; let lowest = 0; for (let i = 0; i < d.length; i += 4) if (isRed(d, i)) { const x = (i / 4) % 640; n[x < 320 ? 0 : 1] += 1; if (x < 320) lowest = Math.max(lowest, Math.floor(i / 4 / 640)); } return [...n, lowest]; };
  assert.deepEqual(half(0).slice(0, 2), [0, 0]); let front = null; let behind = null; for (let t = 0; t < 1.5; t += 1 / 30) { const [a, b] = half(t); if (b > 50 && front === null) front = t; if (a > 50 && behind === null) behind = t; }
  assert.ok(front !== null && behind > front, `${front} then ${behind}`); const [a, b, low] = half(1.7); assert.ok(a > 5000 && b > 5000); assert.ok(Math.abs(low - 216) <= 4, `${low}`); assert.deepEqual(half(3.5).slice(0, 2).map((n) => Math.round(n / 400)), [a, b].map((n) => Math.round(n / 400)), 'it stays put');
});
check('small captions: words nobody says stay to the end, and a soft shade sits behind them', () => {
  const make = (more) => createMotionLayer({ recipe: 'smallCaptions', duration: 3, params: { line: 'Built with us', ...more } }); const lit = (d) => { let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 190 && d[i + 3] > 200) n += 1; return n; };
  const early = lit(draw(make(), 1.5, 640, 360)); assert.ok(early > 40); assert.ok(Math.abs(lit(draw(make(), 2.95, 640, 360)) - early) < 8, 'still there at the end');
  const at = (d, x, y) => d[(y * 640 + x) * 4 + 3]; const plain = draw(make(), 1.5, 640, 360); const shaded = draw(make({ shade: 'soft' }), 1.5, 640, 360); assert.equal(at(plain, 20, 332), 0); assert.ok(at(shaded, 20, 332) > 90); assert.equal(at(shaded, 20, 60), 0, 'only behind the words');
});
check('a little theatre: the curtain is shut, opens, and can shut again', () => {
  const mid = (theatre, t) => { const d = draw(createMotionLayer({ recipe: 'comesAlive', duration: 4, params: { ...pictured, back: '', theatre, page: 'green', spots: '20 95 20 up; 80 95 20 up; 80 95 20 up' } }), t, 640, 360); const i = (150 * 640 + 300) * 4; return d[i] > d[i + 1]; };
  assert.ok(mid('open', 0.05) && !mid('open', 2) && !mid('close', 1) && mid('close', 3.97) && !mid('stage', 2));
});
check('a screen shows the video only when asked to', () => { assert.equal(motionLayerShowsVideo(createMotionLayer({ recipe: 'screenShow', params: { shows: 'video' } })), true); assert.equal(motionLayerShowsVideo(createMotionLayer({ recipe: 'screenShow' })), false); });
check('a line may be left out, the main one may not', () => { const { params } = createMotionLayer({ recipe: 'photoSlide', params: { line: '  ', under: '' } }); assert.equal(params.under, ''); assert.ok(params.line); });

{
  // Only words, said late: the picture before stays until just before them, and nothing overlaps.
  const plan = [{ kind: 'photoSlide', line: 'A boat', pictures: [], start: 0, end: 3 }, { kind: 'wordsStand', line: 'Nobody knew', pictures: [], start: 3, end: 7 }, { kind: 'wordsStand', line: 'The end', pictures: [], start: 7, end: 9 }];
  const heard = [{ w: 'but', t: 3.2, e: 3.4 }, { w: 'nobody', t: 5, e: 5.4 }, { w: 'knew', t: 5.5, e: 6 }, { w: 'the', t: 7.2, e: 7.3 }, { w: 'end', t: 7.4, e: 7.9 }];
  const out = storyScenes(plan, { source: () => '', heard });
  ok(Math.abs(out[1].start - 4.45) < 0.01 && out[0].end === out[1].start && out[1].end === 7 && out[2].start === 7, 'an empty room does not wait for its words');
  ok(storyScenes(plan, { source: () => '' })[1].start === 3, 'with no voice, scenes stay as planned');
}
{
  // A long answer: spaces first, then the same JSON; a late failure carries its status.
  const { keepAnswering } = await import('./utils/longAnswer.js'); const http = await import('http');
  const ask = (work) => new Promise((resolve) => { const srv = http.createServer((q, res) => { res.status = (c) => { res.statusCode = c; return res; }; res.json = (b) => { res.end(JSON.stringify(b)); return res; }; work(res, keepAnswering(res, () => res.status(500).json({ quick: true }), 20)); }).listen(0, async () => { const r = await fetch(`http://localhost:${srv.address().port}`); const text = await r.text(); srv.close(); resolve({ code: r.status, text, body: JSON.parse(text) }); }); });
  const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
  const good = await ask(async (res) => { await wait(90); res.status(200).json({ success: true }); });
  ok(good.code === 200 && /^ +\{/.test(good.text) && good.body.success && !('lateStatus' in good.body), 'a long answer is kept alive and reads the same');
  ok((await ask(async (res) => { await wait(90); res.status(499).json({ success: false }); })).body.lateStatus === 499, 'a late refusal says its status');
  ok((await ask(async (res, a) => { await wait(90); a.next(new Error('x')); })).body.lateStatus === 500, 'a late failure is still an answer');
  ok((await ask(async (res) => { res.status(400).json({ success: false }); })).code === 400, 'a quick refusal is as it was');
}
console.log(`\nStory, 3D scenes and voice: ${passed} checks passed.`);
