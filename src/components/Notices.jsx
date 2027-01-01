/**
 * THE EDITOR'S MESSAGES (V2.9.145). NoticeBar: one message at a time, over the
 * header, never over the video; its first sentence is the news, the rest what
 * to do about it, and a thin line runs out as it does. A press closes it.
 * PreviewJob: the smoother copy being made, as a ring that fills; press it to
 * be told what it is. PreviewWait: the same, large, where there is no picture
 * to see yet (a video this browser cannot play until the copy is there).
 */
import { useEffect, useState } from 'react';
import { useNotices, hush, say } from '../store/noticeStore.js';

const ABOUT = 'Making a smoother copy of your video. Keep editing: it changes over by itself.';
const percent = (job) => (job.share != null && job.state === 'making' ? `${Math.round(job.share * 100)}%` : '');

export function NoticeBar() {
  const { message, shown, round, seconds } = useNotices();
  const cut = message.search(/[.!?] (?=\S)/); const [news, more] = cut < 0 ? [message, ''] : [message.slice(0, cut + 1), message.slice(cut + 2)];
  return (
    <div className="bhynd-notice-place" data-shown={shown}>
      <div id="app-toast" role="status" aria-live="polite" onClick={hush} title={shown ? 'Close' : undefined} className="bhynd-notice">
        <span className="bhynd-notice-words"><span className="bhynd-notice-news">{news}</span>{more && <span className="bhynd-notice-more"> {more}</span>}</span>
        <span key={round} className="bhynd-notice-time" style={{ animationDuration: `${seconds}s` }} aria-hidden="true" />
      </div>
    </div>
  );
}

function Ring({ job, size }) {
  const r = 8; const around = 2 * Math.PI * r; const done = job.state === 'done'; const known = done || (job.share != null && job.state === 'making');
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true" className={known ? '' : 'bhynd-ring-turning'}>
      <circle cx="10" cy="10" r={r} stroke="currentColor" opacity="0.2" />
      <circle cx="10" cy="10" r={r} stroke="currentColor" transform="rotate(-90 10 10)" strokeDasharray={around} strokeDashoffset={around * (1 - (known ? Math.max(0.03, done ? 1 : job.share) : 0.28))} className="bhynd-ring-line" />
      {done && <path d="M6.6 10.3l2.3 2.3 4.4-4.9" stroke="currentColor" className="bhynd-ring-tick" pathLength="1" />}
    </svg>
  );
}

/** `short`: on a phone, the ring and its number alone. */
export function PreviewJob({ short = false }) {
  const job = useNotices((s) => s.job);
  if (!job) return null;
  const label = job.state === 'done' ? 'Preview ready' : 'Smoothing preview'; const number = percent(job);
  return (
    <button type="button" id="preview-notice" data-state={job.state} onClick={() => say(job.state === 'done' ? 'Your video plays smoothly now.' : ABOUT)} aria-label={`${label}${number && ` ${number}`}. What is this?`} title={ABOUT}
      className={`bhynd-rise shrink-0 h-ctl-xs inline-flex items-center gap-1.5 rounded-full text-[12px] font-semibold cursor-pointer whitespace-nowrap tabular-nums text-[var(--text-primary)]
        ${short ? 'px-2 border border-[var(--border-color)] bg-[var(--bg-raised)] shadow-[var(--shadow-md)]' : 'px-2.5 border-0 bg-transparent hover:bg-[var(--bg-hover)]'}`}>
      <Ring job={job} size={short ? 18 : 16} />
      {short ? number && <span>{number}</span> : <span className="text-[var(--text-secondary)]">{label}{number && <span className="text-[var(--text-primary)]"> {number}</span>}</span>}
    </button>
  );
}

export function PreviewWait() {
  const job = useNotices((s) => s.job); const waiting = !!job && job.state !== 'done'; const [blind, setBlind] = useState(false);
  // No picture at all: the browser cannot play this kind of video itself.
  useEffect(() => {
    if (!waiting) { setBlind(false); return undefined; }
    const look = () => { const v = document.getElementById('preview-video'); setBlind(!!v && (!!v.error || (v.readyState >= 1 && !v.videoWidth))); };
    look(); const every = setInterval(look, 700); return () => clearInterval(every);
  }, [waiting]);
  if (!waiting || !blind) return null;
  return (
    <div id="preview-wait" className="absolute inset-0 z-30 grid place-items-center p-4 text-center text-[#F4F4F6] pointer-events-none">
      <div className="flex flex-col items-center gap-3">
        <Ring job={job} size={44} />
        <div className="flex flex-col gap-1"><span className="text-[15px] font-semibold">Getting your video ready {percent(job)}</span><span className="text-[12.5px] leading-snug text-[#A9A9B2]">You can start editing.</span></div>
      </div>
    </div>
  );
}
