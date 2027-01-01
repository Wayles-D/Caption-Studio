/**
 * MOTION LAYERS (Motion Studio, V2.10 — docs/motion-studio-plan.md): a clip
 * on the timeline that plays a motion scene (shared/motionStudio/) over the
 * video — letters that become shapes, shapes that morph, the video inside a
 * shape that opens to fill the screen.
 *
 * A layer holds either a RECIPE and its settings ({ recipe: 'ball', params:
 * { text: … } }), built into a scene when drawn, or a SCENE of its own
 * (hand-built or written in code, Stages 3–5). Recipes are rebuilt at the
 * canvas's own shape, so the scene always fits the composition, and a change
 * to the text or a colour is just a change to `params`.
 *
 * One draw for the preview and the export: drawMotionLayer(ctx, layer, …).
 * The scene's clock is the layer's own: 0 at the layer's start.
 */
import { SOLID_SCENES } from './motionStudio/solidScenes.js';
import { asksLoud, cleanLevels } from './motionStudio/soundMotion.js';
import { normalizeScene, sceneMotionSpans, drawMotionScene, fullStopToBall, shapeReveal, appWindowClicks, FULL_SCENES, ALIVE_SCENES, AD_SCENES, EFFECT_SCENES, FULL_SCENE_FONT, STORY_SCENES, STORY_SCENE_FONT, EXPLAINER_SCENES, EXPLAINER_FONT, IDEA_SCENES, IDEA_FONT, FLIGHT_SCENES, FLIGHT_FONT, SPACE_SCENES, SPACE_SCENE_FONT, TABLE_SCENES, TABLE_SCENE_FONT, FILM_SCENES, FILM_SCENE_FONT, COLLAGE_SCENES, COLLAGE_FONT, followVoice, cleanHeard } from './motionStudio/index.js';
import { cleanStops } from './motionStudio/flightScenes.js';
import { glassSeesVideo } from './motionStudio/scene.js';
import { MAX_SCRIPT_LENGTH } from './motionStudio/code.js';

export const DEFAULT_MOTION_DURATION = 5;
const MIN_DURATION = 0.1;
// Scenes are authored 1080 wide and as tall as the canvas's shape asks.
const SCENE_WIDTH = 1080;

// A line on a full scene (each is sized to fit the screen, so a paragraph would be tiny).
const FULL_SCENE_MAX_TEXT = 80;

const HEX = /^#[0-9a-f]{6}$/i;
const colour = (v, fallback) => (typeof v === 'string' && HEX.test(v) ? v.toUpperCase() : fallback);
const text = (v, fallback, max = 120) => (typeof v === 'string' && v.trim() ? v.slice(0, max) : fallback);

/**
 * The ready-made motions. `fields` is what the inspector offers, in order —
 * each { key, label, type: 'text' | 'colour' | 'choice' | 'picture', options?, hint? }.
 * `full`: it covers the whole screen; `story`: so do these, the moments a
 * story is told with; `space`: 3D scenes, `fills`: it fits itself to its
 * clip's length instead of being cut off; `effect`: particles and special effects (the gallery
 * lists each of those on their own); `moves`: it can be dragged about on the video as one. `maxText`: the longest line. `fonts`:
 * every face it is set in, when that is more than `font`.
 */
export const MOTION_RECIPES = {
  ball: {
    label: 'Full stop to rolling ball',
    description: 'A line of text; its full stop grows into a ball, drops and rolls away.',
    duration: 5,
    usesGlyphs: true,
    font: 'Poppins',
    weight: 800,
    defaults: { text: 'That is the whole idea.', color: '#FFFFFF', ballColor: '#FF4D6D', stripeColor: '#7A1030' },
    fields: [
      { key: 'text', label: 'Text', type: 'text' },
      { key: 'color', label: 'Text colour', type: 'colour' },
      { key: 'ballColor', label: 'Ball colour', type: 'colour' },
      { key: 'stripeColor', label: 'Stripe colour', type: 'colour' }
    ],
    normalize: (p, d) => ({
      text: text(p.text, d.text),
      color: colour(p.color, d.color),
      ballColor: colour(p.ballColor, d.ballColor),
      stripeColor: colour(p.stripeColor, d.stripeColor)
    }),
    build: (p, { width, height, glyphs }) => fullStopToBall({ ...p, width, height, glyphs, font: 'Poppins', weight: 800 })
  },
  reveal: {
    label: 'Shape reveal',
    description: 'A shape appears, the video fills it, and it opens out to fill the screen.',
    duration: 4,
    usesGlyphs: false,
    defaults: { shape: 'ellipse', color: '#FFFFFF', backdrop: '#0A0A0F' },
    fields: [
      { key: 'shape', label: 'Starting shape', type: 'choice', options: [['ellipse', 'Circle'], ['rect', 'Square'], ['star', 'Star'], ['polygon', 'Hexagon']] },
      { key: 'color', label: 'Shape colour', type: 'colour' },
      { key: 'backdrop', label: 'Backdrop colour', type: 'colour' }
    ],
    normalize: (p, d) => ({
      shape: ['ellipse', 'rect', 'star', 'polygon'].includes(p.shape) ? p.shape : d.shape,
      color: colour(p.color, d.color),
      backdrop: colour(p.backdrop, d.backdrop)
    }),
    build: (p, { width, height }) => shapeReveal({ ...p, width, height }),
    showsVideo: true
  },
  clicks: {
    label: 'Pointer clicks in a window',
    description: 'An app window pops in and a mouse pointer clicks item after item; each lights up as it is clicked.',
    duration: 5,
    usesGlyphs: false,
    defaults: { title: 'Styles', items: 'Bold, Glow, Pop, Neon', accent: '#7C5CFF', windowColor: '#1C1F26' },
    fields: [
      { key: 'title', label: 'Window title', type: 'text' },
      { key: 'items', label: 'Items, with a comma between each (up to 5)', type: 'text' },
      { key: 'accent', label: 'Clicked item colour', type: 'colour' },
      { key: 'windowColor', label: 'Window colour', type: 'colour' }
    ],
    normalize: (p, d) => ({
      title: text(p.title, d.title, 40),
      items: text(p.items, d.items, 160),
      accent: colour(p.accent, d.accent),
      windowColor: colour(p.windowColor, d.windowColor)
    }),
    build: (p, { width, height }) => appWindowClicks({ ...p, items: itemList(p.items), width, height })
  }
};
// The moving collage ones (V2.9.92, ./motionStudio/collageScenes.js), the story scenes (V2.9.87, ./motionStudio/storyScenes.js), the full scenes (V2.9.84, ./motionStudio/fullScenes.js) and the effects ones (V2.9.85,
// ./motionStudio/effectScenes.js): each field carries its own starting value.
[...Object.entries(COLLAGE_SCENES).map((e) => [...e, { collage: true, fills: true, ...COLLAGE_FONT }]), ...Object.entries(SPACE_SCENES).map((e) => [...e, { space: true, fills: true, ...SPACE_SCENE_FONT }]), ...Object.entries(TABLE_SCENES).map((e) => [...e, { space: true, table: true, fills: true, ...TABLE_SCENE_FONT }]), ...Object.entries({ ...ALIVE_SCENES, ...AD_SCENES, ...FILM_SCENES }).map((e) => [...e, { space: true, table: true, fills: true, ...FILM_SCENE_FONT }]), ...Object.entries(STORY_SCENES).map((e) => [...e, { story: true, ...STORY_SCENE_FONT }]), ...Object.entries(EXPLAINER_SCENES).map((e) => [...e, { explainer: true, fills: true, ...EXPLAINER_FONT }]), ...Object.entries(IDEA_SCENES).map((e) => [...e, { idea: true, fills: true, ...IDEA_FONT }]), ...Object.entries(FLIGHT_SCENES).map((e) => [...e, { flying: true, fills: true, ...FLIGHT_FONT }]), ...Object.entries(FULL_SCENES).map((e) => [...e, { full: true }]), ...Object.entries(EFFECT_SCENES).map((e) => [...e, { effect: true }]), ...Object.entries(SOLID_SCENES).map((e) => [...e, { solid: true }])].forEach(([id, def, section]) => {
  const { fields, build, ...rest } = def;
  MOTION_RECIPES[id] = {
    ...rest, ...FULL_SCENE_FONT, ...section, maxText: FULL_SCENE_MAX_TEXT, usesGlyphs: true, fields,
    defaults: Object.fromEntries(fields.map((f) => [f.key, f.value])),
    normalize: (p, d) => Object.fromEntries(fields.flatMap((f) => {
      const v = p[f.key];
      if (f.type === 'text' && f.optional) return [[f.key, typeof v === 'string' ? v.trim().slice(0, f.max || FULL_SCENE_MAX_TEXT) : d[f.key]]];
      if (f.type === 'text') return [[f.key, text(v, d[f.key], f.max || FULL_SCENE_MAX_TEXT)]];
      // Places on a picture, each as a share of its width and height; null where none was pressed.
      if (f.type === 'spots') return [[f.key, (Array.isArray(v) ? v : []).slice(0, f.max).map((p) => (Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) ? p.map((n) => Math.max(0, Math.min(1, Math.round(n * 1000) / 1000))) : null))]];
      if (f.type === 'colour') return [[f.key, colour(v, d[f.key])]];
      if (f.type === 'choice') return [[f.key, f.options.some(([o]) => o === v) ? v : d[f.key]]];
      if (f.type === 'stops') return [[f.key, cleanStops(v, motionPictureId)]];
      if (f.type === 'pictures') {
        const list = (Array.isArray(v) ? v : []).filter(motionPictureId).slice(0, f.max);
        return [[f.key, list], [`${f.key}Ratio`, list.length && Number(p[`${f.key}Ratio`]) > 0 ? Number(p[`${f.key}Ratio`]) : 0]];
      }
      // A picture, and its shape (wide or tall), which the scene is laid out by.
      const id = motionPictureId(v);
      return [[f.key, id ? v : ''], [`${f.key}Ratio`, id && Number(p[`${f.key}Ratio`]) > 0 ? Number(p[`${f.key}Ratio`]) : 1]];
    })),
    build: (p, o) => build({ ...p, ...o })
  };
});
// A comma-separated list as up to five labels.
function itemList(v) { return String(v || '').split(',').map((s) => s.trim().slice(0, 24)).filter(Boolean).slice(0, 5); }
/** Every face a ready-made motion is set in: [{ font, weight, face }]. */
export const recipeFonts = (def) => def?.fonts || (def?.font ? [{ font: def.font, weight: def.weight, face: 'bold' }] : []);
export const MOTION_RECIPE_IDS = Object.keys(MOTION_RECIPES);

const finite = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);

const MAX_PLAN_LENGTH = 12000;

const listens = (def, scene) => (def ? !!def.listens : !!scene?.nodes?.some((n) => n.code && Object.values(n.code).some(asksLoud)));
/** Whether anything in it moves with how loud the sound is: its code asks loud(). */
export const motionLayerListens = (layer) => !!layer && listens(layer.recipe ? MOTION_RECIPES[layer.recipe] : null, layer.scene);

/**
 * WHERE A READY-MADE MOTION SITS (V2.9.132): moved, sized and turned as one, by
 * hand on the video. x and y in shares of the frame's width and height from
 * where it was made; kept only once it differs. For the ones that say so
 * (`moves`): a scene that covers the frame has nowhere to go.
 */
export const PLACED_ID = 'placed';
const HOME = Object.freeze({ x: 0, y: 0, scale: 1, rotation: 0 });
export function normalizePlace(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const within = (v, lo, hi, d) => Math.max(lo, Math.min(hi, Math.round(finite(v, d) * 10000) / 10000));
  const place = { x: within(raw.x, -1.5, 1.5, 0), y: within(raw.y, -1.5, 1.5, 0), scale: within(raw.scale, 0.05, 8, 1), rotation: within(raw.rotation, -3600, 3600, 0) };
  return Object.keys(HOME).some((k) => place[k] !== HOME[k]) ? place : null;
}
export const placeOf = (layer) => layer?.place || HOME;
export const canPlaceMotion = (layer) => !!MOTION_RECIPES[layer?.recipe]?.moves;
/** The still box it is held by, where it was made: { x, y, w, h } in scene pixels, or null (its parts are measured instead). */
export const placeBox = (layer, scene) => MOTION_RECIPES[layer?.recipe]?.box?.({ ...layer.params, width: scene.width, height: scene.height }) || null;
/** The point it is sized and turned about. */
export const placePivot = (layer, scene) => { const b = placeBox(layer, scene); return b ? [b.x + b.w / 2, b.y + b.h / 2] : [scene.width / 2, scene.height / 2]; };
/** The scene inside one group that carries its place. */
function placed(scene, layer) {
  const p = placeOf(layer);
  const [px, py] = placePivot(layer, scene);
  const group = { id: PLACED_ID, name: 'Where it sits', kind: 'group', transform: { x: px + p.x * scene.width, y: py + p.y * scene.height, anchorX: px, anchorY: py, scale: p.scale, rotation: p.rotation } };
  return { ...scene, nodes: [group, ...scene.nodes.map((n) => (n.parent ? n : { ...n, parent: PLACED_ID }))] };
}

export function normalizeMotionLayer(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const scene = raw.scene && typeof raw.scene === 'object' ? normalizeScene(raw.scene) : null;
  const recipe = MOTION_RECIPES[raw.recipe] ? raw.recipe : (scene ? null : 'ball');
  const start = Math.max(0, finite(raw.start, 0));
  const fallbackDuration = recipe ? MOTION_RECIPES[recipe].duration : DEFAULT_MOTION_DURATION;
  const end = Math.max(start + MIN_DURATION, finite(raw.end, start + fallbackDuration));
  const def = recipe ? MOTION_RECIPES[recipe] : null;
  const place = canPlaceMotion({ recipe }) ? normalizePlace(raw.place) : null;
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : `motion-${Math.random().toString(36).slice(2, 10)}`,
    kind: 'motion',
    name: text(raw.name, def ? def.label : 'Motion', 80),
    start,
    end,
    enabled: raw.enabled !== false,
    recipe,
    params: def ? def.normalize(raw.params && typeof raw.params === 'object' ? raw.params : {}, def.defaults) : {},
    scene: recipe ? null : scene,
    ...(place ? { place } : {}),
    // It follows the voice (V2.9.91): what is said while it is on, in its own seconds (./motionStudio/voice.js).
    ...(raw.follow === true ? { follow: true, heard: cleanHeard(raw.heard) } : {}),
    // How loud it is while it is on, for code that asks loud() (V2.9.114, ./motionStudio/soundMotion.js).
    ...(raw.sound?.length && listens(def, scene) ? { sound: cleanLevels(raw.sound) } : {}),
    // The code the scene was built from (Stage 4), kept so it can be changed
    // and run again. Never run when drawing: the scene it made is what draws.
    ...(!recipe && typeof raw.script === 'string' && raw.script.trim() ? { script: raw.script.slice(0, MAX_SCRIPT_LENGTH) } : {}),
    // The plan it was made from (Describe it, V2.9.86), so asking again changes it.
    // Only ever data: ./motionStudio/ai/plan.js checks it whenever it is used.
    ...(raw.plan && typeof raw.plan === 'object' && !Array.isArray(raw.plan) && JSON.stringify(raw.plan).length <= MAX_PLAN_LENGTH ? { plan: raw.plan } : {})
  };
}

export function normalizeMotionLayerList(raw) {
  const list = Array.isArray(raw) ? raw : [];
  const seen = new Set();
  return list.map(normalizeMotionLayer).filter((m) => m && !seen.has(m.id) && seen.add(m.id));
}

export function createMotionLayer({ recipe = 'ball', start = 0, duration, ...rest } = {}) {
  const def = MOTION_RECIPES[recipe] || MOTION_RECIPES.ball;
  return normalizeMotionLayer({ ...rest, recipe, start, end: start + (duration ?? def.duration) });
}

export const isMotionLayerActive = (m, time) => !!m && m.enabled !== false && time >= m.start && time < m.end;

/** The scene's size for a canvas of this shape: 1080 wide, as tall as the canvas's shape asks. */
export function motionSceneSize(canvasWidth, canvasHeight) {
  const ratio = canvasWidth > 0 && canvasHeight > 0 ? canvasHeight / canvasWidth : 16 / 9;
  return { width: SCENE_WIDTH, height: Math.round(SCENE_WIDTH * ratio) };
}

/** The fonts a scene's 3D words are cut from. */
export function solidFonts(scene) {
  const seen = new Map();
  (scene?.nodes || []).forEach((nd) => {
    if (nd.kind !== 'solid') return;
    sourcesOf(nd.solid?.font ?? 'Poppins').forEach((font) => sourcesOf(nd.solid?.weight ?? 800).forEach((weight) => seen.set(`${font}|${Number(weight) >= 600}`, { font, weight })));
  });
  return [...seen.values()];
}

/** Whether a motion layer that is on has anything in real 3D (./motionStudio/solid.js) in it. */
export const motionLayerHasSolids = (layer) => !!layer && layer.enabled !== false && (!!MOTION_RECIPES[layer.recipe]?.solid || !!layer.scene?.nodes?.some((nd) => nd.kind === 'solid'));

/** Whether the letters a layer's recipe needs are in (always true when it needs none). */
export function motionLayerGlyphsReady(layer, glyphs) {
  const def = MOTION_RECIPES[layer?.recipe];
  if (!def?.usesGlyphs) return true;
  return !!glyphs && recipeFonts(def).every((f) => glyphs.advance('.', f.font, 96, f.weight) != null);
}

/** Loads what a layer's recipe needs to draw (its font's letters); resolves true when it can. */
export function prepareMotionLayer(layer, glyphs) {
  const solids = solidFonts(layer?.scene);
  if (solids.length && glyphs) return Promise.all(solids.map((f) => glyphs.ready(f.font, f.weight))).then((all) => all.every(Boolean));
  const def = MOTION_RECIPES[layer?.recipe];
  if (!def?.usesGlyphs || !glyphs) return Promise.resolve(true);
  return Promise.all(recipeFonts(def).map((f) => glyphs.ready(f.font, f.weight))).then((all) => all.every(Boolean));
}

// layer record → (size key → scene). Records are replaced on every change, so
// a changed layer is simply a new key and the old entry goes with it.
const scenes = new WeakMap();

/**
 * The layer's scene at a canvas of this shape (built from its recipe, cached),
 * or null while the letters it needs are still loading. `asOne`: in the group
 * it is moved by even while it has not been moved (the editor's handles).
 */
export function motionLayerScene(layer, { canvasWidth, canvasHeight, glyphs, asOne = false } = {}) {
  if (!layer) return null;
  if (layer.scene) {
    if (!layer.follow || !layer.heard?.length) return layer.scene;
    if (!scenes.has(layer)) scenes.set(layer, new Map([['heard', followVoice(layer.scene, layer.heard)]]));
    return scenes.get(layer).get('heard');
  }
  const def = MOTION_RECIPES[layer.recipe];
  if (!def || !motionLayerGlyphsReady(layer, glyphs)) return null;
  const size = motionSceneSize(canvasWidth, canvasHeight);
  const grouped = canPlaceMotion(layer) && (asOne || !!layer.place);
  const key = `${size.width}x${size.height}${grouped ? ' placed' : ''}`;
  let byKey = scenes.get(layer);
  if (!byKey) { byKey = new Map(); scenes.set(layer, byKey); }
  if (!byKey.has(key)) {
    const heard = layer.follow ? layer.heard : null;
    const built = followVoice(def.build(layer.params, { ...size, glyphs, seconds: layer.end - layer.start, heard }), heard);
    byKey.set(key, normalizeScene(grouped ? placed(built, layer) : built));
  }
  return byKey.get(key);
}

/**
 * Draws the layer at timeline `time`. `sources` is the scene's link to the
 * outside world: { glyph, media } (shared/motionStudio/render.js) — and
 * `glyphs`, the letter source recipes are built with. Returns false when it
 * could not draw yet (letters loading).
 */
export function drawMotionLayer(ctx, layer, { canvasWidth, canvasHeight, time, glyphs = null, media = null, solid = null, createCanvas = null, blurCap = null }) {
  if (!isMotionLayerActive(layer, time)) return true;
  const scene = motionLayerScene(layer, { canvasWidth, canvasHeight, glyphs });
  if (!scene) return false;
  const local = time - layer.start;
  drawMotionScene(ctx, scene, {
    width: canvasWidth,
    height: canvasHeight,
    time: local,
    sources: {
      duration: layer.end - layer.start,
      sound: layer.sound,
      glyph: glyphs ? glyphs.glyph : undefined,
      advance: glyphs ? glyphs.advance : undefined,
      solid: solid || undefined,
      media: media ? (source, t) => media(source, t + layer.start, t) : undefined,
      canvas: createCanvas || undefined,
      blurCap: blurCap || undefined
    }
  });
  return true;
}

/**
 * The timeline spans where the layer changes on screen — what the exporter
 * samples densely. Everything is clipped to the layer's own span; a scene
 * showing the video moves for as long as it shows it.
 */
export function motionLayerMotionSpans(layer, { canvasWidth = 1080, canvasHeight = 1920, glyphs = null } = {}) {
  if (!layer || layer.enabled === false) return [];
  const scene = motionLayerScene(layer, { canvasWidth, canvasHeight, glyphs });
  // Letters not in (should not happen in the export, which loads them first):
  // the whole span, so nothing is ever frozen.
  if (!scene) return [{ start: layer.start, end: layer.end }];
  // A part that only appears or leaves (nothing moving then) changes the picture too (V2.9.112).
  const edges = scene.nodes.flatMap((n) => [n.in, n.out]).filter((t) => t > 0 && Number.isFinite(t)).map((t) => ({ start: t, end: t + 1 / 30 }));
  return [...sceneMotionSpans(scene), ...edges]
    .map((s) => ({ start: Math.max(layer.start, layer.start + s.start), end: Math.min(layer.end, layer.start + s.end) }))
    .filter((s) => s.end > s.start);
}

/** Whether any part of the layer's scene runs code on a property (the export loads the code engine first). */
export function motionLayerUsesCode(layer) {
  return !!layer && layer.enabled !== false && (!!MOTION_RECIPES[layer.recipe]?.usesCode || !!layer.scene?.nodes?.some((n) => n.code && Object.keys(n.code).length));
}

/** Whether the layer's scene shows the video itself (the export then pulls its frames). */
export function motionLayerShowsVideo(layer) {
  if (!layer || layer.enabled === false) return false;
  const shows = MOTION_RECIPES[layer.recipe]?.showsVideo;
  // Some show it only when asked to: `showsVideo` names the setting.
  if (shows) return shows === true || layer.params?.[shows] === 'video';
  const scene = layer.scene;
  return !!scene?.nodes?.some((n) => n.media?.source === 'video' || n.fill?.media === 'video' || glassSeesVideo(scene, n));
}

// ── PICTURES IN A SCENE (V2.9.34) ────────────────────────────────────────
// A media part, or a shape's fill, can show a picture from Media:
// 'image:<assetId>' (shared/motionStudio/scene.js). The preview and the
// export resolve it from their own picture caches; these list the ids so
// both load them, the reopened project re-sends them and Media marks them used.
const PICTURE_PREFIX = 'image:';

/** The picture asset id in a media source ('image:<id>'), or null (the video, a colour, nothing). */
export function motionPictureId(source) {
  return typeof source === 'string' && source.startsWith(PICTURE_PREFIX) ? source.slice(PICTURE_PREFIX.length) || null : null;
}

/** The media source naming a picture asset. */
export function motionPictureSource(assetId) {
  return `${PICTURE_PREFIX}${assetId}`;
}

// Every string a property can hold: a plain value or its keyframes' values.
const sourcesOf = (prop) => (prop && typeof prop === 'object' && Array.isArray(prop.k) ? prop.k.map((key) => key?.v) : [prop]);

/** Every picture the given motion layers show: [{ assetId }], once each (the exporter's loadImageSources shape). */
export function motionLayerPictureAssets(layers) {
  const ids = new Set();
  (layers || []).forEach((layer) => {
    if (!layer || layer.enabled === false) return;
    // A ready-made motion's own pictures (its settings; its scene is built when drawn).
    (MOTION_RECIPES[layer.recipe]?.fields || []).forEach((f) => { const id = f.type === 'picture' && motionPictureId(layer.params?.[f.key]); if (id) ids.add(id); if (f.type === 'pictures') (layer.params?.[f.key] || []).forEach((v) => ids.add(motionPictureId(v))); if (f.type === 'stops') (layer.params?.[f.key] || []).forEach((s) => { [s.source, s.front].map(motionPictureId).filter(Boolean).forEach((at) => ids.add(at)); }); });
    [...sourcesOf(layer.scene?.background?.picture)].forEach((src) => { const id = motionPictureId(src); if (id) ids.add(id); });
    (layer.scene?.nodes || []).forEach((nd) => {
      [...sourcesOf(nd.media?.source), ...sourcesOf(nd.fill?.media), ...sourcesOf(nd.solid?.source)].forEach((src) => {
        const id = motionPictureId(src);
        if (id) ids.add(id);
      });
    });
  });
  return [...ids].map((assetId) => ({ assetId }));
}
