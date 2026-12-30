/**
 * Mount point for the timeline — the app's primary keyframe editing surface
 * (see src/js/components/timelinePanel.js, which owns all of the actual DOM/
 * interaction, same pattern as PreviewStage.jsx's initPreviewWorkspace()).
 * Lives in its own full-width row below the 3-column workspace — see
 * src/App.jsx's layout.
 *
 * `containerRef` is optional and lets App.jsx also treat this panel's DOM
 * node as an "outside click" exclusion zone for the desktop Advanced side
 * panel (see useClickOutside) — the Advanced button that opens/closes it
 * lives inside here. The callback props are forwarded straight into
 * initTimelinePanel's options: the Advanced ones let that DOM-driven module
 * route its "Advanced" button to React's desktop side panel instead of its
 * own inline mobile/tablet toggle (see timelinePanel.js's own doc comments
 * on relocatePrecisionFields for why this is a relocation of the same
 * fields rather than a second copy of them); getPlaybackRowContainer does
 * the same thing for the Play/Undo/Redo row on mobile/tablet, moving it
 * into App.jsx's own bar rendered directly above this panel instead of
 * leaving it inside this component's header.
 */
import { useEffect, useRef, useState } from 'react';
import { initTimelinePanel } from '../js/components/timelinePanel.js';
import { KeyframeCurveButton } from './KeyframeCurveButton.jsx';

/**
 * THE VIDEO COMES FIRST (V2.9.107). The timeline used to be 288px on every
 * screen and the video got what was left: on a short phone, about 100px. Until
 * someone drags its edge the height is `null`, and style.css gives it a share
 * of the screen (--timeline-auto-h). A dragged height stops where the video
 * would get too small (--timeline-max-h holds the same line when the screen
 * itself changes: turned, resized, an address bar).
 */
const TIMELINE_MIN_HEIGHT = 140;
const PREVIEW_MIN_HEIGHT = 220;
const HEIGHT_STORAGE_KEY = 'bhynd.timeline.height';

/** The tool dock's live height (it changes with the screen — see --dock-h in style.css). */
function dockHeight() {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;visibility:hidden;height:var(--dock-h)';
  document.body.appendChild(probe);
  const h = probe.getBoundingClientRect().height || 68;
  probe.remove();
  return h;
}

function clampHeight(h) {
  // On a phone the play bar has a row of its own between the two.
  const playRow = document.querySelector('.editor-playback-row')?.offsetHeight || 0;
  const max = Math.max(TIMELINE_MIN_HEIGHT, window.innerHeight - 56 - dockHeight() - playRow - PREVIEW_MIN_HEIGHT);
  return Math.round(Math.min(max, Math.max(TIMELINE_MIN_HEIGHT, h)));
}

/** The height the user last left the timeline at (an editor preference, kept per browser), or null: never dragged. */
export function readStoredTimelineHeight() {
  try {
    const v = Number(window.localStorage.getItem(HEIGHT_STORAGE_KEY));
    return Number.isFinite(v) && v > 0 ? clampHeight(v) : null;
  } catch {
    return null;
  }
}

export function TimelinePanel({
  containerRef: externalContainerRef,
  isDesktopGetter,
  getAdvancedContainer,
  isAdvancedOpenGetter,
  onAdvancedToggle,
  onSoundLibraryToggle,
  onSoundLibraryClose,
  onSoundReplace,
  getPlaybackRowContainer,
  height = null,
  onHeightChange
}) {
  const internalContainerRef = useRef(null);
  const [resizing, setResizing] = useState(false);
  const containerRef = externalContainerRef || internalContainerRef;
  // Where the keyframe curve button goes in the timeline's own header (V2.9.41).
  const [curveSlot, setCurveSlot] = useState(null);

  useEffect(() => {
    if (!containerRef.current) return;
    const teardown = initTimelinePanel(containerRef.current, {
      isDesktopGetter,
      getAdvancedContainer,
      isAdvancedOpenGetter,
      onAdvancedToggle,
      onSoundLibraryToggle,
      onSoundLibraryClose,
      onSoundReplace,
      getPlaybackRowContainer
    });
    // The header is built by initTimelinePanel, so its slot exists only now.
    setCurveSlot(containerRef.current.querySelector('#timeline-keyframe-curve-slot'));
    return teardown;
    // Mount-once, matching PreviewStage.jsx's initPreviewWorkspace() pattern
    // (a live drag/scrub rAF loop fighting React reconciliation has no
    // benefit) — every callback prop above is a stable identity (see
    // App.jsx's useCallback with empty deps) that reads current values via
    // refs at call time, so there's nothing stale to re-subscribe to here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Dragging the top edge slides the timeline up or down: taller for more
  // lanes, shorter for a bigger preview. Double-click puts it back.
  const startResize = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startY = e.clientY;
    const startH = containerRef.current.offsetHeight;
    setResizing(true);
    const move = (ev) => onHeightChange?.(clampHeight(startH + (startY - ev.clientY)));
    const up = (ev) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setResizing(false);
      const final = clampHeight(startH + (startY - ev.clientY));
      onHeightChange?.(final);
      try { window.localStorage.setItem(HEIGHT_STORAGE_KEY, String(final)); } catch { /* preference only */ }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const reset = () => {
    onHeightChange?.(null);
    try { window.localStorage.removeItem(HEIGHT_STORAGE_KEY); } catch { /* preference only */ }
  };

  return (
    <div className="editor-timeline relative w-full flex-shrink-0">
      <div
        id="timeline-resize-handle"
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize timeline"
        title="Drag to resize the timeline — double-click to reset"
        className={`absolute -top-[3px] left-0 right-0 h-[7px] z-20 cursor-ns-resize touch-none
          after:content-[''] after:absolute after:left-1/2 after:-translate-x-1/2 after:top-[2px] after:w-10 after:h-[3px]
          after:rounded-full after:bg-[var(--border-color-hover)] hover:after:bg-[var(--accent-color)]
          ${resizing ? 'after:bg-[var(--accent-color)]' : ''}`}
        onPointerDown={startResize}
        onDoubleClick={reset}
      />
      <div
        id="timeline-panel-container"
        className="w-full bg-[var(--bg-sidebar)] border-t border-[var(--border-color)]"
        style={{ height: height ?? 'var(--timeline-auto-h)', maxHeight: 'var(--timeline-max-h)' }}
        ref={containerRef}
      />
      <KeyframeCurveButton slot={curveSlot} />
    </div>
  );
}
