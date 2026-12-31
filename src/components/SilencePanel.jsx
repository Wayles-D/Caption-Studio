/**
 * REMOVE PAUSES (V2.5.0) — silence detection as a proposal, never an edit.
 *
 * The recording's loudness is measured on the server once (GET
 * /api/upload/energy) and analysed HERE (shared/silence.js), so the two
 * settings answer instantly. Each pause found is listed: tick or untick it,
 * nudge either edge, listen to it. "Preview result" plays the video with the
 * ticked pauses removed and puts everything back when stopped; "Remove"
 * applies them all as one edit (videoEditing.js's removeSourceRanges) — one
 * Undo brings them back. Nothing is cut until then.
 *
 * Settings and decisions are kept in the browser (src/store/silenceStore.js).
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { appState, subscribe } from '../js/state.js';
import { useSilenceStore } from '../store/silenceStore.js';
import { findSilences, SILENCE_RANGES } from '../../shared/silence.js';
import { sourceSpanToTimeline } from '../../shared/timelineMap.js';
import { getSegments, seekSource, seekTimeline, getTimelineTime } from '../js/timelineClock.js';
import * as videoEditing from '../js/components/videoEditing.js';
import { matchCuts, applyJoins } from '../js/components/cleanUpVideo.js';
import { CARD, SECTION_TITLE, HINT, GROUP_LABEL, SLIDER, VALUE_BADGE, PRIMARY_BTN, SECONDARY_BTN } from './LayerInspectorControls.jsx';

/** Re-renders when the project's words, job or edits change. */
function useProject() {
  return useSyncExternalStore(
    (onChange) => {
      const stops = ['words', 'baseName', 'videoEdits'].map((key) => subscribe(key, onChange));
      return () => stops.forEach((stop) => stop());
    },
    () => `${appState.baseName}|${(appState.words || []).length}|${JSON.stringify(appState.videoEdits || null)}`
  );
}

const NUDGE = 0.05;
// One empty value, so a project with no decisions yet does not make a new one every render.
const NO_DECISIONS = Object.freeze({});
const MIN_LENGTH = 0.1;
const formatTime = (t) => {
  const m = Math.floor(t / 60);
  const s = (t - m * 60).toFixed(2).padStart(5, '0');
  return `${m}:${s}`;
};

export function SilencePanel({ onNotify }) {
  useProject();
  const baseName = appState.baseName || null;
  const words = appState.words || [];
  // Only what the panel shows — never the timeline overlay it writes (that would loop).
  const minSilence = useSilenceStore((s) => s.minSilence);
  const sensitivity = useSilenceStore((s) => s.sensitivity);
  const energyStatus = useSilenceStore((s) => s.energyStatus);
  const energyFor = useSilenceStore((s) => s.energyFor);
  const energyError = useSilenceStore((s) => s.energyError);
  const reviews = useSilenceStore((s) => s.reviews);
  const { setMinSilence, setSensitivity, loadEnergy, decide, resetReview } = useSilenceStore.getState();
  const energy = energyStatus === 'ready' && energyFor === baseName ? useSilenceStore.getState().energyOf(baseName) : null;
  const [preview, setPreview] = useState(null); // { snapshot } while the result is being previewed
  const previewRef = useRef(null);
  previewRef.current = preview;

  // The proposals, with this project's decisions on them.
  const decisions = reviews[baseName]?.decisions || NO_DECISIONS;
  const proposals = useMemo(() => {
    if (!energy) return [];
    const found = findSilences(energy.db, { windowSeconds: energy.windowSeconds, words, minSilence, sensitivity }).proposals;
    const segments = getSegments();
    return found.map((p) => {
      const d = decisions[p.id] || {};
      const start = Math.max(p.gapStart, Math.min(d.start ?? p.start, p.gapEnd - MIN_LENGTH));
      const end = Math.min(p.gapEnd, Math.max(d.end ?? p.end, start + MIN_LENGTH));
      // Already cut away (applied before, or by hand): shown, not offered again.
      const removed = sourceSpanToTimeline(segments, start, end).length === 0;
      return { ...p, start, end, length: end - start, ticked: removed ? false : (d.ticked ?? p.ticked), removed };
    });
  }, [energy, words, minSilence, sensitivity, decisions, appState.videoEdits]);
  const ticked = proposals.filter((p) => p.ticked);
  const savedSeconds = ticked.reduce((s, p) => s + p.length, 0);

  // Shown on the timeline's video strip while the panel is open (timelinePanel.js reads this).
  useEffect(() => {
    useSilenceStore.setState({ overlay: proposals.filter((p) => !p.removed).map((p) => ({ start: p.start, end: p.end, ticked: p.ticked })) });
  }, [proposals]);
  useEffect(() => () => useSilenceStore.setState({ overlay: [] }), []);

  const stopPreview = (current = preview) => {
    if (!current) return;
    document.getElementById('preview-video')?.pause();
    videoEditing.restoreSnapshot(current.snapshot);
    previewRef.current = null;
    setPreview(null);
  };
  // Closing the panel mid-preview puts the project back (on closing only —
  // never after Remove, which ends the preview itself and must stand).
  useEffect(() => () => { if (previewRef.current) videoEditing.restoreSnapshot(previewRef.current.snapshot); }, []);

  const startPreview = () => {
    if (!ticked.length) return;
    const snapshot = videoEditing.snapshotForTrim();
    const first = ticked[0];
    const removed = videoEditing.removeSourceRanges(ticked.map((p) => [p.start, p.end]), { recordHistory: false });
    if (!removed) return;
    setPreview({ snapshot });
    // From a moment before the first removed pause.
    const at = Math.max(0, (sourceSpanToTimeline(getSegments(), Math.max(0, first.start - 2), first.start)[0]?.start ?? getTimelineTime()));
    seekTimeline(at);
    const v = document.getElementById('preview-video');
    v?.play().catch(() => {});
  };

  const [removing, setRemoving] = useState(false);
  const apply = async () => {
    if (preview) stopPreview();
    setRemoving(true);
    // Cut exactly where chosen, each cut blended so it is hard to see (V2.9.137).
    const cuts = ticked.map((p) => ({ id: p.id, kind: 'join', out: [p.start, p.start], in: [p.end, p.end], endsAt: p.start, startsAt: p.end, target: 0 }));
    const { joins } = await matchCuts(baseName, cuts, { exact: true });
    setRemoving(false);
    if (appState.baseName !== baseName) return;
    const n = applyJoins(joins);
    if (n) onNotify?.(`Removed ${ticked.length} ${ticked.length === 1 ? 'pause' : 'pauses'} (${savedSeconds.toFixed(1)}s). Undo brings them back.`);
  };

  const listen = (p) => {
    if (preview) return;
    seekSource(Math.max(0, p.start - 1));
    document.getElementById('preview-video')?.play().catch(() => {});
  };

  const nudge = (p, edge, by) => {
    if (edge === 'start') decide(baseName, p.id, { start: Math.max(p.gapStart, Math.min(p.end - MIN_LENGTH, +(p.start + by).toFixed(3))) });
    else decide(baseName, p.id, { end: Math.min(p.gapEnd, Math.max(p.start + MIN_LENGTH, +(p.end + by).toFixed(3))) });
  };

  if (!baseName) {
    return (
      <div className={CARD} id="silence-panel">
        <span className={SECTION_TITLE}>Remove pauses</span>
        <p className={HINT}>Upload a video first: the pauses are found in its sound.</p>
      </div>
    );
  }

  return (
    <div className={CARD} id="silence-panel">
      <span className={SECTION_TITLE}>Find pauses by sound</span>
      <p className={HINT}>BHYND finds the pauses in your recording and suggests which to remove. Nothing is cut until you choose.</p>

      <div className="flex flex-col gap-1.5">
        <span className={GROUP_LABEL}>Shortest pause</span>
        <div className="flex items-center gap-2">
          <input id="silence-min" type="range" className={SLIDER} aria-label="Shortest pause" min={SILENCE_RANGES.minSilence[0]} max={SILENCE_RANGES.minSilence[1]} step={0.1} value={minSilence} disabled={!!preview} onChange={(e) => setMinSilence(e.target.value)} />
          <span className={VALUE_BADGE}>{minSilence.toFixed(1)}s</span>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className={GROUP_LABEL}>Sensitivity</span>
        <div className="flex items-center gap-2">
          <input id="silence-sensitivity" type="range" className={SLIDER} aria-label="Sensitivity" min={0} max={1} step={0.05} value={sensitivity} disabled={!!preview} onChange={(e) => setSensitivity(e.target.value)} />
          <span className={VALUE_BADGE}>{sensitivity < 0.34 ? 'Less' : sensitivity > 0.66 ? 'More' : 'Medium'}</span>
        </div>
        <p className={HINT}>More finds quieter stretches in a noisy room; less only finds near-silence.</p>
      </div>

      {energyStatus !== 'ready' || energyFor !== baseName ? (
        <>
          <button type="button" id="silence-find" className={PRIMARY_BTN} disabled={energyStatus === 'loading'} onClick={() => loadEnergy(baseName)}>
            {energyStatus === 'loading' && energyFor === baseName ? 'Listening to your video…' : 'Find pauses'}
          </button>
          {energyStatus === 'error' && energyFor === baseName && <p className={HINT} role="alert" id="silence-error">{energyError}</p>}
        </>
      ) : (
        <>
          {!words.length && <p className={HINT}>No transcript yet: pauses are found from the sound alone, so a very quiet word could be listed. Check each one.</p>}
          <p className="text-[12px] font-semibold text-[var(--text-secondary)] m-0" id="silence-summary" aria-live="polite">
            {proposals.length
              ? `${proposals.length} found · ${ticked.length} ticked · ${savedSeconds.toFixed(1)}s would go`
              : 'No pauses found at these settings.'}
          </p>
          <ul className="list-none m-0 p-0 flex flex-col gap-1.5 max-h-[340px] overflow-y-auto" id="silence-list">
            {proposals.map((p) => (
              <li key={p.id} data-silence-id={p.id} className={`flex flex-col gap-2 px-2.5 py-2 rounded-[var(--radius-sm)] border bg-[var(--bg-input)] ${p.ticked ? 'border-[var(--accent-color)]' : 'border-[var(--border-color)]'} ${p.removed ? 'opacity-50' : ''}`}>
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="w-4 h-4 accent-[var(--accent-color)] cursor-pointer shrink-0"
                    aria-label={`Remove the ${p.label.toLowerCase()} at ${formatTime(p.start)}`}
                    checked={p.ticked}
                    disabled={p.removed || !!preview}
                    onChange={(e) => decide(baseName, p.id, { ticked: e.target.checked })}
                  />
                  <span className="text-[12px] font-semibold text-[var(--text-primary)]">{p.removed ? `${p.label} · removed` : p.label}</span>
                  <span className="ml-auto text-[11px] text-[var(--text-muted)] tabular-nums whitespace-nowrap">{formatTime(p.start)} – {formatTime(p.end)} · {p.length.toFixed(2)}s</span>
                </div>
                {!p.removed && (
                  <div className="flex items-center gap-3 pl-6">
                    <EdgeNudge label="Start" onEarlier={() => nudge(p, 'start', -NUDGE)} onLater={() => nudge(p, 'start', NUDGE)} disabled={!!preview} />
                    <EdgeNudge label="End" onEarlier={() => nudge(p, 'end', -NUDGE)} onLater={() => nudge(p, 'end', NUDGE)} disabled={!!preview} />
                    <button type="button" className="ml-auto h-ctl-sm px-3 bg-transparent border border-[var(--border-color)] rounded-[var(--radius-sm)] text-[12px] font-semibold text-[var(--text-secondary)] cursor-pointer hover:border-[var(--accent-color)] hover:text-[var(--accent-color)] disabled:opacity-40" disabled={!!preview} onClick={() => listen(p)} aria-label={`Listen to the ${p.label.toLowerCase()} at ${formatTime(p.start)}`}>Listen</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <button type="button" id="silence-preview" className={`${SECONDARY_BTN} flex-1`} disabled={!preview && !ticked.length} onClick={() => (preview ? stopPreview() : startPreview())}>
              {preview ? 'Stop preview' : 'Preview result'}
            </button>
            <button type="button" id="silence-apply" className={`${PRIMARY_BTN} flex-1 disabled:opacity-40 disabled:cursor-default`} disabled={!ticked.length || removing} onClick={apply}>
              {removing ? 'Removing…' : ticked.length ? `Remove ${ticked.length} ${ticked.length === 1 ? 'pause' : 'pauses'}` : 'Remove pauses'}
            </button>
          </div>
          <button type="button" id="silence-reset" className={SECONDARY_BTN} disabled={!!preview} onClick={() => resetReview(baseName)}>Start over</button>
        </>
      )}
    </div>
  );
}

/** Two small buttons moving one edge of a pause earlier or later by NUDGE. */
function EdgeNudge({ label, onEarlier, onLater, disabled }) {
  const btn = 'w-6 h-7 bg-transparent border border-[var(--border-color)] text-[12px] font-bold text-[var(--text-secondary)] cursor-pointer hover:border-[var(--accent-color)] hover:text-[var(--accent-color)] disabled:opacity-40';
  return (
    <span className="flex items-center gap-1.5" role="group" aria-label={`${label} of the pause`}>
      <span className="text-[11px] text-[var(--text-muted)]" aria-hidden="true">{label}</span>
      <span className="flex items-center">
      <button type="button" className={`${btn} rounded-l-[var(--radius-sm)]`} disabled={disabled} onClick={onEarlier} aria-label={`Move the ${label.toLowerCase()} earlier`} title={`${label} earlier`}>−</button>
      <button type="button" className={`${btn} rounded-r-[var(--radius-sm)] border-l-0`} disabled={disabled} onClick={onLater} aria-label={`Move the ${label.toLowerCase()} later`} title={`${label} later`}>+</button>
      </span>
    </span>
  );
}
