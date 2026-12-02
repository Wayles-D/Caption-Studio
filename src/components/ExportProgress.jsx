/**
 * THE EXPORT SHEET (V2.9.16) — where an export can be watched, from the
 * moment it is asked for until the file is saved. Every number on it is a
 * real count (store/exportProgressStore.js): parts drawn, pieces finished,
 * seconds of video written, megabytes received. A bar only fills as far as
 * its count says, a percentage reaches 100 only when the step has, and time
 * left is given for the step in progress once it has run long enough to know.
 *
 * A dialog on a computer, a sheet from the bottom on a phone. The app's own
 * theme tokens throughout, so light and dark both follow.
 */
import { useEffect, useState } from 'react';
import { useExportProgressStore, EXPORT_STEPS, stepIndexOf } from '../store/exportProgressStore.js';
import { ConfirmDialog } from './ui/ConfirmDialog.jsx';
import { Icon } from './Icon.jsx';

const MB = 1024 * 1024;

const clock = (seconds) => {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
};

const megabytes = (bytes) => (bytes / MB >= 100 ? (bytes / MB).toFixed(0) : (bytes / MB).toFixed(1));

/** "About 2 min left in this step" — or nothing until the step's own rate is known. */
function timeLeft(fraction, stageMs) {
  if (!(fraction >= 0.03) || fraction >= 1 || stageMs < 3000) return null;
  const seconds = (stageMs / 1000) * (1 - fraction) / fraction;
  if (seconds < 10) return 'A few seconds left in this step';
  if (seconds < 60) return `About ${Math.round(seconds / 5) * 5} seconds left in this step`;
  const minutes = Math.round(seconds / 60);
  return `About ${minutes} min left in this step`;
}

/** What the step in progress has done, in its own unit. */
function countLine({ unit, done, total, frames }, stageMs) {
  if (done == null) return null;
  const n = (v) => Number(v).toLocaleString();
  if (unit === 'parts') return `${n(done)} of ${n(total)} parts${frames ? ` · ${n(frames)} frames` : ''}`;
  if (unit === 'pieces') return `${n(done)} of ${n(total)} pieces`;
  if (unit === 'seconds') return total ? `${clock(done)} of ${clock(total)} of video` : `${clock(done)} of video`;
  if (unit === 'bytes') {
    const rate = stageMs > 800 ? done / (stageMs / 1000) : 0;
    return `${megabytes(done)}${total ? ` of ${megabytes(total)}` : ''} MB${rate ? ` · ${megabytes(rate)} MB/s` : ''}`;
  }
  return null;
}

/** Re-renders once a second while the export runs, so elapsed time moves. */
function useNow(active) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

const BTN = `h-10 px-4 rounded-lg text-[13px] font-semibold cursor-pointer inline-flex items-center justify-center gap-2
  transition-[background-color,transform] duration-[var(--dur-fast)] active:scale-[0.98]`;
const PRIMARY = `${BTN} border-0 bg-[var(--accent-gradient)] text-[var(--text-on-accent)] hover:bg-[var(--accent-hover)] shadow-[var(--shadow-glow)]`;
const SECONDARY = `${BTN} border border-[var(--border-color)] bg-transparent text-[var(--text-primary)] hover:bg-[var(--bg-hover)]`;

export function ExportProgress({ onRetry }) {
  const s = useExportProgressStore();
  const [askStop, setAskStop] = useState(false);
  const running = s.status === 'running';
  useNow(running);
  const now = Date.now();

  if (s.status === 'idle' || s.status === 'cancelled') return null;

  const steps = EXPORT_STEPS.filter((step) => step.key !== 'save' || s.withDownload);
  // Running or failed: the step it is on (or stopped at). Finished: past them all.
  const current = s.status === 'running' || s.status === 'error' ? stepIndexOf(s.stage) : steps.length;
  const stageMs = now - s.stageStartedAt;
  const fraction = s.total > 0 && s.done != null ? Math.min(1, s.done / s.total) : null;
  const percent = fraction == null ? null : Math.floor(fraction * 100);
  const left = running ? timeLeft(fraction, stageMs) : null;
  const elapsed = clock(((running ? now : s.endedAt || now) - s.startedAt) / 1000);

  const title = {
    running: 'Exporting your video',
    ready: 'Your video is ready',
    done: s.withDownload ? 'Your video is saved' : 'Your video is ready',
    error: 'The export stopped'
  }[s.status];
  const subtitle = {
    running: 'Keep this page open until it finishes.',
    ready: 'Save it to your Photos, or share it straight to an app.',
    done: s.savedHow === 'share' ? 'Shared from your device.'
      : s.savedHow === 'browser' ? 'Your browser is downloading it — its own download list shows how far it is.'
      : s.withDownload ? 'It is in your Downloads.' : 'Download it when you are ready.',
    error: s.error
  }[s.status];

  return (
    <div className="fixed inset-0 z-[1100] grid place-items-end sm:place-items-center bg-black/55 backdrop-blur-[2px] sm:p-4">
      <section
        role="dialog" aria-modal="true" aria-labelledby="export-progress-title" aria-describedby="export-progress-subtitle"
        id="export-progress" data-status={s.status} data-stage={s.stage}
        className="bhynd-export-sheet w-full sm:max-w-[440px] rounded-t-2xl sm:rounded-2xl border border-[var(--border-color)] bg-[var(--bg-raised)] shadow-[var(--shadow-lg)]
          p-5 pb-[calc(20px+env(safe-area-inset-bottom))] sm:pb-5 flex flex-col gap-4 max-h-[92dvh] overflow-y-auto"
      >
        <header className="flex items-start gap-3">
          <span aria-hidden="true" className={`mt-0.5 w-9 h-9 rounded-xl shrink-0 grid place-items-center
            ${s.status === 'error' ? 'bg-[color-mix(in_srgb,#dc2626_14%,transparent)] text-[#dc2626]' : 'bg-[var(--accent-wash-bg)] text-[var(--text-primary)]'}`}>
            <Icon name={s.status === 'error' ? 'alert' : running ? 'download' : 'check'} size={18} />
          </span>
          <div className="flex-1 min-w-0 flex flex-col gap-0.5">
            <h2 id="export-progress-title" className="m-0 text-[16px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">{title}</h2>
            <p id="export-progress-subtitle" className="m-0 text-[12.5px] leading-snug text-[var(--text-secondary)]">{subtitle}</p>
          </div>
          <span className="shrink-0 text-[12px] font-medium text-[var(--text-secondary)] font-[family-name:var(--font-mono)] tabular-nums" id="export-progress-elapsed" title="Time so far">
            {elapsed}
          </span>
        </header>

        <ol className="m-0 p-0 list-none flex flex-col gap-1" aria-label="Export steps">
          {steps.map((step, i) => {
            const isDone = i < current;
            const isNow = i === current && running;
            const skipped = isDone && !step.stages.some((st) => s.seen.includes(st)) && step.key !== 'prepare';
            const failedHere = s.status === 'error' && i === current;
            const line = isNow ? countLine(s, stageMs) : null;
            return (
              <li key={step.key} data-step={step.key} data-state={isNow ? 'now' : isDone ? (skipped ? 'skipped' : 'done') : 'next'}
                className={`rounded-xl px-3 py-2.5 flex flex-col gap-2 ${isNow ? 'bg-[var(--accent-wash-bg)]' : ''}`}
                aria-current={isNow ? 'step' : undefined}>
                <div className="flex items-center gap-3">
                  <span aria-hidden="true" className={`w-5 h-5 rounded-full shrink-0 grid place-items-center
                    ${isDone && !skipped ? 'bg-[var(--text-primary)] text-[var(--bg-raised)]'
                      : failedHere ? 'bg-[#dc2626] text-white'
                      : isNow ? 'border-2 border-[var(--text-primary)]'
                      : 'border-2 border-[var(--border-color-hover)]'}`}>
                    {isDone && !skipped && <Icon name="check" size={12} strokeWidth={3} />}
                    {failedHere && <Icon name="alert" size={12} strokeWidth={2.5} />}
                    {isNow && <span className="bhynd-export-live w-2 h-2 rounded-full bg-[var(--text-primary)]" />}
                  </span>
                  <span className={`flex-1 min-w-0 text-[13.5px] ${isNow ? 'font-semibold text-[var(--text-primary)]' : isDone && !skipped ? 'font-medium text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'}`}>
                    {step.key === 'draw' && s.stage === 'chunks' && isNow ? 'Finishing pieces' : step.key === 'write' && s.stage === 'join' && isNow ? 'Joining the pieces' : step.label}
                  </span>
                  <span className="shrink-0 text-[12px] text-[var(--text-secondary)] font-[family-name:var(--font-mono)] tabular-nums">
                    {skipped ? 'Not needed' : isNow && percent != null ? `${percent}%` : isNow ? 'Starting' : ''}
                  </span>
                </div>
                {isNow && (
                  <div className="flex flex-col gap-1.5 pl-8">
                    <div className="h-1.5 rounded-full bg-[var(--border-color)] overflow-hidden"
                      role="progressbar" aria-label={step.label} aria-valuemin={0} aria-valuemax={100}
                      aria-valuenow={percent ?? undefined} aria-valuetext={line || 'Starting'}>
                      <div className="h-full rounded-full bg-[var(--text-primary)] transition-[width] duration-200 ease-out" style={{ width: `${percent ?? 0}%` }} />
                    </div>
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-[11.5px] text-[var(--text-secondary)]">
                      <span className="whitespace-nowrap font-[family-name:var(--font-mono)] tabular-nums" id="export-progress-count">{line || (step.key === 'prepare' ? 'Sending your project' : 'Counting the work')}</span>
                      {left && <span className="whitespace-nowrap" id="export-progress-left">{left}</span>}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ol>

        <footer className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          {running && (
            <button type="button" id="export-progress-stop" className={SECONDARY} onClick={() => setAskStop(true)}>
              <Icon name="stop" size={14} /> Stop export
            </button>
          )}
          {s.status === 'ready' && (
            <>
              <button type="button" id="export-progress-file" className={SECONDARY} onClick={() => s.saveFile()}>
                <Icon name="download" size={15} /> Download file
              </button>
              <button type="button" id="export-progress-share" className={PRIMARY} onClick={() => s.share()}>
                <Icon name="share" size={15} /> Save or share
              </button>
            </>
          )}
          {s.status === 'done' && (
            <>
              {s.file && (
                <button type="button" id="export-progress-again" className={SECONDARY} onClick={() => s.saveFile()}>
                  <Icon name="download" size={15} /> Save again
                </button>
              )}
              <button type="button" id="export-progress-close" className={PRIMARY} onClick={() => s.reset()} autoFocus>Done</button>
            </>
          )}
          {s.status === 'error' && (
            <>
              <button type="button" id="export-progress-close" className={SECONDARY} onClick={() => s.reset()}>Close</button>
              {onRetry && <button type="button" id="export-progress-retry" className={PRIMARY} onClick={() => { s.reset(); onRetry(); }}>Try again</button>}
            </>
          )}
        </footer>
      </section>

      <ConfirmDialog
        open={askStop && running}
        id="export-stop-confirm"
        title="Stop this export?"
        message="The video stops being made now, and what is done so far is thrown away. Your project stays as it is."
        confirmLabel="Stop export"
        cancelLabel="Keep exporting"
        danger
        onConfirm={() => { setAskStop(false); s.cancel(); }}
        onCancel={() => setAskStop(false)}
      />
    </div>
  );
}
