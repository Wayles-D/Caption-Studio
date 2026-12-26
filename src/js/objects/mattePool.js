/**
 * A small pool of fine-edge workers (matteWorker.js, V2.9.81).
 *
 * Each worker runs the matting model on one CPU core, so a few of them work
 * on several frames at once while the follow model (its own worker, usually
 * on the GPU) moves on. How many: the device's cores minus two (the page and
 * the follow model keep theirs), at most three, and one on a device that
 * reports little memory (each worker holds its own copy of the model, about
 * 30 MB on disk and a little over 100 MB loaded).
 *
 * Like the follow model's worker, the pool stays a short while after a job
 * (the next step is often to stretch the layer, which follows again), then
 * goes, so an idle editor gets the memory back.
 */
const IDLE_MS = 45000;

export function poolSize(nav = typeof navigator !== 'undefined' ? navigator : {}) {
  const cores = nav.hardwareConcurrency || 2;
  const memory = nav.deviceMemory; // GB, Chrome only; undefined elsewhere
  if (memory && memory <= 4) return 1;
  return Math.max(1, Math.min(3, cores - 2));
}

let workers = [];
let seq = 0;
let idleTimer = null;

function spawn() {
  const w = new Worker(new URL('./matteWorker.js', import.meta.url), { type: 'module' });
  const entry = { w, busy: 0 };
  // A worker that dies (out of memory) never answers: fail what it holds and drop it.
  w.addEventListener('error', () => {
    workers = workers.filter((x) => x !== entry);
    w.terminate();
  });
  return entry;
}

function pick() {
  clearTimeout(idleTimer);
  idleTimer = null;
  const size = poolSize();
  while (workers.length < size) workers.push(spawn());
  return workers.reduce((a, b) => (b.busy < a.busy ? b : a));
}

/** The fine edge of one frame: resolves to {alpha, tiles, pixels, ms}. */
export function matteFrame(message, transfer = []) {
  const entry = pick();
  const id = ++seq;
  entry.busy += 1;
  return new Promise((resolve, reject) => {
    const { w } = entry;
    const done = () => {
      w.removeEventListener('message', onMessage);
      w.removeEventListener('error', onError);
      entry.busy -= 1;
    };
    const onMessage = (e) => {
      if (e.data?.id !== id) return;
      done();
      if (e.data.error) reject(new Error(e.data.error));
      else resolve(e.data);
    };
    const onError = (e) => { done(); reject(new Error(e?.message || 'the edge worker stopped')); };
    w.addEventListener('message', onMessage);
    w.addEventListener('error', onError);
    w.postMessage({ id, ...message }, transfer);
  });
}

/** After a job: keep the pool a little while, then free it. */
export function releaseMattePool() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(releaseMattePoolNow, IDLE_MS);
}

export function releaseMattePoolNow() {
  clearTimeout(idleTimer);
  idleTimer = null;
  for (const { w } of workers) w.terminate();
  workers = [];
}
