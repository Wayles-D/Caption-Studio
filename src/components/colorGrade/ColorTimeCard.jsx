/**
 * COLOUR OVER TIME AND PER PART (V2.9.60, src/js/components/gradeEdit.js):
 * the card under the Colour panel's top that says where the controls below
 * change the colour, and lets the person make it change during the video.
 *
 *   - With a part of the video selected: "Whole video" or "This part". A
 *     part coloured on its own keeps that colour whatever the video does.
 *   - Colour keyframes: add one at the playhead, step between them, remove
 *     one or all. Once there are keyframes, a change below goes into the one
 *     at the playhead (made there if there is none), and the picture flows
 *     from one look to the next.
 *
 * Designed in the app's own look; there was no wireframe.
 */
import { useState, useSyncExternalStore } from 'react';
import {
  gradeTarget, subscribeGrade, selectedPart, partHasOwnGrade, gradeKeyTimes, gradeKeyAtPlayhead,
  addGradeKeyAtPlayhead, removeGradeKeyAtPlayhead, clearGradeKeys, goToGradeKey, clearPartGrade, partsWithOwnGrade
} from '../../js/components/gradeEdit.js';
import { getPictureSegments } from '../../js/timelineClock.js';
import { useGradeView } from '../../store/gradeViewStore.js';
import { usePlayheadTime } from '../../lib/usePlayheadTime.js';
import { CARD, SECTION_TITLE, HINT, SECONDARY_BTN, choiceChip } from '../LayerInspectorControls.jsx';
import { LINK_BTN } from './controls.jsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.jsx';
import { Icon } from '../Icon.jsx';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What the card shows, as one string (a stable external-store snapshot). */
function where() {
  const target = gradeTarget();
  const part = selectedPart();
  return JSON.stringify({
    kind: target.kind,
    part: part?.id || null,
    own: part ? partHasOwnGrade(part.id) : false,
    keys: gradeKeyTimes().length,
    atKey: gradeKeyAtPlayhead(),
    pieces: (getPictureSegments() || []).length,
    ownParts: partsWithOwnGrade().length
  });
}

export function ColorTimeCard({ onNotify }) {
  const state = JSON.parse(useSyncExternalStore(subscribeGrade, where));
  // Whether a keyframe is at the playhead changes as it moves.
  usePlayheadTime(state.keys > 0);
  const setPartScope = useGradeView((s) => s.setPartScope);
  const [askingClear, setAskingClear] = useState(false);
  const onPart = state.kind === 'part';

  const step = (direction) => {
    if (!goToGradeKey(direction)) onNotify?.(direction < 0 ? 'There is no colour keyframe before this moment.' : 'There is no colour keyframe after this moment.');
  };

  return (
    <div className={CARD} id="color-grade-time">
      <span className={SECTION_TITLE}>{onPart ? 'Colour for this part' : 'Colour over time'}</span>

      {state.part && (
        <div className="flex flex-col gap-1.5">
          <span className="text-[12px] font-medium text-[var(--text-secondary)]" id="color-scope-label">Change the colour of</span>
          <div className="flex gap-1" role="radiogroup" aria-labelledby="color-scope-label">
            <button type="button" role="radio" aria-checked={!onPart} id="color-scope-whole" className={choiceChip(!onPart)} onClick={() => setPartScope(false)}>Whole video</button>
            <button type="button" role="radio" aria-checked={onPart} id="color-scope-part" className={choiceChip(onPart)} onClick={() => setPartScope(true)}>This part</button>
          </div>
        </div>
      )}

      {onPart ? (
        <>
          <p className={HINT} id="color-part-hint">
            {state.own
              ? 'This part has its own colour. Everything you change below changes this part only, whatever the rest of the video does.'
              : 'Everything you change below will change this part only. The rest of the video keeps its colour.'}
          </p>
          {state.own && (
            <button type="button" id="color-part-clear" className={`${SECONDARY_BTN} w-full inline-flex items-center justify-center gap-2`}
              onClick={() => { clearPartGrade(state.part); onNotify?.('This part follows the whole video\'s colour again. Undo brings its own colour back.'); }}>
              <Icon name="reset" size={14} />Same as the whole video
            </button>
          )}
        </>
      ) : (
        <>
          {state.keys === 0 ? (
            <p className={HINT} id="color-time-hint">
              To make the colour change during the video: add a keyframe here, move the playhead to another moment, then change the colour. The picture flows from one look to the next.
            </p>
          ) : (
            <p className={HINT} id="color-time-hint">
              {plural(state.keys, 'colour keyframe')}. Changes below go into the keyframe at the playhead{state.atKey ? '' : ', made there when you change something'}. To change how fast one look turns into the next, pick the keyframe's curve on the timeline's Video row.
            </p>
          )}
          <div className="flex items-center gap-1.5">
            {state.keys > 0 && (
              <button type="button" id="color-key-prev" className={`${SECONDARY_BTN} w-ctl-lg shrink-0 inline-flex items-center justify-center`}
                aria-label="Previous colour keyframe" title="Previous colour keyframe" onClick={() => step(-1)}>
                <Icon name="chevron-left" size={16} />
              </button>
            )}
            {state.atKey ? (
              <button type="button" id="color-key-remove" className={`${SECONDARY_BTN} flex-1 inline-flex items-center justify-center gap-2`} onClick={removeGradeKeyAtPlayhead}>
                <Icon name="keyframe-remove" size={15} />Remove this keyframe
              </button>
            ) : (
              <button type="button" id="color-key-add" className={`${SECONDARY_BTN} flex-1 inline-flex items-center justify-center gap-2`} onClick={addGradeKeyAtPlayhead}>
                <Icon name="keyframe-add" size={15} />Add colour keyframe
              </button>
            )}
            {state.keys > 0 && (
              <button type="button" id="color-key-next" className={`${SECONDARY_BTN} w-ctl-lg shrink-0 inline-flex items-center justify-center`}
                aria-label="Next colour keyframe" title="Next colour keyframe" onClick={() => step(1)}>
                <Icon name="chevron-right" size={16} />
              </button>
            )}
          </div>
          {state.keys > 0 && (
            <div className="flex justify-end">
              <button type="button" id="color-key-clear" className={LINK_BTN} onClick={() => setAskingClear(true)}>Remove all colour keyframes</button>
            </div>
          )}
          {state.pieces > 1 && (
            <p className={HINT} id="color-parts-hint">
              {state.ownParts
                ? `${plural(state.ownParts, 'part')} of your video ${state.ownParts === 1 ? 'has' : 'have'} its own colour. Select a part on the timeline to change it.`
                : 'To colour one part of your video on its own, select it on the timeline.'}
            </p>
          )}
        </>
      )}

      <ConfirmDialog
        open={askingClear} id="color-key-clear-dialog" danger
        title="Remove every colour keyframe?"
        message="The colour you see at the playhead stays on the whole video. Undo brings the keyframes back."
        confirmLabel="Remove all" onConfirm={() => { setAskingClear(false); clearGradeKeys(); }} onCancel={() => setAskingClear(false)}
      />
    </div>
  );
}
