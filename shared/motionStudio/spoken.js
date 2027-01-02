/**
 * WORDS ALREADY SAID, PUT INTO A MOTION (V2.9.148): nobody types what a voice
 * has said. Picked from the transcript of a video or a voiceover, they become
 * a text part, each word landing at the moment it is heard.
 *
 * Pure. `said` is [{ w, t, e }] in the motion's own seconds, in order
 * (src/js/components/voiceFollow.js reads them off the timeline).
 */
import { addNode, findNode, updateNode, partSize, valueAt } from './edit.js';
import { LEAD } from './voice.js';

const LINE = 15; // letters on a line, about: what reads at a glance
const WIDTH = 0.84; // of the picture
const r3 = (v) => Math.round(v * 1000) / 1000;
/** The dot or comma a phrase ends on belongs to the sentence it came from. */
const trimEnds = (s) => s.replace(/^[\s"'“”‘’([{,.;:]+|[\s"“”)\]},.;:]+$/gu, '');

/** What a pick says on screen: one line, or a few of about the same length. */
export function spokenText(said) {
  const words = said.map((x) => String(x.w ?? '').trim()).filter(Boolean);
  const whole = trimEnds(words.join(' '));
  const rows = Math.min(5, Math.ceil(whole.length / LINE));
  if (rows < 2) return whole;
  const each = whole.length / rows; const lines = [[]]; let long = 0;
  whole.split(/\s+/).forEach((w) => {
    if (long && long + w.length / 2 > each && lines.length < rows) { lines.push([]); long = 0; }
    lines[lines.length - 1].push(w); long += w.length + 1;
  });
  return lines.map((l) => l.join(' ')).join('\n');
}

const boxOf = (node, t) => {
  const { w, h } = partSize(node, t); const s = Math.abs(Number(valueAt(node, 'transform.scale', t))) || 1;
  return { x: Number(valueAt(node, 'transform.x', t)) || 0, y: Number(valueAt(node, 'transform.y', t)) || 0, w: w * s, h: h * s };
};

/** Puts the words in as one text part, in the middle or the nearest free line. Returns { scene, id }. */
export function addSpokenWords(scene, said, { colour = '#FFFFFF' } = {}) {
  const content = spokenText(said || []);
  if (!content) return { scene, id: null };
  const shown = said.filter((x) => String(x.w ?? '').trim());
  const at = shown.map((x) => r3(Math.max(0, x.t - LEAD)));
  // A word that was only a dash or a dot is not a piece of the text.
  const pieces = content.split(/\s+/).length;
  const longest = Math.max(...content.split('\n').map((l) => l.length));
  const size = Math.round(Math.min(scene.width * 0.17, Math.max(scene.width * 0.055, (scene.width * WIDTH) / (longest * 0.62))));
  const made = addNode(scene, { kind: 'text', name: content.replace(/\n/g, ' ').slice(0, 40), at: at[0] });
  let next = updateNode(made.scene, made.id, (nd) => ({
    ...nd,
    text: { ...nd.text, content, size, color: colour },
    textAnim: { in: { style: 'rise', by: 'word', order: 'start', start: at[0], each: 0.35, gap: 0.15, seed: 1, ...(pieces === at.length ? { at } : {}) } }
  }));
  const t = at[at.length - 1] + 0.4;
  const mine = boxOf(findNode(next, made.id), t);
  const others = next.nodes.filter((nd) => nd.kind === 'text' && nd.id !== made.id && nd.visible !== false && !nd.parent && !nd.follow).map((nd) => boxOf(nd, t));
  const free = (y) => y - mine.h / 2 > scene.height * 0.06 && y + mine.h / 2 < scene.height * 0.94
    && others.every((o) => Math.abs(o.y - y) >= (o.h + mine.h) / 2 || Math.abs(o.x - mine.x) >= (o.w + mine.w) / 2);
  const step = Math.max(8, size * 0.3);
  for (let i = 0; i < 200; i++) {
    const y = scene.height / 2 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * step;
    if (free(y)) { next = updateNode(next, made.id, (nd) => ({ ...nd, transform: { ...nd.transform, y: Math.round(y) } })); break; }
  }
  return { scene: next, id: made.id };
}

/** Which part a said word is already in, or null. */
export function partSaying(scene, word) {
  const t = r3(Math.max(0, word.t - LEAD));
  return scene?.nodes?.find((nd) => nd.kind === 'text' && nd.textAnim?.in?.at?.some((x) => Math.abs(x - t) < 0.002))?.id || null;
}
