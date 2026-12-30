/**
 * DESCRIBE IT (V2.9.86) — say what you want to see and it appears on the
 * video, as an ordinary motion: at the top of the motion gallery for a new
 * one, and in a described motion's own settings to change it ("slower", "make
 * it blue"). No key: BHYND's server asks its own AI, a number of times a day.
 * What the AI writes and how it is built: shared/motionStudio/ai/plan.js.
 */
import { useEffect, useState } from 'react';
import * as motionLayers from '../js/components/motionLayers.js';
import { requestPlan, loadDescribeStatus, useDescribeStatus } from '../js/ai/describeClient.js';
import { checkDescription, PLAN_LIMITS } from '../../shared/motionStudio/ai/plan.js';
import { useMotionCodeStore, useDraft } from '../store/motionCodeStore.js';
import { useAiJob } from './MotionAi.jsx';
import { ConfirmDialog } from './ui/ConfirmDialog.jsx';
import { Icon } from './Icon.jsx';
import { CARD, GROUP_LABEL, HINT, PRIMARY_BTN, SECONDARY_BTN } from './LayerInspectorControls.jsx';

const IDEAS = [
  'My sale title pops in, then bursts into gold sparks',
  'A rocket flies across, then the words Launching Friday',
  'A name card for Ada Obi, designer, bottom left',
  'Three tips appear one after another with confetti at the end'
];
// As tall as its words need: a longer idea takes two lines.
const IDEA_BTN = `min-h-8 pointer-coarse:min-h-11 px-2.5 py-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-transparent font-[inherit] text-[12px] leading-snug text-left
  text-[var(--text-secondary)] cursor-pointer hover:border-[var(--border-color-hover)] hover:text-[var(--text-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent-color)]`;
const CHANGES = ['Make it slower', 'Bigger words', 'Make it blue and gold', 'Add confetti'];

export function DescribeBox({ layer = null }) {
  const change = !!layer;
  const idp = change ? 'motion-describe-change' : 'motion-describe';
  const draftKey = change ? `describe:${layer.id}` : 'describe:new';
  const text = useDraft(draftKey) ?? '';
  const setDraft = useMotionCodeStore((s) => s.setDraft);
  const clearDraft = useMotionCodeStore((s) => s.clearDraft);
  const { available, left } = useDescribeStatus();
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState(null);
  const [ask, setAsk] = useState(false);
  const { job, seconds, start, end, stop } = useAiJob();
  // Asks the server whether this is set up: a request, once a visit.
  useEffect(() => { loadDescribeStatus(); }, []);

  if (available === false) return null;
  const problem = checkDescription(text);
  const spent = available && left === 0;

  const go = async () => {
    const signal = start(change ? 'Changing it…' : 'Making it…');
    setError(null);
    try {
      const context = motionLayers.describeContext(layer?.id);
      const plan = await requestPlan({ request: text.trim(), ...context, pictures: motionLayers.describePictures().length }, signal);
      const made = await motionLayers.applyMotionPlan(plan, { id: layer?.id });
      if (!made) { setError('It could not be built. Say it another way and try again.'); return; }
      clearDraft(draftKey);
      setSubmitted(false);
      // The new motion's own box opens above the gallery, saying what was made.
      if (!change) requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById('motion-editor')?.scrollIntoView({ block: 'start' })));
    } catch (err) {
      setError(err.message);
    } finally {
      end();
    }
  };
  const submit = () => {
    setSubmitted(true);
    if (problem || job || spent) return;
    if (change && motionLayers.sceneChangedSinceRun(layer)) { setAsk(true); return; }
    go();
  };
  const said = submitted && problem;

  return (
    <div className={change ? CARD : 'flex flex-col gap-2'} id={idp}>
      <label htmlFor={`${idp}-text`} className={`${GROUP_LABEL} inline-flex items-center gap-1.5`}>
        <Icon name="sparkles" size={14} /> {change ? 'What should change?' : 'Say what you want to see'}
      </label>
      {change && layer.plan.note && <p className={HINT} id={`${idp}-note`} role="status">{layer.plan.note}</p>}
      <textarea
        id={`${idp}-text`} rows={change ? 2 : 3} value={text} maxLength={PLAN_LIMITS.request + 100}
        placeholder={change ? 'For example: slower, and make the words gold' : 'For example: my title drops in, then blows away like dust'}
        className="w-full font-[inherit] bg-[var(--bg-input)] border border-[var(--border-color)] rounded-[var(--radius-sm)] text-[var(--text-primary)] text-[13px] pointer-coarse:text-[16px] leading-[1.45] p-2.5 resize-y outline-none focus:border-[var(--accent-color)] aria-[invalid=true]:border-[var(--error)]"
        aria-invalid={said ? 'true' : 'false'} aria-describedby={said || error ? `${idp}-error` : undefined}
        onChange={(e) => { setDraft(draftKey, e.target.value); setError(null); }}
        // Enter sends, as in any chat box; Shift + Enter is a new line.
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }}
      />
      {!text && !job && (
        <div className="flex flex-wrap gap-1.5" id={`${idp}-ideas`}>
          {(change ? CHANGES : IDEAS).map((idea) => (
            <button key={idea} type="button" data-describe-idea className={IDEA_BTN}
              onClick={() => { setDraft(draftKey, idea); document.getElementById(`${idp}-text`)?.focus(); }}>{idea}</button>
          ))}
        </div>
      )}
      <div aria-live="polite" className="empty:hidden">
        {job && <p role="status" className="text-[12px] text-[var(--text-secondary)] m-0 flex items-start gap-1.5"><Icon name="loading" size={14} className="mt-px shrink-0 animate-spin" />{job.text} {seconds > 2 ? `${seconds} s` : ''}</p>}
        {!job && (said || error) && <p role="alert" id={`${idp}-error`} className="text-[12px] text-[var(--error)] m-0 flex items-start gap-1.5"><Icon name="alert" size={14} className="mt-px shrink-0" />{said ? problem : error}</p>}
      </div>
      <div className="flex items-center gap-2.5">
        {job
          ? <button type="button" id={`${idp}-stop`} className={`${SECONDARY_BTN} px-4`} onClick={stop}>Stop</button>
          : <button type="button" id={`${idp}-go`} className={`${PRIMARY_BTN} px-4`} disabled={spent} onClick={submit}>{change ? 'Change it' : 'Make it'}</button>}
        {available && Number.isFinite(left) && (
          <span className="text-[12px] text-[var(--text-secondary)]" id={`${idp}-left`}>{spent ? 'None left today. More tomorrow.' : `${left} left today`}</span>
        )}
      </div>
      <ConfirmDialog
        id={`${idp}-confirm`} open={ask}
        title="Make it again?"
        message="This builds the motion again, so changes you made to its parts by hand are replaced. Undo brings them back."
        confirmLabel="Make it again" onCancel={() => setAsk(false)} onConfirm={() => { setAsk(false); go(); }}
      />
    </div>
  );
}
