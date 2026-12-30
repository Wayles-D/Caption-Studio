/**
 * CAPTIONS ON DEMAND (V2.9.36). An import brings the video in on its own —
 * no transcription — the way CapCut and other editors work today: watch it,
 * cut it, and make captions when you are ready, from the Captions tools.
 *
 * This store is the one place that makes them: it asks the server to
 * transcribe the video already uploaded (POST /api/upload/transcribe), then
 * hands the words to the editor exactly as the old import did — caption
 * events captured, sound moments placed — and, when the person picked a
 * template to start from, puts that template on every new caption.
 *
 * Every Captions panel reads the same status from here, so a generation
 * started in one panel shows its progress in all of them.
 *
 * CHOSEN, NOT MADE (V2.9.80): before there are captions, tapping a look in
 * Templates only CHOOSES it (`chosen`); nothing is made until the person
 * presses "Make captions" on the card. Browsing the looks on a phone used to
 * start the captions on the first tap, words appearing on a video they only
 * meant to watch.
 */
import { create } from 'zustand';
import { appState, updateState, getStyleParams } from '../js/state.js';
import { fetchJson } from '../js/utils/apiRequest.js';
import { applySemanticEvents } from '../js/components/audioTimeline.js';
import { captureCaptionEventsFromPhrases } from '../js/components/captionEvents.js';
import { applyCaptionTemplate, applyEditStyle } from '../js/components/captionTemplates.js';
import { getCaptionTemplate } from '../../shared/captionTemplates.js';
import { getEditStyle } from '../../shared/editStyles.js';
import { ensureServerHasProjectFiles } from '../js/projectPersistence.js';
import { applyUserStyle } from '../js/components/userStyles.js';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';

const toast = (message) => window.dispatchEvent(new CustomEvent('bhynd:toast', { detail: message }));

/** What went wrong, in words a person can act on (the detail goes to the console). */
function friendlyError(err) {
  if (err instanceof TypeError) return "We couldn't reach the server. Check your connection, then try again.";
  if (err?.status === 404) return "The video is no longer on the server. Open it again from your projects, then try again.";
  if (err?.status === 409) return "The video is busy while it exports. Try again when the export has finished.";
  return "Something went wrong while listening to the video. Please try again.";
}

/** Whether this project can have captions made for it (a real upload, no captions yet). */
export function canGenerateCaptions(state = appState) {
  return !!state.baseName && state.baseName !== 'demo' && !(state.words || []).length;
}

export const useCaptionGenerationStore = create((set, get) => ({
  /** 'idle' | 'working' | 'empty' (no speech found) | 'error' */
  status: 'idle',
  /** The name of the template or edit style they arrive in, while working. */
  lookLabel: null,
  /** A plain sentence for the person, when status is 'error'. */
  error: null,
  /** The look picked for the captions to come: { kind: 'template'|'style'|'mine', id, label } or null. */
  chosen: null,
  /** Words a server sent with the import, unasked: { baseName, data }. Used when captions are asked for. */
  held: null,

  /** Keeps an import's unasked-for words aside, shown to nobody until captions are asked for. */
  hold(baseName, data) { set({ held: { baseName, data } }); },

  /** Chooses (or, chosen again, un-chooses) the look the captions will be made in. Makes nothing. */
  choose(look) {
    const same = get().chosen && look && get().chosen.kind === look.kind && get().chosen.id === look.id;
    set({ chosen: same || !look ? null : look });
  },

  /** Makes the captions in the chosen look (plain when none is chosen). */
  async makeChosen() {
    const look = get().chosen;
    if (look?.kind === 'mine') {
      const result = applyUserStyle(look.id);
      if (!result) return false;
      return get().generate({ lookLabel: look.label });
    }
    return get().generate(look?.kind === 'style' ? { style: look.id } : look?.kind === 'template' ? { template: look.id } : {});
  },

  /**
   * Makes the captions. `template` (an id from shared/captionTemplates.js) is
   * put on every caption once they exist; without one they come in the
   * project's current caption style. `style` (an id from shared/editStyles.js)
   * puts a whole edit style on instead. Resolves to whether captions were made.
   */
  async generate({ template = null, style = null, lookLabel: named = null } = {}) {
    if (get().status === 'working') return false;
    const baseName = appState.baseName;
    if (!canGenerateCaptions()) return false;
    const lookLabel = getEditStyle(style)?.label || getCaptionTemplate(template)?.label || named || null;
    set({ status: 'working', lookLabel, error: null });
    try {
      const held = get().held?.baseName === baseName ? get().held.data : null;
      // A reopened project: the server may have cleared its copy of the
      // video meanwhile. Puts it back first (projectPersistence.js).
      if (!held) await ensureServerHasProjectFiles(API_BASE_URL);
      const data = held || await fetchJson(`${API_BASE_URL}/api/upload/transcribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseName, styles: getStyleParams() })
      });
      // Another video was opened while this one was being transcribed.
      if (appState.baseName !== baseName) { set({ status: 'idle', lookLabel: null }); return false; }
      const words = data.words || [];
      if (!words.length) {
        set({ status: 'empty', lookLabel: null });
        toast("No speech was found in this video, so there are no captions to add. You can still add text from Overlay.");
        return false;
      }
      updateState({
        words,
        phrases: data.phrases || [],
        visualSuggestions: data.visualSuggestions || []
      }, { recordHistory: false });
      // The handoff from "grouped automatically" to "owned by the user" — see
      // shared/captionEvent.js. `force`: a brand new transcript.
      captureCaptionEventsFromPhrases(data.phrases || [], { force: true });
      if (style) applyEditStyle(style);
      else if (template) applyCaptionTemplate(template);
      set({ chosen: null, held: null });
      // The SAME analysis pass that tagged the keywords reported what the
      // speech is doing; the editor's own mapping decides which sound, if
      // any, each moment gets (honours the Auto Sound Effects switch).
      const placed = applySemanticEvents(data.contentEvents || []);
      set({ status: 'idle', lookLabel: null });
      const look = lookLabel ? ` in the ${lookLabel} style` : '';
      toast(data.analysisError
        ? `Captions added${look}. Sound effects weren't placed — ${data.analysisError.message}`
        : placed.length > 0
          ? `Captions added${look}, and ${placed.length} sound effect${placed.length === 1 ? '' : 's'} placed from what is said.`
          // With the free library alone (V2.9.57) they arrive a moment later.
          : appState.autoSoundEffects && appState.soundSource === 'free' && (data.contentEvents || []).length
            ? `Captions added${look}. Finding free sounds for what is said…`
            : `Captions added${look}.`);
      return true;
    } catch (err) {
      console.error('Caption generation failed:', err);
      set({ status: 'error', lookLabel: null, error: friendlyError(err) });
      return false;
    }
  },

  /** Clears an error or "no speech" note (the person dismissed it). */
  reset() { set({ status: 'idle', lookLabel: null, error: null }); },

  /** A new video: nothing chosen, nothing showing. */
  clear() { set({ status: 'idle', lookLabel: null, error: null, chosen: null, held: null }); }
}));
