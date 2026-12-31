/**
 * DRAWING ON SEVERAL CORES (V2.9.93). The export drew every frame on the
 * server's one thread — more than half of the wait on a film made of motion
 * scenes, with the other cores idle. A long run of layers is now shared out
 * to helper PROCESSES (drawHelper.js), each drawing its frames with the same
 * code and saving them under the same names.
 *
 * Processes, not threads: the canvas library is native code, so a crash in
 * one costs that helper and not the server, and everything it held is given
 * back when it ends.
 *
 * Nothing depends on them. How many run comes from the processors and memory
 * this machine (or its container) really has, which on a small server is
 * none; and whatever a helper did not finish is handed back, for the caller
 * to draw itself as it always did.
 *
 * BHYND_DRAW_HELPERS sets how many (0 turns them off).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fork } from 'child_process';
import { fileURLToPath } from 'url';
import { countFrame, currentProgressJob } from './exportProgress.js';

const HELPER_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'drawHelper.js');
const MAX_HELPERS = 6;
// Frames handed over at a time: neighbours, so what a scene keeps between frames is of use.
const BATCH = 5;
const MB = 1024 * 1024;

/** The processors this process may use: a container's share, not its host's count. */
export function usableCores() {
  let cores = os.availableParallelism ? os.availableParallelism() : os.cpus().length;
  try {
    const [quota, period] = fs.readFileSync('/sys/fs/cgroup/cpu.max', 'utf8').trim().split(/\s+/);
    if (quota !== 'max' && Number(quota) > 0 && Number(period) > 0) cores = Math.min(cores, Number(quota) / Number(period));
  } catch { /* no such limit here */ }
  return Math.max(1, Math.floor(cores));
}

/** How many helpers fit: half the cores behind an editor at work, all of them for an export, and only what memory allows. */
export function helperCount({ width, height, background = false, cores = usableCores(), freeBytes = null, setting = process.env.BHYND_DRAW_HELPERS } = {}) {
  if (setting !== undefined && setting !== '' && Number.isFinite(Number(setting))) return Math.max(0, Math.min(MAX_HELPERS, Math.floor(Number(setting))));
  const free = freeBytes ?? (process.availableMemory ? process.availableMemory() : os.freemem());
  // What one was measured to hold, and the full-size canvases it draws and saves with.
  const each = 350 * MB + 14 * width * height * 4;
  const count = Math.min(MAX_HELPERS, background ? Math.floor(cores / 2) : cores, Math.floor((free * 0.6) / each));
  return count >= 2 ? count : 0; // one alone is no faster than drawing here
}

/**
 * The helpers of one build. Started at the first draw() that can use them,
 * kept for its later runs, ended by close().
 * @param {() => boolean} [o.isBackground] - nobody is waiting (yet): fewer, and below normal priority.
 */
export function createDrawHelpers({ width, height, isBackground = () => false }) {
  const live = new Set();
  let lowered = false;
  let runs = 0;

  const start = () => {
    const proc = fork(HELPER_FILE, [], { serialization: 'advanced', execArgv: [], windowsHide: true, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    const helper = { proc, run: 0, holding: new Set(), onDrawn: null, onGone: null };
    const gone = () => { if (live.delete(helper)) helper.onGone?.(helper); };
    proc.on('message', (m) => {
      if (m.drawn !== undefined && m.run === runs) helper.onDrawn?.(helper, m.drawn);
      if (m.failed) { console.warn(`[DrawHelpers] A helper stopped, its frames are drawn here instead: ${m.failed}`); proc.kill('SIGKILL'); gone(); }
    });
    proc.on('error', gone);
    proc.on('exit', gone);
    if (lowered) { try { os.setPriority(proc.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* normal, then */ } }
    live.add(helper);
  };

  /** As many as should run now — more once an export is waiting on what began in the background. */
  const staff = () => {
    const background = isBackground();
    if (lowered && !background) {
      live.forEach(({ proc }) => { try { os.setPriority(proc.pid, os.constants.priority.PRIORITY_NORMAL); } catch { /* stays low */ } });
    }
    const changed = lowered !== background;
    lowered = background;
    if (live.size && !changed) return;
    const want = helperCount({ width, height, background });
    while (live.size < want) start();
  };

  const close = () => {
    const all = [...live];
    live.clear();
    all.forEach(({ proc }) => { try { proc.kill('SIGKILL'); } catch { /* gone */ } });
  };

  return {
    /**
     * Draws `shots` ({ start, file, ... }) of the run `task` describes, and
     * resolves with those that were NOT drawn, in order. Rejects only when the
     * export is cancelled. `onShot(shot)` is told each one drawn.
     */
    draw(task, shots, onShot = null) {
      staff();
      if (!live.size) return Promise.resolve(shots);
      const job = currentProgressJob();
      const run = runs += 1;
      const drawn = new Set();
      let next = 0;
      return new Promise((resolve, reject) => {
        const finish = (err) => {
          live.forEach((h) => { h.onDrawn = null; h.onGone = null; h.holding.clear(); });
          if (err) { close(); reject(err); } else resolve(shots.filter((_, i) => !drawn.has(i)));
        };
        const feed = (helper) => {
          try {
            if (helper.run !== run) {
              helper.run = run;
              helper.proc.send({ run, task });
            }
            while (next < shots.length && helper.holding.size <= BATCH) {
              const batch = [];
              for (; batch.length < BATCH && next < shots.length; next += 1) { batch.push({ ...shots[next], index: next }); helper.holding.add(next); }
              helper.proc.send({ run, shots: batch });
            }
            return true;
          } catch (err) {
            // Something in the project that cannot be sent: drawn here.
            console.warn(`[DrawHelpers] Not used: ${err.message}`);
            return false;
          }
        };
        const idle = () => [...live].every((h) => !h.holding.size);
        const onDrawn = (helper, index) => {
          helper.holding.delete(index);
          drawn.add(index);
          try { countFrame(job); onShot?.(shots[index]); } catch (err) { finish(err); return; }
          if (isBackground() !== lowered) { staff(); live.forEach(hire); }
          feed(helper);
          if (next >= shots.length && idle()) finish();
        };
        // What it held stays undrawn; the others carry on with the rest.
        const onGone = () => { if (idle() && (next >= shots.length || !live.size)) finish(); };
        const hire = (helper) => {
          if (helper.onDrawn) return true;
          helper.onDrawn = onDrawn;
          helper.onGone = onGone;
          return feed(helper);
        };
        if (![...live].every(hire)) { close(); finish(); }
      });
    },
    close
  };
}
