/**
 * LIST CARDS (V2.8.6) — finding lists in what was said (shared/listDetection.js
 * and the AI's answer, checked by resolveAiLists), where the cards go
 * (shared/listCards.js cardBoxes), how each looks over time (still to come,
 * being talked about, already said, leaving), the sounds, and a REAL ffmpeg
 * export: the list layer is drawn by the exporter exactly as the preview
 * draws it.
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { tryRenderCaptionsWithGraphics } from './utils/graphicsExport.js';
import { detectLists } from '../shared/listDetection.js';
import { normalizeList, listFromFound, withTimeline, cardBoxes, cardStateAt, listSoundPlan, listBoundaryTimes, LIST_ARRANGEMENTS } from '../shared/listCards.js';
import { resolveAiLists } from './services/listAnalysisService.js';

console.log('--- List cards (detection, layout, states, sounds, AI answer, real ffmpeg render) ---');

const WIDTH = 360;
const HEIGHT = 640;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-list-'));

function run(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, args);
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
    proc.on('error', reject);
    proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(stderr.slice(-2000)))));
  });
}

const say = (text) => {
  let t = 0.2;
  return text.split(' ').map((word, wordIndex) => { const w = { word, start: +t.toFixed(2), end: +(t + 0.25).toFixed(2), wordIndex }; t += 0.32; return w; });
};

console.log('\n[1] Finding lists in what was said');
{
  const found = detectLists(say('Here are three things you need to grow online. First, consistency. Second, good lighting. And third, a strong hook.'));
  assert.strictEqual(found.length, 1);
  assert.strictEqual(found[0].count, 3);
  assert.deepStrictEqual(found[0].items.map((it) => it.title), ['CONSISTENCY', 'GOOD LIGHTING', 'STRONG HOOK']);
  const numbered = detectLists(say('5 tips for better videos. Number one, plan it. Number two, light it. Number three, cut it.'));
  assert.deepStrictEqual(numbered[0]?.items.slice(0, 3).map((it) => it.title), ['PLAN', 'LIGHT', 'CUT'], '"number one / two / three" markers');
  assert.strictEqual(numbered[0].count, 5, 'the announced count is kept, even when fewer are found');
  assert.deepStrictEqual(detectLists(say('I bought three apples and two pears today.')), [], 'a number without a list noun is not a list');
  const office = (rest) => detectLists(say('Here are 5 home office hacks to boost your productivity. ' + rest))[0];
  assert.deepStrictEqual(office('One, get a monitor stand. Two, use a timer. Three, add plants.').items.slice(0, 3).map((it) => it.title), ['GET MONITOR STAND', 'USE TIMER', 'ADD PLANTS'], '"One, … Two, …"');
  assert.deepStrictEqual(office('Hack one is a monitor stand. Hack two is a timer.').items.slice(0, 2).map((it) => it.title), ['MONITOR STAND', 'TIMER'], '"hack one / hack two"');
  // The way people really talk: "first", "second", "my next one", "another one", "the last one".
  const loose = detectLists(say('Here are five home office hacks to work better. The first one is a monitor stand. The second one is good lighting. My next one is a standing desk. Another one is plants. And the last one, a clear desk.'))[0];
  assert.deepStrictEqual(loose.items.map((it) => it.title), ['MONITOR STAND', 'GOOD LIGHTING', 'STANDING DESK', 'PLANTS', 'CLEAR DESK'], '"my next one", "another one", "the last one"');
  const guessed = office('Get a monitor stand. Use a timer. Add some plants. Open a window. Clear your desk.');
  assert.strictEqual(guessed.guessed, true);
  assert.strictEqual(guessed.items.length, 5, 'no markers: one item per following sentence');
  // A REAL video ("5 home office hacks", Whisper transcript): "First…", "Next…",
  // "My new recent favorite is this…" (no number at all), "Fourth is…",
  // "Last is…" — each on its own card, "last" on the fifth, and no sentence
  // that only describes an item ("It's a low-profile device…") taken for one.
  const real = JSON.parse(fs.readFileSync(new URL('./fixtures/home-office-hacks-transcript.json', import.meta.url), 'utf8'));
  const RIGHT = ['MONITOR LIGHT BAR', 'HEADPHONE HOOK', 'ANCHOR CHARGING STATION', 'HOURGLASS TIMER', 'CALDIGIT DOCK'];
  for (const events of [real.semanticEvents, []]) {
    const lists = detectLists(real.words, events);
    assert.strictEqual(lists.length, 1, 'one list, not one from the words and another from the analysis');
    assert.strictEqual(lists[0].count, 5);
    assert.deepStrictEqual(lists[0].items.map((it) => it?.title), RIGHT, `the real video, ${events.length ? 'with' : 'without'} the analysis marks`);
    assert.deepStrictEqual(lists[0].items.map((it) => it.wordIndex), [16, 48, 79, 103, 135], 'each card lights up as its item begins');
  }
  // "Last" is the last card, even when one in between was never said.
  const gap = detectLists(say('Here are four tips for sleep. First, no screens. Second, a cool room. Last, a fixed bedtime.'))[0];
  assert.deepStrictEqual(gap.items.map((it) => it?.title ?? null), ['NO SCREENS', 'COOL ROOM', null, 'FIXED BEDTIME'], '"last" goes on card 4; card 3 waits');
  const fromAnalysis = detectLists(say('So here are 5 home office hacks. A monitor stand. Then a cheap timer.'), [{ type: 'list_start', wordIndex: 2 }, { type: 'list_item', wordIndex: 7 }, { type: 'list_item', wordIndex: 10 }]);
  assert.strictEqual(fromAnalysis[0].source, 'analysis', 'the import analysis marks come first');
  console.log('✓ ordinals, "number N", "hack one", "One, …", "my next / another / the last one", sentence-by-sentence, the analysis marks; plain counting is not a list');
}

console.log('\n[2] The AI\'s answer is checked against the transcript');
{
  const words = say('Here are three tips. Use a timer. Then plants. Finally a clear desk.');
  const lists = resolveAiLists({ lists: [
    { announceWordIndex: 2, count: 3, items: [{ wordIndex: 5, title: 'timer!' }, { wordIndex: 8, title: 'plants' }, { wordIndex: 12, title: 'a really clear desk please' }] },
    { announceWordIndex: 999, count: 3, items: [] },
    { announceWordIndex: 2, count: 40, items: [{ wordIndex: 5, title: 'x' }] }
  ] }, words);
  assert.strictEqual(lists.length, 1, 'an index outside the transcript, or an absurd count, is dropped');
  assert.deepStrictEqual(lists[0].items.map((it) => it.title), ['TIMER', 'PLANTS', 'A REALLY CLEAR'], 'titles cleaned and kept to three words');
  assert.strictEqual(lists[0].items[1].at, words[8].start, 'each item lands on its word');
  const placed = resolveAiLists({ lists: [{ announceWordIndex: 2, count: 4, items: [{ wordIndex: 5, title: 'timer', position: 1 }, { wordIndex: 12, title: 'desk', position: 4 }] }] }, words);
  assert.deepStrictEqual(placed[0].items.map((it) => it?.title ?? null), ['TIMER', null, null, 'DESK'], 'the AI\'s "last one" goes on the last card');
  const unruly = resolveAiLists({ lists: [{ announceWordIndex: 2, count: 3, items: [{ wordIndex: 5, title: 'a', position: 3 }, { wordIndex: 8, title: 'b', position: 3 }] }] }, words);
  assert.deepStrictEqual(unruly[0].items.map((it) => it?.title ?? null), ['A', null, 'B'], 'a position that leaves no room for the rest is not trusted (A falls back to card 1)');
  const backwards = resolveAiLists({ lists: [{ announceWordIndex: 6, count: 3, items: [{ wordIndex: 3, title: 'before' }, { wordIndex: 9, title: 'after' }] }] }, words);
  assert.deepStrictEqual(backwards[0].items.map((it) => it?.title ?? null), ['AFTER', null, null], 'an item before its announcement is not part of it');
  console.log('✓ indices checked, items after the announcement, titles tidy');
}

console.log('\n[3] Every arrangement stays inside the frame, the tidy ones without overlapping');
for (const { id: arrangement } of LIST_ARRANGEMENTS) {
  for (const n of [2, 3, 5, 8, 10]) {
    for (const y of [10, 42, 90]) {
      const list = normalizeList({ id: `lst_${arrangement}${n}`, count: n, items: Array.from({ length: n }, (_, i) => ({ id: `i${i}`, title: '', at: null })), layout: { arrangement, columns: 3, y } });
      const boxes = cardBoxes(list, WIDTH, HEIGHT);
      assert.strictEqual(boxes.length, n);
      boxes.forEach((b, i) => {
        assert.ok(b.cx - b.w / 2 >= -1 && b.cx + b.w / 2 <= WIDTH + 1, `${arrangement} ×${n} at ${y}%: card ${i} inside left/right`);
        assert.ok(b.cy - b.h / 2 >= -1 && b.cy + b.h / 2 <= HEIGHT + 1, `${arrangement} ×${n} at ${y}%: card ${i} inside top/bottom`);
      });
      if (arrangement !== 'scatter') {
        for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
          const a = boxes[i]; const b = boxes[j];
          assert.ok(!(Math.abs(a.cx - b.cx) < (a.w + b.w) / 2 - 0.5 && Math.abs(a.cy - b.cy) < (a.h + b.h) / 2 - 0.5), `${arrangement} ×${n}: cards ${i} and ${j} apart`);
        }
      }
    }
  }
}
console.log('✓ row, column, grid, scatter — 2 to 10 cards, high, middle and low');

console.log('\n[4] How each card looks as the list is spoken');
{
  const base = { id: 'lst_s', count: 3, announceAt: 1, items: [{ id: 'a', title: 'ONE', at: 2 }, { id: 'b', title: 'TWO', at: 3 }, { id: 'c', title: 'THREE', at: null }] };
  const list = withTimeline(normalizeList(base));
  assert.strictEqual(cardStateAt(list, 0, 0.9), null, 'nothing before the announcement');
  assert.strictEqual(cardStateAt(list, 0, 1.5)?.state, 'upcoming', 'all the cards pop up on the announcement, waiting');
  assert.strictEqual(cardStateAt(list, 2, 1.9)?.state, 'upcoming');
  assert.strictEqual(cardStateAt(list, 0, 2.2).state, 'current', 'the card being talked about');
  assert.strictEqual(cardStateAt(list, 0, 3.2).state, 'done', 'said, and the next one has started');
  assert.strictEqual(cardStateAt(list, 1, 3.2).state, 'current');
  assert.strictEqual(cardStateAt(list, 2, 3.2).state, 'upcoming', 'a card never said keeps waiting');
  assert.ok(list.t.end > 3 && cardStateAt(list, 0, list.t.end) === null, 'the list ends after its hold');
  const leaving = withTimeline(normalizeList({ ...base, states: { done: 'leave', doneAfter: 1 } }));
  assert.ok(cardStateAt(leaving, 0, 2.9), 'still there before its seconds are up');
  assert.strictEqual(cardStateAt(leaving, 0, 3.6), null, 'gone after the chosen seconds');
  assert.strictEqual(cardStateAt(leaving, 0, 5.5), null, 'and never comes back');
  assert.ok(listBoundaryTimes(leaving).includes(3), 'the exporter cuts where it leaves');
  const hidden = withTimeline(normalizeList({ ...base, states: { upcoming: 'hidden' } }));
  assert.strictEqual(cardStateAt(hidden, 1, 2.5), null, '"Hidden": a card comes up only when it is said');
  assert.strictEqual(cardStateAt(hidden, 1, 3.1)?.state, 'current');
  console.log('✓ waiting, current, done, leaving after N seconds, hidden until said');

  const sounds = listSoundPlan(list);
  assert.strictEqual(sounds.filter((s) => s.key.includes(':pop:')).length, 3, 'a pop for each card');
  assert.ok(sounds.every((s) => s.at >= 1), 'no sound before the announcement');
  const custom = listSoundPlan(withTimeline(normalizeList({ ...base, sounds: { pop: null, reveal: 'micro-tick-sharp' } })));
  assert.deepStrictEqual(custom.map((s) => [s.soundId, s.at]), [['micro-tick-sharp', 2], ['micro-tick-sharp', 3]], 'no pops; a sound as each item is said');
  console.log('✓ pop and reveal sounds, any from the library, or none');
}

console.log('\n[5] In the exported file');
const src = path.join(work, 'src.mp4');
await run(['-y', '-f', 'lavfi', '-i', `color=c=0x203040:s=${WIDTH}x${HEIGHT}:d=4:r=25`,
  '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=4',
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', src]);
const list = withTimeline(listFromFound({ start: 0.5, count: 2, announce: 'two things', items: [{ title: 'ONE', at: 1.5 }, { title: 'TWO', at: 2.5 }] },
  { cardColour: '#FFFFFF', layout: { arrangement: 'column' }, states: { upcoming: 'dim', current: 'plain' } }), (t) => t, 4);
const out = path.join(work, 'list.mp4');
const ok = await tryRenderCaptionsWithGraphics(src, [], {
  preset: 'caps-white', fontFamily: 'Poppins', fontSize: '20', position: 'bottom', captionMode: 'sentence', lists: [list]
}, out, path.join(work, 'frames'));
assert.strictEqual(ok, true, 'rendered by the graphics pipeline');

/** Inside a card's box: how bright it is, and how much of it is dark title. */
async function cardAt(time, b) {
  const raw = path.join(work, `f-${Math.round(time * 1000)}.raw`);
  await run(['-y', '-ss', String(time), '-i', out, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', raw]);
  const buf = fs.readFileSync(raw);
  let light = 0; let dark = 0; let n = 0;
  for (let y = Math.round(b.cy - b.h * 0.4); y < b.cy + b.h * 0.4; y++) for (let x = Math.round(b.cx - b.w * 0.4); x < b.cx + b.w * 0.4; x++) {
    const i = (y * WIDTH + x) * 3; const sum = buf[i] + buf[i + 1] + buf[i + 2];
    light += sum / 765; if (sum < 150) dark++;
    n++;
  }
  return { light: +(light / n).toFixed(3), dark: +(dark / n).toFixed(3) };
}
const boxes = cardBoxes(list, WIDTH, HEIGHT);
const before = await cardAt(0.2, boxes[1]);
const waiting = await cardAt(1.9, boxes[1]);
const said = await cardAt(3.0, boxes[1]);
console.log(`  card 2: before the list ${JSON.stringify(before)}, waiting ${JSON.stringify(waiting)}, said ${JSON.stringify(said)}`);
assert.ok(before.light < 0.3, 'no card before the announcement');
assert.ok(waiting.light > before.light + 0.15 && waiting.light < 0.75, 'popped up on the announcement, dimmed while it waits');
assert.ok(said.light > waiting.light + 0.1, 'full brightness once said');
assert.ok(said.dark > 0.02, 'with its title drawn on it');
console.log('✓ the cards pop up on the announcement, wait dimmed, light up titled as each is said — in the export');

console.log('\n[6] Keyframes (V2.9.1): the set glides and grows as the list goes on');
{
  const { listAtTime, routeListLayoutEdit, keyframeListNow } = await import('../shared/listCards.js');
  const moving = withTimeline(normalizeList({
    id: 'lst_kf', count: 2, announceAt: 0.5, cardColour: '#FFFFFF', layout: { arrangement: 'row', x: 40, y: 50 },
    items: [{ id: 'a', title: 'ONE', at: 0.8 }, { id: 'b', title: 'TWO', at: 1.0 }],
    states: { upcoming: 'plain', current: 'plain' }, hold: 3,
    keyframes: [{ t: 0.5, easing: 'linear', values: { positionX: 40, scale: 1 } }, { t: 2.5, easing: 'linear', values: { positionX: 60, scale: 1.2 } }]
  }), (t) => t, 4);
  assert.strictEqual(moving.keyframes.length, 2, 'kept on load');
  assert.strictEqual(listAtTime(moving, 2.0).layout.x, 50, 'half way across (times count from the announcement at 0.5s)');
  assert.strictEqual(listAtTime(moving, 2.0).layout.scale, 1.1);
  const edited = routeListLayoutEdit(moving, { ...moving, layout: { ...moving.layout, y: 70 } }, 2.0);
  assert.strictEqual(edited.layout.y, 50, 'the resting place stays…');
  assert.ok(edited.keyframes.some((k) => Math.abs(k.t - 1.5) < 1e-9 && k.values.positionY === 70), '…the move is a keyframe at the playhead');
  assert.strictEqual(keyframeListNow(moving, 2.0).find((k) => Math.abs(k.t - 1.5) < 1e-9).values.positionX, 50, '◆ holds where it is now');
  const wider = cardBoxes(listAtTime(moving, 3.5), WIDTH, HEIGHT)[0].w / cardBoxes(listAtTime(moving, 0.6), WIDTH, HEIGHT)[0].w;
  assert.ok(Math.abs(wider - 1.2) < 0.01, 'size 120%: each card a fifth wider');

  const out2 = path.join(work, 'list-kf.mp4');
  assert.strictEqual(await tryRenderCaptionsWithGraphics(src, [], { preset: 'caps-white', fontFamily: 'Poppins', fontSize: '20', position: 'bottom', captionMode: 'sentence', lists: [moving] }, out2, path.join(work, 'frames2')), true);
  const centreX = async (time) => {
    const raw = path.join(work, `kf-${Math.round(time * 1000)}.raw`);
    await run(['-y', '-ss', String(time), '-i', out2, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', raw]);
    const buf = fs.readFileSync(raw);
    let sx = 0; let n = 0;
    for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) { const i = (y * WIDTH + x) * 3; if (buf[i] + buf[i + 1] + buf[i + 2] > 700) { sx += x; n++; } }
    return n ? (sx / n / WIDTH) * 100 : null;
  };
  const early = await centreX(0.9);
  const mid = await centreX(2.0);
  const late = await centreX(3.5);
  console.log(`  the set's centre: ${early.toFixed(1)}% → ${mid.toFixed(1)}% → ${late.toFixed(1)}% (keyframes 40% → 60%)`);
  assert.ok(Math.abs(early - 40) < 2 && Math.abs(mid - 50) < 2 && Math.abs(late - 60) < 2, 'the export draws the set where its keyframes put it');
  console.log('✓ position and size keyframes, through edits and in the export');
}

console.log('\n[7] One card animated on its own (V2.9.4): a card already said turns red');
{
  const { cardAtTime, routeCardEdit, keyframeCardNow, normalizeList: norm } = await import('../shared/listCards.js');
  let list = withTimeline(normalizeList({
    id: 'lst_card', count: 2, announceAt: 0.5, cardColour: '#FFFFFF', layout: { arrangement: 'row', x: 50, y: 50 },
    items: [{ id: 'a', title: 'ONE', at: 0.8 }, { id: 'b', title: 'TWO', at: 1.6 }], states: { upcoming: 'plain', current: 'plain', done: 'stay' }, hold: 3
  }), (t) => t, 4);
  let a = list.items[0];
  a = { ...a, keyframes: keyframeCardNow(list, a, 1.0) };
  const red = routeCardEdit(list, a, { ...a, cardColour: '#FF0000' }, 2.0);
  assert.strictEqual(red.cardColour, undefined, 'the card keeps following the list at rest…');
  assert.deepStrictEqual(red.keyframes.map((k) => [+k.t.toFixed(2), k.values.fillColor]), [[0.5, '#FFFFFF'], [1.5, '#FF0000']], '…its new colour is a keyframe at the playhead');
  list = withTimeline(norm({ ...list, items: [{ ...red, keyframes: red.keyframes.map((k) => ({ ...k, easing: 'linear' })) }, list.items[1]] }), (t) => t, 4);
  assert.strictEqual(cardAtTime(list, list.items[0], 1.5).cardColour, '#808080'.replace('808080', 'FF8080'), 'half way: half way to red');
  assert.strictEqual(cardAtTime(list, list.items[1], 1.5), list.items[1], 'the other card is untouched');
  const s = cardAtTime(list, { ...list.items[0], keyframes: [{ t: 0, values: { scale: 1, rotation: 0, opacity: 100, positionX: 0 } }, { t: 2, easing: 'linear', values: { scale: 2, rotation: 90, opacity: 0, positionX: 20 } }] }, 1.5);
  assert.deepStrictEqual([s.scale, s.rotation, s.opacity, s.dx], [1.5, 45, 50, 10], 'size, turn, opacity and position animate too');

  const out3 = path.join(work, 'list-card.mp4');
  assert.strictEqual(await tryRenderCaptionsWithGraphics(src, [], { preset: 'caps-white', fontFamily: 'Poppins', fontSize: '20', position: 'bottom', captionMode: 'sentence', lists: [list] }, out3, path.join(work, 'frames3')), true);
  const box = cardBoxes(list, WIDTH, HEIGHT)[0];
  const colourAt = async (time) => {
    const raw = path.join(work, `card-${Math.round(time * 1000)}.raw`);
    await run(['-y', '-ss', String(time), '-i', out3, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', raw]);
    const buf = fs.readFileSync(raw);
    const i = (Math.round(box.cy + box.h * 0.38) * WIDTH + Math.round(box.cx - box.w * 0.3)) * 3;
    return [buf[i], buf[i + 1], buf[i + 2]];
  };
  const before = await colourAt(0.9);
  const after = await colourAt(2.5);
  console.log(`  card 1 in the export: ${JSON.stringify(before)} → ${JSON.stringify(after)}`);
  assert.ok(before[0] > 220 && before[1] > 220, 'white while it is said');
  assert.ok(after[0] > 200 && after[1] < 70 && after[2] < 70, 'red once the list has moved on');
  console.log('✓ one card keyframed alone — colour, size, turn, opacity, position — in the editor and the export');
}

fs.rmSync(work, { recursive: true, force: true });
console.log('\nAll list card checks passed.');
