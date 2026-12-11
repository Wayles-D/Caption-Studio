/**
 * ASK AI (Motion Studio, Stage 5) — the person describes a motion in their
 * own words and THEIR OWN AI (any service, their key: src/js/ai/aiClient.js)
 * writes the code. The code is tried in the sandbox first; if it fails the AI
 * is shown the problem and fixes it (shared/motionStudio/ai/run.js); only
 * code that works reaches the motion, in one Undo. It lands in the Code card,
 * so it can be read, changed or asked about again ("make the dots bigger").
 *
 *   AiServiceSettings  which service, its key (kept in memory only), the model
 *   AiCard             describe the whole motion
 *   ExpressionAi       describe how one setting of one part should move
 */
import { useRef, useState } from 'react';
import * as motionLayers from '../js/components/motionLayers.js';
import { sendChat, listModels, isAbort } from '../js/ai/aiClient.js';
import { PROVIDERS } from '../../shared/motionStudio/ai/providers.js';
import { writeSceneWithAi, writeExpressionWithAi, checkRequest, MAX_REQUEST_LENGTH } from '../../shared/motionStudio/ai/run.js';
import { runSceneScript } from '../../shared/motionStudio/code.js';
import { useAiSettingsStore, aiConfig, aiConfigErrors } from '../store/aiSettingsStore.js';
import { useMotionCodeStore, useDraft, scriptDraftKey } from '../store/motionCodeStore.js';
import { PasswordInput } from './ui/PasswordInput.jsx';
import { ConfirmDialog } from './ui/ConfirmDialog.jsx';
import { Icon } from './Icon.jsx';
import { CARD, SECTION_TITLE, HINT, GROUP_LABEL, INPUT, SELECT, PRIMARY_BTN, SECONDARY_BTN } from './LayerInspectorControls.jsx';

const AREA = `w-full bg-[var(--bg-input)] border border-[var(--border-color)] rounded-[var(--radius-sm)] text-[var(--text-primary)]
  text-[13px] leading-[1.45] p-2.5 resize-y outline-none focus:border-[var(--accent-color)] aria-[invalid=true]:border-[var(--error)]`;
const FIELD_ERROR = 'text-[12px] text-[var(--error)] m-0';
const ERROR_TEXT = 'text-[12px] text-[var(--error)] m-0 flex items-start gap-1.5';
const OK_TEXT = 'text-[12px] text-[var(--text-secondary)] m-0 flex items-start gap-1.5';

const IDEAS = [
  'A bold title "BIG NEWS" that slams in, shakes, then slides away',
  'Confetti bursts from the middle and floats down',
  'A lower third with the name "Ada Obi" and "Designer" that slides in from the left',
  'A circle window onto the video that grows, then opens out to fill the screen'
];

const useConfig = () => aiConfig(useAiSettingsStore());

/** Which service, the key and the model. Opens by itself while something is missing. */
export function AiServiceSettings({ idPrefix = 'motion-ai', showErrors = false }) {
  const s = useAiSettingsStore();
  const config = aiConfig(s);
  const errors = aiConfigErrors(config);
  const ready = !Object.keys(errors).length;
  const [open, setOpen] = useState(!ready);
  const [touched, setTouched] = useState({});
  const [models, setModels] = useState({ busy: false, error: null });
  const shown = (field) => (showErrors || touched[field]) && errors[field];
  const id = (x) => `${idPrefix}-${x}`;
  const list = s.modelLists[config.providerId] || [];

  const loadModels = async () => {
    const needed = aiConfigErrors(config, { needModel: false });
    if (Object.keys(needed).length) { setTouched({ key: true, baseUrl: true }); return; }
    setModels({ busy: true, error: null });
    try {
      const names = await listModels(config);
      s.setModelList(config.providerId, names);
      setModels({ busy: false, error: null, count: names.length });
    } catch (err) {
      setModels({ busy: false, error: err.message });
    }
  };

  if (!open && ready && !showErrors) {
    return (
      <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--text-secondary)]" id={id('summary')}>
        <span className="truncate">Using {config.label}, {config.model}</span>
        <button type="button" id={id('settings-toggle')} className={`${SECONDARY_BTN} h-8 px-3 shrink-0`} onClick={() => setOpen(true)}>Change</button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] p-2.5" id={id('settings')}>
      <label className="flex flex-col gap-1.5">
        <span className={GROUP_LABEL}>AI service</span>
        <select id={id('provider')} className={SELECT} value={config.providerId}
          onChange={(e) => { s.setProvider(e.target.value); setModels({ busy: false, error: null }); }}>
          {PROVIDERS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
      </label>
      {config.provider.custom && (
        <label className="flex flex-col gap-1.5">
          <span className={GROUP_LABEL}>Its address</span>
          <input id={id('base-url')} className={INPUT} value={s.customBaseUrl} placeholder="https://api.example.com/v1" inputMode="url" autoComplete="off" spellCheck={false}
            aria-invalid={shown('baseUrl') ? 'true' : 'false'} aria-describedby={shown('baseUrl') ? id('base-url-error') : undefined}
            onChange={(e) => s.setCustomBaseUrl(e.target.value)} onBlur={() => setTouched((t) => ({ ...t, baseUrl: true }))} />
          {shown('baseUrl') && <span id={id('base-url-error')} role="alert" className={FIELD_ERROR}>{errors.baseUrl}</span>}
        </label>
      )}
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id('key')} className={GROUP_LABEL}>Key{config.keyOptional ? ' (if it needs one)' : ''}</label>
        <PasswordInput id={id('key')} thing="key" className={INPUT} value={s.keys[config.providerId] || ''} placeholder={config.provider.keyHint || ''}
          autoComplete="off" spellCheck={false} aria-invalid={shown('key') ? 'true' : 'false'} aria-describedby={`${id('key-note')}${shown('key') ? ` ${id('key-error')}` : ''}`}
          onChange={(e) => s.setKey(config.providerId, e.target.value)} onBlur={() => setTouched((t) => ({ ...t, key: true }))} />
        {shown('key') && <span id={id('key-error')} role="alert" className={FIELD_ERROR}>{errors.key}</span>}
        <p className={HINT} id={id('key-note')}>
          Kept only while this tab is open, never saved. It goes straight to {config.label}; if {config.label} does not accept requests from web pages, it passes through BHYND&apos;s server on the way, which keeps nothing.
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id('model')} className={GROUP_LABEL}>Model</label>
        <div className="flex gap-2">
          <input id={id('model')} className={INPUT} value={s.models[config.providerId] || ''} list={id('models')} autoComplete="off" spellCheck={false}
            placeholder={list.length ? 'Pick or type one' : 'Type its name'}
            aria-invalid={shown('model') ? 'true' : 'false'} aria-describedby={shown('model') ? id('model-error') : undefined}
            onChange={(e) => s.setModel(config.providerId, e.target.value)} onBlur={() => setTouched((t) => ({ ...t, model: true }))} />
          <button type="button" id={id('load-models')} className={`${SECONDARY_BTN} px-3 shrink-0 inline-flex items-center gap-1.5`} disabled={models.busy} onClick={loadModels}>
            {models.busy && <Icon name="loading" size={14} className="animate-spin" />} Load models
          </button>
        </div>
        <datalist id={id('models')}>{list.map((m) => <option key={m} value={m} />)}</datalist>
        {shown('model') && <span id={id('model-error')} role="alert" className={FIELD_ERROR}>{errors.model}</span>}
        {models.error && <span role="alert" className={FIELD_ERROR} id={id('models-error')}>{models.error}</span>}
        {!models.error && models.count > 0 && <span role="status" className="text-[12px] text-[var(--text-secondary)]">{models.count} models found. Pick one in the box.</span>}
        <p className={HINT}>Stronger models write better motion. Smaller, faster ones work too: BHYND tries the code and has the AI fix its own mistakes.</p>
      </div>
      {ready && !showErrors && (
        <button type="button" className={`${SECONDARY_BTN} self-start h-8 px-3`} id={id('settings-done')} onClick={() => setOpen(false)}>Done</button>
      )}
    </div>
  );
}

/** A running request: progress text with the seconds counting, and Stop. */
function useAiJob() {
  const [job, setJob] = useState(null); // { text, started }
  const [, tick] = useState(0);
  const timer = useRef(null);
  const controller = useRef(null);
  const start = (text) => {
    controller.current = new AbortController();
    setJob({ text, started: Date.now() });
    clearInterval(timer.current);
    timer.current = setInterval(() => tick((n) => n + 1), 1000);
    return controller.current.signal;
  };
  const progress = (text) => setJob((j) => (j ? { ...j, text } : j));
  const end = () => { clearInterval(timer.current); setJob(null); controller.current = null; };
  const stop = () => controller.current?.abort();
  const seconds = job ? Math.floor((Date.now() - job.started) / 1000) : 0;
  return { job, seconds, start, progress, end, stop };
}

const stepText = ({ step, attempt }, total) => (step === 'writing' ? 'The AI is writing the code…'
  : step === 'fixing' ? `The code had a problem; the AI is fixing it (try ${attempt + 1} of ${total})…`
    : 'Trying the code…');

/** Describe the whole motion. */
export function AiCard({ layer }) {
  const draftKey = `ai:${layer.id}`;
  const draft = useDraft(draftKey);
  const setDraft = useMotionCodeStore((s) => s.setDraft);
  const clearDraft = useMotionCodeStore((s) => s.clearDraft);
  const config = useConfig();
  const [submitted, setSubmitted] = useState(false);
  const [status, setStatus] = useState(null); // { ok, text }
  const [ask, setAsk] = useState(false);
  const { job, seconds, start, progress, end, stop } = useAiJob();
  const text = draft ?? '';
  const requestError = checkRequest(text);
  const configErrors = aiConfigErrors(config);
  const showRequestError = submitted && requestError;
  const hasCode = !!layer.script;

  const go = async () => {
    const signal = start('The AI is writing the code…');
    setStatus(null);
    const scene = layer.scene;
    const duration = layer.end - layer.start;
    const scriptNow = useMotionCodeStore.getState().drafts[scriptDraftKey(layer.id)]?.text ?? layer.script ?? '';
    try {
      const result = await writeSceneWithAi({
        send: (args) => sendChat(config, args),
        request: text,
        width: scene.width,
        height: scene.height,
        duration,
        script: scriptNow,
        scene,
        runScript: (code) => runSceneScript(code, { width: scene.width, height: scene.height, duration }),
        signal,
        onProgress: (p) => progress(stepText(p, 3))
      });
      if (!result.ok) { setStatus({ ok: false, text: result.error }); return; }
      const applied = await motionLayers.runMotionScript(layer.id, result.code);
      if (!applied.ok) { setStatus({ ok: false, text: applied.error }); return; }
      clearDraft(scriptDraftKey(layer.id));
      clearDraft(draftKey);
      setSubmitted(false);
      setStatus({ ok: true, text: `Done: ${applied.count} ${applied.count === 1 ? 'part' : 'parts'}, written by ${config.model}${result.attempts > 1 ? ` (it fixed its own code ${result.attempts - 1} ${result.attempts === 2 ? 'time' : 'times'})` : ''}. Undo takes it back; ask again to change it.` });
    } catch (err) {
      setStatus({ ok: false, text: isAbort(err) ? 'Stopped. Nothing was changed.' : err.message });
    } finally {
      end();
    }
  };
  const write = () => {
    setSubmitted(true);
    if (requestError || Object.keys(configErrors).length) return;
    if (motionLayers.sceneChangedSinceRun(layer)) { setAsk(true); return; }
    go();
  };

  return (
    <div className={CARD} id="motion-ai">
      <span className={`${SECTION_TITLE} inline-flex items-center gap-1.5`}><Icon name="braces" size={14} /> Ask AI</span>
      <p className={HINT}>{hasCode
        ? 'Say what to change ("make it slower", "use blue and gold", "add a second line") and your AI rewrites the code.'
        : 'Describe the motion in your own words. Your own AI writes the code, BHYND tries it, and the parts appear on your video.'}</p>
      <AiServiceSettings idPrefix="motion-ai" showErrors={submitted && Object.keys(configErrors).length > 0} />
      <label className="flex flex-col gap-1.5">
        <span className={GROUP_LABEL}>{hasCode ? 'What should change?' : 'What should it be?'}</span>
        <textarea id="motion-ai-request" rows={4} className={AREA} value={text} maxLength={MAX_REQUEST_LENGTH + 200}
          placeholder="For example: three words fly in one after another, then turn into dots that orbit the middle"
          aria-invalid={showRequestError ? 'true' : 'false'} aria-describedby={showRequestError ? 'motion-ai-request-error' : undefined}
          onChange={(e) => setDraft(draftKey, e.target.value)}
          onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); if (!job) write(); } }} />
        {showRequestError && <span id="motion-ai-request-error" role="alert" className={FIELD_ERROR}>{requestError}</span>}
      </label>
      {!hasCode && !text && (
        <div className="flex flex-col gap-1.5" id="motion-ai-ideas">
          <span className={GROUP_LABEL}>Or start from an idea</span>
          {IDEAS.map((idea, i) => (
            <button key={idea} type="button" data-ai-idea={i} className="text-left text-[12px] px-2.5 py-2 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-transparent text-[var(--text-primary)] cursor-pointer hover:border-[var(--accent-color)]"
              onClick={() => setDraft(draftKey, idea)}>{idea}</button>
          ))}
        </div>
      )}
      <div id="motion-ai-status" aria-live="polite">
        {job && <p className={OK_TEXT} role="status"><Icon name="loading" size={14} className="mt-px shrink-0 animate-spin" />{job.text} {seconds > 2 ? `${seconds} s` : ''}</p>}
        {!job && status && (
          <p className={status.ok ? OK_TEXT : ERROR_TEXT} role={status.ok ? 'status' : 'alert'}>
            <Icon name={status.ok ? 'check' : 'alert'} size={14} className="mt-px shrink-0" />{status.text}
          </p>
        )}
      </div>
      <div className="flex gap-2">
        {job ? (
          <button type="button" id="motion-ai-stop" className={`${SECONDARY_BTN} flex-1`} onClick={stop}>Stop</button>
        ) : (
          <button type="button" id="motion-ai-write" className={`${PRIMARY_BTN} flex-1`} onClick={write}>{hasCode ? 'Change it' : 'Write it'}</button>
        )}
        {!job && text && (
          <button type="button" id="motion-ai-clear" className={`${SECONDARY_BTN} px-3`} onClick={() => { clearDraft(draftKey); setSubmitted(false); }}>Clear</button>
        )}
      </div>
      <ConfirmDialog
        id="motion-ai-confirm" open={ask}
        title="Let the AI rebuild the parts?"
        message="The AI's code replaces every part of this motion, including changes you made by hand. Undo brings them back."
        confirmLabel="Ask AI" onCancel={() => setAsk(false)} onConfirm={() => { setAsk(false); go(); }}
      />
    </div>
  );
}

/**
 * Describe how one setting should move. The AI's code is tried on the part
 * and lands in the code box as a draft, to be read and saved.
 */
export function ExpressionAi({ idPrefix, draftKey, context, check, onCode }) {
  const config = useConfig();
  const draft = useDraft(draftKey);
  const setDraft = useMotionCodeStore((s) => s.setDraft);
  const clearDraft = useMotionCodeStore((s) => s.clearDraft);
  const text = draft ?? '';
  const setText = (v) => setDraft(draftKey, v);
  // Open again after a refresh when a description was being written.
  const [open, setOpen] = useState(draft != null);
  const [submitted, setSubmitted] = useState(false);
  const [status, setStatus] = useState(null);
  const { job, seconds, start, progress, end, stop } = useAiJob();
  const requestError = checkRequest(text);
  const configErrors = aiConfigErrors(config);

  const write = async () => {
    setSubmitted(true);
    if (requestError || Object.keys(configErrors).length) return;
    const signal = start('The AI is writing the code…');
    setStatus(null);
    try {
      const result = await writeExpressionWithAi({ send: (args) => sendChat(config, args), request: text, context, check, signal, onProgress: (p) => progress(stepText(p, 3)) });
      if (!result.ok) { setStatus({ ok: false, text: result.error }); return; }
      onCode(result.code);
      clearDraft(draftKey);
      setSubmitted(false);
      setStatus({ ok: true, text: 'Written and tried. Check it, then press Save.' });
    } catch (err) {
      setStatus({ ok: false, text: isAbort(err) ? 'Stopped.' : err.message });
    } finally {
      end();
    }
  };

  if (!open) {
    return (
      <button type="button" id={`${idPrefix}-toggle`} className={`${SECONDARY_BTN} self-start h-8 px-3 inline-flex items-center gap-1.5`} onClick={() => setOpen(true)}>
        <Icon name="braces" size={13} /> Ask AI to write it
      </button>
    );
  }
  return (
    <div className="flex flex-col gap-2" id={`${idPrefix}-panel`}>
      <AiServiceSettings idPrefix={`${idPrefix}-service`} showErrors={submitted && Object.keys(configErrors).length > 0} />
      <textarea id={idPrefix} rows={2} className={AREA} value={text} aria-label="How should it move?"
        placeholder="For example: float gently up and down, twice a second"
        aria-invalid={submitted && requestError ? 'true' : 'false'}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); if (!job) write(); } }} />
      {submitted && requestError && <span role="alert" className={FIELD_ERROR}>{requestError}</span>}
      <div aria-live="polite">
        {job && <p className={OK_TEXT} role="status"><Icon name="loading" size={14} className="mt-px shrink-0 animate-spin" />{job.text} {seconds > 2 ? `${seconds} s` : ''}</p>}
        {!job && status && <p className={status.ok ? OK_TEXT : ERROR_TEXT} role={status.ok ? 'status' : 'alert'}><Icon name={status.ok ? 'check' : 'alert'} size={14} className="mt-px shrink-0" />{status.text}</p>}
      </div>
      <div className="flex gap-2">
        {job
          ? <button type="button" id={`${idPrefix}-stop`} className={`${SECONDARY_BTN} flex-1 h-8`} onClick={stop}>Stop</button>
          : <button type="button" id={`${idPrefix}-write`} className={`${PRIMARY_BTN} flex-1 h-8`} onClick={write}>Write it</button>}
        {!job && <button type="button" id={`${idPrefix}-close`} className={`${SECONDARY_BTN} h-8 px-3`} onClick={() => { setOpen(false); setStatus(null); clearDraft(draftKey); }}>Close</button>}
      </div>
    </div>
  );
}
