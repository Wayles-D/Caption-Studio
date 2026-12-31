/**
 * THE MIC IS ON (V2.9.139, src/js/components/recordVoice.js): over the video from
 * the countdown until the recording is kept, whatever panel is open, so the
 * person watches their video while they talk and always sees how to stop.
 */
import { useEffect } from 'react';
import { Icon } from './Icon.jsx';
import { DIALOG_PRIMARY, DIALOG_SECONDARY } from './ui/dialogButtons.js';
import { useRecordStore, stopRecording, cancelRecording, recordAgain, listenBack, keepRecording } from '../js/components/recordVoice.js';

const clock = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;

export function RecordingBar({ onStart }) {
  const { status, count, seconds, level, error } = useRecordStore();
  const live = status === 'asking' || status === 'countdown' || status === 'recording';
  useEffect(() => { if (status === 'asking') onStart?.(); }, [status, onStart]);
  useEffect(() => {
    if (!live) return undefined;
    // Space or Escape while the mic is on: this, and nothing else in the editor.
    const onKey = (e) => {
      if (e.key !== 'Escape' && e.key !== ' ') return;
      e.preventDefault(); e.stopPropagation();
      if (e.key === 'Escape') cancelRecording(); else stopRecording();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [live]);
  if (status === 'idle') return null;
  return (
    <div className="fixed inset-x-0 z-[1050] flex justify-center px-3 pointer-events-none" style={{ bottom: 'calc(env(safe-area-inset-bottom) + 16px)' }}>
      <section id="recording-bar" data-status={status} aria-label="Recording your voice"
        className="pointer-events-auto w-full max-w-[440px] rounded-2xl border border-[var(--border-color)] bg-[var(--bg-raised)] shadow-[var(--shadow-lg)] p-4 flex flex-col gap-3">
        <div className="flex items-center gap-3" role="status" aria-live="polite">
          {status === 'recording'
            ? <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-full bg-[#dc2626]" />
            : <Icon name={status === 'done' ? 'check' : status === 'error' ? 'alert' : status === 'saving' ? 'loading' : 'mic'} size={18} className={`shrink-0 text-[var(--accent-color)] ${status === 'saving' ? 'animate-spin' : ''}`} />}
          <span className="flex-1 text-[14px] font-semibold text-[var(--text-primary)]">
            {{ asking: 'Allow the microphone…', countdown: `Get ready: ${count}`, recording: 'Recording. Talk now', saving: 'Saving your voice…', done: 'Your voice is on the video', error: "That didn't work" }[status]}
          </span>
          {(status === 'recording' || status === 'done') && <span className="text-[14px] font-semibold tabular-nums text-[var(--text-secondary)]">{clock(seconds)}</span>}
        </div>
        {status === 'recording' && (
          <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-[var(--border-color)]">
            <div id="recording-level" className="h-full rounded-full bg-[var(--accent-color)] transition-[width] duration-75" style={{ width: `${Math.round(level * 100)}%` }} />
          </div>
        )}
        {error && <p role="alert" className="m-0 text-[13px] leading-snug text-[var(--text-secondary)]">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          {live && <button type="button" id="recording-cancel" className={DIALOG_SECONDARY} onClick={cancelRecording}>Cancel</button>}
          {status === 'recording' && <button type="button" id="recording-stop" className={DIALOG_PRIMARY} onClick={stopRecording}><Icon name="stop" size={14} />Stop</button>}
          {status === 'done' && (
            <>
              <button type="button" id="recording-again" className={`${DIALOG_SECONDARY} !px-3 !min-w-0 flex-auto whitespace-nowrap`} onClick={recordAgain}>Record again</button>
              <button type="button" id="recording-listen" className={`${DIALOG_SECONDARY} !px-3 !min-w-0 flex-auto whitespace-nowrap`} onClick={listenBack}>Listen</button>
              <button type="button" id="recording-keep" className={`${DIALOG_PRIMARY} !px-3 !min-w-0 flex-auto whitespace-nowrap`} onClick={keepRecording}>Keep it</button>
            </>
          )}
          {status === 'error' && (
            <>
              <button type="button" className={DIALOG_SECONDARY} onClick={keepRecording}>Close</button>
              <button type="button" id="recording-retry" className={DIALOG_PRIMARY} onClick={recordAgain}>Try again</button>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
