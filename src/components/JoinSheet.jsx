/**
 * PUT YOUR VIDEOS IN ORDER (V2.9.139, src/js/components/joinVideos.js): the
 * videos chosen, in the order they will play, and one button. Escape or Cancel
 * stops it at any point and leaves the project as it was.
 */
import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon.jsx';
import { DIALOG_PRIMARY, DIALOG_SECONDARY } from './ui/dialogButtons.js';
import { ICON_BTN, SECONDARY_BTN, HINT } from './LayerInspectorControls.jsx';
import { useJoinStore, addToJoin, moveJoinItem, removeJoinItem, closeJoin, startJoin, answerWhere, setJoinShape, setJoinFill, JOIN_SHAPES } from '../js/components/joinVideos.js';

const clock = (s) => (s > 0 && Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '');
const WORKING = { sending: 'Sending your videos…', making: 'Putting them together…', fetching: 'Almost ready…' };

function Row({ item, index, count }) {
  const [seconds, setSeconds] = useState(0);
  const name = item.file.name;
  return (
    <li className="flex min-w-0 items-center gap-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-card)] p-2" data-join-item={name}>
      <span className="w-5 shrink-0 text-center text-[13px] font-semibold text-[var(--text-secondary)]">{index + 1}</span>
      <video src={`${item.url}#t=0.1`} muted playsInline preload="metadata" aria-hidden="true" className="h-12 w-12 shrink-0 rounded-md bg-black object-cover"
        onLoadedMetadata={(e) => setSeconds(e.currentTarget.duration)} />
      <span className="min-w-0 flex-1 flex flex-col">
        <span className="truncate text-[13px] font-semibold text-[var(--text-primary)]" title={name}>{name}</span>
        <span className="text-[12px] text-[var(--text-muted)] tabular-nums">{clock(seconds)}</span>
      </span>
      <button type="button" className={ICON_BTN} disabled={index === 0} aria-label={`Move ${name} earlier`} onClick={() => moveJoinItem(item.id, -1)}><Icon name="chevron-up" size={15} /></button>
      <button type="button" className={ICON_BTN} disabled={index === count - 1} aria-label={`Move ${name} later`} onClick={() => moveJoinItem(item.id, 1)}><Icon name="chevron-down" size={15} /></button>
      <button type="button" className={ICON_BTN} aria-label={`Take out ${name}`} onClick={() => removeJoinItem(item.id)}><Icon name="trash" size={15} /></button>
    </li>
  );
}

function Choice({ label, id, value, options, onPick }) {
  return (
    <div className="flex flex-col gap-1.5" id={id} role="group" aria-label={label}>
      <span className="text-[12px] font-medium text-[var(--text-secondary)]">{label}</span>
      <div className="flex flex-wrap gap-1.5">
        {options.map(([v, name]) => (
          <button key={v} type="button" data-value={v} aria-pressed={value === v} onClick={() => onPick(v)}
            className={`h-9 flex-1 whitespace-nowrap rounded-lg border px-2.5 text-[12px] font-medium cursor-pointer ${value === v
              ? 'border-[var(--accent-color)] text-[var(--text-primary)] bg-[var(--bg-card)]' : 'border-[var(--border-color)] text-[var(--text-secondary)] bg-transparent'}`}>{name}</button>
        ))}
      </div>
    </div>
  );
}

function Sheet() {
  const { mode, items, phase, progress, error, shape, fill } = useJoinStore();
  const goRef = useRef(null); const moreRef = useRef(null);
  const busy = phase !== 'order'; const least = mode === 'add' ? 1 : 2;
  useEffect(() => {
    goRef.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeJoin(); } };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, []);
  const percent = Math.round(progress * 100);
  return (
    <div className="fixed inset-0 z-[1100] grid grid-cols-1 place-items-center bg-black/55 backdrop-blur-[2px] p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="join-title" id="join-sheet"
        className="bhynd-pop w-full max-w-[460px] max-h-[88vh] rounded-2xl border border-[var(--border-color)] bg-[var(--bg-raised)] shadow-[var(--shadow-lg)] p-5 flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <h2 id="join-title" className="m-0 text-[16px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
            {busy ? WORKING[phase] : mode === 'add' ? 'Add to your video' : 'Put your videos in order'}
          </h2>
          <p className="m-0 text-[13px] leading-relaxed text-[var(--text-secondary)]">
            {busy
              ? 'Keep this page open. Long videos take a few minutes.'
              : mode === 'add'
                ? 'They go after what you have. You can drag them anywhere on the timeline afterwards.'
                : 'You can still move, trim or delete each one on the timeline.'}
          </p>
        </div>
        {busy ? (
          <div className="flex items-center gap-3" id="join-progress">
            <div role="progressbar" aria-label={WORKING[phase]} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--border-color)]">
              <div className="h-full rounded-full bg-[var(--accent-color)] transition-[width] duration-300" style={{ width: `${percent}%` }} />
            </div>
            <span className="w-10 text-right text-[13px] font-semibold tabular-nums text-[var(--text-primary)]">{percent}%</span>
          </div>
        ) : (
          <>
            <ol className="m-0 p-0 list-none flex flex-col gap-2 overflow-y-auto min-h-0">
              {items.map((item, i) => <Row key={item.id} item={item} index={i} count={items.length} />)}
            </ol>
            <button type="button" id="join-more" className={`${SECONDARY_BTN} w-full inline-flex items-center justify-center gap-2`} onClick={() => moreRef.current?.click()}><Icon name="plus" size={15} />Add another</button>
            <input ref={moreRef} id="join-more-input" type="file" multiple accept="video/mp4,video/x-m4v,video/quicktime,video/webm" hidden
              onChange={(e) => { addToJoin([...e.target.files]); e.target.value = ''; }} />
            {mode === 'new' && <Choice label="Shape" id="join-shape" value={shape} onPick={setJoinShape} options={JOIN_SHAPES.map((s) => [s, s === 'first' ? 'Like the first' : s])} />}
            <Choice label="A video of another shape" id="join-fill" value={fill ? 'fill' : 'whole'} onPick={(v) => setJoinFill(v === 'fill')}
              options={[['whole', 'Show all of it'], ['fill', 'Fill the frame']]} />
            {items.length < least && <p className={HINT}>{mode === 'add' ? 'Choose a video to add.' : 'Choose at least two.'}</p>}
          </>
        )}
        {error && <p role="alert" id="join-error" className="m-0 text-[13px] text-[var(--error)]">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" id="join-cancel" className={DIALOG_SECONDARY} onClick={closeJoin}>Cancel</button>
          {!busy && <button type="button" id="join-go" ref={goRef} className={DIALOG_PRIMARY} disabled={items.length < least} onClick={startJoin}>{mode === 'add' ? 'Add' : 'Put them together'}</button>}
        </div>
      </div>
    </div>
  );
}

/** A video picked in Media: the next part of the video, or shown over it (V2.9.142). */
function Where({ count }) {
  const first = useRef(null); const it = count === 1 ? 'this video' : `these ${count} videos`;
  useEffect(() => {
    first.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); answerWhere(null); } };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, []);
  const big = 'w-full min-h-[64px] rounded-xl border border-[var(--border-color)] bg-[var(--bg-card)] hover:border-[var(--accent-color)] px-4 py-3 text-left flex items-center gap-3 cursor-pointer';
  const option = (where, icon, title, text, ref) => (
    <button type="button" ref={ref} id={`where-${where}`} className={big} onClick={() => answerWhere(where)}>
      <Icon name={icon} size={20} className="shrink-0 text-[var(--text-primary)]" />
      <span className="flex flex-col gap-0.5">
        <span className="text-[14px] font-semibold text-[var(--text-primary)]">{title}</span>
        <span className="text-[12px] leading-snug text-[var(--text-secondary)]">{text}</span>
      </span>
    </button>
  );
  return (
    <div className="fixed inset-0 z-[1100] grid grid-cols-1 place-items-center bg-black/55 backdrop-blur-[2px] p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="where-title" id="where-sheet"
        className="bhynd-pop w-full max-w-[420px] rounded-2xl border border-[var(--border-color)] bg-[var(--bg-raised)] shadow-[var(--shadow-lg)] p-5 flex flex-col gap-3">
        <h2 id="where-title" className="m-0 text-[16px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">Where should {it} go?</h2>
        {option('next', 'film', 'After your video', 'It plays next. You can put a transition between them.', first)}
        {option('over', 'layers', 'Over your video', 'It goes in Media, to cover part of the picture while your voice plays on.')}
        <div className="flex justify-end"><button type="button" id="where-cancel" className={DIALOG_SECONDARY} onClick={() => answerWhere(null)}>Cancel</button></div>
      </div>
    </div>
  );
}

export function JoinSheet() {
  const mode = useJoinStore((s) => s.mode); const asking = useJoinStore((s) => s.asking);
  if (asking) return <Where count={asking.files.length} />;
  return mode ? <Sheet /> : null;
}
