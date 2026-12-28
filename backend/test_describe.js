/**
 * DESCRIBE IT (V2.9.86) — a motion from plain words, on BHYND's own AI.
 * Checked with a stand-in AI: a plan is read out of any answer and made safe;
 * every kind of plan builds a scene that draws, inside the frame, on wide,
 * tall and square; nonsense never breaks it; the server's limits, waits,
 * second tries, errors and Stop. What a real model writes is not tested here.
 */
process.env.NODE_ENV = 'test';
import assert from 'assert';
import express from 'express';
import { createCanvas, Path2D } from '@napi-rs/canvas';
import { planSystemPrompt, SET_BY_HAND, planUserMessage, readPlan, normalizePlan, buildPlan, checkDescription, PLAN_LIMITS } from '../shared/motionStudio/ai/plan.js';
import { normalizeMotionLayer, drawMotionLayer, prepareMotionLayer, MOTION_RECIPE_IDS, MOTION_RECIPES } from '../shared/motionLayer.js';
import { valueAt } from '../shared/motionStudio/edit.js';
import { normalizeScene } from '../shared/motionStudio/index.js';
import { registerBackendCanvasFonts } from './utils/graphicsFontLoader.js';
import { exportGlyphs } from './utils/motionGlyphs.js';
import { resetDescribeCounts, describeLeft } from './services/describeService.js';
import aiRouter from './routes/aiRoute.js';

if (typeof globalThis.Path2D !== 'function') globalThis.Path2D = Path2D;
registerBackendCanvasFonts();
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };
console.log('--- Describe it: plans, building them, the server ---');
await exportGlyphs.ready('Poppins', 700);
const FRAMES = [[1080, 608], [1080, 1920], [1080, 1080]];
const build = (plan, [width, height] = FRAMES[1], pictures = []) => buildPlan(plan, { width, height, glyphs: exportGlyphs, pictures });

// ── The brief ──
{
  const p = planSystemPrompt();
  const plain = planSystemPrompt({ pictures: false });
  ok(plain.length < 9500, `the brief stays short (${plain.length} characters): the account's allowance is small`);
  ok(p.length < 11700, `with pictures it says a little more, no more (${p.length})`);
  ok(!plain.includes('photoToss(') && plain.includes('travelMap(') && plain.includes('quietEnd('), 'nobody is told of picture scenes when they have none');
  ok(MOTION_RECIPE_IDS.every((id) => p.includes(`${id}(`) !== SET_BY_HAND.includes(id)), 'it knows every ready-made scene but the ones set by hand');
  // Every example in it is a plan BHYND builds exactly as written.
  const examples = [...p.matchAll(/-> (\{.*\})$/gm)].map((m) => JSON.parse(m[1]));
  ok(examples.length === 3 && examples.every((e) => normalizePlan(e).items.length === e.items.length), 'its own examples are good plans');
  examples.forEach((e) => e.items.forEach((it, i) => Object.keys(it).forEach((k) => ok(normalizePlan(e).items[i][k] !== undefined, `the example's "${k}" is understood`))));
  const u = planUserMessage({ request: ' make it blue ', width: 1080, height: 1920, room: 3.21, pictures: [{}, {}], plan: { length: 3, items: [] } });
  ok(/tall/.test(u) && /3\.2 s/.test(u) && /1 to 2/.test(u) && /FULL new plan/.test(u) && u.endsWith('make it blue'), 'it is told the frame, the time left, the pictures, the plan so far and the words');
  ok(checkDescription('') && checkDescription('a') && checkDescription('x'.repeat(PLAN_LIMITS.request + 1)) && !checkDescription('snow'), 'descriptions are checked');
}

// ── Reading an answer ──
{
  const good = '{"length":3,"items":[{"kind":"words","text":"Hi"}]}';
  ok(readPlan(good).plan.items[0].text === 'Hi', 'plain JSON');
  ok(readPlan(`<think>{"no":1}</think>Sure!\n\`\`\`json\n${good}\n\`\`\``).plan, 'JSON inside chatter, after its thinking');
  ok(readPlan('no').error && readPlan('{"length":').error && readPlan('{"length":3}').error && readPlan('').error && readPlan(null).error, 'anything else is an error it can act on');
  const p = normalizePlan({ length: 999, camera: 'cam-push', background: ['red', '#abc'], items: [
    { kind: 'words', text: 'A', in: 'Pop In', out: 'pop_out', size: 'LARGE', at: 'Top Left', effects: ['neon', 'split', 'grain'], start: -4, end: 9999 },
    { kind: 'icon', icon: 'shopping-cart' }, { kind: 'icon', icon: 'coffee cup' }, { kind: 'icon', icon: 'zzqqxx' },
    { kind: 'dragon' }, null, 7, { kind: 'words', text: '   ' }, { kind: 'particles', look: 'lava' }, { text: 'no kind' }, { kind: 'shape', shape: 'circle', becomes: 'circle', copies: 1e9, grow: -5 }
  ] });
  ok(p.length === 15 && p.camera === 'push' && p.background.join() === '#AABBCC', 'the length, camera and colours are made safe');
  const [w] = p.items;
  ok(w.in === 'pop' && w.out === 'pop' && w.size === 'large' && w.at === 'top-left' && w.effects.join() === 'neon' && w.start === 0 && w.end === 15, 'names are understood however they are written; neon is worn alone');
  ok(p.items[1].icon === 'ShoppingCart' && /Coffee/.test(p.items[2].icon) && p.items[3].kind === 'shape', 'icons are found by name or by what they mean; none like it becomes a shape');
  ok(p.items.length === 6 && p.items[4].kind === 'words' && !p.items[5].becomes && p.items[5].copies === 20 && p.items[5].grow === 0.3, 'what does not exist is left out, the rest is kept');
  ok(JSON.stringify(normalizePlan(p)) === JSON.stringify(p), 'a safe plan stays as it is');
  ok(normalizePlan({ items: Array(50).fill({ kind: 'words', text: 'x' }) }).items.length === PLAN_LIMITS.items, 'never too many parts');
}

// ── Building ──
const newCanvas = (w, h) => createCanvas(w, h);
const video = createCanvas(64, 64); { const c = video.getContext('2d'); c.fillStyle = '#4488AA'; c.fillRect(0, 0, 64, 64); }
const lit = (made, time, [w, h]) => {
  const W = Math.round(w / 6); const H = Math.round(h / 6);
  const c = createCanvas(W, H); const ctx = c.getContext('2d');
  const l = normalizeMotionLayer({ start: 0, end: made.duration, ...(made.recipe ? { recipe: made.recipe, params: made.params } : { scene: made.scene }) });
  drawMotionLayer(ctx, l, { canvasWidth: W, canvasHeight: H, time, glyphs: exportGlyphs, createCanvas: newCanvas, media: () => ({ image: video, width: 64, height: 64 }) });
  const d = ctx.getImageData(0, 0, W, H).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 8) n++;
  return n;
};
{
  // Every value the brief offers, one at a time, in every frame shape.
  const brief = planSystemPrompt();
  const offered = (re) => re.exec(brief)[1].split('|');
  const ins = offered(/"in": ([a-z0-9|-]+)/); const outs = offered(/"out": ([a-z0-9|-]+)/); const loops = offered(/"loop": ([a-z0-9|-]+)/); const effects = offered(/"effects": up to \d of ([a-z0-9|]+)/i);
  ok(ins.length > 12 && outs.length > 10 && loops.length >= 6 && effects.length === 14, 'the brief offers what the app has');
  const base = { kind: 'words', text: 'Big news' };
  const plans = [
    ...ins.map((x) => ({ ...base, in: x })), ...outs.map((x) => ({ ...base, out: x })), ...loops.map((x) => ({ ...base, loop: x })), ...effects.map((x) => ({ ...base, effects: [x], effectColor: '#FF0000' })),
    ...['words', 'letters', 'typewriter'].map((x) => ({ ...base, in: x })), ...['bold', 'tall', 'hand', 'script', 'elegant'].map((x) => ({ ...base, font: x, box: '#FFFFFF' })),
    ...['circle', 'square', 'star', 'hexagon', 'line'].map((x) => ({ kind: 'shape', shape: x, becomes: 'star', in: 'draw-on', colorTo: '#00FF00' })),
    ...['row', 'ring', 'grid'].map((x) => ({ kind: 'icon', icon: 'Heart', copies: 7, spread: x, size: 'small' })), ...['small', 'medium', 'large', 'huge', 'full'].map((x) => ({ kind: 'video', shape: 'circle', size: x })),
    { kind: 'shape', shape: 'square', color: ['#FF0000', '#0000FF'], path: ['off-left', 'center', 'top-right'], grow: 1.6, loop: 'float' }, { kind: 'picture', picture: 9 }
  ];
  for (const frame of FRAMES) for (const it of plans) {
    const made = build({ length: 4, items: [it] }, frame);
    ok(lit(made, 2, frame) > 20, `${JSON.stringify(it)} is there half-way through, ${frame}`);
    ok(JSON.stringify(normalizeScene(JSON.parse(JSON.stringify(made.scene)))) === JSON.stringify(made.scene), 'and is saved whole');
  }
  for (const look of offered(/"look" ([a-z|]+)/i)) ok(lit(build({ length: 4, items: [{ kind: 'particles', look, start: 1, amount: 'lots' }] }), 1.5, FRAMES[1]) > 5, `${look} flies`);
  // In, then gone: nothing hangs about after its end.
  for (const out of outs.filter((o) => o !== 'none')) ok(lit(build({ length: 4, items: [{ ...base, end: 2.5, out }] }), 3, FRAMES[1]) === 0, `${out}: gone after its end`);
}
{
  // Words stay inside the frame, wherever and however long.
  const long = 'A very long line that somebody typed without thinking about how it fits';
  for (const frame of FRAMES) for (const at of ['center', 'top', 'bottom', 'left', 'right', 'top-left', 'bottom-right', [0, 0], [1, 1]]) for (const size of ['small', 'huge']) for (const box of [null, '#000000']) {
    const made = build({ length: 4, items: [{ kind: 'words', text: long, at, size, box, in: 'none', out: 'none' }] }, frame);
    const W = Math.round(frame[0] / 3); const H = Math.round(frame[1] / 3);
    const c = createCanvas(W, H); const ctx = c.getContext('2d');
    drawMotionLayer(ctx, normalizeMotionLayer({ start: 0, end: 4, scene: made.scene }), { canvasWidth: W, canvasHeight: H, time: 2, glyphs: exportGlyphs, createCanvas: newCanvas });
    const d = ctx.getImageData(0, 0, W, H).data; let edge = 0; let all = 0;
    for (let yy = 0; yy < H; yy++) for (let xx = 0; xx < W; xx++) if (d[(yy * W + xx) * 4 + 3] > 200) { all++; if (xx < 4 || yy < 4 || xx >= W - 4 || yy >= H - 4) edge++; }
    ok(all > 100 && edge === 0, `${at} ${size} ${box ? 'boxed ' : ''}words are inside ${frame} (${edge} of ${all} at the edge)`);
  }
  // Things in one place at one time are under each other; at different times they share it.
  const y = (s, i) => valueAt(s.nodes[i], 'transform.y', 2);
  const stacked = build({ length: 4, items: [{ kind: 'icon', icon: 'Star', in: 'fade' }, { kind: 'words', text: 'Under it', in: 'fade' }] }).scene;
  ok(y(stacked, 1) - y(stacked, 0) > 150, 'stacked');
  const turns = build({ length: 4, items: [{ kind: 'icon', icon: 'Star', end: 2, in: 'none', out: 'none' }, { kind: 'icon', icon: 'Heart', start: 2, in: 'none', out: 'none' }] }).scene;
  ok(y(turns, 0) === y(turns, 1), 'in turn, in the same place');
}
{
  const colour = (plan) => { const t = build(plan).scene.nodes.find((n) => n.kind === 'text'); return t.text.color; };
  ok(colour({ background: ['#FFFFFF'], items: [{ kind: 'words', text: 'x', color: '#FFFFAA' }] }) === '#0A0A0C', 'words that could not be read on their background are changed');
  ok(colour({ background: ['#101010'], items: [{ kind: 'words', text: 'x', color: '#FFFFAA' }] }) === '#FFFFAA', 'and left alone when they can');
  const pic = build({ items: [{ kind: 'picture', picture: 2 }] }, FRAMES[1], [{ assetId: 'a', width: 10, height: 10 }, { assetId: 'b', width: 200, height: 100 }]).scene.nodes[0];
  ok(pic.media.source === 'image:b' && pic.media.w === pic.media.h * 2, 'their picture, in its own shape');
  const r = build({ ready: 'neonSign', settings: { word: 'Hello', neon: '#00FF00', nope: 1 } });
  ok(r.recipe === 'neonSign' && r.params.word === 'Hello' && r.params.neon === '#00FF00' && !('nope' in r.params), 'a ready-made scene with its settings');
  for (const id of MOTION_RECIPE_IDS) { const m = build({ ready: id, settings: {} }); const l = normalizeMotionLayer({ start: 0, end: m.duration, recipe: m.recipe, params: m.params }); await prepareMotionLayer(l, exportGlyphs); ok(m.duration === MOTION_RECIPES[id].duration && lit(m, m.duration * 0.5, FRAMES[1]) >= 0, `${id} by name`); }
  const l = normalizeMotionLayer({ start: 0, end: 4, scene: stackedScene(), plan: normalizePlan({ items: [{ kind: 'words', text: 'x' }] }) });
  ok(normalizeMotionLayer(JSON.parse(JSON.stringify(l))).plan.items[0].text === 'x' && !normalizeMotionLayer({ ...l, plan: 'x' }).plan && !normalizeMotionLayer({ ...l, plan: { a: 'x'.repeat(20000) } }).plan, 'the plan is saved with its motion, never a huge or odd one');
  function stackedScene() { return build({ items: [{ kind: 'words', text: 'x' }] }).scene; }
}

// ── The server ──
const realFetch = globalThis.fetch;
const asked = []; let answers = [];
globalThis.fetch = async (url, o) => {
  if (!String(url).includes('api.groq.com')) return realFetch(url, o);
  asked.push({ headers: o.headers, body: JSON.parse(o.body) });
  const a = answers.length > 1 ? answers.shift() : answers[0];
  if (a === 'hang') return new Promise((_, no) => { o.signal.addEventListener('abort', () => no(Object.assign(new Error('x'), { name: 'AbortError' }))); });
  if (a === 'down') throw new Error('ECONNRESET');
  return new Response(typeof a.body === 'string' ? a.body : JSON.stringify(a.body), { status: a.status || 200, headers: a.headers || {} });
};
const says = (text) => ({ body: { choices: [{ message: { content: text } }] } });
const PLAN = says('{"note":"Done.","length":3,"items":[{"kind":"words","text":"Hi"}]}');
const app = express(); app.use(express.json()); app.use('/api/ai', aiRouter);
const server = app.listen(0); const base = `http://localhost:${server.address().port}/api/ai/describe`;
const post = async (body = {}, ip = '1.1.1.1', signal) => { const r = await realFetch(base, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': `${ip}, 10.0.0.1` }, body: JSON.stringify({ request: 'say hi', width: 1080, height: 1920, ...body }), signal }); return { status: r.status, ...(await r.json()) }; };
const status = async (ip = '1.1.1.1') => (await realFetch(base, { headers: { 'x-forwarded-for': ip } })).json();
const quiet = console.warn; console.warn = () => {};
try {
  ['DESCRIBE_API_KEY', 'DESCRIBE_MODEL', 'WHISPER_API_KEY', 'CAPTION_ANALYSIS_MODEL'].forEach((k) => delete process.env[k]);
  ok((await status()).available === false && (await post()).status === 503, 'without a key it says so');
  Object.assign(process.env, { WHISPER_API_KEY: 'caption-key', CAPTION_ANALYSIS_MODEL: 'openai/gpt-oss-20b', DESCRIBE_DAILY_PER_PERSON: '3', DESCRIBE_DAILY_TOTAL: '5' });
  answers = [PLAN];
  const first = await post({ pictures: 1, plan: { items: [{ kind: 'words', text: 'before' }] } });
  ok(first.status === 200 && first.plan.items[0].text === 'Hi' && first.left === 2, 'a plan comes back, and how many are left');
  const sent = asked[0];
  ok(sent.headers.Authorization === 'Bearer caption-key' && sent.body.model === 'openai/gpt-oss-20b' && sent.body.reasoning_effort === 'low' && sent.body.max_completion_tokens <= 2000, 'on the captions\' key and model, kept small');
  ok(/before/.test(sent.body.messages[1].content) && !JSON.stringify(first).includes('caption-key'), 'the plan so far goes along; the key never comes back');
  Object.assign(process.env, { DESCRIBE_API_KEY: 'own-key', DESCRIBE_MODEL: 'some/model' });
  await post();
  ok(asked[1].headers.Authorization === 'Bearer own-key' && asked[1].body.model === 'some/model' && !('reasoning_effort' in asked[1].body), 'or on its own key and model');

  answers = [says('sorry, no'), PLAN];
  ok((await post()).status === 200 && asked.length === 4 && /only the JSON/.test(asked[3].body.messages[3].content), 'an answer that cannot be used is asked for once more');
  const over = await post();
  ok(over.status === 429 && over.code === 'used_up' && over.left === 0 && asked.length === 4, 'after today\'s share nothing is asked');
  answers = [says('sorry')];
  ok((await post({}, '2.2.2.2')).code === 'no_plan' && (await status('2.2.2.2')).left === 2, 'one that failed is not counted');
  answers = [PLAN];
  await post({}, '2.2.2.2'); await post({}, '3.3.3.3');
  ok(/Everyone/.test((await post({}, '4.4.4.4')).message), 'the whole app has its share too');
  ok(describeLeft('1.1.1.1', Date.now() + 86400000) === 3, 'and it all starts again the next day');

  process.env.DESCRIBE_DAILY_PER_PERSON = '100'; process.env.DESCRIBE_DAILY_TOTAL = '100'; resetDescribeCounts();
  answers = [{ status: 429, headers: { 'retry-after': '0.2' }, body: {} }, PLAN];
  ok((await post()).status === 200, 'a short wait is waited out');
  answers = [{ status: 429, headers: { 'retry-after': '40' }, body: {} }];
  const busy = await post();
  ok(busy.status === 429 && /40 seconds/.test(busy.message), 'a long one is told');
  answers = [{ status: 400, body: { error: { message: 'json_validate_failed' } } }, PLAN];
  asked.length = 0;
  ok((await post()).status === 200 && asked[0].body.response_format && !asked[1].body.response_format, 'a model without JSON answers is asked plainly');
  for (const [a, code] of [[{ status: 401, body: 'secret detail' }, 'not_configured'], [{ status: 500, body: 'secret detail' }, 'failed'], ['down', 'unreachable']]) { answers = [a]; const r = await post(); ok(r.code === code && !/secret/.test(r.message), `${code}: in plain words`); }
  asked.length = 0;
  ok((await post({ request: '' })).status === 400 && (await post({ request: 'x'.repeat(5000) })).status === 400 && (await post({ width: 'x' })).status === 400 && !asked.length, 'a bad request asks nothing');
  answers = [PLAN];
  ok((await post({ plan: 'nonsense', pictures: 'x', room: {} })).status === 200, 'odd extras are ignored');
  const before = (await status()).left;
  answers = ['hang'];
  const stop = new AbortController(); const going = post({}, '1.1.1.1', stop.signal).catch(() => 'stopped');
  await new Promise((r) => setTimeout(r, 150)); stop.abort();
  ok((await going) === 'stopped', 'Stop stops');
  await new Promise((r) => setTimeout(r, 150));
  ok((await status()).left === before, 'and is not counted');
} finally { console.warn = quiet; server.close(); globalThis.fetch = realFetch; }
console.log(`✅ Describe it: ${checks} checks passed`);
