/**
 * The free sound library in the app (V2.9.56, rules in shared/freeSounds.js):
 * searching it, hearing a sound, and using one. A sound that is used is
 * brought into Media like any file of your own (mediaLibrary.js), so it is
 * saved with the project and exports exactly as it plays.
 */
import { appState } from '../state.js';
import { freeSoundSearchUrl, readFreeSounds, soundWords, fitFreeSound } from '../../../shared/freeSounds.js';
import { registerUserSound, userSoundId } from '../../../shared/soundRegistry.js';
import { audioUrlFor, importMediaFiles, setMediaRole } from './mediaLibrary.js';
import { decodeSound, previewUrl } from './audioEngine.js';
import { getTimelineTime, timelineTimeAt } from '../timelineClock.js';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';
const fileUrl = (sound) => `${API_BASE_URL}/api/sounds/file?url=${encodeURIComponent(sound.file)}`;

const answers = new Map(); // a search already made this visit is not made again
/** Sounds for `query`; throws an Error whose message can be shown. */
export async function searchFreeSounds(query, { signal } = {}) {
  const key = query.trim().toLowerCase();
  if (!key) return [];
  if (answers.has(key)) return answers.get(key);
  const ask = async (url) => {
    try {
      return await fetch(url, { signal });
    } catch (err) {
      if (err.name === 'AbortError') throw err;
      throw new Error('The free library could not be reached. Check your connection and try again.');
    }
  };
  let sounds;
  const ours = await ask(`${API_BASE_URL}/api/sounds/search?q=${encodeURIComponent(key)}`);
  const answer = await ours.json().catch(() => ({}));
  if (answer.sounds) sounds = answer.sounds;
  else if (answer.noKey) {
    const response = await ask(freeSoundSearchUrl(key));
    if (response.status === 429) throw new Error('The free library allows only a few searches a day, and today’s are used up. BHYND’s own sounds are still here.');
    if (!response.ok) throw new Error('The free library is not answering right now. Try again in a moment.');
    sounds = readFreeSounds(await response.json());
  } else throw new Error(answer.message || 'The free library is not answering right now. Try again in a moment.');
  answers.set(key, sounds);
  return sounds;
}

/** What each sound's loudness and silent start come to, once its file is here. */
async function fitOf(url) {
  const buffer = await decodeSound(url).catch(() => null);
  return fitFreeSound(buffer?.getChannelData(0), buffer?.sampleRate);
}

/** Plays one, at the level it would be placed at. Resolves false when its file did not come. */
export async function hearFreeSound(sound) {
  const url = fileUrl(sound);
  if (!(await decodeSound(url))) return false;
  const { volume, trimStart } = await fitOf(url);
  previewUrl(url, volume, trimStart);
  return true;
}

/**
 * Brings a sound into the project. Returns { soundId, volume, trimStart } to
 * place it with, or null when it could not be brought in (already said).
 */
export async function takeFreeSound(sound) {
  const soundName = sound.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Sound';
  let item = (appState.mediaLibrary || []).find((i) => i.freeSoundId === sound.id);
  if (!item) {
    const response = await fetch(fileUrl(sound)).catch(() => null);
    if (!response?.ok) throw new Error('That sound could not be fetched. Try another one.');
    const blob = await response.blob();
    const ext = { 'audio/ogg': 'ogg', 'application/ogg': 'ogg', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/flac': 'flac' }[blob.type] || 'mp3';
    [item] = await importMediaFiles([new File([blob], `${soundName}.${ext}`, { type: blob.type || 'audio/mpeg' })], { details: { freeSoundId: sound.id, role: 'sfx' } });
    if (!item) return null;
  } else if (item.role !== 'sfx') setMediaRole(item, 'sfx');
  const url = await audioUrlFor(item);
  if (!url) throw new Error('That sound is not saved on this device any more. Try another one.');
  registerUserSound({ assetId: item.assetId, name: soundName, duration: item.duration, url });
  return { soundId: userSoundId(item.assetId), ...(await fitOf(url)) };
}

/** Words said near `time` (the playhead by default) that could have a sound: the word itself first. */
export function wordsToSearch(word = null, time = getTimelineTime()) {
  const said = (appState.words || []).map((w) => ({ w, at: word ? w.start - word.start : (timelineTimeAt(w.start) ?? Infinity) - time }));
  const near = said.filter(({ at }) => at > -3 && at < 4).map(({ w }) => w);
  return soundWords(word ? [word, ...near] : near);
}
