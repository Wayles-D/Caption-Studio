/** One piece of voice work (voiceJobs.js), off the server's own thread. */
import { parentPort, workerData } from 'worker_threads';
import { makeVoice } from './voicePolish.js';
import { lineUpMic } from './voiceSync.js';

const { kind, args } = workerData;
try {
  const result = kind === 'sync' ? await lineUpMic(args.video, args.mic) : await makeVoice(args);
  parentPort.postMessage({ ok: true, result });
} catch (err) {
  parentPort.postMessage({ ok: false, message: String(err?.message || err) });
}
