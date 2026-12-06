/**
 * GROUPS AND LOCKS (V2.9.8) — across every object you can put on the video:
 * a caption, a text, a picture, a shape, a list card. Each is named by a REF,
 * "type:id":
 *
 *   caption:<captionEventId>   text:<textElementId>   image:<layerId>
 *   shape:<layerId>            listcard:<listId>|<itemId>
 *
 * A group (appState.objectGroups) is clicked, moved, turned, sized and
 * keyframed as one; an object is in one group at most. A locked object
 * (appState.lockedObjects) cannot be picked or moved on the video — its
 * timeline clip still selects it, and unlocks it. Both are part of the
 * project and of Undo. Deleting several objects is one Undo.
 */
import { appState, updateState, asOneUndo } from '../state.js';
import * as imageLayers from './imageLayers.js';
import * as shapeLayers from './shapeLayers.js';
import * as graphicLayers from './graphicLayers.js';
import * as textElements from './textElements.js';
import * as captionEvents from './captionEvents.js';
import * as listCards from './listCards.js';

export const REF_TYPES = ['caption', 'text', 'image', 'shape', 'graphic', 'listcard'];

export const makeRef = (type, id) => `${type}:${id}`;
export function parseRef(ref) {
  const i = String(ref).indexOf(':');
  return i < 0 ? { type: null, id: null } : { type: ref.slice(0, i), id: ref.slice(i + 1) };
}

/** Whether the object a ref names still exists. */
export function refExists(ref) {
  const { type, id } = parseRef(ref);
  if (type === 'image') return !!imageLayers.getImageLayer(id);
  if (type === 'shape') return !!shapeLayers.getShapeLayer(id);
  if (type === 'graphic') return !!graphicLayers.getGraphicLayer(id);
  if (type === 'text') return !!textElements.getTextElement(id);
  if (type === 'caption') return (appState.phrases || []).some((p) => p.captionEventId === id);
  if (type === 'listcard') {
    const [listId, itemId] = id.split('|');
    return !!listCards.getList(listId)?.items.some((it) => it.id === itemId);
  }
  return false;
}

const groups = () => (Array.isArray(appState.objectGroups) ? appState.objectGroups : []);
const locked = () => (Array.isArray(appState.lockedObjects) ? appState.lockedObjects : []);
const newGroupId = () => `grp_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** The group a ref belongs to (only its members that still exist), or null. */
export function groupOf(ref) {
  const g = groups().find((x) => x.refs.includes(ref));
  if (!g) return null;
  const refs = g.refs.filter(refExists);
  return refs.length >= 2 ? { ...g, refs } : null;
}

/** These refs, each widened to its whole group. */
export const withGroups = (refs) => [...new Set(refs.flatMap((r) => groupOf(r)?.refs || [r]))];

/** Groups these refs (taken out of any group they were in). One Undo. Returns the group. */
export function groupRefs(refs) {
  const members = [...new Set(refs)].filter(refExists);
  if (members.length < 2) return null;
  const group = { id: newGroupId(), refs: members };
  const rest = groups().map((g) => ({ ...g, refs: g.refs.filter((r) => !members.includes(r)) })).filter((g) => g.refs.length >= 2);
  updateState({ objectGroups: [...rest, group] });
  return group;
}

/** Breaks up every group any of these refs is in. One Undo. */
export function ungroupRefs(refs) {
  const next = groups().filter((g) => !g.refs.some((r) => refs.includes(r)));
  if (next.length === groups().length) return false;
  updateState({ objectGroups: next });
  return true;
}

export const isLocked = (ref) => locked().includes(ref);

/** Locks these refs — or, when every one is locked already, unlocks them. One Undo. Returns the new state. */
export function toggleLock(refs) {
  const all = refs.length > 0 && refs.every(isLocked);
  const next = all ? locked().filter((r) => !refs.includes(r)) : [...new Set([...locked(), ...refs])];
  updateState({ lockedObjects: next });
  return !all;
}

export const unlock = (ref) => { if (isLocked(ref)) updateState({ lockedObjects: locked().filter((r) => r !== ref) }); };

/** Deletes every one of these objects — one Undo. */
export function deleteRefs(refs) {
  asOneUndo(() => {
    const cardsByList = {};
    refs.forEach((ref) => {
      const { type, id } = parseRef(ref);
      if (type === 'image') imageLayers.removeImageLayer(id);
      else if (type === 'shape') shapeLayers.removeShapeLayer(id);
      else if (type === 'graphic') graphicLayers.removeGraphicLayer(id);
      else if (type === 'text') textElements.removeTextElement(id);
      else if (type === 'caption') captionEvents.removeCaptionEvent(id);
      else if (type === 'listcard') { const [listId, itemId] = id.split('|'); (cardsByList[listId] ||= []).push(itemId); }
    });
    Object.entries(cardsByList).forEach(([listId, itemIds]) => {
      const list = listCards.getList(listId);
      if (!list) return;
      const items = list.items.filter((it) => !itemIds.includes(it.id));
      if (!items.length) listCards.removeList(listId);
      else listCards.updateList(listId, { count: items.length, items });
    });
    // Gone objects leave their groups and locks.
    updateState({
      objectGroups: groups().map((g) => ({ ...g, refs: g.refs.filter((r) => !refs.includes(r)) })).filter((g) => g.refs.length >= 2),
      lockedObjects: locked().filter((r) => !refs.includes(r))
    }, { recordHistory: false });
  });
}
