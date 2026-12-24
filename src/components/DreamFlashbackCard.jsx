/**
 * DREAM / FLASHBACK (V2.9.61, src/js/components/dreamFlashback.js): one
 * button that turns a stretch of the video into a memory, picture and voice
 * together, in one Undo. Shown in the Colour panel and in Audio (one
 * component, both places).
 *
 * The stretch is the selected piece of the video, or, with none selected, a
 * few seconds from the playhead. Everything it sets is ordinary colour and
 * tone keyframes, so it stays editable.
 *
 * Designed in the app's own look; there was no wireframe.
 */
import { useSyncExternalStore } from 'react';
import { appState, subscribe } from '../js/state.js';
import { getTimelineTime } from '../js/timelineClock.js';
import { addDreamFlashback, dreamSpan, DREAM_LOOKS } from '../js/components/dreamFlashback.js';
import { useDreamChoice, DREAM_LENGTHS } from '../store/dreamStore.js';
import { usePlayheadTime } from '../lib/usePlayheadTime.js';
import { CARD, SECTION_TITLE, HINT, SECONDARY_BTN, choiceChip } from './LayerInspectorControls.jsx';
import { Icon } from './Icon.jsx';

const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

const subscribeSelection = (cb) => {
  const stops = ['selectedVideoSegmentId', 'pictureEdits'].map((k) => subscribe(k, cb));
  return () => stops.forEach((s) => typeof s === 'function' && s());
};
const selectionSnapshot = () => `${appState.selectedVideoSegmentId || ''}|${(appState.pictureEdits || []).length}`;

export function DreamFlashbackCard({ idPrefix, onNotify }) {
  useSyncExternalStore(subscribeSelection, selectionSnapshot);
  const { lookId, seconds, setLook, setSeconds } = useDreamChoice();
  const time = usePlayheadTime(true);
  const span = dreamSpan(time, seconds);
  const add = () => {
    const now = dreamSpan(getTimelineTime(), seconds);
    const done = now && addDreamFlashback({ ...now, lookId });
    if (!done) { onNotify?.('There is not enough video left after the playhead. Move it earlier and try again.'); return; }
    onNotify?.(`Dream / flashback added from ${clock(done.start)} to ${clock(done.end)}. Undo takes it away.${done.keptOwnColour ? ' A part with its own colour there keeps it.' : ''}`);
  };

  return (
    <div className={CARD} id={`${idPrefix}-dream`}>
      <span className={SECTION_TITLE}>Dream / flashback</span>
      <p className={HINT}>Turns a stretch into a memory: the picture changes look and the voice goes muffled, both easing in and out. You can fine-tune both afterwards (Colour over time, and the voice&apos;s Tone).</p>
      <div className="flex gap-2" role="radiogroup" aria-label="Look">
        {DREAM_LOOKS.map((l) => (
          <button key={l.id} type="button" role="radio" aria-checked={lookId === l.id} id={`${idPrefix}-dream-${l.id}`}
            className={choiceChip(lookId === l.id)} onClick={() => setLook(l.id)}>{l.label}</button>
        ))}
      </div>
      {span?.piece ? (
        <p className={HINT} id={`${idPrefix}-dream-where`}>On the selected part, {clock(span.start)} to {clock(span.end)}.</p>
      ) : (
        <>
          <span className="text-[12px] font-medium text-[var(--text-secondary)]">How long, from the playhead</span>
          <div className="flex gap-2" role="radiogroup" aria-label="How long">
            {DREAM_LENGTHS.map((s) => (
              <button key={s} type="button" role="radio" aria-checked={seconds === s} id={`${idPrefix}-dream-${s}s`}
                className={choiceChip(seconds === s)} onClick={() => setSeconds(s)}>{s} seconds</button>
            ))}
          </div>
          <p className={HINT} id={`${idPrefix}-dream-where`}>
            {span ? `From ${clock(span.start)} to ${clock(span.end)}. Or select a part of the video to use that.` : 'Move the playhead earlier: there is not enough video left after it.'}
          </p>
        </>
      )}
      <button type="button" id={`${idPrefix}-dream-add`} disabled={!span}
        className={`${SECONDARY_BTN} inline-flex items-center justify-center gap-2`} onClick={add}>
        <Icon name="sparkles" size={16} />Add dream / flashback
      </button>
    </div>
  );
}
