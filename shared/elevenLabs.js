/**
 * ELEVENLABS (V2.9.88) — voices, sound effects and music, made on the person's
 * OWN ElevenLabs account. The rules only, no network and no browser: what each
 * request looks like, what an answer means, and every problem in plain words.
 * Sent straight from the browser by src/js/components/elevenLabs.js: ElevenLabs
 * accepts that, so a key never reaches BHYND's server.
 */
export const ELEVEN_URL = 'https://api.elevenlabs.io';
export const ELEVEN_KEYS_PAGE = 'https://elevenlabs.io/app/settings/api-keys';

export const MAKE_KINDS = ['voice', 'sfx', 'music'];
export const LIMITS = {
  voice: { chars: 5000 },
  sfx: { chars: 450, min: 0.5, max: 30 },
  music: { chars: 2000, min: 10, max: 300 }
};
export const SPEED = { min: 0.7, max: 1.2 };
const DEFAULT_MODEL = 'eleven_multilingual_v2';
/** The voice to start with: the first of these the account has. */
const BEST_FIRST = ['eleven_v4', 'eleven_v3', DEFAULT_MODEL];

/**
 * NOTES TO THE VOICE: "[whispers]", "[brief pause]", written in the script
 * where they apply. ElevenLabs' v3 and v4 models act on them; the older ones
 * read them out, so a script with notes never goes to one of those.
 */
export const VOICE_NOTES = ['thoughtful', 'excited', 'calm', 'whispers', 'laughs', 'sighs', 'brief pause'];
const NOTE = /\[[^\[\]]*\]/g;
export const hasNotes = (text) => /\[[^\[\]]*[^\s\[\]][^\[\]]*\]/.test(String(text || ''));
export const followsNotes = (model) => /^eleven_v[3-9]/.test(model?.id || '');
/** The model a script is really read by: the chosen one, unless it would read the notes out. Null when none can follow them. */
export function modelFor(text, chosen, models) {
  if (!hasNotes(text) || followsNotes(chosen)) return chosen || null;
  return models.find(followsNotes) || null;
}

const clamp = (v, min, max, fallback) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.min(max, Math.max(min, Number(v))) : fallback);

/** What is wrong with a key as typed, or null. */
export function keyProblem(key) {
  const k = String(key || '').trim();
  if (!k) return 'Paste your ElevenLabs key.';
  if (/\s/.test(k)) return 'The key has a space in it. Copy it again, without spaces.';
  // Anything else could not be sent as a header at all.
  if (!/^[\x21-\x7e]+$/.test(k) || k.length > 300) return 'That does not look like a key. Copy it again from ElevenLabs.';
  return null;
}

/** What is wrong with what was typed, or null. `limit`: the chosen voice model's own. */
export function textProblem(kind, text, limit = LIMITS[kind].chars) {
  const t = String(text || '').trim();
  if (!t) return { voice: 'Type what the voice should say.', sfx: 'Say what it should sound like.', music: 'Say what kind of music.' }[kind];
  if (t.length > limit) return `That is ${t.length - limit} characters too long. ${kind === 'voice' ? 'Make it in two parts.' : 'Say it shorter.'}`;
  return null;
}

/** The request that makes one: { path, body }. */
export function makeRequest(kind, { text, voiceId, modelId, speed, seconds, singing = false }) {
  const words = String(text).trim();
  if (kind === 'voice') {
    const s = clamp(speed, SPEED.min, SPEED.max, 1);
    return {
      path: `/v1/text-to-speech/${encodeURIComponent(voiceId)}/with-timestamps?output_format=mp3_44100_128`,
      body: { text: words, model_id: modelId || DEFAULT_MODEL, ...(s !== 1 ? { voice_settings: { speed: s } } : {}) }
    };
  }
  if (kind === 'sfx') {
    const d = clamp(seconds, LIMITS.sfx.min, LIMITS.sfx.max, null);
    return { path: '/v1/sound-generation?output_format=mp3_44100_128', body: { text: words, ...(d ? { duration_seconds: d } : {}) } };
  }
  return {
    path: '/v1/music?output_format=mp3_44100_128',
    body: { prompt: words, music_length_ms: Math.round(clamp(seconds, LIMITS.music.min, LIMITS.music.max, 30) * 1000), force_instrumental: !singing }
  };
}

/** The voices of an account, as the picker shows them. */
export function readVoices(json) {
  return (Array.isArray(json?.voices) ? json.voices : []).filter((v) => v?.voice_id && v.name).map((v) => ({
    id: v.voice_id,
    name: String(v.name),
    about: ['accent', 'gender', 'age'].map((k) => v.labels?.[k]).filter(Boolean).map((x) => String(x).replace(/_/g, ' ')).join(', '),
    sample: /^https:\/\//.test(v.preview_url || '') ? v.preview_url : null
  }));
}

/** The voice models a key can use, with what a letter costs on each (credits), the best to start with first. */
export function readModels(json) {
  const list = (Array.isArray(json) ? json : []).filter((m) => m?.model_id && m.can_do_text_to_speech).map((m) => ({
    id: m.model_id,
    name: String(m.name || m.model_id),
    cost: Number.isFinite(m.model_rates?.character_cost_multiplier) ? m.model_rates.character_cost_multiplier : null,
    limit: Number(m.maximum_text_length_per_request) > 0 ? Number(m.maximum_text_length_per_request) : LIMITS.voice.chars
  }));
  const rank = (m) => (BEST_FIRST.indexOf(m.id) + 1) || 99;
  return list.sort((a, b) => rank(a) - rank(b));
}

/** { left, total, free } from the account, or null when the key may not read it. */
export function readCredits(json) {
  const total = Number(json?.character_limit); const used = Number(json?.character_count);
  if (!Number.isFinite(total) || !Number.isFinite(used)) return null;
  return { left: Math.max(0, total - used), total, free: json.tier === 'free' };
}

/**
 * What is left after making something, and about what it used. ElevenLabs
 * counts late (minutes, sometimes): until it does, the known price is taken off.
 */
export function creditsAfter(before, now, cost) {
  if (!before || !now) return { credits: now || before || null, spent: cost };
  const counted = before.left - now.left;
  if (counted > 0) return { credits: now, spent: cost ?? counted };
  return { credits: { ...now, left: Math.max(0, before.left - (cost || 0)) }, spent: cost };
}

/** About what a voice-over costs in credits, or null when its model's price is not known. */
export const voiceCost = (text, model) => (model?.cost == null ? null : Math.ceil(String(text || '').trim().length * model.cost));

/** When each word is said, from the times of its letters: [{ word, start, end }] in seconds of the recording. Notes to the voice are not words. */
export function wordsFromLetters(alignment) {
  const { characters: chars, character_start_times_seconds: starts, character_end_times_seconds: ends } = alignment || {};
  if (!Array.isArray(chars) || !Array.isArray(starts) || !Array.isArray(ends)) return [];
  const words = []; let now = null;
  // Letter by letter, so the places inside a note are known by their number here.
  const noted = new Set(); let open = -1;
  chars.forEach((c, i) => {
    if (c === '[') open = i;
    else if (c === ']' && open >= 0) { for (let k = open; k <= i; k++) noted.add(k); open = -1; }
  });
  chars.forEach((c, i) => {
    if (noted.has(i) || /^\s*$/.test(c) || !Number.isFinite(starts[i]) || !Number.isFinite(ends[i])) { now = null; return; }
    if (!now) { now = { word: '', start: starts[i], end: ends[i] }; words.push(now); }
    now.word += c; now.end = Math.max(now.end, ends[i]);
  });
  return words;
}

/** A short name for what was made: its first words, safe as a file name. */
export function nameFor(kind, text) {
  const clean = String(text).replace(NOTE, ' ').replace(/[\\/:*?"<>|[\]\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  const cut = clean.length > 36 ? `${clean.slice(0, 36).replace(/\s+\S*$/, '')}…` : clean;
  return `${{ voice: 'Voice', sfx: 'Sound', music: 'Music' }[kind]} - ${cut || 'made'}`;
}

/** A refusal from ElevenLabs, in plain words: what happened and what to do. */
export function elevenError(status, json) {
  const d = json?.detail;
  const code = [d?.status, d?.code].filter((x) => typeof x === 'string').join(' ');
  const said = typeof d === 'string' ? d : typeof d?.message === 'string' ? d.message : Array.isArray(d) && typeof d[0]?.msg === 'string' ? d[0].msg : '';
  if (/missing_permissions/.test(code)) return 'This key is not allowed to do that. In ElevenLabs, edit the key and switch on access for Text to Speech, Sound Effects, Music Generation and Voices (read).';
  if (/quota|insufficient_credits/.test(code)) return 'Your ElevenLabs account does not have enough credits left for this. Make it shorter, or add credits there.';
  if (/paid_plan|subscription_required|only_for/.test(code) || status === 402) return 'Your ElevenLabs plan does not include this. Pick another voice or model, or change the plan there.';
  if (/voice_not_found|voice_does_not_exist/.test(code)) return 'That voice is not in your ElevenLabs account any more. Pick another one.';
  if (/unusual_activity/.test(code)) return 'ElevenLabs has blocked this account for unusual activity. Sign in there to see why.';
  if (/invalid_api_key|needs_authorization/.test(code) || status === 401) return 'ElevenLabs does not accept this key. Copy it again, or make a new one.';
  if (status === 429) return 'ElevenLabs is busy, or you have several things being made at once. Wait a moment and try again.';
  if (status >= 500) return 'ElevenLabs is not answering properly right now. Try again in a moment.';
  return said ? `ElevenLabs said: ${said.slice(0, 200)}` : 'ElevenLabs could not make this. Change the words and try again.';
}
