/**
 * MOVE A CAPTION WORD BY HAND (V2.9.147, src/js/components/wordMove.js): one
 * button on the video while a word is selected. Press it, drag the word where
 * it should go, let go. What can be said about the result then takes its
 * place: redo, slower, faster, behind, remove. No settings.
 *
 * On a phone the video is too small to cover: there it stands in for the
 * timeline's row of tools while the word is selected, or, when a sheet is open
 * over those, is the first thing in the sheet.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useMediaQuery } from '../hooks/useMediaQuery.js';
import { appState, subscribe } from '../js/state.js';
import { getSelectedCaptionWord, onSelectionChange } from '../js/components/canvasTransform.js';
import { cancelTamSegmentation, cancelPicking } from '../js/components/tamSegmentation.js';
import { useFollowStore } from '../store/followStore.js';
import {
  useWordMove, startWordMove, cancelWordMove, dragWordTo, finishWordMove, changeWordSpeed, toggleWordBehind,
  removeWordMove, isWordBehind, wordMoveOf, wordText, isWordJob
} from '../js/components/wordMove.js';
import { getCanvasContentRect } from '../js/utils/canvasGeometry.js';

const BTN = `border-0 cursor-pointer rounded-full min-h-9 px-3 text-[12.5px] font-semibold whitespace-nowrap
  aria-pressed:bg-[#F3F4F7] aria-pressed:text-[#101014] aria-pressed:ring-1 aria-pressed:ring-black/20 focus-visible:outline-2 focus-visible:outline-current`;
const PLAIN = `${BTN} bg-transparent text-inherit hover:bg-[color-mix(in_srgb,currentColor_15%,transparent)]`;
const ON_VIDEO = 'absolute top-2 left-1/2 -translate-x-1/2 z-[60] flex flex-wrap items-center justify-center gap-0.5 rounded-[22px] p-1 bg-[rgba(16,16,20,0.86)] text-white shadow-[0_6px_24px_rgba(0,0,0,0.45)] w-max max-w-[calc(100%-12px)]';
const IN_SHEET = 'flex items-center justify-center gap-0.5 px-1 pb-2 text-[var(--text-primary)]';
const IN_ROW = 'absolute top-0 inset-x-0 z-[15] h-[60px] flex items-center justify-center gap-0.5 px-1 bg-[var(--bg-sidebar)] text-[var(--text-primary)]';

/** The bar itself: over the top of the video, or on a phone in the timeline's tool row. */
function Bar({ children, ...rest }) {
  const wide = useMediaQuery('(min-width: 1024px)');
  const slot = useWordMove((s) => s.slot);
  if (!wide && slot) return createPortal(<div className={IN_SHEET} {...rest}>{children}</div>, slot);
  const row = wide ? null : document.querySelector('.editor-timeline');
  if (row?.offsetHeight > 60) return createPortal(<div className={IN_ROW} {...rest}>{children}</div>, row);
  return <div className={ON_VIDEO} {...rest}>{children}</div>;
}

const watchWord = (onChange) => {
  const stops = [onSelectionChange(onChange), subscribe('captionTransforms', onChange), subscribe('words', onChange)];
  return () => stops.forEach((stop) => stop?.());
};

/** The whole video, waiting for the drag: the finger's line shows as it goes. */
function DragField() {
  const ref = useRef(null);
  const [line, setLine] = useState('');
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); cancelWordMove(); } };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, []);
  const pointer = useRef(null);
  const at = (e) => { const r = getCanvasContentRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; };
  const add = (e) => {
    // Every point the finger passed, not only one a frame.
    const all = e.nativeEvent.getCoalescedEvents?.() || [];
    (all.length ? all : [e.nativeEvent]).forEach((p) => dragWordTo(at(p), p.timeStamp / 1000));
    const r = ref.current.getBoundingClientRect();
    setLine((was) => `${was}${was ? 'L' : 'M'}${(e.clientX - r.left).toFixed(1)} ${(e.clientY - r.top).toFixed(1)}`);
  };
  return (
    <div
      ref={ref} id="word-move-field" className="absolute inset-0 z-[55] cursor-grab active:cursor-grabbing touch-none select-none"
      onPointerDown={(e) => {
        if (pointer.current != null) return;
        e.preventDefault(); e.stopPropagation();
        pointer.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        setLine(''); add(e);
      }}
      onPointerMove={(e) => { if (pointer.current === e.pointerId) add(e); }}
      onPointerUp={(e) => { if (pointer.current !== e.pointerId) return; add(e); pointer.current = null; if (!finishWordMove()) setLine(''); }}
      onPointerCancel={(e) => { if (pointer.current === e.pointerId) { pointer.current = null; cancelWordMove(); } }}
    >
      <svg className="w-full h-full pointer-events-none" aria-hidden="true">
        <path d={line} fill="none" stroke="#fff" strokeOpacity="0.75" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="1 7" />
      </svg>
    </div>
  );
}

export function WordMoveBar() {
  const selected = useSyncExternalStore(watchWord, () => { const i = getSelectedCaptionWord(); return i == null ? -1 : i; });
  const path = useSyncExternalStore(watchWord, () => (selected < 0 ? null : wordMoveOf(selected)));
  const moving = useWordMove((s) => s.moving);
  const job = useFollowStore((s) => s.job);
  const picking = useFollowStore((s) => s.picking);

  if (moving != null) {
    return (
      <>
        <DragField />
        <Bar id="word-move-hint" role="status">
          <span className="text-[12.5px] leading-snug px-3 py-1.5">Drag “{wordText(moving)}” the way it should move</span>
          <button type="button" id="word-move-cancel" className={PLAIN} onClick={cancelWordMove}>Cancel</button>
        </Bar>
      </>
    );
  }
  if (selected < 0 || !(appState.words || [])[selected]) return null;

  const mine = job && isWordJob(job.layerId, selected) ? job : null;
  const asking = picking && isWordJob(picking.layerId, selected);
  if (mine) {
    const share = mine.total ? Math.round((mine.done / mine.total) * 100) : 0;
    return (
      <Bar id="word-move-finding" role="status">
        <span className="text-[12.5px] px-3">{mine.kind === 'find' ? 'Looking for the person…' : `Following them… ${share}%`}</span>
        <button type="button" className={PLAIN} onClick={() => cancelTamSegmentation()}>Cancel</button>
      </Bar>
    );
  }
  if (asking) {
    return (
      <Bar id="word-move-asking" role="status">
        <span className="text-[12.5px] px-3">Tap the person it goes behind</span>
        <button type="button" className={PLAIN} onClick={() => cancelPicking()}>Cancel</button>
      </Bar>
    );
  }
  return (
    <Bar id="word-move-bar" role="toolbar" aria-label="Move this word" onPointerDown={(e) => e.stopPropagation()}>
      {!path ? (
        <button type="button" id="word-move-start" className={`${BTN} px-5 bg-[#F3F4F7] text-[#101014] ring-1 ring-black/20 hover:bg-white`} onClick={() => startWordMove(selected)}>Move it with your finger</button>
      ) : (
        <>
          <button type="button" id="word-move-redo" className={PLAIN} onClick={() => startWordMove(selected)}>Redo</button>
          <button type="button" id="word-move-slower" className={PLAIN} onClick={() => changeWordSpeed(selected, 0.75)}>Slower</button>
          <button type="button" id="word-move-faster" className={PLAIN} onClick={() => changeWordSpeed(selected, 1 / 0.75)}>Faster</button>
          <button type="button" id="word-move-behind" className={PLAIN} aria-pressed={isWordBehind(path)} onClick={() => toggleWordBehind(selected)}>Behind</button>
          <button type="button" id="word-move-remove" className={PLAIN} onClick={() => removeWordMove(selected)}>Remove</button>
        </>
      )}
    </Bar>
  );
}
