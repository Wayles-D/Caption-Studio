/**
 * WHERE EACH CUT FALLS, by the picture (V2.9.137; shared/smoothJoin.js has the
 * rules, shared/cleanUp.js plans the joins). The original is read once as
 * small grey pictures, 24 a second and only 64 points wide; the frames each
 * join may use are kept, the rest let go, so a long video costs no memory.
 */
import { spawn } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { chooseJoin, joinWarp, JOIN_MIDDLE, JOIN_SHOWS } from '../../shared/smoothJoin.js';

const WIDTH = 64;
export const JOIN_FPS = 24;
export const MAX_JOINS = 400;

/** The picture's size as shown (turned phones included): { width, height }. */
function shownSize(input) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, ['-hide_banner', '-i', input, '-map', '0:v:0', '-frames:v', '1', '-f', 'null', '-']);
    let text = '';
    proc.stderr.on('data', (d) => { text += d; });
    proc.on('error', reject);
    proc.on('close', () => {
      // The output's own line: after any turning.
      const sizes = [...text.matchAll(/Video:[^\n]*?\b(\d{2,5})x(\d{2,5})\b/g)].at(-1);
      return sizes ? resolve({ width: +sizes[1], height: +sizes[2] }) : reject(new Error('the picture could not be read'));
    });
  });
}

/** A join as asked for by the editor, made safe; null when it is not one. */
export function safeJoin(raw) {
  const pair = (v) => (Array.isArray(v) && v.length === 2 && v.every((x) => Number.isFinite(x) && x >= 0) && v[1] >= v[0] ? v : null);
  const out = pair(raw?.out); const into = pair(raw?.in);
  if (!out || !into || ![raw.endsAt, raw.startsAt, raw.target].every(Number.isFinite) || into[1] <= out[0]) return null;
  if (out[1] - out[0] > 2 || into[1] - into[0] > 2) return null;
  return { id: String(raw.id).slice(0, 40), out, in: into, endsAt: raw.endsAt, startsAt: raw.startsAt, target: Math.max(0, Math.min(2, raw.target)) };
}

/**
 * @param {string} input - the original video
 * @param {object[]} joins - from planJoins (kind 'join')
 * @returns {Promise<{ id, out, in, shows, warp }[]>} `out`: the cut's start (just after the last picture kept), `in`: its end (source seconds)
 */
export async function matchJoins(input, joins) {
  const list = joins.map(safeJoin).filter(Boolean).slice(0, MAX_JOINS);
  if (!list.length) return [];
  const size = await shownSize(input);
  const w = WIDTH; const h = Math.max(16, Math.round((WIDTH * size.height) / size.width));
  const step = 1 / JOIN_FPS;
  // Which frames each join wants.
  const want = new Map(); // frame number → [[join, side]]
  const ask = (j, side, [from, to]) => {
    const a = Math.max(0, Math.round(from * JOIN_FPS)); const b = Math.max(a, Math.round(to * JOIN_FPS));
    for (let k = a; k <= b; k += 1) { if (!want.has(k)) want.set(k, []); want.get(k).push([j, side]); }
  };
  const sides = list.map(() => ({ before: [], after: [] }));
  list.forEach((j, i) => { ask(i, 'before', j.out); ask(i, 'after', [j.in[0], j.in[1] + JOIN_MIDDLE + step]); });
  const lastWanted = Math.max(...want.keys());
  await new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-i', input, '-map', '0:v:0', '-an', '-vf', `fps=${JOIN_FPS}:start_time=0,scale=${w}:${h}:flags=area,format=gray`, '-f', 'rawvideo', '-']);
    const bytes = w * h; let held = Buffer.alloc(0); let k = 0; let done = false; let tail = '';
    proc.stdout.on('data', (chunk) => {
      held = held.length ? Buffer.concat([held, chunk]) : chunk;
      let at = 0;
      while (held.length - at >= bytes) {
        const asked = want.get(k);
        if (asked) { const frame = { data: Uint8Array.from(held.subarray(at, at + bytes)), w, h }; asked.forEach(([j, side]) => sides[j][side].push({ t: k * step, frame })); }
        at += bytes; k += 1;
      }
      held = held.subarray(at);
      if (k > lastWanted && !done) { done = true; proc.kill('SIGKILL'); resolve(); }
    });
    proc.stderr.on('data', (d) => { tail = (tail + d).slice(-400); });
    proc.on('error', reject);
    proc.on('close', (code) => (done || code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}: ${tail}`))));
  });
  const found = [];
  for (const [i, j] of list.entries()) {
    const { before } = sides[i];
    const after = sides[i].after.filter((f) => f.t <= j.in[1] + step / 2);
    const halfway = Math.round(JOIN_MIDDLE / step);
    after.forEach((f, k) => { f.middle = (sides[i].after[k + halfway] || sides[i].after.at(-1)).frame; });
    const rules = { keeps: (o, n) => Math.max(0, o - j.endsAt) + Math.max(0, j.startsAt - n), target: j.target };
    // Most of the pause goes, however alike its middle is.
    rules.least = Math.max(0.08, Math.min((j.startsAt - j.endsAt - j.target) * 0.65, j.in[1] - j.out[0] - step));
    const tryWith = (more) => {
      const found = chooseJoin(before, after, { ...rules, ...more });
      return found && { ...found, ...joinWarp(found.a, found.b) };
    };
    let picked = tryWith();
    // It would be seen: a little more of the silence may hold a better pair.
    if (picked?.shows > JOIN_SHOWS) {
      const longer = tryWith({ slack: 0.8, patience: 3 });
      if (longer && longer.shows < picked.shows - 6) picked = longer;
    }
    if (!picked) continue;
    const { shows, cols, rows, d } = picked;
    const warp = { cols, rows, d };
    found.push({ id: j.id, out: +Math.min(picked.out + 1 / 30, picked.in - 0.04).toFixed(4), in: +picked.in.toFixed(4), shows, warp });
    await new Promise((r) => { setImmediate(r); }); // others get a turn
  }
  return found;
}
