/**
 * LIST CARDS in the editor (V2.8.6, shared/listCards.js): finding lists —
 * from the import's analysis marks and the words (shared/listDetection.js),
 * and, on request, the AI's own list pass (/api/upload/lists) — adding one,
 * and every change to it. Each change is ONE write (one Undo): the list,
 * laid on the timeline, and its sounds (a pop as each card lands, a sound
 * as each is revealed — sound clips like any other, tagged 'list', replaced
 * whenever the list changes unless you have edited one by hand). Its sounds
 * follow "Sounds from" (V2.9.58, autoSoundSource.js): BHYND's, or their free
 * stand-ins, placed again when that changes.
 */
import { create } from 'zustand';
import { appState, updateState } from '../state.js';
import { normalizeList, normalizeListList, listFromFound, withTimeline, listSoundPlan, createListId, MAX_LIST_ITEMS, routeListLayoutEdit, keyframeListNow, routeCardEdit, keyframeCardNow } from '../../../shared/listCards.js';
import { detectLists } from '../../../shared/listDetection.js';
import { autoSoundEvent, onAutoSoundRefresh } from './autoSoundSource.js';
import { timelineTimeAt, getTimelineDuration, sourceTimeAt, getTimelineTime } from '../timelineClock.js';
import { importImageAsset } from './imageLayers.js';
import { loadLocalFontFace } from './preview.js';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';
const LIST_SOUND_LEVEL = 0.7;

export const getLists = () => normalizeListList(appState.lists);
export const getList = (id) => getLists().find((l) => l.id === id) || null;

// The AI's answer for this transcript — analysis, not project content, so
// it is kept here rather than in the (undoable) project.
export const useListAiStore = create(() => ({ key: null, lists: null, busy: false, problem: null }));
const transcriptKey = () => {
  const ws = appState.words || [];
  return `${ws.length}:${ws[0]?.start ?? ''}:${ws[ws.length - 1]?.end ?? ''}`;
};

/** Asks the AI where the lists are. Its answer replaces the guesses for this transcript. */
export async function askAiForLists() {
  const words = (appState.words || []).map((w) => ({ word: w.word ?? w.text, start: w.start, end: w.end }));
  if (!words.length) return null;
  useListAiStore.setState({ busy: true, problem: null });
  try {
    const res = await fetch(`${API_BASE_URL}/api/upload/lists`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ words }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      const problem = data.code === 'not_configured'
        ? 'The AI is not set up on the server, so lists are found from your wording only.'
        : data.code === 'rate_limited' ? 'The AI is busy right now. Try again in a minute.' : 'The AI could not look for lists just now. Try again.';
      useListAiStore.setState({ busy: false, problem });
      return null;
    }
    useListAiStore.setState({ busy: false, key: transcriptKey(), lists: data.lists || [] });
    return data.lists;
  } catch {
    useListAiStore.setState({ busy: false, problem: 'The server could not be reached, so lists are found from your wording only.' });
    return null;
  }
}

/** Lists in what was said that are not cards yet: the AI's answer when there is one, else the analysis marks and the words. */
export function findListsInTranscript() {
  const ai = useListAiStore.getState();
  const found = ai.key === transcriptKey() && ai.lists ? ai.lists : detectLists(appState.words || [], appState.semanticEvents || []);
  const taken = getLists().map((l) => l.announceAt);
  return found.filter((f) => !taken.some((t) => Math.abs(t - f.start) < 0.3));
}

/**
 * Writes `nextLists` (laid on the timeline) and their sounds — one write.
 * Lists from before V2.8.6 were built from ordinary layers (their ids in
 * `layerIds`); those layers go the first time.
 */
function write(nextLists, { recordHistory = true } = {}) {
  const end = getTimelineDuration() || Infinity;
  const legacy = new Set((appState.lists || []).flatMap((l) => (Array.isArray(l?.layerIds) ? l.layerIds : [])));
  const lists = nextLists.map((l) => withTimeline(normalizeList(l), (t) => timelineTimeAt(t), end));
  const kept = (appState.soundEvents || []).filter((e) => e.source !== 'list' || e.userModified);
  const keptKeys = new Set(kept.map((e) => e.eventKey).filter(Boolean));
  const sounds = lists.flatMap(listSoundPlan)
    .filter((p) => !keptKeys.has(p.key))
    .map((p) => autoSoundEvent(p.soundId, p.at, { source: 'list', eventKey: p.key, level: LIST_SOUND_LEVEL }))
    .filter(Boolean);
  const patch = { lists, soundEvents: [...kept, ...sounds].sort((a, b) => a.startTime - b.startTime) };
  if (legacy.size) {
    patch.shapeLayers = (appState.shapeLayers || []).filter((s) => !legacy.has(s.id));
    patch.textElements = (appState.textElements || []).filter((t) => !legacy.has(t.id));
    patch.imageLayers = (appState.imageLayers || []).filter((i) => !legacy.has(i.id));
  }
  // The cards' typeface, ready for the preview.
  loadLocalFontFace('Poppins', 'bold');
  updateState(patch, { recordHistory });
  return lists;
}

// "Sounds from" changed, or a free stand-in arrived: the lists' sounds are placed again.
onAutoSoundRefresh(() => {
  if (getLists().length) write(getLists(), { recordHistory: false });
});

/** Adds a found list as cards: as many cards as it promised, the found items filled in. */
export function addFoundList(found, look = {}) {
  const list = listFromFound(found, look);
  if (!list) return null;
  write([...getLists(), list]);
  return getList(list.id);
}

/** A new list by hand at the playhead: `count` cards, said one every 1.5 s after it. */
export function addListAtPlayhead(count = 3) {
  const from = sourceTimeAt(getTimelineTime());
  const list = normalizeList({
    id: createListId(), name: 'My list', count, announceAt: from,
    items: Array.from({ length: count }, (_, i) => ({ id: `itm${i}`, title: `Point ${i + 1}`, at: from + 1 + i * 1.5 }))
  });
  write([...getLists(), list]);
  return getList(list.id);
}

const deepMerge = (base, patch) => Object.fromEntries(Object.entries({ ...base, ...patch }).map(([k, v]) => (
  v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k]) ? [k, { ...base[k], ...v }] : [k, v]
)));

/** Changes the list — any of its fields, nested groups merged (layout, states, sounds, connectors). */
export function updateList(id, patch, { recordHistory = true } = {}) {
  // Keyframed (V2.9.1): moving or resizing the set becomes a keyframe at the playhead.
  write(getLists().map((l) => {
    if (l.id !== id) return l;
    const next = deepMerge(l, patch);
    return 'keyframes' in patch ? next : routeListLayoutEdit(l, next, getTimelineTime());
  }), { recordHistory });
  return getList(id);
}

/** The lists and their sounds as they are — taken when a slider drag begins (V2.9.5). */
export const listsSnapshot = () => ({ lists: appState.lists, soundEvents: appState.soundEvents });
/** Back to that snapshot, with no Undo step of its own: the drag's single step comes after. */
export const restoreListsSnapshot = (snap) => updateState({ lists: snap.lists, soundEvents: snap.soundEvents }, { recordHistory: false });

/** ◆ — a keyframe at the playhead holding where the set is and how big (V2.9.1). */
export function keyframeListAtPlayhead(id) {
  const list = getList(id);
  if (list) updateList(id, { keyframes: keyframeListNow(list, getTimelineTime()) });
}

/** No more animation: back to its resting place and size. */
export const clearListKeyframes = (id) => updateList(id, { keyframes: [] });

/**
 * Changes SEVERAL cards at once (V2.9.5) — the same patch on each, in one
 * write, so one Undo. A card with its own keyframes (V2.9.4) takes a change
 * to its look as a keyframe at the playhead.
 */
export function updateListItems(id, itemIds, patch, options) {
  return updateListItemsEach(id, Object.fromEntries(itemIds.map((itemId) => [itemId, patch])), options);
}

/** Each card its OWN patch ({ itemId: patch }), in one write — a group of cards dragged on the video (V2.9.6). */
export function updateListItemsEach(id, patches, options) {
  const list = getList(id);
  if (!list) return null;
  const t = getTimelineTime();
  return updateList(id, { items: list.items.map((it) => {
    const patch = patches[it.id];
    if (!patch) return it;
    return 'keyframes' in patch ? { ...it, ...patch } : routeCardEdit(list, it, { ...it, ...patch }, t);
  }) }, options);
}

export const updateListItem = (id, itemId, patch, options) => updateListItems(id, [itemId], patch, options);

/** ◆ on these cards: each one a keyframe at the playhead holding how it looks now. One Undo. */
export function keyframeCardsAtPlayhead(id, itemIds) {
  const list = getList(id);
  if (!list) return;
  const ids = new Set(itemIds);
  const t = getTimelineTime();
  updateList(id, { items: list.items.map((it) => (ids.has(it.id) ? { ...it, keyframes: keyframeCardNow(list, it, t) } : it)) });
}
export const keyframeCardAtPlayhead = (id, itemId) => keyframeCardsAtPlayhead(id, [itemId]);

/** These cards stop animating: back to their own resting look. */
export const clearCardsKeyframes = (id, itemIds) => updateListItems(id, itemIds, { keyframes: [] });
export const clearCardKeyframes = (id, itemId) => clearCardsKeyframes(id, [itemId]);

/** These cards back to the list's look — their own colours, shape, size, turn, opacity and animation dropped. */
export const resetCardsLook = (id, itemIds) => updateListItems(id, itemIds, { cardColour: undefined, textColour: undefined, shape: undefined, scale: 1, rotation: 0, opacity: 100, dx: 0, dy: 0, keyframes: [] });
export const resetCardLook = (id, itemId) => resetCardsLook(id, [itemId]);

/** How many cards: more are added unsaid (waiting); fewer drop from the end. */
export function setListCount(id, count) {
  const list = getList(id);
  if (!list) return null;
  const n = Math.max(1, Math.min(MAX_LIST_ITEMS, Math.round(count)));
  const items = list.items.slice(0, n);
  const used = new Set(items.map((it) => it.id));
  let k = items.length;
  while (items.length < n) { while (used.has(`itm${k}`)) k += 1; used.add(`itm${k}`); items.push({ id: `itm${k}`, title: '', at: null }); }
  return updateList(id, { count: n, items });
}

/** The list and its sounds, gone (one Undo brings them back). */
export function removeList(id) {
  write(getLists().filter((l) => l.id !== id));
  return null;
}

/** A picture for one card: imported like any picture; it fills the card once its item is said. */
export async function setListItemPicture(id, itemId, file) {
  const { assetId, width, height } = await importImageAsset(file);
  return updateListItem(id, itemId, { imageAssetId: assetId, imageWidth: width, imageHeight: height, icon: null });
}

export const clearListItemFill = (id, itemId) => updateListItem(id, itemId, { imageAssetId: null, imageWidth: null, imageHeight: null, icon: null });
export const setListItemIcon = (id, itemId, icon) => updateListItem(id, itemId, { icon, imageAssetId: null });
