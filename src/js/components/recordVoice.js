/**
 * TALK INTO THE APP (V2.9.139): the video plays, silent, from the playhead while
 * the mic records, and what was said lands on the Audio lane at that very moment.
 * The recording starts a moment before the picture does; that head is measured
 * and trimmed, so a word said on a frame stays on it.
 *
 * Shown by src/components/RecordingBar.jsx from start to finish, whatever panel
 * is open. The recording is uploaded and kept with the project like any sound.
 */
import { create } from 'zustand';
import { appState } from '../state.js';
import { getTimelineDuration, getTimelineTime, seekTimeline } from '../timelineClock.js';
import { setQuiet } from './audioEngine.js';
import { importAudioAsset } from './audioImport.js';
import { addAudioTrack, removeAudioTrack, getAudioTrack } from './audioTimeline.js';

export const useRecordStore = create(() => ({
  /** 'idle' | 'asking' | 'countdown' | 'recording' | 'saving' | 'done' | 'error' */
  status: 'idle', count: 3, seconds: 0, level: 0, error: null, trackId: null
}));
const set = (p) => useRecordStore.setState(p);
const player = () => document.getElementById('preview-video');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let run = null;

/** What the browser records in, best first: Chrome and Firefox WebM, Safari MP4. */
const TYPES = [['audio/webm;codecs=opus', 'webm'], ['audio/mp4', 'm4a'], ['audio/ogg;codecs=opus', 'ogg'], ['audio/webm', 'webm']];
export const canRecord = () => typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

function micProblem(err) {
  if (err?.name === 'NotAllowedError' || err?.name === 'SecurityError') return 'The microphone is switched off for this site. Allow it in your browser\'s settings for this page (the icon beside the address), then try again.';
  if (err?.name === 'NotFoundError' || err?.name === 'OverconstrainedError') return 'No microphone was found. Plug one in, or use your phone.';
  if (err?.name === 'NotReadableError') return 'Another app is using the microphone. Close it, then try again.';
  return 'The microphone could not be started. Please try again.';
}

function end(me) {
  clearInterval(me.timer);
  me.stream?.getTracks().forEach((t) => t.stop());
  me.meter?.close().catch(() => {});
  player()?.pause();
  setQuiet(false);
  if (run === me) run = null;
}

/** How loud the mic is now (0..1), so the person sees it hears them. */
function meterOf(me) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)(); const look = ctx.createAnalyser(); look.fftSize = 1024;
    ctx.createMediaStreamSource(me.stream).connect(look); me.meter = ctx; const data = new Float32Array(look.fftSize);
    return () => { look.getFloatTimeDomainData(data); let sum = 0; for (const v of data) sum += v * v; return Math.min(1, Math.sqrt(sum / data.length) * 6); };
  } catch { return () => 0; }
}

/** Starts from a tap. `at`: where on the timeline; the playhead by default. */
export async function startRecording({ at = null } = {}) {
  if (run) return;
  const v = player(); const length = getTimelineDuration();
  if (!v || !(length > 0)) return;
  const me = { chunks: [], stopped: false, dropped: false }; run = me;
  const from = at ?? getTimelineTime(); me.at = from > length - 0.3 ? 0 : from;
  v.pause();
  set({ status: 'asking', count: 3, seconds: 0, level: 0, error: null, trackId: null });
  try {
    if (!canRecord()) throw Object.assign(new Error('none'), { plain: 'This browser cannot record. Open the app in Chrome or Safari, up to date.' });
    me.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    if (run !== me) { me.stream.getTracks().forEach((t) => t.stop()); return; }
    seekTimeline(me.at);
    setQuiet(true);
    const loud = meterOf(me);
    for (let n = 3; n > 0; n -= 1) { set({ status: 'countdown', count: n }); await wait(800); if (run !== me) return; }
    const [type, ext] = TYPES.find(([t]) => MediaRecorder.isTypeSupported(t)) || ['', 'webm'];
    me.ext = ext;
    const rec = new MediaRecorder(me.stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 160000 }); me.rec = rec;
    rec.ondataavailable = (e) => { if (e.data?.size) me.chunks.push(e.data); };
    rec.onstop = () => finish(me);
    // The mic pulled out: what was said so far is kept.
    me.stream.getAudioTracks()[0].onended = () => stopRecording();
    await new Promise((ok, no) => { rec.onstart = ok; rec.onerror = (e) => no(e.error || new Error('recorder')); rec.start(1000); setTimeout(ok, 1500); });
    if (run !== me) return;
    const began = performance.now(); me.head = 0;
    const rolling = () => { me.head = (performance.now() - began) / 1000; v.removeEventListener('playing', rolling); };
    v.addEventListener('playing', rolling);
    set({ status: 'recording' });
    await v.play().catch(() => {});
    me.timer = setInterval(() => {
      const t = getTimelineTime();
      set({ seconds: (performance.now() - began) / 1000 - me.head, level: loud() });
      // The end of the video is the end of the recording: a word after it would never be heard.
      if (v.ended || (v.paused && t >= length - 0.1)) stopRecording();
    }, 60);
  } catch (err) {
    if (run !== me) return;
    console.warn('[Record]', err);
    end(me);
    set({ status: 'error', error: err.plain || micProblem(err) });
  }
}

/** Finished talking: keep it. */
export function stopRecording() {
  const me = run;
  if (!me || me.stopped || me.rec?.state !== 'recording') return;
  me.stopped = true;
  set({ status: 'saving', level: 0 });
  me.rec.stop();
}

/** Stops without keeping anything. */
export function cancelRecording() {
  const me = run;
  if (me) {
    me.dropped = true;
    if (me.rec?.state === 'recording') me.rec.stop();
    end(me); seekTimeline(me.at ?? 0);
  }
  set({ status: 'idle', error: null, trackId: null });
}

async function finish(me) {
  if (me.dropped) return;
  end(me); seekTimeline(me.at);
  const project = appState.baseName;
  try {
    const type = (me.rec.mimeType || 'audio/webm').split(';')[0];
    const n = (appState.audioTracks || []).filter((t) => t.recorded).length + 1;
    const file = new File([new Blob(me.chunks, { type })], `My voice ${n}.${me.ext}`, { type });
    if (!file.size) throw new Error('Nothing was recorded. Check your microphone, then try again.');
    const asset = await importAudioAsset(file);
    if (appState.baseName !== project) return;
    if (asset.duration != null && asset.duration - me.head < 0.2) throw new Error('That was too short to keep. Press Record and talk.');
    const track = addAudioTrack({ ...asset, name: `My voice ${n}` }, { startTime: me.at, trimStart: me.head, volume: 1, recorded: true });
    set({ status: 'done', trackId: track.id, seconds: (asset.duration ?? me.head) - me.head });
  } catch (err) {
    console.error('[Record]', err);
    set({ status: 'error', error: err instanceof TypeError ? "Your recording could not be sent. Check your connection, then try again." : err.message });
  }
}

/** Not that one: it comes off the timeline and the mic starts again at the same place. */
export function recordAgain() {
  const { trackId } = useRecordStore.getState(); const track = trackId && getAudioTrack(trackId);
  if (track) removeAudioTrack(trackId);
  startRecording({ at: track?.startTime ?? null });
}
export function listenBack() {
  const track = getAudioTrack(useRecordStore.getState().trackId);
  if (!track) return;
  seekTimeline(track.startTime); player()?.play().catch(() => {});
}
export const keepRecording = () => { player()?.pause(); set({ status: 'idle', trackId: null, error: null }); };
