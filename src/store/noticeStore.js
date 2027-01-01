/**
 * WHAT THE EDITOR SAYS (V2.9.145): `message`, one at a time, in the bar at the
 * top; and `job`, the smoother copy of the video being made in the background,
 * as a small ring beside it (src/components/Notices.jsx). Neither is ever over
 * the video while the video can be seen.
 */
import { create } from 'zustand';

/** job: null, or { state: 'making' | 'loading' | 'done', share: 0 to 1 or null while it is not known }. */
export const useNotices = create(() => ({ message: '', shown: false, round: 0, seconds: 0, job: null }));
const set = useNotices.setState;

/** Long enough to read it: a word or two stays 2.5 seconds, two full sentences about 6. */
export const secondsToRead = (text) => Math.round(Math.max(2.5, Math.min(7, 1.2 + text.length * 0.055)) * 10) / 10;

let timer = null;
export function say(message) {
  const text = String(message || '').trim(); if (!text) return;
  clearTimeout(timer);
  const seconds = secondsToRead(text);
  set((s) => ({ message: text, shown: true, round: s.round + 1, seconds }));
  timer = setTimeout(hush, seconds * 1000);
}
export function hush() { clearTimeout(timer); set({ shown: false }); }

let leaving = null;
export function setPreviewJob(job) { clearTimeout(leaving); set({ job }); }
/** A tick, then it is gone. */
export function previewJobDone() { setPreviewJob({ state: 'done', share: 1 }); leaving = setTimeout(() => set({ job: null }), 1800); }
