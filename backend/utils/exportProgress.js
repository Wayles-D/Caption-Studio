/**
 * EXPORT PROGRESS THAT TELLS THE TRUTH (V2.9.16).
 *
 * Every number the app shows while exporting is counted here from the work
 * itself — never estimated, never animated ahead of the real thing:
 *
 *   frames   parts of the video drawn (each caption, each layer of pictures,
 *            shapes and text, the effects), out of the total known before
 *            drawing starts — plus how many frames have been written
 *   chunks   background-rendered pieces finished, out of all of them
 *   encode   seconds of the finished video ffmpeg has written, out of its length
 *   join     the same, while pre-rendered pieces are put together
 *
 * An export runs inside its job's context (Node's AsyncLocalStorage), so code
 * deep in the renderer reports with reportProgress() without a callback being
 * threaded through it. The app follows a job over Server-Sent Events
 * (streamProgress). Cancelling marks the job: the next report throws
 * ExportCancelled and every ffmpeg the job started is stopped.
 */
import { AsyncLocalStorage } from 'node:async_hooks';

const context = new AsyncLocalStorage();
const jobs = new Map();
const EMIT_EVERY_MS = 120;
const KEEP_FINISHED_MS = 60000;
const STOP_WAIT_MS = 8000;

export class ExportCancelled extends Error {
  constructor() { super('The export was cancelled.'); this.name = 'ExportCancelled'; }
}

export const isValidProgressId = (id) => typeof id === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(id);

function newJob(id) {
  const job = { id, state: { stage: 'prepare', done: null, total: null, unit: null, frames: 0, finished: false, ok: null, error: null }, listeners: new Set(), procs: new Set(), cancelled: false, lastEmit: 0, timer: null };
  // Settle when the job is cancelled / has finished — for code waiting on other work.
  job.whenCancelled = new Promise((resolve) => { job.markCancelled = resolve; });
  job.whenFinished = new Promise((resolve) => { job.markFinished = resolve; });
  return job;
}

function jobFor(id) {
  let job = jobs.get(id);
  if (!job) {
    job = newJob(id);
    jobs.set(id, job);
  }
  return job;
}

function emit(job, force = false) {
  const now = Date.now();
  const send = () => {
    job.timer = null;
    job.lastEmit = Date.now();
    const data = `data: ${JSON.stringify(job.state)}\n\n`;
    job.listeners.forEach((res) => { try { res.write(data); } catch { /* gone */ } });
  };
  if (force || now - job.lastEmit >= EMIT_EVERY_MS) { clearTimeout(job.timer); send(); return; }
  if (!job.timer) job.timer = setTimeout(send, EMIT_EVERY_MS - (now - job.lastEmit));
}

function update(job, patch) {
  if (!job) return;
  if (job.cancelled) throw new ExportCancelled();
  // A new stage starts its own count.
  if (patch.stage && patch.stage !== job.state.stage) job.state = { ...job.state, done: null, total: null, unit: null };
  job.state = { ...job.state, ...patch };
  emit(job, !!patch.stage);
}

/** Runs \`fn\` as export job \`id\` (no-op wrapper when there is no id). */
export function runWithProgress(id, fn) {
  if (!isValidProgressId(id)) return fn();
  return context.run(jobFor(id), fn);
}

/**
 * Runs `fn` outside any export — for work an export may START but does not
 * own (the background renderer's loop outlives it and serves later edits).
 */
export const withoutProgress = (fn) => context.exit(fn);

/**
 * A private progress record for work no app follows directly — the
 * background renderer's pass. An export waiting on that pass reads it
 * (renderCache.js), so the drawing shows on the sheet as it happens.
 */
export const localProgress = () => newJob(null);

/** Runs `fn` reporting into `job` (from localProgress). */
export const runInProgress = (job, fn) => context.run(job, fn);

/** The current export job, for code that reports later (a child process's events). */
export const currentProgressJob = () => context.getStore() || null;

/** Reports progress for the export this code runs in. Throws ExportCancelled once it was cancelled. */
export function reportProgress(patch, job = currentProgressJob()) {
  update(job, patch);
}

/** One more frame written (a detail shown beside the parts count). */
export function countFrame(job = currentProgressJob()) {
  if (!job) return;
  // A long part is one count but many frames: stop between them too (V2.9.83).
  if (job.cancelled) throw new ExportCancelled();
  job.state.frames += 1;
  emit(job);
}

/**
 * Follows an ffmpeg run: its stderr reports "time=HH:MM:SS.xx" as it writes;
 * that over \`totalSeconds\` (the output's length) is the encode's true
 * progress. Registers the process so a cancel stops it.
 */
export function trackFfmpeg(proc, totalSeconds, stage = 'encode', job = currentProgressJob()) {
  if (!job || !proc) return;
  job.procs.add(proc);
  proc.on('close', () => job.procs.delete(proc));
  if (job.cancelled) { try { proc.kill('SIGKILL'); } catch { /* gone */ } return; }
  let total = Number.isFinite(totalSeconds) && totalSeconds > 0 ? totalSeconds : null;
  try { update(job, { stage, done: 0, total, unit: 'seconds' }); } catch { /* cancelled: killed above next time */ }
  proc.stderr?.on('data', (data) => {
    const text = data.toString();
    if (!total) {
      const d = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text);
      if (d) total = Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]);
    }
    let m;
    let last = null;
    const re = /time=\s*(\d+):(\d+):(\d+(?:\.\d+)?)/g;
    while ((m = re.exec(text))) last = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
    if (last == null || job.cancelled) return;
    job.state = { ...job.state, stage, done: total ? Math.min(last, total) : last, total, unit: 'seconds' };
    emit(job);
  });
}

/** The export finished: \`ok\`, or failed with a message a person can read. */
export function finishProgress(id, { ok, error = null } = {}) {
  const job = jobs.get(id);
  if (!job || job.state.finished) return; // the first outcome stands
  job.state = { ...job.state, finished: true, ok: !!ok, error: ok ? null : (error || 'The export did not finish.'), stage: ok ? 'done' : job.state.stage };
  emit(job, true);
  job.listeners.forEach((res) => { try { res.end(); } catch { /* gone */ } });
  job.listeners.clear();
  job.markFinished();
  setTimeout(() => jobs.delete(id), KEEP_FINISHED_MS).unref?.();
}

/** Stops an export: the next progress report throws, and its ffmpeg runs are killed. */
export function cancelProgress(id) {
  const job = jobs.get(id);
  if (!job) return false;
  job.cancelled = true;
  job.procs.forEach((p) => { try { p.kill('SIGKILL'); } catch { /* gone */ } });
  job.markCancelled();
  return true;
}

/** GET /api/upload/progress/:id — the job's progress as Server-Sent Events. */
export function streamProgress(req, res) {
  const { id } = req.params;
  if (!isValidProgressId(id)) return res.status(400).json({ success: false, message: 'Invalid progress id.' });
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders?.();
  const job = jobFor(id);
  res.write(`data: ${JSON.stringify(job.state)}\n\n`);
  if (job.state.finished) return res.end();
  job.listeners.add(res);
  // A comment line now and then keeps proxies from closing a quiet stream.
  const keepAlive = setInterval(() => { try { res.write(': keep-alive\n\n'); } catch { /* gone */ } }, 15000);
  req.on('close', () => { clearInterval(keepAlive); job.listeners.delete(res); });
}

/**
 * POST /api/upload/cancel/:id — answers once the export has really stopped
 * (or after a few seconds at most), so a new export started right after it
 * does not find the project still busy.
 */
export async function cancelExport(req, res) {
  const { id } = req.params;
  if (!isValidProgressId(id)) return res.status(400).json({ success: false, message: 'Invalid progress id.' });
  const job = jobs.get(id);
  const cancelled = cancelProgress(id);
  if (job && !job.state.finished) await Promise.race([job.whenFinished, new Promise((r) => setTimeout(r, STOP_WAIT_MS))]);
  res.json({ success: true, cancelled, stopped: !!job?.state.finished });
}
