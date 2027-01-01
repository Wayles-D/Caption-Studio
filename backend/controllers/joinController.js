/**
 * SEVERAL VIDEOS INTO ONE (V2.9.139, utils/joinVideos.js). Sent once, made in
 * the background, asked after by the editor, then fetched:
 *   POST /api/upload/join                 `videos` in order (and `after`, a video
 *                                         already here that they follow; and `shape`,
 *                                         `fill`: utils/joinVideos.js) -> { baseName }
 *   GET  /api/upload/join/:baseName       { status, progress, starts, duration }
 *   POST /api/upload/join/:baseName/stop
 *   GET  /api/upload/join/:baseName/file  the finished video
 * One is made at a time: each uses the whole server.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { v4 as uuidv4 } from 'uuid';
import { joinVideos, JOIN_SHAPES } from '../utils/joinVideos.js';
import { startProxyJob } from '../utils/proxyVideo.js';
import { MAX_JOINED_VIDEOS } from '../../shared/uploadLimits.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const uploads = path.join(here, '../uploads');
const output = path.join(here, '../output');
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const jobs = new Map(); // baseName -> { status, progress, starts, duration, message, index, abort, proc }
let last = Promise.resolve();

const drop = (files) => files.forEach((f) => { try { fs.unlinkSync(f); } catch { /* gone */ } });
const original = (baseName) => ['.mp4', '.mov', '.webm'].map((e) => path.join(uploads, `${baseName}${e}`)).find((f) => fs.existsSync(f));

export function startJoin(req, res) {
  const sent = (req.files || []).map((f) => f.path);
  const after = req.body?.after || null;
  const refuse = (code, message, more) => { drop(sent); return res.status(code).json({ success: false, message, ...more }); };
  if (after && !ID.test(after)) return refuse(400, 'after must be a valid job ID.');
  const first = after ? original(after) : null;
  if (after && !first) return refuse(404, 'The original video is not on the server right now.', { code: 'video-missing' });
  // A project already open keeps its own shape.
  const shape = !first && Object.hasOwn(JOIN_SHAPES, String(req.body?.shape)) ? req.body.shape : null;
  const fill = req.body?.fill === '1';
  const files = [...(first ? [first] : []), ...sent];
  if (files.length < 2) return refuse(400, 'Choose at least two videos to put together.');
  if (files.length > MAX_JOINED_VIDEOS) return refuse(400, `At most ${MAX_JOINED_VIDEOS} videos can be put together.`);
  const baseName = uuidv4();
  const job = { status: 'working', progress: 0, abort: new AbortController(), proc: null };
  jobs.set(baseName, job);
  // Still in use: kept past the sweep that goes by a file's age (utils/cleanup.js).
  const fresh = setInterval(() => { const now = new Date(); files.forEach((f) => { try { fs.utimesSync(f, now, now); } catch { /* gone */ } }); }, 5 * 60 * 1000);
  last = last.then(async () => {
    try {
      const made = await joinVideos(files, path.join(uploads, `${baseName}.mp4`), {
        dir: path.join(output, `${baseName}_join`), shape, fill, signal: job.abort.signal,
        onProgress: (p) => { job.progress = p; }, onSpawn: (proc) => { job.proc = proc; }
      });
      Object.assign(job, made, { status: 'ready', progress: 1 });
      startProxyJob(baseName, path.join(uploads, `${baseName}.mp4`), path.join(output, `${baseName}_proxy.mp4`));
    } catch (err) {
      if (!err.cancelled) console.error(`[Join] [${baseName}]`, err.message);
      // Which of the videos SENT it was (the project's own is not one of them).
      const index = Number.isInteger(err.index) ? err.index - (first ? 1 : 0) : null;
      Object.assign(job, { status: err.cancelled ? 'stopped' : 'failed', index: index >= 0 ? index : null });
    } finally {
      clearInterval(fresh); drop(sent); job.proc = null;
      setTimeout(() => jobs.delete(baseName), 60 * 60 * 1000).unref();
    }
  });
  return res.status(202).json({ success: true, baseName });
}

export function joinStatus(req, res) {
  const job = jobs.get(req.params.baseName);
  if (!job) return res.status(404).json({ success: false, message: 'Not being made here.' });
  const { status, progress, starts, duration, index } = job;
  return res.json({ success: true, status, progress, starts, duration, index });
}

export function stopJoin(req, res) {
  const job = jobs.get(req.params.baseName);
  if (job?.status === 'working') { job.abort.abort(); try { job.proc?.kill('SIGKILL'); } catch { /* already gone */ } }
  return res.json({ success: true });
}

export function joinedFile(req, res) {
  const { baseName } = req.params;
  const file = ID.test(baseName) && jobs.get(baseName)?.status === 'ready' ? path.join(uploads, `${baseName}.mp4`) : null;
  if (!file || !fs.existsSync(file)) return res.status(404).json({ success: false, message: 'Not on the server.' });
  return res.type('video/mp4').sendFile(file);
}
