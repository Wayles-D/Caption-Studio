/**
 * THE WORDS ALREADY SAID (V2.9.148): first thing among a motion's parts, as
 * soon as there is a video or a voiceover. Press a word, or drag across a few,
 * and they are on the picture, each landing as it is said: nobody types what a
 * voice has said (shared/motionStudio/spoken.js). With nothing said in the
 * project, it is not there at all.
 */
import { useRef, useState, useSyncExternalStore } from 'react';
import { appState, subscribe } from '../../js/state.js';
import * as motionLayers from '../../js/components/motionLayers.js';
import { startDrawingPath, stopDrawingPath } from '../../js/components/motionOverlay.js';
import { spokenWords } from '../../js/components/voiceFollow.js';
import { voicesOnTimeline, startedEmpty } from '../../js/components/hearVoice.js';
import { useCaptionGenerationStore, canGenerateCaptions } from '../../store/captionGenerationStore.js';
import { getTimelineDuration, seekTimeline } from '../../js/timelineClock.js';
import { addSpokenWords, partSaying } from '../../../shared/motionStudio/spoken.js';
import { findNode } from '../../../shared/motionStudio/edit.js';
import { CARD, SECTION_TITLE, HINT, SECONDARY_BTN } from '../LayerInspectorControls.jsx';
import { Icon } from '../Icon.jsx';

const AHEAD = 12; // seconds of talk past the motion's end shown at first
const KEYS = ['uploadedFile', 'words', 'audioTracks', 'mediaLibrary', 'videoEdits', 'baseName'];
const watch = (onChange) => { const stops = KEYS.map((k) => subscribe(k, onChange)); return () => stops.forEach((s) => s()); };
let seen = { text: '', words: [] };
const saidNow = () => { const words = spokenWords(); const text = JSON.stringify(words); if (text !== seen.text) seen = { text, words }; return seen.words; };

export function MotionSpokenCard({ layer }) {
  const words = useSyncExternalStore(watch, saidNow);
  // Whether there is anyone to listen to, when nothing has been heard yet.
  const someone = useSyncExternalStore(watch, () => (canGenerateCaptions() && !startedEmpty()) || voicesOnTimeline().length > 0);
  const { status, hear } = useCaptionGenerationStore();
  const [more, setMore] = useState(0);
  const [run, setRun] = useState(null); // [from, to] while the finger is down
  const list = useRef(null);
  const pointer = useRef(null);

  if (!words.length) {
    if (!someone) return null;
    return (
      <div className={CARD} id="motion-spoken">
        <span className={SECTION_TITLE}>Words from your voice</span>
        <button type="button" id="motion-spoken-hear" disabled={status === 'working'} className={`${SECONDARY_BTN} inline-flex items-center justify-center gap-1.5`} onClick={() => hear()}>
          <Icon name="captions" size={14} /> {status === 'working' ? 'Listening…' : 'Get the words'}
        </button>
        <p className={HINT}>{status === 'empty' ? 'No one could be heard talking in this project.' : 'What is said, ready to pick and animate. No typing.'}</p>
      </div>
    );
  }

  const room = getTimelineDuration() || Infinity;
  const all = words.filter((w) => w.e > layer.start + 0.05 && w.t < room);
  const until = layer.end + AHEAD + more;
  const shown = all.filter((w) => w.t < until);
  const inScene = (w) => ({ w: w.w, t: w.t - layer.start, e: w.e - layer.start });

  const put = (from, to) => {
    const said = shown.slice(Math.min(from, to), Math.max(from, to) + 1);
    const there = said.length === 1 && partSaying(layer.scene, inScene(said[0]));
    let id = there || null;
    if (!there) {
      // Said after the motion ends: the motion lasts until it has been.
      const end = Math.min(room, Math.max(layer.end, said[said.length - 1].e + 0.8));
      const made = addSpokenWords(layer.scene, said.map(inScene));
      if (!made.id) return;
      id = made.id;
      if (layer.scene.moments) motionLayers.editMotionScene(layer.id, (s) => addSpokenWords(s, said.map(inScene)).scene);
      else motionLayers.updateMotionLayer(layer.id, { scene: made.scene, end });
    }
    motionLayers.selectMotionNode(id);
    // To when it has just been said: it is there to be seen, and to be moved from.
    document.getElementById('preview-video')?.pause();
    seekTimeline(Math.min(said[said.length - 1].t + 0.35, room - 0.05));
  };

  const wordUnder = (e) => { const el = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-said]'); return el && list.current?.contains(el) ? Number(el.dataset.said) : null; };
  const picked = appState.selectedMotionNodeId ? findNode(layer.scene, appState.selectedMotionNodeId) : null;
  const drawing = !!picked && appState.motionPathDrawing?.nodeId === picked.id;
  const held = run ? [Math.min(...run), Math.max(...run)] : null;
  return (
    <div className={CARD} id="motion-spoken">
      <span className={SECTION_TITLE}>Words from your voice</span>
      {shown.length ? (
        <div
          ref={list} className="flex flex-wrap gap-x-0.5 gap-y-1 max-h-[168px] overflow-y-auto -mx-1 px-1 select-none touch-pan-y" role="group" aria-label="What is said, in order"
          onPointerDown={(e) => { const i = wordUnder(e); if (i == null || e.button) return; pointer.current = e.pointerId; setRun([i, i]); }}
          onPointerMove={(e) => { if (pointer.current !== e.pointerId || !run) return; const i = wordUnder(e); if (i != null && i !== run[1]) setRun([run[0], i]); }}
          onPointerUp={(e) => { if (pointer.current !== e.pointerId || !run) return; pointer.current = null; setRun(null); put(...run); }}
          onPointerCancel={() => { pointer.current = null; setRun(null); }}
          onPointerLeave={() => { pointer.current = null; setRun(null); }}
        >
          {shown.map((w, i) => {
            const on = held && i >= held[0] && i <= held[1];
            const used = partSaying(layer.scene, inScene(w));
            return (
              <button
                key={`${i}-${w.t}`} type="button" data-said={i} data-used={used ? '' : undefined}
                aria-label={`${w.w}${used ? ', on the picture' : ''}`}
                className={`border-0 cursor-pointer rounded-md px-1.5 min-h-8 text-[14px] leading-none touch-pan-y
                  ${on ? 'bg-[var(--accent-color)] text-[var(--text-on-accent)]' : used ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] font-semibold underline underline-offset-4' : 'bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'}
                  focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent-color)]`}
                // A pointer is answered above; this is the keyboard.
                onClick={(e) => { if (e.detail === 0) put(i, i); }}
              >{w.w}</button>
            );
          })}
          {shown.length < all.length && (
            <button type="button" id="motion-spoken-more" className="border-0 cursor-pointer rounded-md px-1.5 min-h-8 text-[13px] font-semibold bg-transparent text-[var(--text-primary)] underline underline-offset-4" onClick={() => setMore(more + 30)}>More…</button>
          )}
        </div>
      ) : <p className={HINT}>Nothing is said from here on. Move the motion to where the talking is.</p>}
      {picked?.kind === 'text' && (
        <button type="button" id="motion-spoken-move" aria-pressed={drawing}
          className={`${SECONDARY_BTN} inline-flex items-center justify-center gap-1.5 ${drawing ? 'border-[var(--accent-color)] text-[var(--accent-color)]' : ''}`}
          onClick={() => (drawing ? stopDrawingPath() : startDrawingPath(layer.id, picked.id))}>
          <Icon name="draw-path" size={14} /> {drawing ? 'Drag it on the video (Esc stops)' : 'Move it with your finger'}
        </button>
      )}
      {shown.length > 0 && !picked && <p className={HINT}>Press a word, or drag across a few. They land as they are said.</p>}
    </div>
  );
}
