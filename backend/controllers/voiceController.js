/**
 * THE VOICE (V2.9.128, shared/voicePolish.js, utils/voiceJobs.js):
 *
 *   POST /api/upload/voice        { baseName, voice }    → the video to play, with its finished voice
 *   POST /api/upload/voice/track  { assetId, look }      → a recording's finished sound
 *   POST /api/upload/voice/sync   { baseName, assetId }  → where a mic recording belongs on the video
 *   GET  /api/upload/voice/sound/:name                   a finished recording, to play
 *
 * Each POST answers { status: 'working' } until it is done: the editor asks
 * again. A long recording would otherwise outlive the connection.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getProxyJob, needsProxy, probeVideo } from '../utils/proxyVideo.js';
import { askFor, lineUp, voiceVideoFile, voiceTrackFile, VoiceError } from '../utils/voiceJobs.js';
import { resolveAudioAssetPath } from '../utils/audioMixFilter.js';
import { normalizeVideoVoice, voiceKey, voiceField, trackVoice as asksFor } from '../../shared/voicePolish.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const uploadsDir = path.join(here, '../uploads');
const outputDir = path.join(here, '../output');
const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function originalOf(baseName) {
  const file = ['.mp4', '.mov', '.webm'].map((ext) => path.join(uploadsDir, baseName + ext)).find((f) => fs.existsSync(f));
  if (file) { try { const now = new Date(); fs.utimesSync(file, now, now); } catch { /* best effort */ } }
  return file || null;
}

/** The copy of the video the editor plays: its proxy, once made, or the original. */
async function editingCopy(baseName, original) {
  const proxy = path.join(outputDir, `${baseName}_proxy.mp4`);
  const waitUntil = Date.now() + 30 * 60 * 1000;
  while (getProxyJob(baseName)?.status === 'pending' && Date.now() < waitUntil) await new Promise((r) => { setTimeout(r, 1000); });
  const job = getProxyJob(baseName);
  if (fs.existsSync(proxy) && (!job || job.status === 'ready')) return proxy;
  if (needsProxy(await probeVideo(original)) && job?.status !== 'failed') console.warn(`[Voice] [${baseName}] No editing copy: the original is played.`);
  return original;
}

const gone = (res) => res.status(404).json({ success: false, message: 'The original video is not on the server right now.' });
const answer = (res, state) => res.status(200).json({ success: state.status !== 'failed', ...state });

export async function videoVoice(req, res) {
  const { baseName } = req.body || {};
  const voice = normalizeVideoVoice(req.body?.voice);
  if (typeof baseName !== 'string' || !JOB_ID.test(baseName) || !voice) return res.status(400).json({ success: false, message: 'baseName and voice are required.' });
  const videoPath = originalOf(baseName);
  if (!videoPath) return gone(res);
  if (voice.mic && !resolveAudioAssetPath(voice.mic.assetId)) return res.status(404).json({ success: false, message: 'The mic recording is not on the server right now.' });
  return answer(res, await askFor(`video|${baseName}|${voiceKey(voice)}`, async () => {
    const file = await voiceVideoFile({ baseName, videoPath, outputDir, picture: await editingCopy(baseName, videoPath) }, voice);
    return { url: `/output/${path.basename(file)}` };
  }));
}

export async function trackVoice(req, res) {
  const { assetId } = req.body || {};
  const track = voiceField({ voice: req.body?.look, voiceAlone: req.body?.alone });
  const want = asksFor(track);
  if (!want || typeof assetId !== 'string') return res.status(400).json({ success: false, message: 'assetId and a look or alone are required.' });
  if (!resolveAudioAssetPath(assetId)) return res.status(404).json({ success: false, message: 'That recording is not on the server right now.' });
  return answer(res, await askFor(`track|${assetId}|${want.look}|${want.alone}`, async () => ({ url: `/api/upload/voice/sound/${path.basename(await voiceTrackFile(assetId, track))}` })));
}

export async function syncMic(req, res) {
  const { baseName, assetId } = req.body || {};
  if (typeof baseName !== 'string' || !JOB_ID.test(baseName)) return res.status(400).json({ success: false, message: 'baseName must be a valid job ID.' });
  const videoPath = originalOf(baseName);
  if (!videoPath) return gone(res);
  const mic = resolveAudioAssetPath(assetId);
  if (!mic) return res.status(404).json({ success: false, message: 'The mic recording is not on the server right now.' });
  return answer(res, await askFor(`sync|${baseName}|${assetId}`, async () => {
    const info = await probeVideo(videoPath);
    if (!info.hasAudio) throw new VoiceError('This video was recorded without sound, so there is nothing to match the recording to. Record with the camera\'s own sound on.');
    const { sure, offset, drift, videoSeconds, micSeconds } = await lineUp(videoPath, mic);
    console.log(`[Voice] [${baseName}] Mic recording ${sure ? `lined up at ${offset}s, drift ${(drift * 1e6).toFixed(0)}ppm` : 'does not match the video'}`);
    return { sure, offset, drift, videoSeconds, micSeconds };
  }));
}

export function voiceSound(req, res) {
  const name = req.params.name;
  const file = /_voice-[a-z]+(-alone)?\d+\.flac$/.test(name) ? resolveAudioAssetPath(name) : null;
  if (!file) return res.status(404).json({ success: false, message: 'That sound is no longer on the server.' });
  return res.type('audio/flac').sendFile(path.resolve(file));
}
