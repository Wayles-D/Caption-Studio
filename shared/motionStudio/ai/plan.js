/**
 * DESCRIBE IT (V2.9.86) — the plan an AI writes from a person's words, and the
 * builder that turns it into an ordinary scene.
 *
 * The bring-your-own-key AI (./prompt.js) writes code. This one, which BHYND
 * pays for, writes a short PLAN instead: which words, shapes, icons, pictures
 * and particles, how each comes in and goes out, or one of the ready-made
 * scenes with its settings. A plan is a few hundred tokens where code is
 * thousands, a small fast model gets it right, and there is nothing in it to
 * crash: anything it names that does not exist is left out, and everything it
 * does name is built with the panel's own editing functions (../edit.js), so
 * every part can be changed by hand afterwards.
 *
 *   planSystemPrompt() / planUserMessage(...)   what the AI is told
 *   readPlan(text)                              its answer → { plan } or { error }
 *   buildPlan(plan, { width, height, glyphs, pictures })
 *       → { recipe, params, duration } or { scene, duration }
 *
 * The plan is kept on the motion, so "make it blue" changes it.
 */
import { MOTION_RECIPES, MOTION_RECIPE_IDS, motionPictureSource } from '../../motionLayer.js';
import { searchIcons, allIconNames } from '../../motion/keywordIcons.js';
import { mixColours } from '../../keyframes.js';
import {
  ANIMATION_PRESETS, addNode, applyAnimationPreset, findNode, iconStroke, morphNodeInto, setLook, setNodeFields, setRepeat, setTextAnim, setValue
} from '../edit.js';
import { fit } from '../fullScenes.js';
import { LOOKS } from '../looks.js';
import { PARTICLE_LOOKS } from '../particles.js';
import { keys } from '../props.js';
import { normalizeScene } from '../scene.js';

export const PLAN_LIMITS = { items: 14, minLength: 1.5, maxLength: 15, words: 120, request: 600, note: 160, looks: 2 };

const ids = (group) => ANIMATION_PRESETS.filter((p) => p.group === group && !p.byHand).map((p) => p.id.replace(/^cam-|-(in|out)$/g, ''));
const WORD_INS = { words: { style: 'rise', by: 'word', each: 0.55, gap: 0.12 }, letters: { style: 'rise', by: 'letter', each: 0.5, gap: 0.035 }, typewriter: { style: 'type', by: 'letter', each: 0.05, gap: 0.06 } };
const INS = [...ids('in').filter((x) => x !== 'draw-on'), 'draw-on'];
const OUTS = ids('out'); const LOOPS = ids('loop'); const CAMERAS = ids('camera');
const KINDS = ['words', 'shape', 'icon', 'picture', 'video', 'particles'];
const SHAPES = { circle: 'ellipse', square: 'rect', star: 'star', hexagon: 'polygon', line: 'line' };
const FONTS = { bold: ['Poppins', 700], tall: ['Anton', 400], hand: ['Caveat', 400], script: ['Pacifico', 400], elegant: ['Instrument Serif', 400] };
const SIZES = ['small', 'medium', 'large', 'huge', 'full'];
const PLACES = {
  center: [0.5, 0.5], top: [0.5, 0.2], bottom: [0.5, 0.8], left: [0.25, 0.5], right: [0.75, 0.5],
  'top-left': [0.25, 0.2], 'top-right': [0.75, 0.2], 'bottom-left': [0.25, 0.8], 'bottom-right': [0.75, 0.8],
  // Just out of sight, for things that travel across.
  'off-left': [-0.25, 0.5], 'off-right': [1.25, 0.5], 'off-top': [0.5, -0.25], 'off-bottom': [0.5, 1.25]
};
const SPREADS = ['row', 'ring', 'grid'];
const AMOUNTS = { few: 0.45, normal: 1, lots: 1.9 };
/** Looks that fill their own area of the frame: where they come from is theirs. */
const OWN_PLACE = PARTICLE_LOOKS.filter((l) => l.settings.already).map((l) => l.id);

// --- What the AI is told ---------------------------------------------------------------------

// Pictures are named another way, and how a scene hands over to the next is for whoever lines scenes up.
const settingsOf = (id) => MOTION_RECIPES[id].fields.filter((f) => !['picture', 'pictures', 'spots', 'stops'].includes(f.type) && !['flow', 'arrive', 'focus', 'tone'].includes(f.key)).map((f) => (f.type === 'choice' ? `${f.key}:${f.options.map(([v]) => v).join('/')}` : f.key));

/** Scenes made of someone's pictures: no use to a person who has none, so they are not told about (it keeps the brief short). */
const needsPictures = (id) => (MOTION_RECIPES[id].space || MOTION_RECIPES[id].collage) && MOTION_RECIPES[id].fields.some((f) => ['picture', 'pictures'].includes(f.type)) && !['screenShow', 'quietEnd', 'fullStop'].includes(id);

/** Scenes made by hand from the gallery, never offered here: they need the voice, your own logo and screenshots, or stops placed by eye, and the brief must stay short. */
export const SET_BY_HAND = ['smallCaptions', 'cuedTitle', 'scrollPast', 'bothScreens', 'followUs', 'voiceWave', 'title3d', 'logo3d', 'phone3d', 'laptop3d', 'shapes3d', 'heart3d', 'paperCollage', 'piecesLand', 'pinBoard', 'insidePhoto', 'paperPerson', 'paperPhoto', 'emptyFrame', 'paperMap', 'paperBars', 'stackUp', 'ideaWeb', 'spinRing', 'echoShape', 'numberedPages', 'photoGrows', 'wordsAndPictures', 'logoDraws', 'meltIntoOne', 'flight'];

export function planSystemPrompt({ pictures = true } = {}) {
  const ready = MOTION_RECIPE_IDS.filter((id) => !SET_BY_HAND.includes(id) && (pictures || !needsPictures(id))).map((id) => `${id}(${settingsOf(id).join(', ')}) ${MOTION_RECIPES[id].description}`).join('\n');
  return `You are a senior motion designer. A person describes a motion graphic for their video in plain words. Answer with ONE JSON object: the plan BHYND builds it from. No other text.

PLAN: {"note": string, "length": seconds, "background": null | ["#hex", ...], "camera": null | ${CAMERAS.join('|')}, "items": [item, ...]}
or, when ONE ready-made scene is clearly what they describe: {"note": string, "ready": id, "settings": {key: value}}

"note": one short plain sentence to the person: what you made. If they asked for something this cannot do (3D models, characters, sound, a drawing of something specific), say what you did instead.
"length": ${PLAN_LIMITS.minLength} to ${PLAN_LIMITS.maxLength}, usually 3 to 6.
"background": null keeps their video visible (the usual choice). 1 to 4 colours cover it with that colour or gradient; only when they ask for a background or a full-screen look.

ITEM: {"kind": ${KINDS.join('|')}, ...}. Later items are drawn on top. Give only the keys you need.
- words: "text" (theirs exactly when given; otherwise write short, real words, never a placeholder), "font" ${Object.keys(FONTS).join('|')}, "box": "#hex" for a filled box behind the words.
- shape: "shape" ${Object.keys(SHAPES).join('|')}, "becomes": another shape it turns into.
- icon: "icon" a Lucide icon name such as Rocket, Heart, Star, Bell, ShoppingCart, ArrowRight. For any object they name (a rocket, a phone, money), use an icon.
- picture: "picture" its number, only when they have pictures. video: their video inside a "shape" (circle|square), or "size":"full".
- particles: "look" ${PARTICLE_LOOKS.map((l) => l.id).join('|')}, "amount" few|normal|lots, "colors": ["#hex", ...].
Every item except particles:
- "at": ${Object.keys(PLACES).filter((p) => !p.startsWith('off')).join('|')}, or [x, y] from 0 to 1. Items in the same place at the same time are stacked under each other for you, unless one has "behind": true.
- "size": ${SIZES.join('|')}. "color": "#hex", or two or three colours in a list for a gradient (shapes only). "colorTo": "#hex" it changes to. "tilt": degrees.
- "in": ${INS.join('|')}${'|'}none. Words only, also: ${Object.keys(WORD_INS).join('|')} (one after another).
- "out": ${OUTS.join('|')}|none. shards and dust as "in" bring it together from pieces; as "out" they break it apart.
- "loop": ${LOOPS.join('|')} while it is on screen.
- "path": ["left", "center", ...] places it travels through, first to last; "off-left", "off-right", "off-top", "off-bottom" are just out of sight.
- "grow": 0.3 to 3, the size it slowly changes to. "copies": 2 to 20 with "spread" ${SPREADS.join('|')}.
- "effects": up to ${PLAN_LIMITS.looks} of ${LOOKS.filter((l) => !['trace', 'melt'].includes(l.id)).map((l) => l.id).join('|')}; "effectColor": "#hex" for outline or neon.
All items: "start" and "end" in seconds.

READY-MADE SCENES (id(settings) what happens). The big ones cover the whole screen:
${ready}

DESIGN
- One clear idea. 1 to 5 items is usually best. Only what they asked for, plus at most one touch that helps it.
- Tell it in time: things that happen "then" or "after" start later. Words stay still at least 1.5 s. End before "length" with an out, unless it should stay.
- Things that happen together share a moment: a burst of particles starts exactly when the word breaks apart (its "end" minus 1.2).
- 2 to 4 colours that belong together. Use the colours they name. Over a video, words are white or bright.
- Match the mood: playful is pop, drop, spin; elegant is blur, fade, words; loud is glitch, shards, fly.

EXAMPLES
"our sale title explodes at the end" -> {"note":"Your sale title pops in, then blows apart in sparks.","length":4,"items":[{"kind":"particles","look":"sparks","start":2.8,"colors":["#FFC93C","#FF8A1E"]},{"kind":"words","text":"SUMMER SALE","size":"huge","color":"#FFFFFF","in":"pop","out":"shards","end":4}]}
"a rocket flies across, then: launching friday" -> {"note":"A rocket crosses the screen, then your launch line arrives.","length":5,"items":[{"kind":"particles","look":"trail","path":["off-left","off-right"],"start":0,"end":1.8},{"kind":"icon","icon":"Rocket","size":"medium","color":"#FF5A1F","tilt":45,"path":["off-left","off-right"],"in":"none","out":"none","start":0,"end":1.8},{"kind":"words","text":"Launching Friday","size":"large","in":"words","out":"fade","start":1.4,"end":5}]}
"lower third, Ada Obi, designer" -> {"note":"A name card for Ada Obi at the bottom left.","length":5,"items":[{"kind":"words","text":"Ada Obi","size":"medium","box":"#111827","at":"bottom-left","in":"slide","out":"slide"},{"kind":"words","text":"Designer","size":"small","color":"#FFC93C","at":"bottom-left","in":"slide","out":"slide","start":0.25}]}`;
}

/** The person's words, the frame they work in, and the plan being changed when there is one. */
export function planUserMessage({ request, width, height, pictures = [], room = null, plan = null }) {
  const shape = height > width * 1.2 ? 'tall (phone)' : width > height * 1.2 ? 'wide' : 'square';
  return [
    `Their video is ${shape}.${Number(room) > 0 ? ` There are ${Math.round(room * 10) / 10} s left after the playhead: keep "length" within that.` : ''}`,
    pictures.length ? `They have ${pictures.length === 1 ? 'a picture: number 1' : `pictures numbered 1 to ${pictures.length}`} (use it for their logo or photo).` : 'They have no pictures. If they ask for a logo or photo, use fitting words or an icon and say in the note that they can add their picture.',
    plan ? `The plan now:\n${JSON.stringify(plan)}\nChange only what they ask. Answer with the FULL new plan.` : '',
    `They want: ${String(request).trim()}`
  ].filter(Boolean).join('\n');
}

/** Sent back once when an answer cannot be used. */
export const planRepairMessage = (error) => `That cannot be built: ${error} Answer again with only the JSON plan.`;

// --- Reading the answer ----------------------------------------------------------------------

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const hex = (v) => {
  if (typeof v !== 'string' || !HEX.test(v.trim())) return null;
  const s = v.trim().toUpperCase();
  return s.length === 4 ? `#${[...s.slice(1)].map((c) => c + c).join('')}` : s;
};
const colours = (v, most) => (Array.isArray(v) ? v : [v]).map(hex).filter(Boolean).slice(0, most);
const number = (v, lo, hi) => (v !== null && v !== '' && typeof v !== 'boolean' && Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Number(v))) : null);
const words = (v, most) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/[^\S\n]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim().slice(0, most) : '');
/** One of a list, however it was written ("Pop-In", "pop in" and "pop" are all pop). */
const oneOf = (v, list) => {
  if (typeof v !== 'string') return null;
  const s = v.trim().toLowerCase().replace(/[\s_]+/g, '-').replace(/^cam-/, '');
  return list.find((x) => x.toLowerCase() === s) || list.find((x) => x.toLowerCase() === s.replace(/-(in|out)$/, '')) || null;
};
const place = (v) => {
  if (Array.isArray(v) && v.length === 2) {
    const x = number(v[0], -0.5, 1.5); const y = number(v[1], -0.5, 1.5);
    return x === null || y === null ? null : [x, y];
  }
  const s = typeof v === 'string' ? v.replace(/centre|middle/i, 'center') : v;
  return oneOf(s, Object.keys(PLACES));
};
/** The library's icon closest to the name given, or null. */
function iconNamed(v) {
  const s = words(v, 40);
  if (!s) return null;
  const flat = s.replace(/[^a-z0-9]/gi, '').toLowerCase();
  const said = s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[-_]/g, ' ');
  // "coffee cup" is no icon's name, but "coffee" is.
  return allIconNames().find((n) => n.toLowerCase() === flat) || searchIcons(said, 1)[0]
    || said.split(/\s+/).filter((w) => w.length > 2).map((w) => searchIcons(w, 1)[0]).find(Boolean) || null;
}
/** Leaves out what is empty, so a plan stays short on its way back to the AI. */
const tidy = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && !v.length)));

function cleanItem(raw, length) {
  if (!raw || typeof raw !== 'object') return null;
  let kind = oneOf(raw.kind ?? raw.type, KINDS) || (raw.text ? 'words' : raw.icon ? 'icon' : raw.shape ? 'shape' : null);
  if (!kind) return null;
  const start = number(raw.start, 0, length - 0.5) ?? 0;
  const end = number(raw.end, 0, length);
  const item = { kind, start, end: end !== null && end >= start + 0.4 ? end : length };
  if (kind === 'particles') {
    const look = oneOf(raw.look, PARTICLE_LOOKS.map((l) => l.id));
    if (!look) return null;
    return tidy({ ...item, look, amount: oneOf(raw.amount, Object.keys(AMOUNTS)), colors: colours(raw.colors ?? raw.color ?? [], 6), at: place(raw.at), path: (Array.isArray(raw.path) ? raw.path : []).map(place).filter(Boolean).slice(0, 8) });
  }
  if (kind === 'words') {
    item.text = words(raw.text, PLAN_LIMITS.words);
    if (!item.text) return null;
    item.font = oneOf(raw.font, Object.keys(FONTS)); item.box = hex(raw.box);
  }
  if (kind === 'icon') {
    item.icon = iconNamed(raw.icon ?? raw.name);
    // Nothing like it in the library: better a plain shape than a hole in the scene.
    if (!item.icon) { delete item.icon; kind = 'shape'; item.kind = 'shape'; item.shape = 'circle'; }
  }
  if (kind === 'shape') { item.shape = oneOf(raw.shape, Object.keys(SHAPES)) || 'circle'; item.becomes = oneOf(raw.becomes, Object.keys(SHAPES)); if (item.becomes === item.shape) item.becomes = null; }
  if (kind === 'video') item.shape = oneOf(raw.shape, ['circle', 'square']);
  if (kind === 'picture') item.picture = Math.round(number(raw.picture, 1, 20) ?? 1);
  const spread = oneOf(raw.spread, SPREADS);
  const copies = Math.round(number(raw.copies, 1, 20) ?? 1);
  const looks = (Array.isArray(raw.effects) ? raw.effects : [raw.effects]).map((x) => oneOf(x, LOOKS.map((l) => l.id))).filter(Boolean);
  return tidy({
    ...item,
    at: place(raw.at), size: oneOf(raw.size, SIZES), behind: raw.behind === true ? true : null,
    color: kind === 'shape' && Array.isArray(raw.color) ? colours(raw.color, 3) : colours(raw.color ?? raw.colour, 1)[0],
    colorTo: hex(raw.colorTo), tilt: number(raw.tilt, -360, 360),
    in: oneOf(raw.in, kind === 'words' ? [...INS, ...Object.keys(WORD_INS), 'none'] : [...INS, 'none']),
    out: oneOf(raw.out, [...OUTS, 'none']), loop: oneOf(raw.loop, LOOPS),
    path: (Array.isArray(raw.path) ? raw.path : []).map(place).filter(Boolean).slice(0, 8),
    grow: number(raw.grow, 0.3, 3),
    ...(copies > 1 ? { copies, spread: spread || 'row' } : {}),
    // Neon is only its outline: with anything else on top it cannot be read.
    effects: looks.includes('neon') ? ['neon'] : [...new Set(looks)].slice(0, PLAN_LIMITS.looks), effectColor: hex(raw.effectColor)
  });
}

/** A plan made safe, or null when there is nothing in it to build. */
export function normalizePlan(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const note = words(raw.note, PLAN_LIMITS.note).replace(/\n/g, ' ');
  const ready = oneOf(raw.ready, MOTION_RECIPE_IDS);
  if (ready) {
    const given = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
    const settings = {};
    MOTION_RECIPES[ready].fields.forEach((f) => {
      const v = given[f.key];
      const ok = f.type === 'colour' ? hex(v) : f.type === 'choice' ? f.options.map(([o]) => o).find((o) => String(o) === String(v)) : f.type === 'text' ? words(v, MOTION_RECIPES[ready].maxText || PLAN_LIMITS.words) : null;
      if (ok) settings[f.key] = ok;
    });
    return { ...(note ? { note } : {}), ready, settings };
  }
  const list = Array.isArray(raw.items) ? raw.items.slice(0, PLAN_LIMITS.items) : [];
  const last = Math.max(0, ...list.map((i) => Number(i?.end) || 0));
  const length = number(raw.length, PLAN_LIMITS.minLength, PLAN_LIMITS.maxLength) ?? (Math.min(PLAN_LIMITS.maxLength, last) || 4);
  const items = list.map((i) => cleanItem(i, Math.max(PLAN_LIMITS.minLength, length))).filter(Boolean);
  const background = colours(raw.background ?? [], 4);
  if (!items.length) return null;
  return tidy({ note, length, background, camera: oneOf(raw.camera, CAMERAS), items });
}

/** The plan in an AI's answer: { plan } or { error } in words the AI can act on. */
export function readPlan(answer) {
  const text = String(answer || '').replace(/<think>[\s\S]*?<\/think>/gi, '');
  const from = text.indexOf('{'); const to = text.lastIndexOf('}');
  if (from < 0 || to <= from) return { error: 'there was no JSON object in it.' };
  let raw;
  try { raw = JSON.parse(text.slice(from, to + 1)); } catch { return { error: 'it was not valid JSON.' }; }
  const plan = normalizePlan(raw.plan && typeof raw.plan === 'object' ? raw.plan : raw);
  return plan ? { plan } : { error: 'it had no "items" BHYND knows (kinds: ' + KINDS.join(', ') + ') and no "ready" scene.' };
}

/** A person's description: a plain-language problem with it, or null. */
export function checkDescription(text) {
  const s = String(text || '').trim();
  if (!s) return 'Say what you want to see first.';
  if (s.length < 3) return 'Say a little more about what you want to see.';
  if (s.length > PLAN_LIMITS.request) return `Keep it under ${PLAN_LIMITS.request} characters.`;
  return null;
}

// --- Building it -----------------------------------------------------------------------------

const lum = (c) => { const n = parseInt(c.slice(1), 16); const f = (v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f((n >> 16) & 255) + 0.7152 * f((n >> 8) & 255) + 0.0722 * f(n & 255); };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
/** The colour asked for when it can be read on what is behind it; otherwise near-black or white, whichever can. */
const readable = (c, on) => (!on || contrast(c, on) >= 2.2 ? c : contrast('#FFFFFF', on) > contrast('#0A0A0C', on) ? '#FFFFFF' : '#0A0A0C');
/** The font words are measured in (the widest offered, so any of them fits). */
export const PLAN_FONT = 'Poppins'; export const PLAN_WEIGHT = 700;
const WORD_SIZE = { small: 0.058, medium: 0.095, large: 0.15, huge: 0.27, full: 0.4 };
const THING_SIZE = { small: 0.13, medium: 0.25, large: 0.42, huge: 0.7, full: 1 };
const ENTRANCE = 0.6;

const pointOf = (at, f) => { const [x, y] = Array.isArray(at) ? at : PLACES[at] || PLACES.center; return [x * f.width, y * f.height]; };
const covers = (item) => item.size === 'full' && item.kind !== 'words' && item.kind !== 'icon';
const together = (a, b) => a.start < b.end - 0.3 && b.start < a.end - 0.3;

/** Each item's own size on this frame, before it is placed. */
function measure(item, f, glyphs) {
  const u = f.u;
  if (item.kind === 'words') {
    const [cx] = pointOf(item.at, f);
    // As wide as the place allows: a corner has half the room the middle has.
    const room = Math.max(f.width * 0.3, 2 * Math.min(cx, f.width - cx, f.width * 0.42)) * (item.box ? 0.84 : 1);
    // Neon tubes run into each other on small letters.
    const size = item.effects?.includes('neon') && ['small', 'medium'].includes(item.size) ? 'large' : item.size || 'large';
    const set = fit(glyphs, item.text, room, u * WORD_SIZE[size], { lines: f.height > f.width ? 4 : 3, maxH: f.height * 0.6 });
    const pad = item.box ? set.size * 0.42 : 0;
    const wide = Math.max(...set.content.split('\n').map((s) => (glyphs?.advance(s, PLAN_FONT, set.size, PLAN_WEIGHT) ?? s.length * set.size * 0.58)));
    return { set, pad, w: wide + pad * 2, h: set.size * (0.78 + (set.lines - 1) * 1.08) + pad * 2 };
  }
  if (covers(item)) return { w: f.width + 4, h: f.height + 4 };
  const s = Math.round(u * THING_SIZE[item.size || 'medium']);
  if (item.kind === 'picture') { const r = item.ratio || 1; return r >= 1 ? { w: s, h: Math.round(s / r) } : { w: Math.round(s * r), h: s }; }
  if (item.kind === 'video' && item.shape !== 'circle') return f.width >= f.height ? { w: Math.round((s * 16) / 9), h: s } : { w: s, h: Math.round((s * 16) / 9) };
  if (item.kind === 'shape' && item.shape === 'line') return { w: Math.round(s * 1.6), h: Math.max(6, Math.round(u * 0.012)) };
  return { w: s, h: s };
}

/** How far apart an item's copies are, and how many go across. */
function spacing(item, size, f) {
  const gap = f.u * 0.04;
  const columns = item.spread === 'grid' ? Math.ceil(Math.sqrt(item.copies)) : item.copies;
  const rows = Math.ceil(item.copies / columns);
  return { columns, rows, x: Math.min(size.w + gap, (f.width * 0.86 - size.w) / Math.max(1, columns - 1)), y: Math.min(size.h + gap, (f.height * 0.86 - size.h) / Math.max(1, rows - 1)) };
}
/** The room an item takes, its copies counted. */
function extent(item, size, f) {
  if (!item.copies || item.spread === 'ring') return size;
  const g = spacing(item, size, f);
  return { ...size, w: size.w + g.x * (g.columns - 1), h: size.h + g.y * (g.rows - 1) };
}

/** Where each item's middle is: its place, items sharing one stacked under each other, all kept inside the frame. */
function layOut(items, sizes, f) {
  const at = items.map((it) => pointOf(it.path?.[0] ?? it.at, f));
  const keyOf = (it) => JSON.stringify(it.at || 'center');
  const free = (it) => it.kind !== 'particles' && !it.behind && !it.path && !covers(it) && !(it.copies > 1 && it.spread === 'ring');
  const done = new Set();
  items.forEach((it, i) => {
    if (done.has(i) || !free(it)) return;
    const pile = [i];
    items.forEach((other, j) => { if (j > i && !done.has(j) && free(other) && keyOf(other) === keyOf(it) && pile.every((k) => together(items[k], other))) pile.push(j); });
    pile.forEach((k) => done.add(k));
    const gap = f.u * 0.035;
    const tall = pile.reduce((n, k) => n + sizes[k].h, 0) + gap * (pile.length - 1);
    const margin = f.u * 0.07;
    const cy = Math.max(margin + tall / 2, Math.min(f.height - margin - tall / 2, at[i][1]));
    let y = tall > f.height - margin * 2 ? margin : cy - tall / 2;
    pile.forEach((k) => {
      const half = sizes[k].w / 2;
      // On a side they line up on that side's edge, as a name and a job title do.
      const widest = Math.max(...pile.map((p) => sizes[p].w)) / 2;
      const side = at[k][0] < f.width * 0.4 ? -1 : at[k][0] > f.width * 0.6 ? 1 : 0;
      const middle = widest * 2 > f.width - margin * 2 ? f.width / 2 : Math.max(margin + widest, Math.min(f.width - margin - widest, at[k][0]));
      const x = middle + side * (widest - half);
      at[k] = [x, y + sizes[k].h / 2];
      y += sizes[k].h + gap;
    });
  });
  return at;
}

const NAMES = { words: 'Words', video: 'Video', picture: 'Picture' };
const presetId = (name, group) => ANIMATION_PRESETS.find((p) => p.group === group && !p.byHand && (p.id === name || p.id === `${name}-in` || p.id === `${name}-out`))?.id;

/** How it comes in, moves, loops and goes out: the panel's own one-click animations, on its own time. */
function animate(scene, id, item, f, target = id) {
  const { start, end } = item;
  const node = findNode(scene, id);
  const life = end - start;
  const byLetters = item.kind === 'words' && WORD_INS[item.in];
  const arrive = item.in ?? (item.path ? 'none' : item.kind === 'words' ? 'rise' : covers(item) ? 'fade' : 'pop');
  const leave = item.out ?? (item.path && String(item.path[item.path.length - 1]).startsWith('off') ? 'none' : 'fade');
  const inId = !byLetters && arrive !== 'none' ? presetId(arrive, 'in') : null;
  const outId = leave !== 'none' ? presetId(leave, 'out') : null;
  const slow = (p) => !!ANIMATION_PRESETS.find((x) => x.id === p)?.needs && p !== 'draw-on';
  // A look's preset takes twice what it is given (../edit.js).
  const lasts = (p) => (p ? Math.min(slow(p) ? 1.2 : ENTRANCE, life * 0.4) : 0);
  const from = start + lasts(inId); const until = end - lasts(outId);
  let s = scene;
  if (item.path?.length > 1) {
    const pts = item.path.map((p) => pointOf(p, f));
    const step = (until - start) / (pts.length - 1);
    const through = (axis) => keys(pts.map((p, i) => [start + step * i, Math.round(p[axis]), ...(i ? [pts.length === 2 ? 'sine-in-out' : 'cubic-in-out'] : [])]));
    s = setNodeFields(s, id, { transform: { ...node.transform, x: through(0), y: through(1) } });
  }
  if (item.grow) s = setNodeFields(s, id, { transform: { ...findNode(s, id).transform, scale: keys([[from, 1], [until, item.grow, 'sine-in-out']]) } });
  const clash = (item.loop === 'float' && item.path) || (item.loop === 'pulse' && item.grow);
  if (item.loop && !clash) s = applyAnimationPreset(s, id, presetId(item.loop, 'loop'), { t: from, length: until });
  if (byLetters) s = setTextAnim(s, target, 'in', { ...byLetters, order: 'start', start });
  // Drawing on needs an outline; anything else has nothing to draw.
  if (inId && (inId !== 'draw-on' || node.stroke)) s = applyAnimationPreset(s, id, inId, { t: start, length: f.length, duration: lasts(inId) / (slow(inId) ? 2 : 1) });
  if (outId) s = applyAnimationPreset(s, id, outId, { t: until, length: f.length, duration: lasts(outId) / (slow(outId) ? 2 : 1) });
  // Only there on its own time.
  return setNodeFields(s, id, { ...(start > 0 ? { in: start } : {}), ...(end < f.length ? { out: end } : {}) });
}

function buildItem(scene, item, size, [x, y], f, behindColour) {
  if (item.kind === 'particles') {
    const made = addNode(scene, { kind: 'particles', look: item.look, at: item.start });
    const node = findNode(made.scene, made.id);
    const p = { ...node.particles };
    if (item.colors) p.colors = item.colors;
    p.count = Math.max(1, Math.round(p.count * AMOUNTS[item.amount || 'normal']));
    if (p.mode === 'stream' && item.end < f.length) p.until = item.end;
    let s = setNodeFields(made.scene, made.id, { name: PARTICLE_LOOKS.find((l) => l.id === item.look).label, particles: p });
    const own = OWN_PLACE.includes(item.look);
    if (item.at && !own) { const [px, py] = pointOf(item.at, f); s = setNodeFields(s, made.id, { transform: { ...node.transform, x: px, y: py } }); }
    if (item.path?.length > 1 && !own) s = animate(setNodeFields(s, made.id, { particles: { ...p, leave: true } }), made.id, { ...item, in: 'none', out: 'none' }, { ...f });
    // A path's own end would cut its last sparks off mid-air: they fade by themselves.
    if (item.path) s = setNodeFields(s, made.id, { out: undefined });
    return s;
  }
  const given = Array.isArray(item.color) ? item.color : item.color ? [item.color] : [];
  const neon = item.effects?.includes('neon');
  let s; let id; let target;
  if (item.kind === 'words') {
    const [font, weight] = FONTS[item.font || 'bold'];
    const colour = neon ? given[0] || '#FFFFFF' : readable(given[0] || readable('#FFFFFF', item.box || behindColour), item.box || behindColour);
    const text = { content: size.set.content, font, size: size.set.size, weight, color: colour, align: 'center', tracking: neon || (item.font && item.font !== 'bold') ? 0 : -0.03, lineHeight: 1.08 };
    const drop = size.set.size * 0.35;
    const name = size.set.content.replace(/\n/g, ' ').slice(0, 28);
    if (item.box) {
      const g = addNode(scene, { kind: 'group', name });
      const back = addNode(g.scene, { kind: 'shape', shapeType: 'rect', parent: g.id, colour: item.box, name: 'Box' });
      const t = addNode(back.scene, { kind: 'text', parent: g.id, name: NAMES.words });
      s = setNodeFields(t.scene, back.id, { shape: { type: 'rect', w: Math.round(size.w), h: Math.round(size.h), r: Math.round(size.set.size * 0.22) } });
      s = setNodeFields(s, t.id, { text, transform: { ...findNode(s, t.id).transform, x: 0, y: drop } });
      id = g.id; target = t.id; y -= drop;
    } else {
      const t = addNode(scene, { kind: 'text', name });
      s = setNodeFields(t.scene, t.id, { text });
      // Over a video nobody has seen, a soft shadow keeps words readable.
      if (!behindColour && !item.effects) s = setNodeFields(s, t.id, { effects: { shadowOpacity: 0.4, shadowBlur: 26, shadowY: 8 } });
      id = t.id; target = t.id;
    }
    y += drop;
    if (item.colorTo) s = setValueKeys(s, target, 'text', 'color', colour, readable(item.colorTo, item.box || behindColour), item);
  } else if (item.kind === 'picture' || (item.kind === 'video' && item.shape !== 'circle' && item.shape !== 'square')) {
    const t = addNode(scene, { kind: 'media', name: NAMES[item.kind] });
    s = setNodeFields(t.scene, t.id, { media: { source: item.kind === 'picture' ? motionPictureSource(item.assetId) : 'video', w: size.w, h: size.h, fit: item.kind === 'picture' && !covers(item) ? 'contain' : 'cover' } });
    id = t.id;
  } else {
    const icon = item.kind === 'icon';
    const video = item.kind === 'video';
    const colour = icon || item.shape === 'line' ? readable(given[0] || '#FFFFFF', behindColour) : given[0] || '#7C5CFF';
    const t = addNode(scene, { kind: 'shape', shapeType: icon ? 'icon' : SHAPES[item.shape], colour, ...(icon ? { icon: item.icon } : {}), ...(video ? { name: 'Video' } : {}) });
    const node = findNode(t.scene, t.id);
    const shape = icon ? { ...node.shape, size: size.w }
      : item.shape === 'line' ? { ...node.shape, x1: -size.w / 2, x2: size.w / 2 }
        : { ...node.shape, w: size.w, h: size.h, ...(node.shape.type === 'rect' ? { r: covers(item) ? 0 : Math.round(Math.min(size.w, size.h) * 0.1) } : {}) };
    s = setNodeFields(t.scene, t.id, {
      shape,
      ...(icon ? { stroke: { ...node.stroke, width: iconStroke(size.w) } } : {}),
      ...(video ? { fill: { color: '#000000', media: 'video' } } : {}),
      ...(!icon && !video && item.shape !== 'line' && given.length > 1 ? { fill: { color: given[0], gradient: { type: 'linear', angle: 90, colors: given } } } : {})
    });
    id = t.id;
    if (item.becomes) s = morphNodeInto(s, id, SHAPES[item.becomes], item.start + (item.end - item.start) * 0.42, { duration: 0.7, length: f.length });
    if (item.colorTo && !video && given.length < 2) s = setValueKeys(s, id, node.stroke ? 'stroke' : 'fill', 'color', colour, item.colorTo, item);
  }
  s = setNodeFields(s, id, { transform: { ...findNode(s, id).transform, x: Math.round(x), y: Math.round(y), ...(item.tilt ? { rotation: item.tilt } : {}) } });
  if (item.copies) {
    const gap = f.u * 0.04;
    const g = spacing(item, size, f);
    s = setRepeat(s, id, item.spread === 'ring' ? { count: item.copies, layout: 'circle', radius: Math.round(Math.max(f.u * 0.28, (item.copies * (size.w + gap)) / (2 * Math.PI))) }
      : item.spread === 'grid' ? { count: item.copies, layout: 'grid', columns: g.columns, x: Math.round(g.x), y: Math.round(g.y) }
        : { count: item.copies, layout: 'line', x: Math.round(g.x), y: 0 });
    // Copies go on from the first one: the whole row or grid sits round its place, not beside it.
    const tr = findNode(s, id).transform;
    if (item.spread !== 'ring') s = setNodeFields(s, id, { transform: { ...tr, x: Math.round(tr.x - (g.x * (g.columns - 1)) / 2), y: Math.round(tr.y - (g.y * (g.rows - 1)) / 2) } });
  }
  (item.effects || []).forEach((l) => {
    s = setLook(s, id, l, true);
    if (item.effectColor && (l === 'outline' || l === 'neon')) s = setValue(s, id, `looks.${l}Color`, item.effectColor, 0);
    // Burn away is all or nothing as a plain setting: worn, it is an edge that smoulders.
    if (l === 'dissolve') s = setValue(s, id, 'looks.dissolve', 0.25, 0);
  });
  return animate(s, id, item, f, target);
}

/** A colour that changes over the middle of the item's time. */
function setValueKeys(scene, id, group, key, from, to, item) {
  const life = item.end - item.start;
  return setNodeFields(scene, id, { [group]: { ...findNode(scene, id)[group], [key]: keys([[item.start + life * 0.35, from], [item.start + life * 0.7, to, 'sine-in-out']]) } });
}

/**
 * The plan as something the timeline can hold: a ready-made scene with its
 * settings, or a scene of ordinary parts. `pictures` are the person's own
 * ([{ assetId, width, height }]), in the order the AI was told of them.
 */
export function buildPlan(rawPlan, { width, height, glyphs = null, pictures = [] }) {
  const plan = normalizePlan(rawPlan);
  if (!plan) return null;
  if (plan.ready) {
    const def = MOTION_RECIPES[plan.ready];
    const params = { ...plan.settings };
    const field = def.fields.find((f) => f.type === 'picture');
    // The sign-off is a logo's place; the others keep their words unless asked.
    if (field && plan.ready === 'signOff' && pictures[0]) { params[field.key] = motionPictureSource(pictures[0].assetId); params[`${field.key}Ratio`] = pictures[0].width > 0 && pictures[0].height > 0 ? pictures[0].width / pictures[0].height : 1; }
    return { recipe: plan.ready, params, duration: def.duration, plan };
  }
  const f = { width, height, u: Math.min(width, height), length: plan.length };
  const items = plan.items.map((it) => {
    if (it.kind !== 'picture') return it;
    const pic = pictures[it.picture - 1] || pictures[0];
    return pic ? { ...it, assetId: pic.assetId, ratio: pic.width > 0 && pic.height > 0 ? pic.width / pic.height : 1 } : { ...it, kind: 'icon', icon: 'Image' };
  });
  const bg = plan.background;
  const behind = bg ? bg.reduce((a, b, i) => (i ? mixColours(a, b, 1 / (i + 1)).toUpperCase() : b), bg[0]) : null;
  let scene = normalizeScene({ width, height, nodes: [], ...(bg?.length === 1 ? { background: { color: bg[0], opacity: 1 } } : {}) });
  if (bg?.length > 1) {
    const back = addNode(scene, { kind: 'shape', shapeType: 'rect', name: 'Background' });
    scene = setNodeFields(back.scene, back.id, { shape: { type: 'rect', w: width + 4, h: height + 4, r: 0 }, fill: { color: bg[0], gradient: { type: 'linear', angle: 60, colors: bg } } });
  }
  const sizes = items.map((it) => (it.kind === 'particles' ? { w: 0, h: 0 } : measure(it, f, glyphs)));
  const at = layOut(items, sizes.map((s, i) => extent(items[i], s, f)), f);
  items.forEach((it, i) => { scene = buildItem(scene, it, sizes[i], at[i], f, behind); });
  if (plan.camera) {
    const cam = addNode(scene, { kind: 'camera' });
    scene = applyAnimationPreset(cam.scene, cam.id, `cam-${plan.camera}`, { t: 0, length: plan.length });
  }
  return { scene: normalizeScene(scene), duration: plan.length, plan };
}
