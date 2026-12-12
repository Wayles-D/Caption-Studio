/**
 * TRANSITIONS (V2.9.36) — what happens at the video's cuts, in one tool, the
 * way CapCut lays it out:
 *
 *   - opened from the dock: one choice for EVERY cut, wherever the video is
 *     cut now or later;
 *   - opened from a cut's join button on the timeline: that cut on its own,
 *     with "Apply to every cut" to make the whole video match it.
 *
 * Both are the shared CutEffectsCard; this panel only says which cut it is
 * and lets the person move between the cuts and "every cut".
 */
import { useCutSelectionStore } from '../store/cutSelectionStore.js';
import * as cutEffects from '../js/components/cutEffects.js';
import { seekTimeline } from '../js/timelineClock.js';
import { CutEffectsCard, useCutEffects } from './CutEffectsCard.jsx';
import { Icon } from './Icon.jsx';
import { CARD, HINT, GROUP_LABEL, ICON_BTN, SMALL_BTN } from './LayerInspectorControls.jsx';

const clock = (seconds) => {
  const s = Math.max(0, seconds);
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`;
};

export function TransitionsPanel() {
  useCutEffects();
  const segmentId = useCutSelectionStore((st) => st.segmentId);
  const choose = useCutSelectionStore((st) => st.choose);
  const cuts = cutEffects.listCuts();
  const position = cuts.findIndex((c) => c.segmentId === segmentId);
  // A cut that no longer exists (trimmed away, Undo) falls back to every cut.
  const cut = position >= 0 ? cuts[position] : null;
  const go = (next) => {
    choose(next.segmentId);
    seekTimeline(next.at);
  };

  if (!cuts.length) {
    return (
      <div className="flex flex-col gap-3">
        <div className={CARD} id="transitions-no-cuts">
          <span className={GROUP_LABEL}>No cuts yet</span>
          <p className={HINT}>Split your video first (S splits it at the playhead, or Pauses cuts out the quiet parts). Then choose a transition here for every cut, or click the button where two parts meet on the timeline to change just that cut.</p>
        </div>
        <CutEffectsCard />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className={`${CARD} !gap-2`} id="transitions-which">
        {cut ? (
          <>
            <div className="flex items-center gap-2">
              <button type="button" className={ICON_BTN} aria-label="Previous cut" disabled={position === 0} onClick={() => go(cuts[position - 1])}>
                <Icon name="chevron-left" />
              </button>
              <span className="flex-1 text-center text-[13px] font-semibold text-[var(--text-primary)]" id="transitions-cut-label">
                Cut {cut.index} of {cuts.length} · {clock(cut.at)}
              </span>
              <button type="button" className={ICON_BTN} aria-label="Next cut" disabled={position === cuts.length - 1} onClick={() => go(cuts[position + 1])}>
                <Icon name="chevron-right" />
              </button>
            </div>
            <button type="button" className={`${SMALL_BTN} w-full`} id="transitions-every" onClick={() => choose(null)}>
              Choose for every cut instead
            </button>
          </>
        ) : (
          <>
            <p className={HINT}>This choice goes on every cut ({cuts.length} now), and on cuts you make later. To change one cut, click the button where two parts meet on the timeline.</p>
            <button type="button" className={`${SMALL_BTN} w-full`} id="transitions-first" onClick={() => go(cuts[0])}>
              Change one cut at a time
            </button>
          </>
        )}
      </div>
      {cut ? <CutEffectsCard key={cut.segmentId} segmentId={cut.segmentId} /> : <CutEffectsCard />}
    </div>
  );
}
