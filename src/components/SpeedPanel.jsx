/**
 * SPEED (V2.5.0) — how fast the selected part of the video plays.
 *
 * Select a piece on the video strip, then pick a preset or drag the slider
 * (0.25× – 4×). The piece's footage is unchanged; its length on the timeline
 * changes and everything after it slides to fit (videoEditing.js's
 * setVideoSegmentSpeed). "Keep voice pitch" (on by default) keeps the voice
 * natural; off, it rises and falls with the speed, like tape. A slider drag is
 * one Undo step.
 */
import { useRef, useSyncExternalStore } from 'react';
import { appState, subscribe } from '../js/state.js';
import { getPictureSegments } from '../js/timelineClock.js';
import { SPEED_RANGE } from '../../shared/timelineMap.js';
import * as videoEditing from '../js/components/videoEditing.js';
import { CARD, SECTION_TITLE, HINT, GROUP_LABEL, SLIDER, VALUE_BADGE, TOGGLE_BTN_BASE, TOGGLE_BTN_ON, TOGGLE_BTN_OFF, Toggle } from './LayerInspectorControls.jsx';
import { CutEffectsCard } from './CutEffectsCard.jsx';

const PRESETS = [0.5, 1, 1.5, 2, 3];
const STEP = 0.05;
const formatSpeed = (v) => `${Number(v.toFixed(2))}×`;

/** Re-renders when the edit list or the selected piece changes. */
function useSelectedPiece() {
  useSyncExternalStore(
    (onChange) => {
      const stops = ['videoEdits', 'pictureEdits', 'selectedVideoSegmentId'].map((key) => subscribe(key, onChange));
      return () => stops.forEach((stop) => stop());
    },
    () => `${appState.selectedVideoSegmentId}|${JSON.stringify(appState.videoEdits || null)}|${JSON.stringify(appState.pictureEdits || null)}`
  );
  const id = appState.selectedVideoSegmentId;
  // The strip's pieces are the PICTURE's (V2.9.24).
  return id ? getPictureSegments().find((seg) => seg.id === id) || null : null;
}

export function SpeedPanel() {
  const piece = useSelectedPiece();
  const dragRef = useRef(null); // the project as the slider drag began

  if (!piece) {
    return (
      <div className={CARD} id="speed-panel">
        <span className={SECTION_TITLE}>Speed</span>
        <p className={HINT} id="speed-empty">Click a part of the video on the timeline to change its speed.</p>
      </div>
    );
  }
  if (piece.blank) {
    return (
      <div className={CARD} id="speed-panel">
        <span className={SECTION_TITLE}>Speed</span>
        <p className={HINT} id="speed-empty">This part of the video was deleted, so there is nothing to speed up. Bring it back first (Shift+Delete).</p>
      </div>
    );
  }

  const keepPitch = piece.keepPitch !== false;
  const apply = (speed, pitch = keepPitch, options) => videoEditing.setVideoSegmentSpeed(piece.id, speed, pitch, options);
  // A drag: each move from the project as it was when the drag began, then
  // committed once on release (the timeline's trim does the same).
  const live = (speed) => {
    if (!dragRef.current) { apply(speed); return; }
    videoEditing.restoreSnapshot(dragRef.current.snapshot);
    dragRef.current.speed = speed;
    apply(speed, keepPitch, { recordHistory: false });
  };
  const release = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag || drag.speed == null) return;
    videoEditing.restoreSnapshot(drag.snapshot);
    apply(drag.speed);
  };

  // A piece after a cut (not the first, not next to a gap) can have its own effect there.
  const segments = getPictureSegments();
  const index = segments.findIndex((seg) => seg.id === piece.id);
  const afterCut = index > 0 && !segments[index - 1].blank;

  return (
    <div className="flex flex-col gap-3">
      <div className={CARD} id="speed-panel">
        <span className={SECTION_TITLE}>Speed</span>
        <div className="flex gap-2" role="group" aria-label="Speed presets">
          {PRESETS.map((p) => {
            const on = Math.abs(piece.speed - p) < 1e-6;
            return (
              <button
                key={p} type="button" id={`speed-preset-${String(p).replace('.', '_')}`}
                className={`${TOGGLE_BTN_BASE} ${on ? TOGGLE_BTN_ON : TOGGLE_BTN_OFF}`}
                aria-pressed={on}
                onClick={() => apply(p)}
              >
                {formatSpeed(p)}
              </button>
            );
          })}
        </div>
        <div className="flex flex-col gap-1.5">
          <label className={GROUP_LABEL} htmlFor="speed-slider">Speed</label>
          <div className="flex items-center gap-2">
            <input
              id="speed-slider" type="range" className={SLIDER}
              min={SPEED_RANGE[0]} max={SPEED_RANGE[1]} step={STEP}
              value={piece.speed}
              onPointerDown={() => { dragRef.current = { snapshot: videoEditing.snapshotForTrim(), speed: null }; }}
              onPointerUp={release}
              onPointerCancel={release}
              onChange={(e) => live(Number(e.target.value))}
            />
            <span className={VALUE_BADGE} id="speed-value">{formatSpeed(piece.speed)}</span>
          </div>
        </div>
        <Toggle id="speed-keep-pitch" label="Keep voice pitch" on={keepPitch} onChange={(on) => apply(piece.speed, on)} />
      </div>
      {afterCut && <CutEffectsCard segmentId={piece.id} />}
    </div>
  );
}
