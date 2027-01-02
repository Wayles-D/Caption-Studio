/**
 * MOTION CODE (Motion Studio, Stage 4) — motion written as code, the way
 * After Effects expressions and Remotion work, run in a SANDBOX (QuickJS
 * compiled to WebAssembly): the code cannot reach the page, the network, the
 * files or the clock, it gets a memory cap and a time limit, and the same code
 * gives the same answer in the preview and in the export.
 *
 * Two kinds of code:
 *
 *   EXPRESSIONS   one per property — node.code = { 'transform.y': 'value + sin(time * 4) * 40' }.
 *                 Runs every frame; `value` is the property's own value at
 *                 that moment (its keyframes, or its fixed setting), and the
 *                 code's answer is what is drawn. An expression that fails
 *                 leaves the value as it was and reports why.
 *   SCENE SCRIPT  one per motion layer — builds the scene's parts once, when
 *                 it is run (shape({...}), text({...}), keys([...]) …). Its
 *                 result is saved as an ordinary scene, so the export draws
 *                 exactly what the preview showed without running it again.
 *
 * The engine loads on first use (loadMotionCode). Until it is in, expressions
 * leave values as they are and the preview redraws when it lands
 * (onMotionCodeReady). The export waits for it before drawing.
 *
 * The full list of what code can use is ./codeApi.js (it is also the brief
 * an AI is given in Stage 5).
 */
import { LOUD_RATE, LOUD_BEFORE } from './soundMotion.js';
import { applyEasing, isEasing } from '../motion/easing.js';

/** Time limits (ms): one expression on one frame, and one scene script. */
export const EXPRESSION_BUDGET_MS = 50;
export const SCRIPT_BUDGET_MS = 2000;
/** The most code a property / a script may hold, and the most parts a script may make. */
export const MAX_EXPRESSION_LENGTH = 4000;
export const MAX_SCRIPT_LENGTH = 50000;
export const MAX_SCRIPT_PARTS = 2000;

const MEMORY_LIMIT = 32 * 1024 * 1024;
const SCRIPT_MEMORY_LIMIT = 96 * 1024 * 1024;
const STACK_LIMIT = 192 * 1024;

// --- The helpers code can use (they run INSIDE the sandbox) ----------------------------------
// Shared by expressions and scripts. Everything is deterministic: Math.random
// is seeded, Date is gone.
const HELPERS = String.raw`
delete globalThis.Date;
var __partSeed = 1, __rcount = 0, __logs = [];
var __rand = (function () {
  var s = 1;
  return {
    seed: function (n) { s = (n | 0) || 1; },
    next: function () {
      s = (s + 0x6D2B79F5) | 0;
      var t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
  };
})();
Math.random = function () { return __rand.next(); };
function __hash(n, seed) {
  var h = (Math.imul(n | 0, 0x27d4eb2d) ^ Math.imul(seed | 0, 0x165667b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function __seedOf(v) {
  if (typeof v === 'number' && isFinite(v)) return Math.floor(v * 1000) | 0;
  var s = String(v), h = 2166136261;
  for (var i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h | 0;
}
var PI = Math.PI, TAU = Math.PI * 2;
['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'sqrt', 'abs', 'min', 'max', 'floor', 'ceil', 'round', 'pow', 'exp', 'log', 'sign', 'hypot'].forEach(function (k) { globalThis[k] = Math[k]; });
function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
function radians(deg) { return deg * Math.PI / 180; }
function degrees(rad) { return rad * 180 / Math.PI; }
function __hex(n) { var s = Math.round(clamp(n, 0, 255)).toString(16); return s.length < 2 ? '0' + s : s; }
function rgb(r, g, b) { return ('#' + __hex(r) + __hex(g) + __hex(b)).toUpperCase(); }
function __parse(c) {
  var m = /^#?([0-9a-f]{6})$/i.exec(String(c));
  if (!m) throw new Error('"' + c + '" is not a colour like "#FF3366".');
  var n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function hsl(h, s, l) {
  h = ((h % 360) + 360) % 360; s = clamp(s, 0, 100) / 100; l = clamp(l, 0, 100) / 100;
  var c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2, r = 0, g = 0, b = 0;
  if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; } else if (h < 180) { g = c; b = x; }
  else if (h < 240) { g = x; b = c; } else if (h < 300) { r = x; b = c; } else { r = c; b = x; }
  return rgb((r + m) * 255, (g + m) * 255, (b + m) * 255);
}
function mix(a, b, p) {
  var x = __parse(a), y = __parse(b); p = clamp(p, 0, 1);
  return rgb(x[0] + (y[0] - x[0]) * p, x[1] + (y[1] - x[1]) * p, x[2] + (y[2] - x[2]) * p);
}
function lerp(a, b, p) { return typeof a === 'string' ? mix(a, b, p) : a + (b - a) * p; }
function linear(t, t0, t1, v0, v1) {
  if (arguments.length === 3) { v1 = t1; v0 = t0; t1 = 1; t0 = 0; }
  var p = t1 === t0 ? 1 : clamp((t - t0) / (t1 - t0), 0, 1);
  return lerp(v0, v1, p);
}
function ease(t, t0, t1, v0, v1, curve) {
  if (arguments.length <= 4 && typeof v0 !== 'number' && typeof v0 !== 'string') { curve = v0; v1 = t1; v0 = t0; t1 = 1; t0 = 0; }
  var p = t1 === t0 ? 1 : clamp((t - t0) / (t1 - t0), 0, 1);
  return lerp(v0, v1, __ease(p, curve === undefined ? 'cubic-in-out' : String(curve)));
}
function __noise1(x, seed) {
  var i = Math.floor(x), f = x - i, a = __hash(i, seed) * 2 - 1, b = __hash(i + 1, seed) * 2 - 1;
  return a + (b - a) * (f * f * f * (f * (f * 6 - 15) + 10));
}
function noise(x, y) {
  if (y === undefined) return __noise1(x, 7);
  var j = Math.floor(y), g = y - j, w = g * g * g * (g * (g * 6 - 15) + 10);
  var a = __noise1(x, __seedOf(j)), b = __noise1(x, __seedOf(j + 1));
  return a + (b - a) * w;
}
function __fractal(x, seed, octaves) {
  var sum = 0, amp = 1, freq = 1, norm = 0;
  for (var o = 0; o < Math.max(1, octaves); o++) { sum += __noise1(x * freq, seed + o * 7919) * amp; norm += amp; amp *= 0.5; freq *= 2; }
  return sum / norm;
}
function wiggle(freq, amount, octaves, t) {
  var at = t === undefined ? time : t;
  var drift = __fractal(at * (freq === undefined ? 2 : freq), __partSeed, octaves || 2) * (amount === undefined ? 20 : amount);
  return typeof value === 'number' ? value + drift : drift;
}
function random(lo, hi, key) {
  var r = __hash(key === undefined ? __rcount++ : __seedOf(key), __partSeed);
  if (lo === undefined) return r;
  if (hi === undefined) { hi = lo; lo = 0; }
  return lo + (hi - lo) * r;
}
var __levels = null;
function loud(t) {
  if (!__levels || !__levels.length) return 0;
  var at = clamp(((t === undefined ? time : t) + ${LOUD_BEFORE}) * ${LOUD_RATE}, 0, __levels.length - 1), i = Math.floor(at);
  return lerp(__levels[i], __levels[Math.min(i + 1, __levels.length - 1)], at - i) / 100;
}
function __setLevels(json) { __levels = json ? JSON.parse(json) : null; }
function loop(period, t) { var at = t === undefined ? time : t; return period > 0 ? ((at % period) + period) % period : at; }
function pingpong(period, t) { var at = loop(period * 2, t); return at > period ? period * 2 - at : at; }
function seed(n) { __partSeed = __seedOf(n); __rcount = 0; __rand.seed(__partSeed); }
function __fmt(v) { try { return typeof v === 'string' ? v : JSON.stringify(v); } catch (e) { return String(v); } }
var console = { log: function () { if (__logs.length < 50) __logs.push(Array.prototype.map.call(arguments, __fmt).join(' ').slice(0, 300)); } };
console.warn = console.error = console.info = console.log;
var print = console.log;
`;

// --- Expressions: compiled once per code string, called every frame -----------------------
const EXPRESSION_RUNTIME = String.raw`
var time = 0, value, index = 0, width = 0, height = 0, duration = 0, part = '';
var __fns = [];
function prop(ref, path, t) {
  var raw = __prop(String(ref), String(path), t === undefined ? time : +t);
  return raw === '' ? undefined : JSON.parse(raw);
}
// Returns index * 4 + form; the form says where the person's line 1 sits (for error lines).
function __compile(src) {
  var f, form = 0;
  try { f = new Function('return (\n' + src + '\n)'); }
  catch (e) {
    var body = new Function(src);
    var answers = /\breturn\b/.test(src);
    // "return" inside a helper of the code's own is not the code's answer: only one that would
    // be out of place in plain statements is (a class's static block takes none, and is never run here).
    if (answers) { try { new Function('if (0) { class A { static {\n' + src + '\n} } }'); answers = false; } catch (e) { /* its own return */ } }
    if (answers) { f = body; form = 1; }
    else { f = new Function('__src', 'return eval(__src)').bind(null, src); form = 2; }
  }
  __fns.push(f);
  return (__fns.length - 1) * 4 + form;
}
function __run(i, t, valueJson, idx, seedNum, frameSeed, partName) {
  var keep = [time, value, index, __partSeed, __rcount, part];
  time = t; value = valueJson === '' ? undefined : JSON.parse(valueJson); index = idx; part = partName;
  __partSeed = seedNum; __rcount = 0; __rand.seed(seedNum ^ frameSeed);
  try {
    var out = __fns[i]();
    return out === undefined ? '' : JSON.stringify(out);
  } finally {
    time = keep[0]; value = keep[1]; index = keep[2]; __partSeed = keep[3]; __rcount = keep[4]; part = keep[5];
  }
}
function __setScene(w, h, d) { width = w; height = h; duration = d; }
`;

// --- Scene scripts: build parts once ------------------------------------------------------
const SCRIPT_RUNTIME = String.raw`
var __nodes = [], __used = {};
var TRANSFORM_KEYS = ['x', 'y', 'scale', 'scaleX', 'scaleY', 'rotation', 'skewX', 'opacity', 'anchorX', 'anchorY', 'rotateX', 'rotateY', 'z'];
var SOLID_KEYS = ['type', 'content', 'font', 'weight', 'size', 'tracking', 'lineHeight', 'align', 'shape', 'd', 'source', 'ratio', 'cut', 'depth', 'edge', 'look', 'color', 'side', 'open', 'tilt', 'turn', 'roll', 'light', 'enter', 'enterTime', 'stay', 'pace', 'sway', 'leave', 'leaveTime'];
var TEXT_KEYS = ['content', 'font', 'size', 'weight', 'align', 'italic', 'tracking', 'lineHeight', 'bend', 'gradient'];
function keys(list) {
  if (!Array.isArray(list)) throw new Error('keys() takes a list, like keys([[0, 100], [1, 300, "spring(0.4)"]]).');
  return { k: list.map(function (key) {
    if (Array.isArray(key)) { var out = { t: +key[0], v: key[1] }; if (key[2]) out.e = String(key[2]); return out; }
    return key;
  }) };
}
function __id(base) {
  var root = String(base || 'part').replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 40) || 'part', id = root, n = 1;
  while (__used[id]) id = root + '-' + (++n);
  __used[id] = true;
  return id;
}
function __add(kind, spec) {
  if (__nodes.length >= ${MAX_SCRIPT_PARTS}) throw new Error('A scene can have at most ${MAX_SCRIPT_PARTS} parts.');
  spec = spec || {};
  if (typeof spec !== 'object') throw new Error(kind + '() takes settings in curly brackets, like ' + kind + '({ x: 540, y: 960 }).');
  var name = spec.name ? String(spec.name) : kind.charAt(0).toUpperCase() + kind.slice(1) + ' ' + (__nodes.length + 1);
  var node = { id: spec.id ? __id(spec.id) : __id(name), kind: kind === 'video' ? 'media' : kind, name: name, parent: spec.parent || null };
  var transform = Object.assign({}, spec.transform || {});
  TRANSFORM_KEYS.forEach(function (k) { if (spec[k] !== undefined) transform[k] = spec[k]; });
  node.transform = transform;
  ['in', 'out', 'visible', 'shape', 'fill', 'stroke', 'glass', 'mask', 'matte', 'media', 'follow', 'roll', 'code', 'effects', 'blend', 'looks', 'shatter', 'react', 'repeat', 'textAnim', 'motionBlur', 'hug', 'flow', 'onPath'].forEach(function (k) { if (spec[k] !== undefined) node[k] = spec[k]; });
  if (kind === 'text') {
    var t = Object.assign({}, typeof spec.text === 'object' ? spec.text : {});
    if (typeof spec.text === 'string') t.content = spec.text;
    TEXT_KEYS.forEach(function (k) { if (spec[k] !== undefined) t[k] = spec[k]; });
    if (spec.color !== undefined) t.color = spec.color;
    if (spec.styles !== undefined) {
      if (!Array.isArray(spec.styles)) throw new Error('styles takes a list, like styles: [{ words: "free", color: "#FF3366" }].');
      node.wordStyles = spec.styles;
    }
    if (spec.moves !== undefined) {
      if (!Array.isArray(spec.moves)) throw new Error('moves takes a list, like moves: [{ words: "long", kind: "stretch", start: 1 }].');
      node.wordMoves = spec.moves;
    }
    if (typeof node.onPath === 'string') node.onPath = { target: node.onPath };
    node.text = t;
  } else if (spec.color !== undefined) {
    node.fill = Object.assign({}, node.fill || {}, { color: spec.color });
  }
  if (kind === 'camera') node.camera = { perspective: spec.perspective !== undefined ? spec.perspective : (spec.camera && spec.camera.perspective !== undefined ? spec.camera.perspective : 50) };
  if (kind === 'particles') {
    var p = Object.assign({}, spec.particles || {});
    ['look', 'colors', 'mode', 'count', 'every', 'start', 'until', 'already', 'life', 'size', 'sizeEnd', 'speed', 'angle', 'spread', 'gravity', 'drag', 'wander', 'spin', 'areaW', 'areaH', 'vary', 'twinkle', 'leave', 'seed'].forEach(function (k) { if (spec[k] !== undefined) p[k] = spec[k]; });
    if (typeof spec.shape === 'string') p.shape = spec.shape;
    delete node.shape;
    node.particles = p;
  }
  if (kind === 'solid') {
    var o = Object.assign({}, spec.solid || {});
    SOLID_KEYS.forEach(function (k) { if (spec[k] !== undefined) o[k] = spec[k]; });
    if (typeof spec.text === 'string') { o.content = spec.text; o.type = o.type || 'text'; }
    if (typeof spec.shape === 'object' && spec.shape) throw new Error('solid() takes a shape by its name, like solid({ shape: "donut" }).');
    if (spec.picture !== undefined) { o.source = spec.picture; o.type = o.type || 'picture'; }
    if (!o.type) o.type = o.shape ? 'shape' : 'text';
    if (spec.side === undefined && o.color !== undefined && o.type === 'shape') o.side = o.color;
    delete node.shape; delete node.fill; delete node.roll;
    node.solid = o;
  }
  if (kind === 'video') node.media = Object.assign({ source: 'video', fit: 'cover' }, node.media || {}, spec.w ? { w: spec.w } : {}, spec.h ? { h: spec.h } : {});
  if (kind === 'shape' && !node.shape) node.shape = { type: 'ellipse', w: 200, h: 200 };
  __nodes.push(node);
  return node.id;
}
function shape(spec) { return __add('shape', spec); }
function text(spec) { return __add('text', spec); }
function group(spec) { return __add('group', spec); }
function __flow(dir, spec) {
  spec = Object.assign({}, spec || {});
  spec.flow = { dir: dir, gap: spec.gap, align: spec.align, cross: spec.cross };
  return __add('group', spec);
}
function row(spec) { return __flow('row', spec); }
function column(spec) { return __flow('column', spec); }
function video(spec) { return __add('video', spec); }
function particles(spec) { return __add('particles', Object.assign({ x: width / 2, y: height / 2 }, spec || {})); }
function solid(spec) { return __add('solid', Object.assign({ x: width / 2, y: height / 2 }, spec || {})); }
function camera(spec) {
  if (__nodes.some(function (n) { return n.kind === 'camera'; })) throw new Error('A motion has one camera: change the one you made instead of making another.');
  spec = Object.assign({ x: width / 2, y: height / 2 }, spec || {});
  delete spec.parent;
  return __add('camera', spec);
}
function circle(size) { return { type: 'ellipse', w: size, h: size }; }
function ellipse(w, h) { return { type: 'ellipse', w: w, h: h === undefined ? w : h }; }
function rect(w, h, r) { return { type: 'rect', w: w, h: h === undefined ? w : h, r: r || 0 }; }
function star(points, size, inner) { return { type: 'star', points: points || 5, w: size || 200, h: size || 200, inner: inner === undefined ? 0.5 : inner }; }
function polygon(sides, size) { return { type: 'polygon', sides: sides || 6, w: size || 200, h: size || 200 }; }
function line(x1, y1, x2, y2) { return { type: 'line', x1: x1, y1: y1, x2: x2, y2: y2 }; }
function path(d) { return { type: 'svg', d: String(d) }; }
function icon(name, size) { return { type: 'icon', name: String(name || 'Heart'), size: size || 200 }; }
function letter(char, size, font) { return { type: 'glyph', char: String(char).charAt(0), size: size || 200, font: font || 'Poppins' }; }
var __bg = null;
function background(color, opacity) { __bg = { color: color === undefined ? '#000000' : color, opacity: opacity === undefined ? 1 : opacity }; }
function backgroundGradient(from, to, angle, opacity) { __bg = { color: from === undefined ? '#000000' : from, color2: to === undefined ? '#FFFFFF' : to, angle: angle === undefined ? 180 : angle, opacity: opacity === undefined ? 1 : opacity }; }
function __result() { return JSON.stringify(Object.assign({ width: width, height: height, nodes: __nodes }, __bg ? { background: __bg } : {})); }
`;

// --- Loading -----------------------------------------------------------------------------------

let QJS = null;
let loading = null;
const readyListeners = new Set();

/** Loads the sandbox (once). Resolves true when code can run. */
export function loadMotionCode() {
  if (QJS) return Promise.resolve(true);
  if (!loading) {
    loading = (async () => {
      const core = await import('quickjs-emscripten-core');
      const variantModule = await import('@jitl/quickjs-singlefile-mjs-release-sync');
      QJS = await core.newQuickJSWASMModuleFromVariant(variantModule.default ?? variantModule);
      const waiting = [...readyListeners];
      readyListeners.clear();
      waiting.forEach((cb) => { try { cb(); } catch { /* a listener's own problem */ } });
      return true;
    })().catch((err) => {
      loading = null;
      console.warn('[MotionCode] could not load the code engine:', err?.message || err);
      return false;
    });
  }
  return loading;
}

export const motionCodeReady = () => !!QJS;

/** Calls cb once the engine is in (now, if it already is). */
export function onMotionCodeReady(cb) {
  if (QJS) { cb(); return () => {}; }
  readyListeners.add(cb);
  return () => readyListeners.delete(cb);
}

// --- Plain-language errors ------------------------------------------------------------------

// Where line 1 of a person's code sits in what the sandbox ran, per compiled
// form (an expression, a body with return, statements) — see __compile.
const FORM_OFFSETS = [3, 2, 0];

/** The line of the person's code an error came from (or null): the first stack frame in their code. */
function errorLine(err, { offset = 0, file = '<input>' } = {}) {
  const marker = `(${file}:`;
  const frame = `${err?.stack || ''}`.split('\n').find((l) => l.includes(marker));
  if (!frame) return null;
  const line = Number(frame.slice(frame.indexOf(marker) + marker.length).split(/[:)]/)[0]) - offset;
  return Number.isFinite(line) && line >= 1 ? line : null;
}

/** An error from the sandbox, in words a person can act on. */
export function friendlyCodeError(err, { offset = 0, file = '<input>' } = {}) {
  const message = String(err?.message ?? err ?? 'Something went wrong.');
  const name = err?.name || '';
  const line = errorLine(err, { offset, file });
  const at = line ? `Line ${line}: ` : '';
  if (/interrupted/i.test(message)) return 'The code took too long and was stopped. Look for a loop that never ends.';
  if (/out of memory|memory limit/i.test(message)) return 'The code used too much memory and was stopped.';
  if (/stack overflow|too much recursion|call stack/i.test(message)) return 'The code calls itself too many times and was stopped.';
  let m = /^'?([\w$]+)'? is not defined/.exec(message);
  if (m) return `${at}"${m[1]}" is not something the code knows. Check the spelling (names are case-sensitive).`;
  m = /not a function/.exec(message);
  if (m) return `${at}${message.replace(/^.*?(\w+) is not a function.*$/, '"$1" is not something you can call with ( ).')}`;
  if (name === 'SyntaxError') return `${at}The code has a typo: ${message.replace(/^SyntaxError:\s*/, '')}.`;
  return `${at}${message}`;
}

// --- Expressions ---------------------------------------------------------------------------

let vm = null;
let runFn = null;
let compileFn = null;
let setSceneFn = null;
let setLevelsFn = null;
let levelsIn = null; // the sound the sandbox holds now
let deadline = 0;
let depth = 0;
let loopHit = false;
const LOOP_MESSAGE = 'Parts read each other in a loop (each one\'s code uses prop() on the other).';
let lookupStack = [];
const compiled = new Map(); // code → { index } | { error }

function disposeVm() {
  try { runFn?.dispose(); compileFn?.dispose(); setSceneFn?.dispose(); setLevelsFn?.dispose(); } catch { /* already gone */ }
  try { vm?.runtime?.dispose ? (vm.dispose(), vm.runtime.dispose()) : vm?.dispose(); } catch { /* a runtime that died with work in it */ }
  vm = null; runFn = null; compileFn = null; setSceneFn = null; setLevelsFn = null; levelsIn = null;
  compiled.clear();
}

function addEase(ctx) {
  const ease = ctx.newFunction('__ease', (pH, curveH) => {
    const p = ctx.getNumber(pH);
    const curve = ctx.getString(curveH);
    if (!isEasing(curve)) throw new Error(`"${curve}" is not a curve. Try "cubic-in-out", "back-out" or "spring(0.4)".`);
    return ctx.newNumber(applyEasing(p, curve));
  });
  ctx.setProp(ctx.global, '__ease', ease);
  ease.dispose();
}

function evalOrThrow(ctx, source) {
  const r = ctx.evalCode(source);
  if (r.error) { const e = ctx.dump(r.error); r.error.dispose(); throw new Error(e?.message || String(e)); }
  r.value.dispose();
}

function makeVm() {
  const runtime = QJS.newRuntime();
  runtime.setMemoryLimit(MEMORY_LIMIT);
  runtime.setMaxStackSize(STACK_LIMIT);
  runtime.setInterruptHandler(() => Date.now() > deadline);
  const ctx = runtime.newContext();
  addEase(ctx);
  const propFn = ctx.newFunction('__prop', (refH, pathH, tH) => {
    const lookup = lookupStack[lookupStack.length - 1];
    if (!lookup) return ctx.newString('');
    if (depth > 8) { loopHit = true; throw new Error(LOOP_MESSAGE); }
    const v = lookup(ctx.getString(refH), ctx.getString(pathH), ctx.getNumber(tH));
    // A loop found deeper down stops every part in it, not just the deepest.
    if (loopHit) throw new Error(LOOP_MESSAGE);
    return ctx.newString(v === undefined ? '' : JSON.stringify(v));
  });
  ctx.setProp(ctx.global, '__prop', propFn);
  propFn.dispose();
  deadline = Date.now() + 1000;
  evalOrThrow(ctx, HELPERS);
  evalOrThrow(ctx, EXPRESSION_RUNTIME);
  vm = ctx;
  runFn = ctx.getProp(ctx.global, '__run');
  compileFn = ctx.getProp(ctx.global, '__compile');
  setSceneFn = ctx.getProp(ctx.global, '__setScene');
  setLevelsFn = ctx.getProp(ctx.global, '__setLevels');
}

function ensureVm() {
  if (!QJS) return false;
  if (!vm || compiled.size > 600) { disposeVm(); makeVm(); }
  return true;
}

function compile(code) {
  const src = String(code);
  if (src.length > MAX_EXPRESSION_LENGTH) return { error: `The code is too long (most ${MAX_EXPRESSION_LENGTH} characters).` };
  if (!src.trim()) return { error: 'The code is empty.' };
  deadline = Date.now() + 200;
  const srcH = vm.newString(src);
  const r = vm.callFunction(compileFn, vm.undefined, srcH);
  srcH.dispose();
  if (r.error) { const e = vm.dump(r.error); r.error.dispose(); return { error: friendlyCodeError(e, { offset: 2 }) }; }
  const packed = vm.getNumber(r.value);
  r.value.dispose();
  return { index: Math.floor(packed / 4), offset: FORM_OFFSETS[packed % 4] };
}

const isHex = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const describe = (v) => (v === undefined ? 'nothing' : typeof v === 'string' ? `the text "${v.slice(0, 40)}"` : Array.isArray(v) ? 'a list' : typeof v === 'object' && v ? 'an object' : `${v}`);

/** The answer, checked against what the property holds (a number stays a number…). */
function accept(base, out) {
  if (typeof base === 'number' || (base === undefined && typeof out === 'number')) {
    const n = typeof out === 'boolean' ? Number(out) : out;
    return typeof n === 'number' && Number.isFinite(n) ? { value: n } : { error: `The code gave ${describe(out)}, not a number.` };
  }
  if (typeof base === 'boolean') return { value: !!out };
  if (typeof base === 'string') {
    if (isHex(base) && !isHex(out)) return { error: `The code gave ${describe(out)}, not a colour like "#FF3366".` };
    return typeof out === 'string' || typeof out === 'number' ? { value: String(out) } : { error: `The code gave ${describe(out)}, not text.` };
  }
  if (base && typeof base === 'object' && typeof base.type === 'string') {
    return out && typeof out === 'object' && typeof out.type === 'string' ? { value: out } : { error: `The code gave ${describe(out)}, not a shape.` };
  }
  return out === undefined ? { error: 'The code gave nothing back.' } : { value: out };
}

// The latest problem with each piece of code (key: node id | path), for the panel.
const problems = new Map();
const problemListeners = new Set();
function setProblem(key, message) {
  if ((problems.get(key) || null) === (message || null)) return;
  if (message) problems.set(key, message); else problems.delete(key);
  if (problems.size > 500) problems.delete(problems.keys().next().value);
  problemListeners.forEach((cb) => { try { cb(); } catch { /* listener */ } });
}
/** The latest problem with a property's code (null when it ran fine). */
export const codeProblem = (nodeId, path) => problems.get(`${nodeId}|${path}`) || null;
export function onCodeProblems(cb) { problemListeners.add(cb); return () => problemListeners.delete(cb); }

let partSeeds = new Map();
const seedFor = (s) => {
  let v = partSeeds.get(s);
  if (v === undefined) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    v = h | 0;
    if (partSeeds.size > 2000) partSeeds = new Map();
    partSeeds.set(s, v);
  }
  return v;
};

/**
 * Runs one expression. Returns { value } (the code's answer, or `value` itself
 * when the code cannot run), with `error` when it failed and `pending` when
 * the engine is not in yet (it starts loading).
 */
export function runExpression(code, { time = 0, value, nodeId = '', name = '', path = '', index = 0, width = 0, height = 0, duration = 0, sound = null, lookup = null } = {}) {
  const key = `${nodeId}|${path}`;
  if (!QJS) { loadMotionCode(); return { value, pending: true }; }
  if (!ensureVm()) return { value, pending: true };
  let entry = compiled.get(code);
  if (!entry) { entry = compile(code); compiled.set(code, entry); }
  if (entry.error) { setProblem(key, entry.error); return { value, error: entry.error }; }

  const outer = depth === 0;
  if (outer) { deadline = Date.now() + EXPRESSION_BUDGET_MS; loopHit = false; }
  depth++;
  lookupStack.push(lookup);
  const handles = [];
  const num = (n) => { const h = vm.newNumber(n); handles.push(h); return h; };
  const str = (s) => { const h = vm.newString(s); handles.push(h); return h; };
  let result;
  try {
    if (outer) {
      const sh = [num(width), num(height), num(duration)];
      const r0 = vm.callFunction(setSceneFn, vm.undefined, ...sh);
      if (r0.error) r0.error.dispose(); else r0.value.dispose();
      if ((sound || null) !== levelsIn) {
        const r1 = vm.callFunction(setLevelsFn, vm.undefined, str(sound?.length ? JSON.stringify(sound) : ''));
        if (r1.error) r1.error.dispose(); else r1.value.dispose();
        levelsIn = sound || null;
      }
    }
    const frameSeed = Math.round(time * 1000) | 0;
    result = vm.callFunction(runFn, vm.undefined,
      num(entry.index), num(time), str(value === undefined ? '' : JSON.stringify(value)), num(index),
      num(seedFor(key)), num(frameSeed), str(name || nodeId));
  } catch (err) {
    // The sandbox itself failed (memory gone): start a fresh one next time.
    depth--; lookupStack.pop();
    handles.forEach((h) => h.alive && h.dispose());
    disposeVm();
    const msg = friendlyCodeError(err);
    setProblem(key, msg);
    return { value, error: msg };
  }
  depth--;
  lookupStack.pop();
  handles.forEach((h) => h.alive && h.dispose());

  if (result.error) {
    const e = vm.dump(result.error);
    result.error.dispose();
    const msg = friendlyCodeError(e, { offset: entry.offset });
    // Too slow once is too slow every frame: this code stays off until it changes.
    if (/took too long|too much memory/.test(msg)) compiled.set(code, { error: msg });
    setProblem(key, msg);
    return { value, error: msg };
  }
  const raw = vm.getString(result.value);
  result.value.dispose();
  const checked = accept(value, raw === '' ? undefined : JSON.parse(raw));
  setProblem(key, checked.error || null);
  return checked.error ? { value, error: checked.error } : { value: checked.value };
}

/**
 * Tries an expression before it is saved: compiles it and runs it once on a
 * sample value. { ok: true, value } or { ok: false, error }.
 */
export async function checkExpression(code, sample = {}) {
  if (!(await loadMotionCode())) return { ok: false, error: 'The code engine could not load. Check the connection and try again.' };
  const src = String(code ?? '');
  if (!src.trim()) return { ok: false, error: 'Write some code first.' };
  if (src.length > MAX_EXPRESSION_LENGTH) return { ok: false, error: `The code is too long (most ${MAX_EXPRESSION_LENGTH} characters).` };
  const out = runExpression(src, { ...sample, nodeId: `__check__${sample.nodeId || ''}`, lookup: sample.lookup || (() => undefined) });
  problems.delete(`__check__${sample.nodeId || ''}|${sample.path || ''}`);
  return out.error ? { ok: false, error: out.error } : { ok: true, value: out.value };
}

// --- Scene scripts -------------------------------------------------------------------------

/**
 * Runs a scene script: { ok, scene: { width, height, nodes }, count, logs }
 * or { ok: false, error, logs }. A fresh sandbox each time, so one run can
 * never change the next.
 */
export async function runSceneScript(script, { width = 1080, height = 1920, duration = 5 } = {}) {
  const src = String(script ?? '');
  if (!src.trim()) return { ok: false, error: 'Write some code first.', logs: [] };
  if (src.length > MAX_SCRIPT_LENGTH) return { ok: false, error: `The code is too long (most ${MAX_SCRIPT_LENGTH} characters).`, logs: [] };
  if (!(await loadMotionCode())) return { ok: false, error: 'The code engine could not load. Check the connection and try again.', logs: [] };
  const runtime = QJS.newRuntime();
  runtime.setMemoryLimit(SCRIPT_MEMORY_LIMIT);
  runtime.setMaxStackSize(STACK_LIMIT);
  let until = Date.now() + 1000;
  runtime.setInterruptHandler(() => Date.now() > until);
  const ctx = runtime.newContext();
  const logs = () => {
    try { const r = ctx.evalCode('JSON.stringify(__logs)'); if (r.error) { r.error.dispose(); return []; } const s = ctx.getString(r.value); r.value.dispose(); return JSON.parse(s); } catch { return []; }
  };
  try {
    addEase(ctx);
    evalOrThrow(ctx, HELPERS);
    evalOrThrow(ctx, `var width = ${Number(width) || 1080}, height = ${Number(height) || 1920}, duration = ${Number(duration) || 5}; seed(1);`);
    evalOrThrow(ctx, SCRIPT_RUNTIME);
    until = Date.now() + SCRIPT_BUDGET_MS;
    const run = ctx.evalCode(src, 'scene.js');
    if (run.error) {
      const e = ctx.dump(run.error);
      run.error.dispose();
      return { ok: false, error: friendlyCodeError(e, { file: 'scene.js' }), logs: logs() };
    }
    run.value.dispose();
    until = Date.now() + 1000;
    const out = ctx.evalCode('__result()');
    if (out.error) { const e = ctx.dump(out.error); out.error.dispose(); return { ok: false, error: friendlyCodeError(e), logs: logs() }; }
    const json = ctx.getString(out.value);
    out.value.dispose();
    const scene = JSON.parse(json);
    if (!scene.nodes.length) return { ok: false, error: 'The code ran but made no parts. Add one with shape({ ... }), text({ ... }) or video({ ... }).', logs: logs() };
    return { ok: true, scene, count: scene.nodes.length, logs: logs() };
  } catch (err) {
    return { ok: false, error: friendlyCodeError(err), logs: [] };
  } finally {
    try { ctx.dispose(); } catch { /* */ }
    try { runtime.dispose(); } catch { /* a runtime stopped mid-work can refuse to close; it is dropped */ }
  }
}

/** Forgets every compiled expression (tests; and after the engine has been under strain). */
export function resetMotionCode() { disposeVm(); problems.clear(); }
