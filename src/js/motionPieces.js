/**
 * YOUR PIECES (V2.9.118): parts of a motion a person picked and kept under a
 * name, with their animation, to put in any motion of any project. Kept in
 * the device library (./deviceLibrary.js); a piece put in a motion is a copy, so
 * deleting one never changes a project. shared/motionStudio/pieces.js makes and places them.
 */
import { readPiece } from '../../shared/motionStudio/pieces.js';
import { deviceCollection } from './deviceLibrary.js';

export const PIECE_NAME_MAX = 40;
const clean = (name) => String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, PIECE_NAME_MAX).trim();
const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();

export function readMotionPiece(raw) {
  const name = clean(raw?.name); const piece = readPiece(raw);
  if (!name || typeof raw.id !== 'string' || !raw.id || !piece) return null;
  return { id: raw.id, name, created: Number(raw.created) || 0, ...piece };
}

const pieces = deviceCollection('piece', readMotionPiece);
export const listMotionPieces = () => pieces.list();
export const subscribeMotionPieces = (fn) => pieces.subscribe(fn);
export const findMotionPiece = (name) => pieces.list().find((p) => sameName(p.name, clean(name))) || null;

/** Keeps a piece; a name in use replaces that one. Resolves { piece, stored }, or null with no name or nothing to keep. */
export async function saveMotionPiece(name, raw) {
  const old = findMotionPiece(name);
  const piece = readMotionPiece({ ...raw, name, id: old?.id || `piece_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, created: old?.created || Date.now() });
  return piece ? { piece, stored: await pieces.put(piece) } : null;
}
export const deleteMotionPiece = (id) => pieces.remove(id);
