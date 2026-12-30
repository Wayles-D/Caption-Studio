/**
 * THE VOICE, MADE BETTER (V2.9.128): what a project keeps about it, and the
 * numbers each look is made from. Three looks — Natural, Rich, Radio — on the
 * video's own voice or on a recording placed on the Audio lane, and, for the
 * video, a separate MIC RECORDING heard in place of the camera's sound.
 *
 * The server makes the sound once (backend/utils/voicePolish.js) and both the
 * preview and the export play that same file, so what is heard while editing
 * is what is exported. Nothing is sent to any other company.
 *
 * ONLY MY VOICE (V2.9.131): before any look, or with none, everything that is
 * not somebody speaking can be taken out (backend/utils/voiceAlone.js).
 *
 * What is kept on the project: videoVoice = { look, mic, alone } or null
 * (`alone` only when it is on).
 *   mic: { assetId, name, offset, drift, nudge }. A moment t of the video is
 *   the moment offset + nudge + t × (1 + drift) of the recording: offset is
 *   negative when the recording started after the camera; drift is how much
 *   faster one device's clock runs than the other's (a few parts in 100,000).
 * An audio track keeps its look, as `voice`, and `voiceAlone`.
 */
export const VOICE_LOOKS = [
  { id: 'natural', label: 'Natural', hint: 'Cleans the voice and evens it out. Still sounds like the room you were in.' },
  { id: 'rich', label: 'Rich', hint: 'Fuller and closer, with every word clear. The one for talking to camera.' },
  { id: 'radio', label: 'Radio', hint: 'Deep, tight and right up front, like a radio host.' }
];
const LOOK_IDS = VOICE_LOOKS.map((l) => l.id);

/**
 * What each look does. `correct`: how much of the way the voice's own balance
 * is moved to a well recorded one's. dB unless said.
 */
export const LOOK_RECIPES = {
  natural: { correct: 0.45, maxBoost: 3, maxCut: 4, warmth: 0.5, presence: 0.5, noise: 8, gate: 0.6, ratio: 2, over: 5, density: 0, loudness: -17 },
  rich: { correct: 0.7, maxBoost: 5, maxCut: 6, warmth: 2, presence: 1.5, noise: 13, gate: 0.42, ratio: 2.8, over: 8, density: 0.12, loudness: -16 },
  radio: { correct: 0.8, maxBoost: 6, maxCut: 7, warmth: 3.5, presence: 2.2, noise: 16, gate: 0.3, ratio: 3.8, over: 11, density: 0.22, loudness: -15 }
};

/** Goes into the name of every file made, so a changed recipe is never mixed up with an old file. */
export const VOICE_RECIPE = 1;

export const MIC_NUDGE_MAX = 0.5; // seconds, either way
export const MIC_ASSET_ID = /^[A-Za-z0-9_-]+\.[A-Za-z0-9]{1,5}$/;

const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** A look's id, or null for none. */
export const voiceLook = (raw) => (LOOK_IDS.includes(raw) ? raw : null);

export function normalizeMic(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.assetId !== 'string' || !MIC_ASSET_ID.test(raw.assetId)) return null;
  return {
    assetId: raw.assetId,
    name: typeof raw.name === 'string' && raw.name ? raw.name.slice(0, 200) : 'Mic recording',
    offset: clamp(num(raw.offset), -86400, 86400),
    drift: clamp(num(raw.drift), -0.002, 0.002),
    nudge: clamp(num(raw.nudge), -MIC_NUDGE_MAX, MIC_NUDGE_MAX)
  };
}

/** The video's voice made safe, or null when nothing is asked for. */
export function normalizeVideoVoice(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const look = voiceLook(raw.look);
  const mic = normalizeMic(raw.mic);
  const alone = raw.alone === true;
  return look || mic || alone ? { look, mic, ...(alone ? { alone } : {}) } : null;
}

/** `{ voice, voiceAlone }` for an audio track, each only when it is asked for. */
export const voiceField = (track) => ({ ...(voiceLook(track?.voice) ? { voice: track.voice } : {}), ...(track?.voiceAlone === true ? { voiceAlone: true } : {}) });

/** What an audio track asks for, { look, alone }, or null. */
export function trackVoice(track) {
  const look = voiceLook(track?.voice);
  const alone = track?.voiceAlone === true;
  return look || alone ? { look, alone } : null;
}

/** What decides the sound of the file made: two the same are the same file. */
export function voiceKey(voice) {
  const v = normalizeVideoVoice(voice);
  if (!v) return '';
  const m = v.mic;
  return [v.look || 'plain', ...(v.alone ? ['alone'] : []), ...(m ? [m.assetId, (m.offset + m.nudge).toFixed(4), m.drift.toFixed(7)] : [])].join('|');
}
