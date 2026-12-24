/**
 * THE FREE SOUND LIBRARY (V2.9.56): the rules for searching Openverse
 * (api.openverse.org), an open catalogue of freely licensed media. Only its
 * Freesound recordings are searched: its other audio is music, and millions
 * of clips of people pronouncing words.
 *
 * Openverse allows a few searches a day without a key and many with a free
 * one, so the server searches with BHYND's key when it has one
 * (backend/controllers/freeSoundController.js), remembering the answers; the
 * page asks Openverse itself only when it does not.
 *
 * Only PUBLIC DOMAIN sounds (CC0 and the public domain mark) are ever shown:
 * they may go in a paid video with no credit. "Free" sounds under the other
 * licences need a credit in every post, or forbid making money, and nobody
 * remembers which of forty sounds in a video was which.
 *
 * Pure and shared: the page builds the search and reads the answer with it,
 * and the server uses the same list of file hosts.
 */
export const FREE_SOUND_API = 'https://api.openverse.org/v1/audio/';
export const FREE_SOUND_LICENSES = ['cc0', 'pdm'];
/** Longer than this is a recording or music, not a sound effect. */
export const FREE_SOUND_MAX_SECONDS = 15;
/** Where the files themselves live. The server fetches from nowhere else. */
export const FREE_SOUND_FILE_HOSTS = ['cdn.freesound.org'];

export function freeSoundSearchUrl(query, page = 1) {
  const params = new URLSearchParams({
    q: String(query || '').trim().slice(0, 100),
    license: FREE_SOUND_LICENSES.join(','),
    source: 'freesound',
    length: 'shortest',
    page_size: '20',
    page: String(Math.max(1, Math.floor(page) || 1))
  });
  return `${FREE_SOUND_API}?${params}`;
}

/** Whether the server may fetch a sound from this address. */
export function isFreeSoundFile(address) {
  try {
    const url = new URL(address);
    return url.protocol === 'https:' && !url.port && !url.username && !url.password && FREE_SOUND_FILE_HOSTS.includes(url.hostname);
  } catch {
    return false;
  }
}

const httpsOnly = (value) => (typeof value === 'string' && /^https?:\/\//.test(value) ? value : null);

/** Openverse's answer as `[{ id, name, by, seconds, file, page }]`: only what can really be used. */
export function readFreeSounds(answer) {
  const seen = new Set();
  return (Array.isArray(answer?.results) ? answer.results : []).map((r) => {
    if (!r || typeof r.id !== 'string' || !FREE_SOUND_LICENSES.includes(r.license) || !isFreeSoundFile(r.url)) return null;
    const seconds = Number(r.duration) > 0 ? Number(r.duration) / 1000 : null; // given in milliseconds
    if (seconds != null && seconds > FREE_SOUND_MAX_SECONDS) return null;
    if (seen.has(r.url)) return null;
    seen.add(r.url);
    const name = String(r.title || 'Sound').replace(/\.(wav|mp3|ogg|flac|aiff?|m4a)$/i, '').replace(/[_\s]+/g, ' ').trim().slice(0, 80);
    // What the uploader tagged it with: the automatic choice reads these with
    // the name (V2.9.57), since a title alone is often a file name.
    const tags = (Array.isArray(r.tags) ? r.tags : [])
      .map((t) => String(t?.name ?? t ?? '').toLowerCase().replace(/[^\p{L}\p{N} -]+/gu, ' ').trim().slice(0, 30))
      .filter((t, i, all) => t && all.indexOf(t) === i)
      .slice(0, 8);
    return { id: r.id, name: name || 'Sound', by: String(r.creator || '').slice(0, 60), seconds, file: r.url, page: httpsOnly(r.foreign_landing_url), tags };
  }).filter(Boolean);
}

// Words that name nothing you could hear.
const SILENT_WORDS = new Set(('a an and are as at be been but by can could did do does for from get go going gonna got had has have he her here him his how i if in into is it its just know let like '
  + 'make me more my no not now of on one or our out over really right she should so some than that the their them then there these they thing things this those to too up us use very was we well were what when where '
  + 'which who why will with would you your yeah okay also about because actually basically literally want need every all any going been being im ive dont cant thats its youre lets').split(' '));

/** The words worth searching a sound for, in the order said, each once. */
export function soundWords(words, max = 6) {
  const out = [];
  for (const w of words || []) {
    const text = String(w?.word ?? w?.text ?? w ?? '').toLowerCase().replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (text.length < 3 || /^\d+$/.test(text) || SILENT_WORDS.has(text) || out.includes(text)) continue;
    out.push(text);
    if (out.length >= max) break;
  }
  return out;
}

/** The loudness (dBFS, loudest 0.1 s) a found sound is brought to: under speech, like BHYND's own. */
const TARGET_DB = -24;

/**
 * Where a found sound really starts and how loud to play it. These are other
 * people's recordings: some open with a second of silence, which would put
 * the sound a second late, and some are ten times louder than others.
 */
export function fitFreeSound(samples, sampleRate) {
  if (!samples?.length || !(sampleRate > 0)) return { trimStart: 0, volume: 0.5 };
  let peak = 0;
  for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]));
  if (!(peak > 0)) return { trimStart: 0, volume: 0.5 };
  let first = 0;
  while (first < samples.length && Math.abs(samples[first]) < peak * 0.03) first++;
  const size = Math.max(1, Math.round(sampleRate * 0.1));
  let loudest = 0;
  for (let from = first; from < samples.length; from += size) {
    let sum = 0;
    const to = Math.min(samples.length, from + size);
    for (let i = from; i < to; i++) sum += samples[i] * samples[i];
    loudest = Math.max(loudest, sum / size);
  }
  const db = 10 * Math.log10(loudest);
  const volume = Math.min(1, Math.max(0.05, 10 ** ((TARGET_DB - db) / 20)));
  return { trimStart: Math.max(0, first / sampleRate - 0.005), volume: Math.round(volume * 100) / 100 };
}
