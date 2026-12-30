/**
 * One piece of voice work (voiceJobs.js), in a process of its own: the server
 * keeps answering, and everything it needed is given back when it is done.
 */
import { makeVoice } from './voicePolish.js';
import { lineUpMic } from './voiceSync.js';

const tell = (message) => process.send(message, () => process.exit(0));
// The server stopped: nobody is waiting for this any more.
process.once('disconnect', () => process.exit(0));
process.once('message', async ({ kind, args }) => {
  try {
    tell({ ok: true, result: kind === 'sync' ? await lineUpMic(args.video, args.mic) : await makeVoice(args) });
  } catch (err) {
    tell({ ok: false, message: String(err?.message || err) });
  }
});
