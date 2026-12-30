/**
 * Making a voice, a sound effect or music on the person's own ElevenLabs
 * account (V2.9.88, rules in shared/elevenLabs.js). Requests go straight from
 * this browser to ElevenLabs. What comes back is brought into Media like any
 * file of your own (mediaLibrary.js) BEFORE it is placed: it was paid for, so
 * it is never lost, and it is saved and exported like an imported sound.
 */
import { ELEVEN_URL, makeRequest, creditsAfter, voiceCost, readVoices, readModels, readCredits, readRates, costOfNewest, withRates, asSaid, asWritten, wordsFromLetters, nameFor, elevenError } from '../../../shared/elevenLabs.js';
import { useElevenLabsStore } from '../../store/elevenLabsStore.js';
import { registerUserSound, userSoundId } from '../../../shared/soundRegistry.js';
import { audioUrlFor, importMediaFiles } from './mediaLibrary.js';
import { addAudioTrack, selectClip } from './audioTimeline.js';
import { fitOf } from './freeSounds.js';

const TIMEOUT_MS = 240000; // a long piece of music takes a while

/** One request. The Response, or an Error whose message can be shown (`aborted` when stopped by the person). */
async function ask(path, { key, body = null, signal = null } = {}) {
  // By hand: AbortSignal.any is missing on older iPhones. Reading the answer stays stoppable too.
  const controller = new AbortController();
  let late = false;
  const timer = setTimeout(() => { late = true; controller.abort(); }, TIMEOUT_MS);
  if (signal?.aborted) controller.abort();
  signal?.addEventListener('abort', () => controller.abort(), { once: true });
  let response;
  try {
    response = await fetch(`${ELEVEN_URL}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { 'xi-api-key': key, ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: controller.signal,
      credentials: 'omit', referrerPolicy: 'no-referrer'
    });
  } catch {
    if (signal?.aborted) throw Object.assign(new Error('Stopped.'), { aborted: true });
    throw new Error(late ? 'ElevenLabs took too long to answer. Try something shorter.' : 'ElevenLabs could not be reached. Check your connection and try again.');
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) throw Object.assign(new Error(elevenError(response.status, await response.json().catch(() => null))), { status: response.status });
  return response;
}

/** The credits left now; a key that may not read them is still a good key. */
async function readCreditsNow(key) {
  return readCredits(await ask('/v1/user/subscription', { key }).then((r) => r.json()).catch(() => null));
}

/** The account's latest voices, for what they really cost; null when the key may not read them. */
const readLatest = (key, count) => ask(`/v1/history?page_size=${count}`, { key }).then((r) => r.json()).catch(() => null);

let connecting = 0;
/** Tries the key and loads the account's voices, models and credits. Throws what is wrong. */
export async function connectElevenLabs(typed) {
  const key = typed.trim();
  const mine = ++connecting;
  const voices = [];
  let next = null;
  // An account's voices come a hundred at a time.
  for (let page = 0; page < 5; page++) {
    const json = await (await ask(`/v2/voices?page_size=100&include_total_count=false${next ? `&next_page_token=${encodeURIComponent(next)}` : ''}`, { key })).json();
    voices.push(...readVoices(json));
    next = json.has_more ? json.next_page_token : null;
    if (!next) break;
  }
  const [listed, latest, credits] = await Promise.all([
    ask('/v1/models', { key }).then((r) => r.json()).then(readModels).catch(() => []),
    readLatest(key, 30),
    readCreditsNow(key)
  ]);
  if (mine !== connecting) return;
  const models = withRates(listed, readRates(latest));
  const s = useElevenLabsStore.getState();
  s.set({
    key, voices, models, credits, connected: true,
    voiceId: voices.some((v) => v.id === s.voiceId) ? s.voiceId : voices[0]?.id || '',
    modelId: models.some((m) => m.id === s.modelId) ? s.modelId : models[0]?.id || ''
  });
}

/** Forgets the key here, on this device too. */
export function disconnectElevenLabs() {
  connecting += 1;
  useElevenLabsStore.getState().forget();
}

function bytesOf(base64) {
  const raw = atob(base64); const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Makes one and brings it into Media. Returns { item, spent }: about the credits used, or null when not known. */
export async function makeWithElevenLabs(kind, settings, { signal } = {}) {
  const store = useElevenLabsStore.getState();
  const { key, credits: before } = store;
  // Names go out the way they are said, and come back the way they are written.
  const said = kind === 'voice' ? asSaid(settings.text, store.sayAs) : { text: settings.text, spans: [] };
  const { path, body } = makeRequest(kind, { ...settings, text: said.text });
  const response = await ask(path, { key, body, signal });
  let bytes; let voiceWords = null;
  try {
    if (kind === 'voice') {
      const json = await response.json();
      bytes = bytesOf(json.audio_base64);
      voiceWords = wordsFromLetters(asWritten(json.alignment, said.spans));
    } else bytes = await response.arrayBuffer();
  } catch {
    if (signal?.aborted) throw Object.assign(new Error('Stopped.'), { aborted: true });
    bytes = null;
  }
  if (!bytes?.byteLength) throw new Error('What ElevenLabs sent could not be read. Try again.');
  const file = new File([bytes], `${nameFor(kind, settings.text)}.mp3`, { type: 'audio/mpeg' });
  // Its words and their times are kept with it: they cost credits to get again.
  const details = { role: kind === 'sfx' ? 'sfx' : 'music', madeWith: 'elevenlabs', ...(voiceWords?.length ? { voiceWords } : {}) };
  const [item] = await importMediaFiles([file], { details });
  const [now, latest] = await Promise.all([readCreditsNow(key), kind === 'voice' ? readLatest(key, 1) : null]);
  const cost = kind === 'voice' ? costOfNewest(latest, { text: body.text, modelId: body.model_id }) ?? voiceCost(body.text, store.models.find((m) => m.id === settings.modelId)) : null;
  const { credits, spent } = creditsAfter(before, now, cost);
  const after = useElevenLabsStore.getState();
  if (after.key === key) store.set({ ...(credits ? { credits } : {}), models: withRates(after.models, readRates(latest)) });
  if (!item) {
    // Paid for, but the server could not take it: handed over as a file rather than lost.
    const url = URL.createObjectURL(file);
    Object.assign(document.createElement('a'), { href: url, download: file.name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    throw new Error('It was made, but could not be added to this project, so it was downloaded instead. Import that file to use it.');
  }
  return { item, spent };
}

/**
 * Puts a voice or music on the Audio lane at the playhead. One Undo. A voice is
 * what people came to hear, so it plays in full, not at the low level music
 * goes under a voice at. Not left selected: the Audio panel would scroll away
 * from what it was just asked.
 */
export async function placeMadeTrack(item, kind) {
  const track = addAudioTrack({ name: item.name, assetId: item.assetId, url: await audioUrlFor(item), duration: item.duration ?? null }, kind === 'voice' ? { volume: 1 } : {});
  selectClip(null);
  return track;
}

/** A made sound effect as the sound library places one: { soundId, volume, trimStart }, levelled like a free sound. */
export async function madeSoundToPlace(item) {
  const url = await audioUrlFor(item);
  registerUserSound({ assetId: item.assetId, name: item.name, duration: item.duration, url });
  return { soundId: userSoundId(item.assetId), ...(await fitOf(url)) };
}
