/**
 * NUDGE ARROWS (V2.9.9) — a game-pad of four arrows beside the video, on
 * touch screens: what is selected moves a pixel per tap, faster while an
 * arrow is held. A thumb dragging small text covers the very text it is
 * placing; these never do. Off (dimmed) until something is selected.
 * The moving itself is canvasTransform.js's nudgeBy (one Undo per press).
 */
import { useSyncExternalStore } from 'react';
import { subscribe } from '../js/state.js';
import { onSelectionChange, canNudgeSelection, nudgeBy, nudgeEnd } from '../js/components/canvasTransform.js';
import { useMultiSelectStore } from '../store/multiSelectStore.js';

const ARROWS = [
  { dir: 'up', label: 'Move up', dx: 0, dy: -1, path: 'M12 19V5M5 12l7-7 7 7' },
  { dir: 'left', label: 'Move left', dx: -1, dy: 0, path: 'M19 12H5M12 19l-7-7 7-7' },
  { dir: 'right', label: 'Move right', dx: 1, dy: 0, path: 'M5 12h14M12 5l7 7-7 7' },
  { dir: 'down', label: 'Move down', dx: 0, dy: 1, path: 'M12 5v14M19 12l-7 7-7-7' }
];

const HOLD_DELAY_MS = 320;
const REPEAT_MS = 40;

// Whether there is something to move — re-read whenever the selection, the
// document or the playhead (which decides what is on screen) changes.
function subscribeNudgeable(onChange) {
  const offs = [
    onSelectionChange(onChange),
    subscribe('stateChanged', onChange),
    useMultiSelectStore.subscribe(onChange)
  ];
  const video = document.getElementById('preview-video');
  video?.addEventListener('seeked', onChange);
  video?.addEventListener('timeupdate', onChange);
  return () => {
    offs.forEach((off) => off?.());
    video?.removeEventListener('seeked', onChange);
    video?.removeEventListener('timeupdate', onChange);
  };
}

let hold = null;
function stopHold() {
  if (!hold) return;
  clearTimeout(hold.timer);
  clearInterval(hold.interval);
  hold = null;
  nudgeEnd();
}

function startHold(arrow, e) {
  e.preventDefault();
  stopHold();
  e.currentTarget.setPointerCapture?.(e.pointerId);
  nudgeBy(arrow.dx, arrow.dy);
  const started = performance.now();
  hold = { timer: 0, interval: 0 };
  hold.timer = setTimeout(() => {
    if (!hold) return;
    hold.interval = setInterval(() => {
      // Speeds up the longer it is held: 1 px, then 3, then 6.
      const held = performance.now() - started;
      const step = held > 2000 ? 6 : held > 1000 ? 3 : 1;
      nudgeBy(arrow.dx * step, arrow.dy * step);
    }, REPEAT_MS);
  }, HOLD_DELAY_MS);
}

export default function NudgePad() {
  const enabled = useSyncExternalStore(subscribeNudgeable, canNudgeSelection, () => false);
  return (
    <div className="nudge-pad" role="group" aria-label="Move the selection" data-enabled={enabled ? 'true' : 'false'}>
      {ARROWS.map((a) => (
        <button
          key={a.dir}
          type="button"
          className={`nudge-pad-btn nudge-pad-${a.dir}`}
          aria-label={a.label}
          title={enabled ? a.label : 'Select something on the video to move it'}
          disabled={!enabled}
          onPointerDown={(e) => startHold(a, e)}
          onPointerUp={stopHold}
          onPointerCancel={stopHold}
          onLostPointerCapture={stopHold}
          onContextMenu={(e) => e.preventDefault()}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            nudgeBy(a.dx, a.dy);
            nudgeEnd();
          }}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={a.path} /></svg>
        </button>
      ))}
    </div>
  );
}
