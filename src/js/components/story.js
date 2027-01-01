/**
 * MAKE A STORY (V2.9.91): a script, a voice and some pictures become the first
 * version of a whole video, made only of things the editor has anyway: a voice
 * on the Audio lane, a motion per scene that follows it, whooshes on the SFX
 * lane. So everything in it can be changed like anything else.
 * The planning is shared/story.js; the window, src/components/StorySheet.jsx.
 */
import { create } from 'zustand';
import { appState, updateState, asOneUndo, captureDocument, commitAsOneUndo } from '../state.js';
import { getMediaItems, audioUrlFor, roleOf } from './mediaLibrary.js';
import { makeWithElevenLabs } from './elevenLabs.js';
import { useElevenLabsStore } from '../../store/elevenLabsStore.js';
import { modelFor } from '../../../shared/elevenLabs.js';
import { createAudioTrack, createSoundEvent } from '../../../shared/audioTimeline.js';
import { normalizeMotionLayer, prepareMotionLayer, motionPictureSource, MOTION_RECIPES } from '../../../shared/motionLayer.js';
import { motionGlyphs, selectMotionLayer } from './motionLayers.js';
import { removeTimelineStretch } from './videoEditing.js';
import { getTimelineDuration, seekTimeline } from '../timelineClock.js';
import { refreshVoiceFollow } from './voiceFollow.js';
import { scriptWords, readingTimes, timesFromVoice, timesFromPauses, speechSpans, planStory, storyScenes } from '../../../shared/story.js';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';
/** Marks what a story made, so making it again replaces it and nothing else. */
const MARK = 'story_';

const FRESH = { open: false, step: 'tell', script: '', voice: '', music: '', pictures: [], logo: '', ending: '', style: 'collage', look: 'gallery', whooshes: true, plan: [], busy: null, problem: null };
export const useStory = create(() => ({ ...FRESH }));
const { getState: get, setState: set } = useStory;

export const ELEVEN = 'eleven';
export const SHAPES = [{ id: 'wide', label: 'Wide', ratio: '16:9', width: 1920, height: 1080 }, { id: 'tall', label: 'Tall', ratio: '9:16', width: 1080, height: 1920 }, { id: 'square', label: 'Square', ratio: '1:1', width: 1080, height: 1080 }];

/** An empty canvas as a file, for a project with no video of its own. */
export async function blankCanvasFile({ width, height }, seconds) {
  const response = await fetch(`${API_BASE_URL}/api/upload/blank`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ width, height, seconds }) }).catch(() => null);
  if (!response?.ok) throw new Error((await response?.json().catch(() => null))?.error || 'The empty canvas could not be made. Check your connection and try again.');
  // `blank`: ours, and light enough to play as it is, so no smoother copy is made.
  return Object.assign(new File([await response.blob()], 'Empty canvas.mp4', { type: 'video/mp4' }), { blank: true });
}

/** Opens the window. A new project starts clean; otherwise what was typed is still there. */
export function openStory({ fresh = false } = {}) {
  set({ ...(fresh ? FRESH : {}), open: true, busy: null, problem: null });
  if (!get().voice) { const said = voicesInMedia()[0]; set({ voice: said ? said.assetId : useElevenLabsStore.getState().connected ? ELEVEN : 'none' }); }
}
export function closeStory() { if (!get().busy) set({ open: false }); }

/** Recordings that could be the voice (not short sound effects). */
export const voicesInMedia = () => getMediaItems().filter((i) => i.kind === 'audio' && roleOf(i) === 'music').sort((a, b) => (b.voiceWords ? 1 : 0) - (a.voiceWords ? 1 : 0));

export function toggleStoryPicture(assetId) {
  set((s) => ({ pictures: s.pictures.includes(assetId) ? s.pictures.filter((x) => x !== assetId) : [...s.pictures, assetId] }));
}
export function editScene(index, patch) { set((s) => ({ plan: s.plan.map((b, i) => (i === index ? { ...b, ...patch } : b)) })); }

const itemOf = (assetId) => getMediaItems().find((i) => i.assetId === assetId);

/** When each word of the script is said in a recording: its own words if it has them, else from its pauses. */
async function timesIn(item, words) {
  if (item.voiceWords?.length) { const times = timesFromVoice(words, item.voiceWords); if (times) return times; throw new Error('That voice says something else than this script. Pick another voice, or paste what it says.'); }
  const url = await audioUrlFor(item);
  if (!url) throw new Error(`"${item.name}" is not saved on this device. Import it again to use it here.`);
  const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const sound = await new Offline(1, 1, 22050).decodeAudioData(await (await fetch(url)).arrayBuffer());
  const data = sound.getChannelData(0); const step = 0.02; const size = Math.round(sound.sampleRate * step); const levels = [];
  for (let i = 0; i + size <= data.length; i += size) { let s = 0; for (let j = i; j < i + size; j++) s += data[j] * data[j]; levels.push(Math.sqrt(s / size)); }
  const times = timesFromPauses(words, speechSpans(levels, step));
  if (!times) throw new Error('No one can be heard speaking in that recording. Pick another one.');
  return times;
}

/** Step one: makes the voice if asked, then works out the scenes. */
export async function planTheStory() {
  const { script, voice, pictures, busy } = get();
  if (busy) return;
  const own = voice !== ELEVEN && voice !== 'none' ? itemOf(voice) : null;
  let words = scriptWords(script);
  if (!words.length && own?.voiceWords?.length) words = scriptWords(own.voiceWords.map((w) => w.word).join(' '));
  if (words.length < 3) { set({ problem: 'Paste or type your script first: a few sentences are enough.' }); return; }
  set({ busy: voice === ELEVEN ? 'Making the voice. It can take a minute…' : 'Listening for each word…', problem: null });
  try {
    let item = own;
    if (voice === ELEVEN) {
      const s = useElevenLabsStore.getState(); const chosen = s.models.find((m) => m.id === s.modelId); const model = modelFor(script, chosen, s.models);
      if (!s.connected) throw new Error('Connect your ElevenLabs account first, or pick another voice.');
      if (chosen && !model) throw new Error('None of your voice models can follow notes in [brackets]. Take the notes out.');
      ({ item } = await makeWithElevenLabs('voice', { text: script, voiceId: s.voiceId, modelId: model?.id, speed: s.speed, steady: s.steady }));
      // Made and paid for: planning again uses this one, it is not made twice.
      set({ voice: item.assetId });
    }
    const times = item ? await timesIn(item, words) : readingTimes(words);
    if (item && !item.voiceWords?.length) updateState({ mediaLibrary: (appState.mediaLibrary || []).map((i) => (i.assetId === item.assetId ? { ...i, voiceWords: words.map((w, k) => ({ word: w.word, start: Math.round(times[k].t * 1000) / 1000, end: Math.round(times[k].e * 1000) / 1000 })) } : i)) }, { recordHistory: false });
    const chosen = pictures.map(itemOf).filter(Boolean).filter((p) => p.assetId !== get().logo);
    set({ step: 'check', busy: null, heard: item ? words.map((w, k) => ({ w: w.word, t: times[k].t, e: times[k].e })) : [], plan: planStory({ words, times, pictures: chosen, style: get().style }) });
  } catch (err) { set({ busy: null, problem: err?.message || 'That did not work. Please try again.' }); }
}

/** Step two: puts it all on the timeline, as one Undo. */
export async function buildTheStory({ trim = false } = {}) {
  const { plan, heard, voice, music, look, style, ending, logo, whooshes, busy } = get();
  if (busy || !plan.length) return;
  set({ busy: 'Building your scenes…', problem: null });
  try {
    const total = getTimelineDuration();
    const scenes = storyScenes(plan, { heard, look, style, ending, logo: logo ? itemOf(logo) : null, source: (item) => motionPictureSource(item.assetId) });
    const fits = scenes.filter((s) => s.start < total - 0.2).map((s) => ({ ...s, end: Math.min(s.end, total) }));
    const layers = fits.map((s, i) => normalizeMotionLayer({ id: `${MARK}${Date.now().toString(36)}_${i}`, recipe: s.recipe, params: s.params, start: s.start, end: s.end, follow: true, heard: [] }));
    const end = layers[layers.length - 1].end; const mine = (x) => String(x.id).startsWith(MARK);
    const said = voice !== 'none' && voice !== ELEVEN ? itemOf(voice) : null; const bed = music ? itemOf(music) : null; const tracks = [];
    if (said) tracks.push(createAudioTrack({ name: said.name, assetId: said.assetId, url: await audioUrlFor(said), duration: said.duration ?? null }, { id: `${MARK}voice`, volume: 1 }));
    if (bed) {
      const long = Math.min(end, bed.duration || end);
      tracks.push(createAudioTrack({ name: bed.name, assetId: bed.assetId, url: await audioUrlFor(bed), duration: bed.duration ?? null }, { id: `${MARK}music`, volume: 0.32, trimEnd: long, fadeIn: 0.4, fadeOut: 1.8 }));
    }
    // A whoosh as the camera travels from one scene into the next.
    const sounds = !whooshes ? [] : layers.slice(1).filter((l, i) => (l.params.arrive ? l.params.arrive !== 'cut' : layers[i].params.flow === 'both' || layers[i].params.flow === 'out')).map((l, i) => createSoundEvent(i % 2 ? 'motion-swipe-soft' : 'whoosh-short', Math.max(0, l.start - (l.params.arrive ? 0.05 : 0.28)), { volume: 0.22 }));
    sounds.forEach((s, i) => { s.id = `${MARK}sfx_${i}`; });
    await Promise.all(layers.map((l) => prepareMotionLayer(l, motionGlyphs)));
    const before = captureDocument();
    updateState({
      motionLayers: [...(appState.motionLayers || []).filter((x) => !mine(x)), ...layers],
      audioTracks: [...(appState.audioTracks || []).filter((x) => !mine(x) && x.assetId !== said?.assetId), ...tracks],
      soundEvents: [...(appState.soundEvents || []).filter((x) => !mine(x)), ...sounds].sort((a, b) => a.startTime - b.startTime)
    }, { recordHistory: false });
    refreshVoiceFollow();
    // An empty canvas ends with the story.
    if (trim && total - end > 0.2) removeTimelineStretch(end, total);
    commitAsOneUndo(before);
    set({ busy: null, open: false, step: 'tell' });
    seekTimeline(0); selectMotionLayer(null);
    const over = scenes[scenes.length - 1].end - total;
    window.dispatchEvent(new CustomEvent('bhynd:toast', { detail: over > 0.5 ? `Your story is ${Math.round(over)} seconds longer than this video, so it is cut off at the end.` : 'Your story is ready. Click any scene on the timeline to change it.' }));
  } catch (err) { console.warn('[Story]', err); set({ busy: null, problem: err?.message || 'Your story could not be built. Please try again.' }); }
}

// --- Changing a scene after ------------------------------------------------------------------------

/** Turns a ready-made scene into another one of its set, keeping its words, pictures and timing. */
export function changeSceneKind(layer, recipe) {
  const from = layer.params; const pictures = from.pictures?.length ? from.pictures : [from.picture || from.front].filter(Boolean); const ratio = from.picturesRatio || from.pictureRatio || from.frontRatio || 0;
  const def = MOTION_RECIPES[recipe]; const line = from.line || from.word || from.places || ''; const params = { look: from.look, flow: from.flow, arrive: from.arrive, focus: from.focus, tone: from.tone };
  def.fields.forEach((f) => {
    if (f.type === 'pictures') { params[f.key] = pictures; params[`${f.key}Ratio`] = ratio; }
    if (f.key === 'picture' || f.key === 'front') { params[f.key] = pictures[0] || ''; params[`${f.key}Ratio`] = ratio; }
    if (f.key === 'line') params.line = f.optional ? '' : line;
    if (f.key === 'word') params.word = from.word || line.split(' ').sort((a, b) => b.length - a.length)[0] || '';
    if (f.key === 'under') params.under = from.under || '';
  });
  const next = normalizeMotionLayer({ ...layer, recipe, name: def.label, params });
  updateState({ motionLayers: appState.motionLayers.map((l) => (l.id === layer.id ? next : l)) }, { recordHistory: true });
  prepareMotionLayer(next, motionGlyphs);
}

/** The same room on every 3D scene in the video. One Undo. */
export function lookEverywhere(look) {
  asOneUndo(() => updateState({ motionLayers: (appState.motionLayers || []).map((l) => (MOTION_RECIPES[l.recipe]?.space ? normalizeMotionLayer({ ...l, params: { ...l.params, look } }) : l)) }, { recordHistory: false }));
}
