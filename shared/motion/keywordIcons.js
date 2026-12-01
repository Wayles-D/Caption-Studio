/**
 * KEYWORD ICONS (V2.8.5) — a small icon pops in beside (or above) a keyword
 * as it is said: a banknote on "money", a clock on "time", a flame on
 * "viral". The icon is chosen from the word's meaning; the creator can pick
 * another for any word, or none.
 *
 * The icons are Lucide's (lucide.dev — free, MIT), drawn from their own
 * shapes onto the caption canvas, so the preview and the export draw the very
 * same strokes: each shape becomes an SVG path string for Path2D (the
 * browser's own; the export's @napi-rs/canvas one — see
 * backend/utils/frameCanvas.js). Drawn by the caption renderer
 * (../captionGraphics.js) inside the word's own transform, so it moves with
 * the word.
 */
import * as lucide from 'lucide';
import { applyEasing } from './easing.js';

// THE SET — the icons a word can be given, in the picker's order: Lucide's
// component name and the label shown for it.
export const KEYWORD_ICON_SET = [
  ['Banknote', 'Money'], ['DollarSign', 'Dollar'], ['PiggyBank', 'Savings'], ['ShoppingCart', 'Shopping'], ['Gift', 'Gift'],
  ['Clock', 'Time'], ['Calendar', 'Date'], ['Hourglass', 'Waiting'], ['Moon', 'Night'], ['Sun', 'Day'],
  ['Flame', 'Fire'], ['Zap', 'Energy'], ['Rocket', 'Launch'], ['TrendingUp', 'Growth'], ['TrendingDown', 'Drop'],
  ['Trophy', 'Win'], ['Star', 'Star'], ['Target', 'Goal'], ['Lightbulb', 'Idea'], ['Brain', 'Mind'],
  ['Heart', 'Love'], ['Smile', 'Happy'], ['Frown', 'Sad'], ['ThumbsUp', 'Good'], ['ThumbsDown', 'Bad'],
  ['CircleCheck', 'Yes'], ['CircleX', 'No'], ['TriangleAlert', 'Warning'], ['CircleHelp', 'Question'], ['Ban', 'Stop'],
  ['Users', 'People'], ['User', 'Person'], ['Briefcase', 'Work'], ['House', 'Home'], ['Globe', 'World'],
  ['Phone', 'Phone'], ['Camera', 'Camera'], ['Video', 'Video'], ['Music', 'Music'], ['Mic', 'Voice'],
  ['MessageCircle', 'Talk'], ['Mail', 'Email'], ['Share2', 'Share'], ['Search', 'Search'], ['Eye', 'See'],
  ['BookOpen', 'Learn'], ['GraduationCap', 'School'], ['Code', 'Code'], ['Wrench', 'Fix'], ['Settings', 'Setup'],
  ['Key', 'Key'], ['Lock', 'Lock'], ['Shield', 'Safe'], ['ChartColumn', 'Data'], ['Dumbbell', 'Fitness'],
  ['Utensils', 'Food'], ['Coffee', 'Coffee'], ['Plane', 'Travel'], ['Car', 'Car'], ['Sparkles', 'Magic']
].filter(([name]) => !!lucide[name]);

const NAMES = new Set(KEYWORD_ICON_SET.map(([name]) => name));
const CURATED_LABEL = new Map(KEYWORD_ICON_SET);

/**
 * THE WHOLE LUCIDE LIBRARY (V2.9.15) — about 1,500 icons, any of which can be
 * put on a word by name (the Word panel searches them). The curated set above
 * stays the quick picks and what Auto chooses from.
 */
const isLucideIcon = (name) => typeof name === 'string' && /^[A-Z]/.test(name) && Array.isArray(lucide[name]);
let allNames = null;
export const allIconNames = () => (allNames ||= Object.keys(lucide).filter(isLucideIcon).sort());
export const isKeywordIcon = (name) => NAMES.has(name) || isLucideIcon(name);

/** Icons whose name matches `query` ("money", "arrow up"), the closest first — at most `limit`. */
export function searchIcons(query, limit = 48) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const label = (name) => name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  return allIconNames()
    // Its name, and for the curated icons what they mean too ("money" finds the banknote).
    .map((name) => ({ name, text: label(name), meaning: `${CURATED_LABEL.get(name) || ''} ${MEANINGS[name] || ''}`.toLowerCase() }))
    .filter(({ text, meaning }) => words.every((w) => text.includes(w) || meaning.split(/\s+/).includes(w)))
    .sort((a, b) => (a.text.startsWith(words[0]) ? 0 : 1) - (b.text.startsWith(words[0]) ? 0 : 1) || a.text.length - b.text.length)
    .slice(0, limit)
    .map(({ name }) => name);
}

// WHAT A WORD MEANS → which icon. Whole words, lower case; a word not here
// gets no icon (better none than a wrong one).
const MEANINGS = {
  Banknote: 'money cash paid pay paying salary income earn earned earning earnings rich wealth profit revenue',
  DollarSign: 'dollar dollars price prices cost costs expensive cheap budget naira pounds euros',
  PiggyBank: 'save saving savings invest investing investment',
  ShoppingCart: 'buy buying bought shop shopping store sale sales customer customers order',
  Gift: 'free gift bonus giveaway present',
  Clock: 'time hour hours minute minutes seconds late early fast quick quickly',
  Calendar: 'day days week weeks month months year years today tomorrow yesterday date schedule',
  Hourglass: 'wait waiting patience patient',
  Moon: 'night sleep sleeping tired bed',
  Sun: 'morning sunshine summer bright',
  Flame: 'fire hot viral trending burn burning lit',
  Zap: 'energy power powerful electric boost',
  Rocket: 'launch rocket start started starting scale scaling',
  TrendingUp: 'grow grows growth growing increase increased up higher rise rising boost more',
  TrendingDown: 'drop dropped down decline decrease lower less lose losing loss',
  Trophy: 'win winning winner success successful champion best',
  Star: 'star stars amazing excellent top favourite favorite',
  Target: 'goal goals target aim focus focused',
  Lightbulb: 'idea ideas tip tips think thinking plan creative',
  Brain: 'brain mind smart mindset intelligent knowledge',
  Heart: 'love loved heart care',
  Smile: 'happy happiness fun joy enjoy',
  Frown: 'sad unhappy angry upset',
  ThumbsUp: 'good great nice like likes',
  ThumbsDown: 'bad worst dislike',
  CircleCheck: 'yes correct right done true',
  CircleX: 'wrong false fail failed failure',
  TriangleAlert: 'warning mistake mistakes danger careful risk problem problems',
  CircleHelp: 'question questions why how what',
  Ban: 'stop never quit avoid',
  Users: 'people team community friends family audience followers',
  User: 'person someone client',
  Briefcase: 'work job jobs business career office company boss',
  House: 'home house',
  Globe: 'world global online internet everywhere',
  Phone: 'phone call calls mobile',
  Camera: 'camera photo photos picture pictures',
  Video: 'video videos film content youtube reels',
  Music: 'music song songs sound',
  Mic: 'voice podcast speak speaking',
  MessageCircle: 'talk chat comment comments message messages dm',
  Mail: 'email emails mail newsletter',
  Share2: 'share shared social',
  Search: 'search find google research',
  Eye: 'see watch look views',
  BookOpen: 'learn learning read reading book books study',
  GraduationCap: 'school university degree student students',
  Code: 'code coding developer software app apps',
  Wrench: 'fix build tool tools repair',
  Settings: 'setup system process settings',
  Key: 'key secret secrets unlock',
  Lock: 'lock locked private security',
  Shield: 'safe safety protect protection',
  ChartColumn: 'data numbers results stats analytics',
  Dumbbell: 'gym fitness workout training health',
  Utensils: 'food eat eating meal meals recipe dinner lunch',
  Coffee: 'coffee tea',
  Plane: 'travel trip flight abroad',
  Car: 'car drive driving',
  Sparkles: 'magic new special secret'
};
const WORD_TO_ICON = new Map();
Object.entries(MEANINGS).forEach(([icon, words]) => {
  if (!NAMES.has(icon)) return;
  words.split(' ').forEach((w) => { if (!WORD_TO_ICON.has(w)) WORD_TO_ICON.set(w, icon); });
});

/** The icon a word's meaning suggests, or null. */
export function suggestKeywordIcon(text) {
  const w = String(text || '').toLowerCase().replace(/[^a-z']/g, '').replace(/'s$/, '');
  if (!w) return null;
  if (WORD_TO_ICON.has(w)) return WORD_TO_ICON.get(w);
  // A plural or a tense the list does not have: try the plain word.
  for (const cut of ['ies', 'es', 's', 'ing', 'ed']) {
    if (w.length > cut.length + 2 && w.endsWith(cut)) {
      const base = cut === 'ies' ? `${w.slice(0, -3)}y` : w.slice(0, -cut.length);
      if (WORD_TO_ICON.has(base)) return WORD_TO_ICON.get(base);
    }
  }
  return null;
}

/**
 * The icon to draw on a keyword: the word's own choice (an icon name, or
 * 'none'), else the one its meaning suggests — when icons are on.
 */
export function resolveKeywordIcon(params, word, wordOverride) {
  if (!word) return null;
  // A word's own choice lives with its other style fields (the Word panel's).
  const own = wordOverride?.style?.keywordIcon ?? wordOverride?.keywordIcon;
  if (own === 'none') return null;
  // An icon picked for a word ALWAYS shows (V2.9.15) — on any word, whatever
  // the caption-wide switch says: choosing it is the request. It used to be
  // silently ignored unless Keyword icons was on and the word a keyword.
  if (isKeywordIcon(own)) return own;
  // Auto: keywords only, with the switch on.
  if (params?.keywordIcons !== 'on' || !word.isKeyword) return null;
  return suggestKeywordIcon(word.word ?? word.text);
}

export const KEYWORD_ICON_PLACES = [{ id: 'beside', label: 'Beside' }, { id: 'above', label: 'Above' }];

/** How long the icon takes to pop in, from the moment its word is said. */
export const ICON_POP_SECONDS = 0.35;

export function keywordIconProgress(word, time) {
  if (!word || time < word.start) return 0;
  return Math.min(1, (time - word.start) / ICON_POP_SECONDS);
}

// One icon's shapes as SVG path strings, in its own 24×24 box — built once.
const pathCache = new Map();
const n = (v) => Number(v) || 0;
function shapeToPath(tag, a) {
  if (tag === 'path') return a.d;
  if (tag === 'line') return `M${n(a.x1)} ${n(a.y1)}L${n(a.x2)} ${n(a.y2)}`;
  if (tag === 'polyline' || tag === 'polygon') {
    const pts = String(a.points || '').trim().split(/[\s,]+/).map(Number);
    let d = '';
    for (let i = 0; i + 1 < pts.length; i += 2) d += `${i ? 'L' : 'M'}${pts[i]} ${pts[i + 1]}`;
    return tag === 'polygon' ? `${d}Z` : d;
  }
  if (tag === 'circle' || tag === 'ellipse') {
    const cx = n(a.cx); const cy = n(a.cy);
    const rx = tag === 'circle' ? n(a.r) : n(a.rx);
    const ry = tag === 'circle' ? n(a.r) : n(a.ry);
    return `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${rx * 2} 0a${rx} ${ry} 0 1 0 ${-rx * 2} 0`;
  }
  if (tag === 'rect') {
    const x = n(a.x); const y = n(a.y); const w = n(a.width); const h = n(a.height);
    const r = Math.min(n(a.rx ?? a.ry), w / 2, h / 2);
    if (!r) return `M${x} ${y}h${w}v${h}h${-w}Z`;
    return `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}Z`;
  }
  return null;
}
export function keywordIconPaths(name) {
  if (pathCache.has(name)) return pathCache.get(name);
  const node = lucide[name];
  // Lucide's shape list: [tag, attrs] pairs, or (older builds) an ['svg', attrs, children] wrapper.
  const children = Array.isArray(node?.[2]) ? node[2] : Array.isArray(node) ? node : [];
  const paths = children.map(([tag, attrs]) => shapeToPath(tag, attrs || {})).filter(Boolean);
  pathCache.set(name, paths);
  return paths;
}

/**
 * Draws icon `name` popping in for a word: `box` the word's resting box, the
 * icon sized by `fontSizePx`, in `colour`, as far in as `progress`.
 * `makePath` builds a Path2D from an SVG path string.
 */
export function drawKeywordIcon(ctx, params, { name, box, fontSizePx, colour, progress, makePath }) {
  if (!name || progress <= 0 || !makePath) return;
  const paths = keywordIconPaths(name);
  if (!paths.length) return;
  // Bigger than the letters: an icon has to read at a glance, on a phone.
  const size = fontSizePx * 1.4;
  const gap = fontSizePx * 0.25;
  const above = params?.keywordIconPlace === 'above';
  const cx = above ? box.x + box.width / 2 : box.x + box.width + gap + size / 2;
  const cy = above ? box.y - gap * 0.5 - size / 2 : box.y + box.height / 2;
  const pop = applyEasing(Math.min(1, progress), 'back-out');
  ctx.save();
  ctx.globalAlpha *= Math.min(1, progress * 2.5);
  ctx.translate(cx, cy);
  ctx.scale((size / 24) * pop, (size / 24) * pop);
  ctx.translate(-12, -12);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // A soft dark edge first, so a light icon still reads over a light picture.
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.lineWidth = 4.6;
  paths.forEach((d) => ctx.stroke(makePath(d)));
  ctx.strokeStyle = colour;
  ctx.lineWidth = 2.5;
  paths.forEach((d) => ctx.stroke(makePath(d)));
  ctx.restore();
}

/** Where icons are popping in in a caption — what the exporter samples densely. */
export function keywordIconSpans(params, phrase) {
  if (!phrase?.words?.length) return [];
  // Every word that will carry an icon — chosen ones included (resolveKeywordIcon).
  const overrides = params?.captionTransforms || {};
  return phrase.words
    .filter((w) => resolveKeywordIcon(params, w, overrides[`w${w.wordIndex}`]))
    .map((w) => ({ start: w.start, end: Math.min(phrase.end, w.start + ICON_POP_SECONDS) }))
    .filter((s) => s.end > s.start);
}
