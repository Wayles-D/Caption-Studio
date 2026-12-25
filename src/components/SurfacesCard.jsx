import { useState } from 'react';
import { appState } from '../js/state.js';
import * as surfaces from '../js/components/surfaceTracking.js';
import { getDetectionSource } from '../js/components/objectDetection.js';
import { seekSource } from '../js/timelineClock.js';
import { RowActions } from './RowActions.jsx';
import { ConfirmDialog } from './ui/ConfirmDialog.jsx';
import { Icon } from './Icon.jsx';
import { CARD, SECTION_TITLE, HINT, PRIMARY_BTN, SECONDARY_BTN, SMALL_BTN } from './LayerInspectorControls.jsx';

const ROW = 'flex-1 min-w-0 text-left px-3 py-2 rounded-[var(--radius-sm)] border cursor-pointer transition-colors duration-150 bg-[var(--bg-input)] flex flex-col items-start gap-0.5';

/**
 * SURFACES (V2.9.70), in the Objects panel: mark a flat thing in the video by
 * its four corners, track it, and keep a list of what is tracked. Layers are
 * pinned into a surface from their own panels (PinToSurfaceCard). The panel
 * re-renders with ObjectsInspector (subscribe '*').
 */
export function SurfacesCard() {
  const [asking, setAsking] = useState(null);
  const source = getDetectionSource();
  const mark = appState.surfaceMark;
  const status = appState.surfaceStatus || {};
  const running = surfaces.isSurfaceTracking();
  const list = surfaces.getSurfaces();
  const selected = appState.selectedSurfaceKey;
  const failed = !running && status.state === 'failed';
  // Tracked objects are ignored while a surface is tracked (V2.9.71); named here.
  const ignored = mark ? [...new Set(surfaces.trackedObjectsToIgnore().map((t) => t.label || 'Object'))] : [];

  const show = (s) => {
    surfaces.selectSurface(s.key);
    const v = document.getElementById('preview-video');
    v?.pause();
    seekSource(Math.min(s.endTime, Math.max(s.startTime, s.anchorTime)));
  };

  return (
    <div className={CARD} id="surfaces-card" data-state={running ? 'tracking' : mark ? 'marking' : 'idle'}>
      <span className={SECTION_TITLE}>Surfaces</span>
      <p className={HINT}>
        A flat part of the video, such as a road, a wall, a screen or a sign. Mark its four corners and track it; then pin text, a picture, a shape or a graphic into it from that layer’s panel, and it leans and shrinks with the surface.
      </p>
      {!source && <p className={HINT}>Add a video first.</p>}

      {source && running && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-semibold text-[var(--text-primary)]" id="surfaces-status" role="status">
            Tracking the surface…{status.total ? ` ${status.done} of about ${status.total} frames` : ' starting'}
          </span>
          <button type="button" id="surfaces-stop" className={`${SMALL_BTN} px-3`} onClick={() => surfaces.cancelSurfaceTracking()}>Stop</button>
        </div>
      )}

      {source && !running && mark && (
        <>
          <p className="text-[12px] text-[var(--text-primary)] m-0" id="surfaces-mark-help">
            Drag the four dots on the video onto the surface’s four corners, on this paused frame. Pick a part with plenty of detail (lines, cracks, texture): it is followed by that.
          </p>
          <p className={HINT} id="surfaces-ignore">
            {ignored.length
              ? `Ignored while tracking, so they don’t pull the corners along: ${ignored.join(', ')} (tracked in Objects).`
              : 'Does something move across it, like a car or a person? Track that in Objects first (above), and it will be ignored while the surface is tracked.'}
          </p>
          <div className="flex gap-2">
            <button type="button" id="surfaces-track" className={`${PRIMARY_BTN} flex-1 inline-flex items-center justify-center gap-1.5`} onClick={() => surfaces.trackMarkedSurface()}>
              <Icon name="surface" size={14} /> Track surface
            </button>
            <button type="button" id="surfaces-cancel" className={`${SECONDARY_BTN} flex-1`} onClick={() => surfaces.cancelMarking()}>Cancel</button>
          </div>
        </>
      )}

      {source && !running && !mark && (
        <button type="button" id="surfaces-mark" className={`${SECONDARY_BTN} inline-flex items-center justify-center gap-1.5`} onClick={() => surfaces.startMarking()}>
          <Icon name="surface" size={14} /> Mark a surface
        </button>
      )}

      {failed && (
        <p className="text-[12px] text-[var(--text-primary)] m-0" id="surfaces-status" role="alert">
          The surface couldn’t be tracked: {status.message}. Editing works as normal.
        </p>
      )}

      {list.length > 0 && (
        <div className="flex flex-col gap-1.5" id="surfaces-list">
          {list.map((s) => {
            const on = s.key === selected;
            const info = surfaces.describeSurface(s);
            return (
              <div key={s.key} className="flex items-center gap-1.5" data-surface-key={s.key}>
                <button
                  type="button"
                  className={`${ROW}  ${on ? 'border-[var(--accent-color)]' : 'border-[var(--border-color)]'}`}
                  aria-pressed={on}
                  onClick={() => show(s)}
                >
                  <span className={`text-[13px] font-semibold ${on ? 'text-[var(--accent-color)]' : 'text-[var(--text-primary)]'}`}>{s.label} · {info.title}</span>
                  <span className="text-[12px] text-[var(--text-muted)]">{info.detail}</span>
                  {info.note && <span className="text-[12px] text-[var(--text-muted)]" data-surface-note>{info.note}</span>}
                </button>
                <RowActions
                  label={`More actions for ${s.label}`}
                  items={[
                    { label: 'Show on the video', icon: 'show', onSelect: () => show(s) },
                    { label: 'Fix the corners here and track again', icon: 'surface', onSelect: () => surfaces.startMarking(s.key), disabled: running },
                    { label: 'Delete', icon: 'trash', danger: true, onSelect: () => setAsking(s) }
                  ]}
                />
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={!!asking} id="surface-delete-dialog" danger
        title="Delete this surface?"
        message={asking ? `${asking.label} and its tracking will be removed. Layers already pinned into it keep their place.` : ''}
        confirmLabel="Delete"
        onConfirm={() => { surfaces.deleteSurface(asking.key); setAsking(null); }}
        onCancel={() => setAsking(null)}
      />
    </div>
  );
}
