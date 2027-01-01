/**
 * SEVERAL VIDEOS PUT TOGETHER (V2.9.139, made by backend/utils/joinVideos.js).
 *
 * CHOOSING SEVERAL starts a project with all of them, in an order set on the
 * sheet (src/components/JoinSheet.jsx). ADDING to an open project puts the new
 * ones after what is there: the project's own video stays first in the file, so
 * its captions, cuts and effects keep their moments. Either way each video is a
 * piece of its own on the strip, to move, trim or delete.
 *
 * One request sends them, the sheet shows how far it is, and the finished file
 * is kept with the project like any other video.
 */
import { create } from 'zustand';
import { appState, updateState } from '../state.js';
import { ensureServerHasProjectFiles, replaceProjectVideo } from '../projectPersistence.js';
import { explicitEdits, createSegmentId, timelineDuration } from '../../../shared/timelineMap.js';
import { videoUploadProblem, MAX_JOINED_VIDEOS, MAX_VIDEO_UPLOAD_BYTES, MAX_VIDEO_UPLOAD_LABEL } from '../../../shared/uploadLimits.js';
import { accountHeader } from '../accountFetch.js';
import { seekTimeline } from '../timelineClock.js';
import { selectVideoSegment } from './videoEditing.js';
import { showWholeTimeline } from './timelineFit.js';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000';
const POLL_MS = 700;

export const useJoinStore = create(() => ({
  /** null (closed) | 'new' | 'add' */
  mode: null,
  /** [{ id, file, url }] in order */
  items: [],
  /** 'order' | 'sending' | 'making' | 'fetching' */
  phase: 'order',
  progress: 0,
  error: null,
  /** The finished video's shape ('first', or one of JOIN_SHAPES), and whether the others fill it. */
  shape: 'first',
  fill: false,
  /** Videos picked in Media, waiting to hear where they go (V2.9.142). */
  asking: null
}));
const set = (patch) => useJoinStore.setState(patch);
const get = () => useJoinStore.getState();

/** The shapes offered (backend/utils/joinVideos.js). */
export const JOIN_SHAPES = ['first', '9:16', '4:5', '1:1', '16:9'];
export const setJoinShape = (shape) => set({ shape });
export const setJoinFill = (fill) => set({ fill });

/**
 * A video brought into Media while a project is open (V2.9.142): the next part
 * of the video, or something shown over it? They are different things, and
 * Import used to do the second without saying so. `over` is what brings it in
 * as Media; resolves nothing, the sheet does the rest.
 */
export function askWhere(files, over) { set({ asking: { files, over } }); }
export function answerWhere(where) {
  const { asking } = get(); set({ asking: null });
  if (where === 'next' && asking) openJoin('add', asking.files);
  if (where === 'over' && asking) asking.over(asking.files);
}
/** Whether the open project has a video another can follow (the demo has none of its own). */
export const canAddVideo = () => !!appState.baseName && appState.baseName !== 'demo' && !appState.uploadedFile?.demo;

let seq = 0;
const itemOf = (file) => ({ id: `j${(seq += 1)}`, file, url: URL.createObjectURL(file) });
const letGo = (items) => items.forEach((i) => URL.revokeObjectURL(i.url));

/** Why these cannot be put together, in words for the person, or null. */
export function joinProblem(files, mode = 'new') {
  const most = MAX_JOINED_VIDEOS - (mode === 'add' ? 1 : 0);
  if (files.length > most) return `At most ${most} videos can be put in at once. Take out ${files.length - most}.`;
  if (files.reduce((n, f) => n + f.size, 0) > MAX_VIDEO_UPLOAD_BYTES) return `Together these are more than ${MAX_VIDEO_UPLOAD_LABEL}. Take one out, or add it afterwards.`;
  return null;
}

/** Keeps the videos among `files`; says what was left out. */
function usable(files) {
  const good = []; let problem = null;
  for (const f of files) { const p = videoUploadProblem(f); if (p) problem ??= files.length > 1 ? `"${f.name}" was left out. ${p}` : p; else good.push(f); }
  return { good, problem };
}

/** Opens the sheet with these videos. One video added to a project needs no order: it starts at once. */
export function openJoin(mode, files) {
  const { good, problem } = usable(files);
  if (!good.length) { window.dispatchEvent(new CustomEvent('bhynd:toast', { detail: problem })); return; }
  letGo(get().items);
  set({ mode, items: good.map(itemOf), phase: 'order', progress: 0, error: problem, shape: 'first', fill: false });
  if (mode === 'add' && good.length === 1 && !problem) startJoin();
}
export function addToJoin(files) {
  const { good, problem } = usable(files);
  set({ items: [...get().items, ...good.map(itemOf)], error: problem });
}
export function moveJoinItem(id, by) {
  const items = get().items.slice(); const i = items.findIndex((x) => x.id === id); const to = i + by;
  if (i < 0 || to < 0 || to >= items.length) return;
  items.splice(to, 0, ...items.splice(i, 1));
  set({ items, error: null });
}
export function removeJoinItem(id) {
  letGo(get().items.filter((x) => x.id === id));
  set({ items: get().items.filter((x) => x.id !== id), error: null });
}

let run = null; // { stopped, xhr, baseName }
export function closeJoin() {
  if (run) {
    run.stopped = true; run.xhr?.abort();
    if (run.baseName) fetch(`${API}/api/upload/join/${run.baseName}/stop`, { method: 'POST' }).catch(() => {});
    run = null;
  }
  letGo(get().items);
  set({ mode: null, items: [], phase: 'order', progress: 0, error: null });
}

/** Sends the videos, with how much has gone (fetch cannot say). */
async function send(me, files, after) {
  const proof = await accountHeader();
  return new Promise((resolve, reject) => {
    const form = new FormData();
    if (after) form.append('after', after);
    const { shape, fill } = get();
    if (!after && shape !== 'first') form.append('shape', shape);
    if (fill) form.append('fill', '1');
    files.forEach((f) => form.append('videos', f, f.name));
    const xhr = new XMLHttpRequest(); me.xhr = xhr;
    xhr.open('POST', `${API}/api/upload/join`);
    Object.entries(proof).forEach(([k, v]) => xhr.setRequestHeader(k, v));
    xhr.upload.onprogress = (e) => { if (e.lengthComputable && !me.stopped) set({ progress: e.loaded / e.total }); };
    xhr.onload = () => { let b = {}; try { b = JSON.parse(xhr.responseText); } catch { /* not ours */ } if (xhr.status < 300 && b.baseName) resolve(b.baseName); else reject(new Error(xhr.status === 404 ? 'This server cannot put videos together yet. It needs updating.' : b.message || 'The videos could not be sent. Please try again.')); };
    xhr.onerror = () => reject(new Error("We couldn't reach the server. Check your connection, then try again."));
    xhr.onabort = () => reject(new Error('Stopped.'));
    xhr.send(form);
  });
}

async function make(me, files, after) {
  me.baseName = await send(me, files, after);
  if (me.stopped) { fetch(`${API}/api/upload/join/${me.baseName}/stop`, { method: 'POST' }).catch(() => {}); return null; }
  set({ phase: 'making', progress: 0 });
  let job = null; let missed = 0;
  for (;;) {
    await new Promise((r) => setTimeout(r, POLL_MS));
    if (me.stopped) return null;
    const res = await fetch(`${API}/api/upload/join/${me.baseName}`).catch(() => null);
    // A blip in the connection is waited out; a server that no longer knows it has restarted.
    if (res?.status === 404 || (!res?.ok && (missed += 1) > 40)) throw new Error('The server stopped while putting them together. Please try again.');
    if (!res?.ok) continue;
    missed = 0; job = await res.json();
    if (job.status === 'ready') break;
    if (job.status !== 'working') {
      const bad = files[job.index];
      throw new Error(bad ? `"${bad.name}" could not be read. Take it out, or save it again as an MP4.` : 'The videos could not be put together. Please try again.');
    }
    set({ progress: job.progress || 0 });
  }
  set({ phase: 'fetching', progress: 1 });
  const res = await fetch(`${API}/api/upload/join/${me.baseName}/file`);
  if (!res.ok) throw new Error('The finished video could not be fetched. Please try again.');
  const blob = await res.blob();
  if (me.stopped) return null;
  const named = (after ? appState.uploadedFile?.name : files[0].name) || 'Video';
  return { baseName: me.baseName, starts: job.starts, duration: job.duration, file: new File([blob], `${named.replace(/\.[^.]+$/, '')}.mp4`, { type: 'video/mp4' }) };
}

/** What App.jsx does with the result: open it as a new project, or play it in this one. */
let hooks = { openNew: async () => {}, play: () => {} };
export const setJoinHooks = (next) => { hooks = next; };

export async function startJoin() {
  if (run) return;
  const { mode, items } = get(); const files = items.map((i) => i.file);
  const problem = joinProblem(files, mode);
  if (problem) { set({ error: problem }); return; }
  const me = { stopped: false }; run = me;
  const after = mode === 'add' ? appState.baseName : null;
  set({ phase: 'sending', progress: 0, error: null });
  try {
    if (after) await ensureServerHasProjectFiles(API);
    if (me.stopped) return;
    const made = await make(me, files, after);
    if (!made) return;
    run = null;
    if (after) {
      // Another project was opened meanwhile: these are not for it.
      if (appState.baseName === after) await putIntoProject(made, files.length);
    } else await hooks.openNew(made, piecesOf(made));
    if (get().items === items) closeJoin();
  } catch (err) {
    if (me.stopped) return;
    console.error('[Join]', err);
    set({ phase: 'order', progress: 0, error: err.message });
  } finally {
    if (run === me) run = null;
  }
}

/** The joined video as pieces, one for each video from `from` on. */
function piecesOf({ starts, duration }, from = 0) {
  return starts.slice(from).map((at, i) => { const end = starts[from + i + 1] ?? duration; return { id: createSegmentId(), sourceIn: at, sourceOut: end, speed: 1, clipIn: at, clipOut: end }; });
}

const playerReady = () => new Promise((done) => {
  const v = document.getElementById('preview-video');
  const t = setTimeout(done, 20000);
  v?.addEventListener('loadedmetadata', () => { clearTimeout(t); done(); }, { once: true });
  if (!v) { clearTimeout(t); done(); }
});

/** The new videos after what the open project shows: one Undo takes them off again. */
async function putIntoProject(made, count) {
  const was = appState.baseName; const old = made.starts[1];
  const saved = await replaceProjectVideo(was, made.baseName, made.file);
  if (appState.baseName !== was) return;
  const ready = playerReady();
  // The project's own video first, exactly as it was cut; then the player has the longer file.
  const own = (list) => ({ segments: list.segments.map((s) => (Number.isFinite(s.clipOut) ? s : { ...s, clipIn: 0, clipOut: old })) });
  const edits = own(explicitEdits(appState.videoEdits, old)); const picture = appState.pictureEdits && own(appState.pictureEdits);
  updateState({ videoEdits: edits, baseName: made.baseName, uploadedFile: made.file, renderedVideoPath: null }, { recordHistory: false });
  hooks.play(made.file, made.baseName);
  await ready;
  if (appState.baseName !== made.baseName) return;
  const added = piecesOf(made, 1); const at = timelineDuration(edits, old);
  updateState({
    videoEdits: { segments: [...edits.segments, ...added] },
    ...(picture ? { pictureEdits: { segments: [...picture.segments, ...added.map((s) => ({ ...s }))] } } : {})
  });
  showWholeTimeline(timelineDuration(appState.videoEdits, made.duration));
  seekTimeline(at + 0.01);
  selectVideoSegment(added[0].id);
  const objects = (appState.objectEffects || []).length || (appState.occlusions || []).length;
  window.dispatchEvent(new CustomEvent('bhynd:toast', { detail: !saved
    ? 'Added. Your computer is running out of space, so export before you close this page.'
    : `${count === 1 ? 'Video added' : `${count} videos added`} at the end. Drag ${count === 1 ? 'it' : 'them'} to move ${count === 1 ? 'it' : 'them'}, or press the square between two videos for a transition.${objects ? ' Your effects on people or objects need to be found again in Objects.' : ''}` }));
  if ((appState.words || []).length) (await import('../../store/captionGenerationStore.js')).useCaptionGenerationStore.getState().continueFrom(old);
}
