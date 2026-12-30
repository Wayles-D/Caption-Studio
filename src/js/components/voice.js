/**
 * THE VOICE, in the editor (V2.9.128, shared/voicePolish.js): asks the server
 * for the finished sound whenever the project's choice changes, and plays it.
 *
 * The video's voice comes back as the video itself with the finished sound in
 * it, so everything that plays the video (cuts, speed, transitions, the level
 * and tone of each part) works on it unchanged, and the picture and the voice
 * cannot come apart. A recording on the Audio lane comes back as a sound file
 * played in place of the one imported. The export mixes the same files.
 */
import { appState, updateState, subscribe } from '../state.js';
import { ensureServerHasProjectFiles } from '../projectPersistence.js';
import { useVoiceStore } from '../../store/voiceStore.js';
import { normalizeVideoVoice, voiceKey, voiceLook, trackVoice, MIC_NUDGE_MAX } from '../../../shared/voicePolish.js';
import { importAudioAsset } from './audioImport.js';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';
const ASK_AGAIN_MS = 1500;
const SETTLE_MS = 350;
const GIVE_UP_MS = 45 * 60 * 1000;
/** What a phone or a recorder saves, besides the sounds the Audio lane takes. */
export const MIC_ACCEPT = 'audio/*,video/mp4,video/quicktime,.m4a,.mp3,.wav,.aac,.ogg,.opus,.flac,.3gp,.amr,.webm,.mp4,.mov';

const store = useVoiceStore;
const set = (patch) => store.setState(patch);

/** Whether this video is one the server has (the demo is not). */
export const voiceAvailable = () => !!appState.baseName && !appState.uploadedFile?.demo && appState.baseName !== 'demo';
export const getVideoVoice = () => normalizeVideoVoice(appState.videoVoice);

/** Asks until it is done. `live()` false stops asking. */
async function ask(path, body, live) {
  const until = Date.now() + GIVE_UP_MS;
  let restored = false;
  let misses = 0;
  while (live()) {
    let res = null;
    try {
      res = await fetch(`${API_BASE_URL}/api/upload/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    } catch { /* offline for a moment */ }
    if (!live()) return null;
    if (!res) {
      misses += 1;
      if (misses > 5) throw new Error('The server could not be reached.');
    } else {
      const data = await res.json().catch(() => ({}));
      // The server let the video or the recording go: put them back, once.
      if (res.status === 404 && !restored) {
        restored = true;
        if (!data.message) throw new Error('The server is on an older version that cannot do this yet.');
        await ensureServerHasProjectFiles(API_BASE_URL);
        continue;
      }
      if (!res.ok || data.status === 'failed') throw new Error(data.message || 'The voice could not be worked on just now.');
      if (data.status === 'ready') return data;
    }
    if (Date.now() > until) throw new Error('This is taking too long. Try again.');
    await new Promise((r) => { setTimeout(r, ASK_AGAIN_MS); });
  }
  return null;
}

async function download(url) {
  const res = await fetch(`${API_BASE_URL}${url}`);
  if (!res.ok) throw new Error('The finished sound could not be loaded.');
  // A blob: same-origin, as the canvases that read the video need, and it outlives the server's copy.
  return URL.createObjectURL(await res.blob());
}

// --- The video's own voice --------------------------------------------------

let turn = 0;
let timer = null;
let shownFor = null; // baseName + key the playing file was made for
const letGo = (url) => { if (url) setTimeout(() => URL.revokeObjectURL(url), 30000); };

async function refresh() {
  const voice = voiceAvailable() ? getVideoVoice() : null;
  const baseName = appState.baseName;
  const want = voice ? `${baseName}|${voiceKey(voice)}` : null;
  if (want === shownFor && store.getState().status !== 'failed') return;
  const mine = ++turn;
  const old = store.getState().videoUrl;
  if (!want) {
    shownFor = null;
    set({ status: 'off', message: null, videoUrl: null, comparing: false });
    letGo(old);
    return;
  }
  set({ status: 'working', message: null });
  const live = () => mine === turn;
  try {
    const done = await ask('voice', { baseName, voice }, live);
    if (!done) return;
    const url = await download(done.url);
    if (!live()) { URL.revokeObjectURL(url); return; }
    shownFor = want;
    set({ status: 'ready', videoUrl: url, opening: false });
    letGo(old);
  } catch (err) {
    if (!live()) return;
    shownFor = want;
    // As recorded rather than an older choice: what is heard must be what the panel says.
    set({ status: 'failed', message: err.message, videoUrl: null, comparing: false });
    letGo(old);
  }
}
const refreshSoon = () => { clearTimeout(timer); timer = setTimeout(refresh, SETTLE_MS); };

/** Tries again after a failure. */
export function retryVoice() {
  shownFor = null;
  refresh();
  refreshTracks();
}

function write(patch, options) {
  const next = normalizeVideoVoice({ look: null, mic: null, ...getVideoVoice(), ...patch });
  updateState({ videoVoice: next }, options);
}

/** Chooses a look for the video's voice; null = as recorded. */
export const setVoiceLook = (look) => write({ look: voiceLook(look) });
/** Takes out everything that is not the voice, or leaves it. */
export const setVoiceAlone = (alone) => write({ alone: !!alone });
/** Plays it as recorded for a moment, or back. */
export const setVoiceComparing = (comparing) => set({ comparing: !!comparing });

// --- A separate mic recording -----------------------------------------------

/** What the person is told, or null when it went well. */
export async function addMicRecording(file) {
  if (!voiceAvailable()) return 'Add your video first, then its mic recording.';
  if (store.getState().micStep) return null;
  const baseName = appState.baseName;
  const live = () => appState.baseName === baseName;
  set({ micStep: 'sending' });
  try {
    await ensureServerHasProjectFiles(API_BASE_URL);
    const asset = await importAudioAsset(file);
    URL.revokeObjectURL(asset.url);
    set({ micStep: 'matching' });
    const found = await ask('voice/sync', { baseName, assetId: asset.assetId }, live);
    if (!found) return null;
    if (!found.sure) return 'That recording does not sound like this video, so it was not used. Check it is the one made at the same time.';
    write({ mic: { assetId: asset.assetId, name: file.name, offset: found.offset, drift: found.drift, nudge: 0 } });
    return null;
  } catch (err) {
    return err.message;
  } finally {
    set({ micStep: null });
  }
}

export const removeMicRecording = () => write({ mic: null });

/** Moves the mic recording by hand: seconds, + is later. */
export function nudgeMic(seconds, options) {
  const mic = getVideoVoice()?.mic;
  if (mic) write({ mic: { ...mic, nudge: Math.max(-MIC_NUDGE_MAX, Math.min(MIC_NUDGE_MAX, -seconds)) } }, options);
}

// --- Recordings on the Audio lane -------------------------------------------

const trackKey = (track) => {
  const want = track?.assetId ? trackVoice(track) : null;
  return want ? `${track.assetId}|${want.look || 'plain'}${want.alone ? '|alone' : ''}` : null;
};
const setTrack = (key, state) => set({ tracks: { ...store.getState().tracks, [key]: state } });

/** The file to play for a track: its finished sound once made, else as imported. */
export function trackPlayUrl(track) {
  const key = trackKey(track);
  return (key && store.getState().tracks[key]?.url) || track.url;
}
/** 'working' | 'ready' | 'failed' | null for a track. */
export const trackVoiceStatus = (tracks, track) => tracks[trackKey(track)]?.status || null;

function refreshTracks() {
  (appState.audioTracks || []).forEach((track) => {
    const key = trackKey(track);
    if (!key || ['working', 'ready'].includes(store.getState().tracks[key]?.status)) return;
    if (store.getState().tracks[key]?.status === 'failed' && Date.now() - store.getState().tracks[key].at < 5000) return;
    setTrack(key, { status: 'working' });
    const wanted = () => (appState.audioTracks || []).some((t) => trackKey(t) === key);
    ask('voice/track', { assetId: track.assetId, look: track.voice || null, alone: !!track.voiceAlone }, wanted)
      .then((done) => (done ? download(done.url) : null))
      .then((url) => setTrack(key, url ? { status: 'ready', url } : undefined))
      .catch((err) => setTrack(key, { status: 'failed', message: err.message, at: Date.now() }));
  });
}

let started = false;
export function initVoice() {
  if (started) return;
  started = true;
  subscribe('baseName', () => {
    // Another video: nothing of the last one's is played for a moment.
    turn += 1;
    shownFor = null;
    letGo(store.getState().videoUrl);
    set({ status: 'off', message: null, videoUrl: null, comparing: false, opening: true });
    refreshSoon();
  });
  subscribe('videoVoice', refreshSoon);
  subscribe('audioTracks', refreshTracks);
  refreshSoon();
  refreshTracks();
}
