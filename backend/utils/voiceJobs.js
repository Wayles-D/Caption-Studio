/**
 * THE VOICE'S FILES AND THE WORK THAT MAKES THEM (V2.9.128).
 *
 *   voiceSoundFile   the finished sound of a video's voice (what the export mixes)
 *   voiceVideoFile   the video with that sound in it (what the editor plays, and
 *                    what the one-pass export reads)
 *   voiceTrackFile   the finished sound of a recording on the Audio lane
 *
 * Each is named after everything that decides it (the look, the recording, its
 * place), made once, shared by whoever asks at the same time, and made again
 * when it has been swept away. One at a time: a small server must stay free
 * to answer.
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fork, spawn } from 'child_process';
import { fileURLToPath } from 'url';
import ffmpegPath from 'ffmpeg-static';
import { EXPORT_AUDIO } from './exportAudio.js';
import { resolveAudioAssetPath, AUDIO_UPLOADS_DIR } from './audioMixFilter.js';
import { probeVideo } from './proxyVideo.js';
import { normalizeVideoVoice, voiceKey, trackVoice, VOICE_RECIPE } from '../../shared/voicePolish.js';

const WORKER = fileURLToPath(new URL('./voiceWorker.js', import.meta.url));
/** The voice models (voiceAlone.js) in half the memory, for a third more time: a small server has little of it. */
const LEAN = ['--liftoff-only'];

/** What went wrong, in words for the person. */
export class VoiceError extends Error {
  constructor(message, status = 422) { super(message); this.status = status; this.expose = true; }
}

let last = Promise.resolve();
/** One after another. */
function inTurn(task) {
  const mine = last.then(task, task);
  last = mine.catch(() => {});
  return mine;
}

function work(kind, args) {
  return new Promise((resolve, reject) => {
    const worker = fork(WORKER, [], { execArgv: LEAN, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    worker.once('message', (m) => (m.ok ? resolve(m.result) : reject(new Error(m.message))));
    worker.once('error', reject);
    worker.once('exit', (code, signal) => reject(new Error(`The voice work stopped early (${signal || code}).`)));
    worker.send({ kind, args });
  });
}

const making = new Map(); // file → promise
/** The file, made by `make(partial)` unless it is there; asked for twice, made once. */
function once(file, make) {
  if (fs.existsSync(file)) {
    const now = new Date();
    try { fs.utimesSync(file, now, now); } catch { /* the sweep goes by age (cleanup.js) */ }
    return Promise.resolve(file);
  }
  if (!making.has(file)) making.set(file, make().then(() => file).finally(() => making.delete(file)));
  return making.get(file);
}

const short = (text) => crypto.createHash('sha1').update(`${VOICE_RECIPE}|${text}`).digest('hex').slice(0, 12);

function micFile(voice) {
  if (!voice.mic) return null;
  const file = resolveAudioAssetPath(voice.mic.assetId);
  if (!file) throw new VoiceError('The mic recording is not on the server right now. Add it again.', 404);
  return { file, offset: voice.mic.offset, drift: voice.mic.drift, nudge: voice.mic.nudge };
}

/** The finished sound for a video's voice, or null when the project asks for nothing. */
export async function voiceSoundFile({ baseName, videoPath, outputDir }, rawVoice) {
  const voice = normalizeVideoVoice(rawVoice);
  if (!voice) return null;
  const mic = micFile(voice);
  const info = await probeVideo(videoPath);
  if (!mic && !info.hasAudio) throw new VoiceError('This video has no sound.');
  const output = path.join(outputDir, `${baseName}_voice_${short(voiceKey(voice))}.flac`);
  return once(output, () => inTurn(async () => {
    const t0 = Date.now();
    const r = await work('make', { file: videoPath, mic, look: voice.look, alone: !!voice.alone, seconds: info.duration, hasCameraSound: info.hasAudio, output });
    console.log(`[Voice] [${baseName}] ${voice.look || 'as recorded'}${voice.alone ? ', only the voice' : ''}${mic ? ' from the mic recording' : ''} in ${Date.now() - t0}ms${r.voice || !(voice.look || voice.alone) ? '' : ' (no voice heard: left as it was)'}`);
  }));
}

function mux(picture, sound, output) {
  return new Promise((resolve, reject) => {
    const partial = `${output}.part`;
    const webm = output.endsWith('.webm');
    const proc = spawn(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', '-i', picture, '-i', sound, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy',
      ...(webm ? ['-c:a', 'libopus', '-b:a', '160k', '-f', 'webm'] : [...EXPORT_AUDIO, '-ar', '48000', '-ac', '2', '-movflags', '+faststart', '-f', 'mp4']), partial]);
    let tail = '';
    proc.stderr.on('data', (d) => { tail = (tail + d.toString()).slice(-1500); });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code !== 0) { try { fs.unlinkSync(partial); } catch { /* never made */ } return reject(new Error(`ffmpeg exited ${code}: ${tail}`)); }
      fs.renameSync(partial, output);
      return resolve();
    });
  });
}

/**
 * The video with the finished sound in it, its picture copied untouched.
 * `picture`: the copy the editor plays (the proxy, or the original); the
 * export's one-pass render passes the original.
 */
export async function voiceVideoFile({ baseName, videoPath, outputDir, picture = videoPath }, rawVoice) {
  const sound = await voiceSoundFile({ baseName, videoPath, outputDir }, rawVoice);
  if (!sound) return null;
  const ext = path.extname(picture).toLowerCase() === '.webm' ? '.webm' : '.mp4';
  const which = picture === videoPath ? 'full' : 'edit';
  const output = sound.replace(/\.flac$/, `_${which}${ext}`);
  return once(output, () => mux(picture, sound, output));
}

/** The finished sound of an imported recording, beside it: `<asset>_voice-<look>[-alone]N.flac`. `asked`: { voice, voiceAlone }, as a track keeps them. */
export async function voiceTrackFile(assetId, asked) {
  const want = trackVoice(asked);
  if (!want) return null;
  const file = resolveAudioAssetPath(assetId);
  if (!file) throw new VoiceError('That recording is not on the server right now. Add it again.', 404);
  const output = path.join(AUDIO_UPLOADS_DIR, `${path.parse(file).name}_voice-${want.look || 'plain'}${want.alone ? '-alone' : ''}${VOICE_RECIPE}.flac`);
  return once(output, () => inTurn(() => work('make', { file, ...want, output })));
}

/** Every look a project's audio tracks ask for, made; the project then pointed at the finished files. */
export async function withVoiceTracks(audio) {
  if (!Array.isArray(audio?.audioTracks) || !audio.audioTracks.some((t) => trackVoice(t) && t.assetId && t.enabled !== false)) return audio;
  const audioTracks = [];
  for (const track of audio.audioTracks) {
    if (!trackVoice(track) || !track.assetId || track.enabled === false) { audioTracks.push(track); continue; }
    try {
      audioTracks.push({ ...track, assetId: path.basename(await voiceTrackFile(track.assetId, track)) });
    } catch (err) {
      console.warn(`[Voice] "${track.name}" is exported as recorded: ${err.message}`);
      audioTracks.push(track);
    }
  }
  return { ...audio, audioTracks };
}

export const lineUp = (video, mic) => inTurn(() => work('sync', { video, mic }));

// --- Asked for by the editor, which asks again until it is done ---------------

const asked = new Map(); // key → { status, ... , at }
const KEEP_MS = 10 * 60 * 1000;

/** Starts `task` under `key` (or finds it running) and says how it stands now. */
export async function askFor(key, task, waitMs = 1200) {
  for (const [k, job] of asked) if (job.status !== 'working' && Date.now() - job.at > KEEP_MS) asked.delete(k);
  let job = asked.get(key);
  if (!job) {
    job = { status: 'working', at: Date.now() };
    asked.set(key, job);
    job.done = task().then(
      (result) => { Object.assign(job, { status: 'ready', result, at: Date.now() }); },
      (err) => {
        console.error(`[Voice] ${err.message}`);
        Object.assign(job, { status: 'failed', at: Date.now(), message: err instanceof VoiceError ? err.message : 'The voice could not be worked on just now. Try again.' });
      }
    );
  }
  // Short ones are answered at once.
  if (job.status === 'working') await Promise.race([job.done, new Promise((r) => { setTimeout(r, waitMs); })]);
  // A finished one is told once, so asking again later checks the file is still there.
  if (job.status !== 'working') asked.delete(key);
  const { status, result, message } = job;
  return { status, ...(result || {}), ...(message ? { message } : {}) };
}
