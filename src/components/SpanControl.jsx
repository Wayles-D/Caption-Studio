/**
 * HOW MUCH A JOB COVERS — the one control for tracking an object (V2.9.38)
 * and segmenting it (V2.9.37): "This part" with From and To (typed, or
 * "Use playhead"), or the whole of it. The choice lives in src/store/spanStore.js;
 * the caller works it out (resolveTrackSpan / resolveSegmentSpan) and passes
 * the result in, so the button that starts the job reads the same answer.
 */
import { useSpanStore } from '../store/spanStore.js';
import { getSourceTime } from '../js/timelineClock.js';
import { TimeField, SECONDARY_BTN, HINT, choiceChip } from './LayerInspectorControls.jsx';


/**
 * @param {object} props
 * @param {string} props.idPrefix    ids: <prefix>-span, -part, -whole, -from, -to, -from-here, -to-here, -span-error, -span-hint
 * @param {string} props.storeKey    spanStore key (trackSpanKey / segmentSpanKey)
 * @param {{whole:boolean, start:number, end:number, error:string|null}} props.span  the worked-out part
 * @param {string} props.wholeLabel  "Whole video", "Whole track"
 * @param {string} props.ariaLabel   what the group chooses, for screen readers
 * @param {string} props.hint        one plain sentence under a part, when it is fine
 * @param {Function} [props.nowTime] what Use playhead reads (the source time by default; the beat tools use the timeline's)
 */
export function SpanControl({ idPrefix, storeKey, span, wholeLabel, ariaLabel, hint, nowTime = getSourceTime }) {
  const patch = useSpanStore((s) => s.patch);
  const set = (fields) => patch(storeKey, fields);
  const end = (id, label, value, key) => (
    <div className="flex items-end gap-2">
      <TimeField id={`${idPrefix}-${id}`} label={`${label} (seconds)`} value={value} onCommit={(v) => set({ [key]: v })} />
      <button type="button" id={`${idPrefix}-${id}-here`} className={`${SECONDARY_BTN} px-3`} onClick={() => set({ [key]: nowTime() })}>Use playhead</button>
    </div>
  );
  return (
    <div className="flex flex-col gap-2" id={`${idPrefix}-span`} role="group" aria-label={ariaLabel}>
      <div className="flex gap-1">
        <button type="button" id={`${idPrefix}-part`} aria-pressed={!span.whole} className={choiceChip(!span.whole)} onClick={() => set({ whole: false })}>This part</button>
        <button type="button" id={`${idPrefix}-whole`} aria-pressed={span.whole} className={choiceChip(span.whole)} onClick={() => set({ whole: true })}>{wholeLabel}</button>
      </div>
      {!span.whole && (
        <>
          {end('from', 'From', span.start, 'start')}
          {end('to', 'To', span.end, 'end')}
          {span.error
            ? <p className="text-[12px] text-[var(--error)] m-0" id={`${idPrefix}-span-error`} role="alert">{span.error}</p>
            : <p className={HINT} id={`${idPrefix}-span-hint`}>{hint}</p>}
        </>
      )}
    </div>
  );
}
