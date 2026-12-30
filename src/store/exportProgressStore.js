/**
 * EXPORT PROGRESS (V2.9.16) — what the export sheet shows, from real counts
 * only. The server measures its work as it does it (backend/utils/
 * exportProgress.js) and streams it here over Server-Sent Events; the
 * download is measured byte by byte as it arrives. Nothing is estimated
 * ahead of the work or animated to look busy:
 *
 *   prepare   the project is being sent and set up (no count exists yet)
 *   solid     3D pictures drawn by this device, out of all of them
 *   frames    parts of the video drawn, out of all of them (+ frames written)
 *   chunks    background-rendered pieces finished, out of all of them
 *   encode    seconds of the finished video written, out of its length
 *   join      the same, while the pieces are put together
 *   download  bytes received, out of the file's size
 *
 * Time left is only ever given for the step in progress, and only once that
 * step has run long enough for its own rate to mean something.
 */
import { create } from 'zustand';

/** The four steps the sheet shows, and which server stages belong to each. */
export const EXPORT_STEPS = [
  { key: 'prepare', label: 'Preparing', stages: ['prepare', 'solid'] },
  { key: 'draw', label: 'Drawing', stages: ['frames', 'chunks'] },
  { key: 'write', label: 'Writing the video', stages: ['encode', 'join', 'loudness'] },
  { key: 'save', label: 'Saving', stages: ['download'] }
];

export const stepIndexOf = (stage) => {
  if (stage === 'done') return EXPORT_STEPS.length;
  const i = EXPORT_STEPS.findIndex((s) => s.stages.includes(stage));
  return i < 0 ? 0 : i;
};

/** A random id for this export (crypto.randomUUID needs https; a phone on the LAN has http). */
function newProgressId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' && window.isSecureContext) return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Larger files go straight to the browser's own download (written to disk as
// they arrive) instead of being held in memory to count their bytes.
const MAX_COUNTED_DOWNLOAD = 1.5 * 1024 ** 3;

const IDLE = {
  status: 'idle', // idle | running | saving | ready | done | cancelled | error
  id: null,
  apiBase: '',
  withDownload: false,
  stage: 'prepare',
  done: null,
  total: null,
  unit: null,
  frames: 0,
  startedAt: 0,
  endedAt: 0,
  stageStartedAt: 0,
  seen: ['prepare'], // the stages this export actually went through
  error: null,
  file: null, // { name, url, blob } once downloaded
  savedHow: null // 'download' | 'share' | 'browser'
};

let events = null;
let abort = null;
// A stopped export, until the server confirms it has let go of the project.
let stopping = Promise.resolve();

const closeEvents = () => { try { events?.close(); } catch { /* gone */ } events = null; };

export const useExportProgressStore = create((set, get) => ({
  ...IDLE,

  /**
   * Starts following a new export. Resolves to `{ progressId, signal }` for
   * the request that runs it — once an export stopped just before has really
   * stopped on the server (the sheet shows meanwhile).
   */
  async begin({ apiBase, withDownload }) {
    get().reset();
    const id = newProgressId();
    const now = Date.now();
    abort = new AbortController();
    const signal = abort.signal;
    set({ ...IDLE, status: 'running', id, apiBase, withDownload, startedAt: now, stageStartedAt: now });
    await stopping;
    try {
      events = new EventSource(`${apiBase}/api/upload/progress/${id}`);
      events.onmessage = (e) => {
        let s;
        try { s = JSON.parse(e.data); } catch { return; }
        get().applyServer(s);
      };
      // The stream ends when the export does; a dropped stream only loses
      // the live numbers, never the export — the request still answers.
      events.onerror = () => { if (events?.readyState === 2) closeEvents(); };
    } catch { /* no live numbers; the export still runs */ }
    return { progressId: id, signal };
  },

  /** 3D pictures drawn by this device before the server starts (solidBake.js). */
  solid(done, total) {
    const cur = get();
    if (cur.status !== 'running' || !['prepare', 'solid'].includes(cur.stage)) return;
    set({ stage: 'solid', done, total, unit: 'solid', stageStartedAt: cur.stage === 'solid' ? cur.stageStartedAt : Date.now(), seen: cur.seen.includes('solid') ? cur.seen : [...cur.seen, 'solid'] });
  },

  /** One update from the server (exportProgress.js's job state). */
  applyServer(s) {
    const cur = get();
    if (cur.status !== 'running') return;
    const stage = s.stage === 'done' ? cur.stage : s.stage;
    const moved = stage !== cur.stage;
    set({
      stage,
      done: s.done ?? null,
      total: s.total ?? null,
      unit: s.unit ?? null,
      frames: s.frames || cur.frames,
      stageStartedAt: moved ? Date.now() : cur.stageStartedAt,
      seen: cur.seen.includes(stage) ? cur.seen : [...cur.seen, stage]
    });
    if (s.finished) closeEvents();
  },

  /** The server finished; without a download to do, so is the export. */
  rendered() {
    closeEvents();
    if (get().withDownload) return;
    set({ status: 'done', stage: 'done', endedAt: Date.now() });
  },

  /**
   * Fetches the finished file, counting its bytes, then saves it. Where the
   * device can share a file (phones), the sheet offers Save to Photos / Share
   * — that needs a tap, so it waits for one; elsewhere it saves at once.
   */
  async download(url, name) {
    set((cur) => ({ stage: 'download', done: 0, total: null, unit: 'bytes', stageStartedAt: Date.now(), seen: [...cur.seen, 'download'] }));
    const signal = abort?.signal;
    let response;
    try {
      response = await fetch(url, { signal, cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
    } catch (err) {
      if (err?.name === 'AbortError') return;
      get().fail('The finished video could not be fetched. Check your connection and try again.');
      return;
    }
    const total = Number(response.headers.get('Content-Length')) || null;
    if (!response.body || (total && total > MAX_COUNTED_DOWNLOAD)) {
      // Too large to hold (or no stream): the browser downloads it itself.
      try { response.body?.cancel(); } catch { /* gone */ }
      saveByLink(url, name);
      set({ status: 'done', stage: 'done', savedHow: 'browser', endedAt: Date.now() });
      return;
    }
    set({ total });
    const reader = response.body.getReader();
    const parts = [];
    let loaded = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value);
        loaded += value.byteLength;
        set({ done: loaded });
      }
    } catch (err) {
      if (err?.name === 'AbortError' || get().status === 'cancelled') return;
      get().fail('The download was interrupted. Your video is finished on the server — try saving it again.');
      return;
    }
    const blob = new Blob(parts, { type: response.headers.get('Content-Type') || 'video/mp4' });
    const blobUrl = URL.createObjectURL(blob);
    set({ done: loaded, total: total || loaded, file: { name, url: blobUrl, blob, size: loaded } });
    if (canShareVideo(blob, name)) {
      set({ status: 'ready', endedAt: Date.now() });
      return;
    }
    saveByLink(blobUrl, name);
    set({ status: 'done', stage: 'done', savedHow: 'download', endedAt: Date.now() });
  },

  /** Phones: the share sheet, from a tap (Save Video puts it in Photos). */
  async share() {
    const { file } = get();
    if (!file) return;
    try {
      await navigator.share({ files: [new File([file.blob], file.name, { type: file.blob.type })] });
      set({ status: 'done', stage: 'done', savedHow: 'share' });
    } catch (err) {
      // Closing the share sheet is not an error; the sheet stays to try again.
      if (err?.name !== 'AbortError') get().saveFile();
    }
  },

  /** Saves the downloaded file as a file (again, if asked). */
  saveFile() {
    const { file } = get();
    if (!file) return;
    saveByLink(file.url, file.name);
    set({ status: 'done', stage: 'done', savedHow: 'download' });
  },

  /** Stops the export: the server stops its work, the request and download end. */
  cancel() {
    const { id, apiBase, status } = get();
    if (status !== 'running') return;
    set({ status: 'cancelled' });
    closeEvents();
    if (id) {
      stopping = fetch(`${apiBase}/api/upload/cancel/${id}`, { method: 'POST' })
        .then(() => {}, () => { /* the abort below stops it too */ });
    }
    abort?.abort();
  },

  fail(message) {
    closeEvents();
    if (get().status === 'cancelled') return;
    set({ status: 'error', error: message, endedAt: Date.now() });
  },

  reset() {
    closeEvents();
    const { file } = get();
    if (file?.url) URL.revokeObjectURL(file.url);
    abort = null;
    set({ ...IDLE });
  }
}));

function saveByLink(href, name) {
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** A touch device that can hand a video file to its share sheet (iPhone, Android). */
function canShareVideo(blob, name) {
  try {
    if (!window.matchMedia?.('(pointer: coarse)').matches || typeof navigator.canShare !== 'function') return false;
    return navigator.canShare({ files: [new File([blob], name, { type: blob.type })] });
  } catch {
    return false;
  }
}

// Development only: lets the tests show the sheet in any state.
if (import.meta.env?.DEV && typeof window !== 'undefined') window.__exportProgressStore = useExportProgressStore;
