/**
 * PICTURE BURST in the editor (V2.9.51; shapes and flight in
 * shared/pictureBurst.js): the chosen pictures thrown out round a word — or
 * from the middle of the frame, at the playhead — in one Undo. They are a
 * group: one click moves them all, a double-click reaches one.
 */
import { appState, updateState, asOneUndo } from '../state.js';
import { createImageLayer, normalizeImageLayer } from '../../../shared/imageLayer.js';
import { BURST_SHAPES, getBurstShape, burstLayout, MAX_BURST, MIN_BURST, MIN_BURST_SECONDS } from '../../../shared/pictureBurst.js';
import { getComposition } from './compositionView.js';
import { selectImageLayer } from './imageLayers.js';
import { groupRefs, makeRef } from './objectGroups.js';
import { wordCentreOnScreen } from './canvasTransform.js';
import { getTimelineTime, getTimelineDuration, seekTimeline, timelineSpanAt } from '../timelineClock.js';

const LAST_SHAPE_KEY = 'bhynd.burstShape';
/** The longest a burst stays by itself; its clips can be trimmed longer. */
const MAX_SECONDS = 5;

export function lastBurstShape() {
  try { return getBurstShape(localStorage.getItem(LAST_SHAPE_KEY)).id; } catch { return BURST_SHAPES[0].id; }
}
export function rememberBurstShape(id) {
  try { localStorage.setItem(LAST_SHAPE_KEY, id); } catch { /* storage unavailable: the first shape next time */ }
}

const aspect = () => { const c = getComposition(); return c.width / c.height; };
const painted = () => new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(r)); });

/** Goes to `t` and waits until that frame's captions are drawn. */
async function showMoment(t) {
  const v = document.getElementById('preview-video');
  if (v && !v.paused) v.pause();
  if (Math.abs(getTimelineTime() - t) > 0.001) {
    const landed = new Promise((r) => { v?.addEventListener('seeked', r, { once: true }); setTimeout(r, 1500); });
    seekTimeline(t);
    await landed;
  }
  await painted();
}

/**
 * Throws `pictures` (Media items) out in `shape`: from word `wordIndex`, as
 * it is said, until its caption is over; without one, from the middle of the
 * frame at the playhead. Returns the new layers, or null when the word is
 * hidden or cut out of the video.
 */
export async function makePictureBurst({ pictures, shape = lastBurstShape(), wordIndex = null }) {
  const chosen = pictures.slice(0, MAX_BURST);
  if (chosen.length < MIN_BURST) return null;
  let start = getTimelineTime();
  let until = start + 3;
  let center = { x: 50, y: 50 };
  if (wordIndex != null) {
    const word = appState.words?.[wordIndex];
    const said = word ? timelineSpanAt(word.start, word.end) : null;
    if (!said) return null;
    start = said.start;
    const phrase = (appState.phrases || []).find((p) => (p.words || []).some((w) => w.wordIndex === wordIndex));
    until = (phrase ? timelineSpanAt(phrase.start, phrase.end) : said)?.end ?? said.end;
    await showMoment((said.start + said.end) / 2);
    center = wordCentreOnScreen(wordIndex) || { x: 50, y: 75 };
  }
  const total = getTimelineDuration() || Infinity;
  const end = Math.min(total, Math.max(start + MIN_BURST_SECONDS, Math.min(until, start + MAX_SECONDS)));
  // Too near the end of the video to be seen: it starts early enough to be.
  start = Math.max(0, Math.min(start, end - MIN_BURST_SECONDS));

  const id = `burst_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const layout = burstLayout({ id, shape, center, frameAspect: aspect(), start, end, pictures: chosen.map((p) => ({ naturalWidth: p.width, naturalHeight: p.height })) });
  const layers = chosen.map((p, i) => normalizeImageLayer({
    ...createImageLayer({ assetId: p.assetId, name: p.name, naturalWidth: p.width, naturalHeight: p.height, ...(p.animation ? { animation: p.animation } : {}), start, duration: end - start }),
    appearance: { cornerRadius: 6, shadow: { enabled: true, blur: 14, offsetY: 5, opacity: 40 } },
    ...layout[i]
  }));
  asOneUndo(() => {
    updateState({ imageLayers: [...(appState.imageLayers || []), ...layers] });
    groupRefs(layers.map((l) => makeRef('image', l.id)));
  });
  rememberBurstShape(shape);
  selectImageLayer(layers[0].id);
  // Shown landed, not mid-air or not yet there.
  const last = layers.at(-1);
  await showMoment(Math.min(last.end - last.burst.out - 0.02, last.start + last.burst.in + 0.05));
  return layers;
}

/** Every picture of the burst `layer` is in, in the order they were thrown. */
export function burstOf(layer) {
  return layer?.burst ? (appState.imageLayers || []).filter((l) => l.burst?.id === layer.burst.id) : [];
}

/** The same pictures, over the same time, from the same place — in another shape. One Undo. */
export function setBurstShape(layer, shape) {
  const members = burstOf(layer);
  if (!members.length) return;
  const first = members[0];
  const center = { x: first.transform.x + first.burst.dx, y: first.transform.y + first.burst.dy };
  const start = Math.min(...members.map((m) => m.start));
  const end = Math.max(...members.map((m) => m.end));
  const layout = burstLayout({ id: layer.burst.id, shape, center, frameAspect: aspect(), start, end, pictures: members });
  updateState({
    imageLayers: appState.imageLayers.map((l) => {
      const i = members.indexOf(l);
      return i < 0 ? l : normalizeImageLayer({ ...l, ...layout[i], keyframes: undefined, timeOrigin: undefined });
    })
  }, { recordHistory: true });
  rememberBurstShape(shape);
}

/** Takes the whole burst off the video. One Undo. */
export function removeBurst(layer) {
  const gone = new Set(burstOf(layer).map((l) => l.id));
  asOneUndo(() => {
    updateState({
      imageLayers: appState.imageLayers.filter((l) => !gone.has(l.id)),
      objectGroups: (appState.objectGroups || []).map((g) => ({ ...g, refs: g.refs.filter((r) => !gone.has(r.slice('image:'.length))) })).filter((g) => g.refs.length >= 2),
      selectedImageLayerId: null
    });
  });
}
