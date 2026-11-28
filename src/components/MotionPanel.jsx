/**
 * MOTION (V2.6.0) — the text motion style for every caption: words that pop,
 * rise, come into focus, punch or light up AS THEY ARE SAID, timed by the
 * transcript (shared/motion/textMotion.js). No keyframes, no lining motion up
 * with the voice by hand.
 *
 * Every card PLAYS its style on a sample caption in the project's own look
 * (MotionThumb.jsx), as CapCut shows its animations — so what you pick is
 * what you saw. Each style is also a radio (name "text-motion"), so hovering
 * one previews it on the paused frame through the app's own hover preview
 * (src/js/hoverPreview.js);
 * choosing one applies it (one Undo) and plays the caption at the playhead
 * once, so the motion is seen on the creator's own video.
 */
import { useEditorStore } from '../store/editorStore.js';
import { appState, updateState } from '../js/state.js';
import { getSourceTime, getTimelineTime, seekTimeline, timelineSpanAt } from '../js/timelineClock.js';
import { TEXT_MOTION_STYLES } from '../../shared/motion/textMotion.js';
import { CARD, SECTION_TITLE, HINT, SECONDARY_BTN } from './LayerInspectorControls.jsx';
import { MotionThumb } from './MotionThumb.jsx';

/** Plays the caption at the playhead (or the next one) once, then stops. */
function replayCaption() {
  const video = document.getElementById('preview-video');
  const phrases = appState.phrases || [];
  if (!video || !phrases.length) return;
  const now = getSourceTime();
  const phrase = phrases.find((p) => now >= p.start && now <= p.end) || phrases.find((p) => p.start > now) || phrases[0];
  const span = timelineSpanAt(phrase.start, phrase.end);
  if (!span) return;
  seekTimeline(Math.max(0, span.start - 0.05));
  video.play().catch(() => {});
  const stopAt = span.end + 0.2;
  const watch = () => {
    if (video.paused) return;
    if (getTimelineTime() >= stopAt) { video.pause(); return; }
    requestAnimationFrame(watch);
  };
  requestAnimationFrame(watch);
}

export function MotionPanel() {
  const current = useEditorStore((s) => s.textMotion) || 'none';
  const captionMode = useEditorStore((s) => s.captionMode);

  const choose = (id) => {
    if (id !== current) updateState({ textMotion: id });
    if (id !== 'none') replayCaption();
  };

  return (
    <div className={CARD} id="motion-panel">
      <span className={SECTION_TITLE}>Text motion</span>
      <p className={HINT}>Words move as they are said, timed by your transcript. Each card plays its style in your caption look; pick one to use it on every caption.</p>
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Text motion style">
        {TEXT_MOTION_STYLES.map((style) => {
          const on = style.id === current;
          return (
            <label
              key={style.id}
              data-motion-style={style.id}
              className={`flex flex-col gap-1 p-2.5 rounded-[var(--radius-sm)] border cursor-pointer transition-colors duration-150
                bg-[var(--bg-input)] focus-within:outline focus-within:outline-2 focus-within:outline-[var(--accent-color)]
                ${on ? 'border-[var(--accent-color)]' : 'border-[var(--border-color)] hover:border-[var(--border-color-hover)]'}`}
            >
              <input
                type="radio" name="text-motion" value={style.id} className="sr-only"
                checked={on} onChange={() => choose(style.id)} onClick={() => on && choose(style.id)}
              />
              <MotionThumb styleId={style.id} />
              <span className={`text-[13px] font-semibold ${on ? 'text-[var(--accent-color)]' : 'text-[var(--text-primary)]'}`}>{style.label}</span>
              <span className="text-[11px] leading-snug text-[var(--text-muted)]">{style.description}</span>
            </label>
          );
        })}
      </div>
      <button type="button" id="motion-replay" className={SECONDARY_BTN} onClick={replayCaption} disabled={current === 'none'}>
        Replay caption
      </button>
      {captionMode === 'rolling-stack' && (
        <p className={HINT}>Rolling Stack captions keep their own movement; text motion applies to Sentence and Word captions.</p>
      )}
    </div>
  );
}
