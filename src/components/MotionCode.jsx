/**
 * MOTION AS CODE (Motion Studio, Stage 4) — the two places code is written in
 * the Motion Studio panel (the engine is shared/motionStudio/code.js):
 *
 *   ScriptCard     a motion's SCENE CODE: it builds every part (Run, or
 *                  Ctrl+Enter). Its result is an ordinary scene, so every part
 *                  can still be picked, dragged and keyframed by hand; running
 *                  again rebuilds them (asked first when they were changed by hand).
 *   PartCodeCard   CODE ON A SETTING of the picked part (an expression): it runs
 *                  every frame on the setting's own value — "wiggle(2, 30)",
 *                  "value + sin(time * 4) * 40". Tried before it is saved; a
 *                  problem while playing is shown under it in plain words.
 *
 * Both keep what is being typed as a draft on this device (refresh-safe,
 * 30 days, src/store/motionCodeStore.js) until it runs or is discarded. The
 * reference (shared/motionStudio/codeApi.js) opens under each.
 */
import { useRef, useState, useSyncExternalStore } from 'react';
import * as motionLayers from '../js/components/motionLayers.js';
import { appState } from '../js/state.js';
import { findNode, valueAt, setCode, codeOf, codedProps } from '../../shared/motionStudio/edit.js';
import { checkExpression, codeProblem, onCodeProblems, MAX_EXPRESSION_LENGTH, MAX_SCRIPT_LENGTH } from '../../shared/motionStudio/code.js';
import { LOOKS } from '../../shared/motionStudio/looks.js';
import { MOTION_CODE_API, SCRIPT_EXAMPLES, EXPRESSION_EXAMPLES } from '../../shared/motionStudio/codeApi.js';
import { useMotionCodeStore, useDraft, scriptDraftKey, expressionDraftKey } from '../store/motionCodeStore.js';
import { ConfirmDialog } from './ui/ConfirmDialog.jsx';
import { Icon } from './Icon.jsx';
import { propLabel } from './MotionParts.jsx';
import { ExpressionAi } from './MotionAi.jsx';
import { CARD, SECTION_TITLE, HINT, GROUP_LABEL, SELECT, PRIMARY_BTN, SECONDARY_BTN } from './LayerInspectorControls.jsx';

const CODE_AREA = `w-full bg-[var(--bg-input)] border border-[var(--border-color)] rounded-[var(--radius-sm)] text-[var(--text-primary)]
  font-mono text-[12px] leading-[1.5] p-2.5 resize-y outline-none focus:border-[var(--accent-color)] [tab-size:2]
  aria-[invalid=true]:border-[var(--error)]`;
const ERROR_TEXT = 'text-[12px] text-[var(--error)] m-0 flex items-start gap-1.5';
const OK_TEXT = 'text-[12px] text-[var(--text-secondary)] m-0 flex items-start gap-1.5';
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '');
const RUN_KEYS = isMac ? 'Cmd+Enter' : 'Ctrl+Enter';

/**
 * Keys in a code box: Tab indents (Esc first, then Tab, moves on — so the
 * keyboard is never trapped), Ctrl/Cmd+Enter runs.
 */
function useCodeKeys(onRun) {
  const leaving = useRef(false);
  return (e) => {
    if (e.key === 'Escape') { leaving.current = true; return; }
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); onRun(); return; }
    if (e.key === 'Tab' && !e.shiftKey && !leaving.current) {
      e.preventDefault();
      const el = e.currentTarget;
      const { selectionStart: a, selectionEnd: b } = el;
      el.setRangeText('  ', a, b, 'end');
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    leaving.current = false;
  };
}

/** The reference, folded away until asked for. */
function CodeHelp({ id }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      <button type="button" id={`${id}-toggle`} aria-expanded={open} aria-controls={id}
        className={`${SECONDARY_BTN} self-start px-3 inline-flex items-center gap-1.5`} onClick={() => setOpen((o) => !o)}>
        <Icon name="book" size={14} /> {open ? 'Hide what code can use' : 'What code can use'}
      </button>
      {open && (
        <pre id={id} tabIndex={0} aria-label="What motion code can use"
          className="m-0 max-h-[320px] overflow-auto whitespace-pre-wrap rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-input)] p-2.5 font-mono text-[11px] leading-[1.5] text-[var(--text-primary)]">
          {MOTION_CODE_API}
        </pre>
      )}
    </div>
  );
}

// --- Scene code ----------------------------------------------------------------------------

const scriptLengthError = (text) => (text.length > MAX_SCRIPT_LENGTH ? `The code is too long: keep it under ${MAX_SCRIPT_LENGTH.toLocaleString()} characters.` : null);

export function ScriptCard({ layer }) {
  const key = scriptDraftKey(layer.id);
  const draft = useDraft(key);
  const setDraft = useMotionCodeStore((s) => s.setDraft);
  const clearDraft = useMotionCodeStore((s) => s.clearDraft);
  const [open, setOpen] = useState(false);
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState(null); // { ok, text, logs }
  const [ask, setAsk] = useState(null); // 'run' | { example } | 'detach'
  const saved = layer.script || '';
  const text = draft ?? saved;
  const changed = draft != null && draft !== saved;
  const lengthError = scriptLengthError(text);

  const run = async (force = false) => {
    if (running) return;
    if (!text.trim()) { setStatus({ ok: false, text: 'Write some code first. Pick an example to start from.' }); return; }
    if (lengthError) { setStatus({ ok: false, text: lengthError }); return; }
    if (!force && motionLayers.sceneChangedSinceRun(layer)) { setAsk('run'); return; }
    setRunning(true);
    setStatus({ ok: true, text: 'Running…' });
    const result = await motionLayers.runMotionScript(layer.id, text);
    setRunning(false);
    if (result.ok) {
      clearDraft(key);
      setStatus({ ok: true, text: `Built ${result.count} ${result.count === 1 ? 'part' : 'parts'}.`, logs: result.logs });
    } else {
      setStatus({ ok: false, text: result.error, logs: result.logs });
    }
  };
  const onKeyDown = useCodeKeys(() => run());
  const useExample = (example) => { setDraft(key, example.code); setStatus(null); };

  if (!layer.script && draft == null && !open) {
    return (
      <div className={CARD} id="motion-script">
        <span className={SECTION_TITLE}>Code</span>
        <p className={HINT}>Build this motion&apos;s parts by writing code: rings of dots, letters that drop in one by one, anything you can describe.</p>
        <button type="button" id="motion-script-start" className={`${SECONDARY_BTN} self-start px-3 inline-flex items-center gap-1.5`}
          onClick={() => setOpen(true)}>
          <Icon name="code" size={14} /> Write it in code
        </button>
      </div>
    );
  }

  return (
    <div className={CARD} id="motion-script">
      <div className="flex items-center justify-between gap-2">
        <span className={SECTION_TITLE}>Code</span>
        {changed && <span id="motion-script-unsaved" className="text-[11px] font-semibold text-[var(--text-secondary)]">Not run yet</span>}
      </div>
      <p className={HINT}>This code builds the parts. Run it to see them; each part can still be changed by hand after.</p>
      <label className="flex flex-col gap-1.5">
        <span className={GROUP_LABEL}>Start from an example</span>
        <select id="motion-script-example" className={SELECT} value=""
          onChange={(e) => {
            const example = SCRIPT_EXAMPLES.find((x) => x.id === e.target.value);
            if (!example) return;
            if (text.trim() && text !== example.code) setAsk({ example }); else useExample(example);
          }}>
          <option value="">Pick one…</option>
          {SCRIPT_EXAMPLES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
        </select>
      </label>
      <textarea
        id="motion-script-code" aria-label="Scene code" spellCheck={false} autoCapitalize="off" autoCorrect="off" autoComplete="off"
        rows={14} className={CODE_AREA} value={text}
        aria-invalid={lengthError || (status && !status.ok) ? 'true' : 'false'}
        aria-describedby="motion-script-status motion-script-keys"
        onChange={(e) => { setDraft(key, e.target.value); if (status && !status.ok) setStatus(null); }}
        onKeyDown={onKeyDown}
      />
      <p className={HINT} id="motion-script-keys">{RUN_KEYS} runs it. Tab indents; press Esc, then Tab, to move on.</p>
      <div id="motion-script-status" aria-live="polite">
        {lengthError && <p className={ERROR_TEXT} role="alert"><Icon name="alert" size={14} className="mt-px shrink-0" />{lengthError}</p>}
        {!lengthError && status && (
          <p className={status.ok ? OK_TEXT : ERROR_TEXT} role={status.ok ? 'status' : 'alert'}>
            <Icon name={status.ok ? 'check' : 'alert'} size={14} className="mt-px shrink-0" />{status.text}
          </p>
        )}
      </div>
      {status?.logs?.length > 0 && (
        <pre id="motion-script-logs" aria-label="What the code printed"
          className="m-0 max-h-[120px] overflow-auto whitespace-pre-wrap rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-input)] p-2 font-mono text-[11px] text-[var(--text-secondary)]">
          {status.logs.join('\n')}
        </pre>
      )}
      <div className="flex gap-2">
        <button type="button" id="motion-script-run" className={`${PRIMARY_BTN} flex-1 inline-flex items-center justify-center gap-1.5`} disabled={running} onClick={() => run()}>
          <Icon name={running ? 'loading' : 'play'} size={14} className={running ? 'animate-spin' : ''} /> {running ? 'Running…' : 'Run'}
        </button>
        {changed && (
          <button type="button" id="motion-script-discard" className={`${SECONDARY_BTN} px-3 inline-flex items-center gap-1.5`}
            onClick={() => { clearDraft(key); setStatus(null); if (!saved) setOpen(false); }}>
            <Icon name="reset" size={14} /> {saved ? 'Undo my changes' : 'Clear'}
          </button>
        )}
      </div>
      <CodeHelp id="motion-script-help" />
      {layer.script && (
        <>
          <button type="button" id="motion-script-detach" className={`${SECONDARY_BTN} self-start px-3`} onClick={() => setAsk('detach')}>Stop using code</button>
          <p className={HINT}>Keeps the parts as they are and lets go of the code.</p>
        </>
      )}

      <ConfirmDialog
        id="motion-script-confirm"
        open={!!ask}
        title={ask === 'run' ? 'Rebuild the parts from the code?' : ask === 'detach' ? 'Stop using code?' : 'Replace your code with the example?'}
        message={ask === 'run'
          ? 'Running the code replaces every part of this motion, so changes you made by hand since it last ran are replaced. Undo brings them back.'
          : ask === 'detach'
            ? 'The parts stay exactly as they are; the code that built them is let go. Undo brings it back.'
            : 'What you have written here is replaced by the example. Your parts do not change until you press Run.'}
        confirmLabel={ask === 'run' ? 'Run and rebuild' : ask === 'detach' ? 'Stop using code' : 'Use the example'}
        onCancel={() => setAsk(null)}
        onConfirm={() => {
          const what = ask;
          setAsk(null);
          if (what === 'run') run(true);
          else if (what === 'detach') { motionLayers.stopUsingMotionScript(layer.id); clearDraft(key); setStatus(null); setOpen(false); } else if (what?.example) useExample(what.example);
        }}
      />
    </div>
  );
}

// --- Code on a part's settings ---------------------------------------------------------------

// What each setting's code gets and must give back (it works in the scene's own units).
const SETTINGS = [
  { path: 'transform.x', fits: 'number', note: 'Pixels from the left of the scene (1080 wide).' },
  { path: 'transform.y', fits: 'number', note: 'Pixels from the top of the scene.' },
  { path: 'transform.scale', fits: 'number', note: '1 is its full size, 2 twice as big.' },
  { path: 'transform.scaleX', fits: 'number', note: '1 is its full width.' },
  { path: 'transform.scaleY', fits: 'number', note: '1 is its full height.' },
  { path: 'transform.rotation', fits: 'number', note: 'Degrees; 360 is a full turn.' },
  { path: 'transform.opacity', fits: 'number', note: '0 is gone, 1 is solid.' },
  { path: 'transform.skewX', fits: 'number', note: 'Degrees of slant.' },
  { path: 'fill.color', fits: 'colour', kinds: ['shape'], note: 'A colour like "#FF3366".' },
  { path: 'stroke.color', fits: 'colour', kinds: ['shape'], note: 'A colour like "#FF3366".' },
  { path: 'stroke.width', fits: 'number', kinds: ['shape'], note: 'Pixels.' },
  { path: 'stroke.trimStart', fits: 'number', kinds: ['shape'], note: '0 to 1 of the outline.' },
  { path: 'stroke.trimEnd', fits: 'number', kinds: ['shape'], note: '0 to 1 of the outline.' },
  { path: 'stroke.taperStart', fits: 'number', kinds: ['shape'], note: '0 to 1 of the line thins to a point.' },
  { path: 'stroke.taperEnd', fits: 'number', kinds: ['shape'], note: '0 to 1 of the line thins to a point.' },
  { path: 'glass.blur', fits: 'number', kinds: ['shape'], glass: true, note: 'Pixels of softness.' },
  { path: 'glass.tint', fits: 'number', kinds: ['shape'], glass: true, note: '0 is clear, 1 is solid.' },
  { path: 'text.content', fits: 'text', kinds: ['text'], note: 'The words shown.' },
  { path: 'text.size', fits: 'number', kinds: ['text'], note: 'Pixels.' },
  { path: 'text.color', fits: 'colour', kinds: ['text'], note: 'A colour like "#FF3366".' },
  { path: 'text.bend', fits: 'number', kinds: ['text'], note: 'Degrees of curve.' },
  { path: 'onPath.start', fits: 'number', kinds: ['text'], onPath: true, note: '0 is the start of the line, 1 its end.' },
  { path: 'media.w', fits: 'number', kinds: ['media'], note: 'Pixels.' },
  { path: 'media.h', fits: 'number', kinds: ['media'], note: 'Pixels.' },
  ...LOOKS.map((l) => ({ path: `looks.${l.id}`, fits: 'number', look: l.id, note: l.unit === '%' ? '0 is none, 1 is all of it.' : 'Pixels.' })),
  { path: 'shatter.amount', fits: 'number', shatter: true, note: '0 is whole, 1 is broken up and gone.' },
  { path: 'follow.progress', fits: 'number', follows: true, note: '0 is the start of the path, 1 its end.' }
];
const settingOf = (path) => SETTINGS.find((s) => s.path === path) || { path, fits: 'number', note: '' };
const settingsFor = (node) => SETTINGS.filter((s) => (!s.kinds || s.kinds.includes(node.kind)) && (!s.follows || node.follow?.target) && (!s.onPath || node.onPath?.target)
  // An effect's setting is offered once the part has that effect.
  && (!s.look || node.looks?.[s.look] !== undefined) && (!s.shatter || node.shatter) && (!s.glass || node.glass));
const examplesFor = (fits) => EXPRESSION_EXAMPLES.filter((x) => x.fits === fits);
export const codeFieldId = (path) => `motion-code-${path.replace(/\./g, '-')}`;
const fieldId = codeFieldId;

function useProblem(nodeId, path) {
  return useSyncExternalStore(onCodeProblems, () => codeProblem(nodeId, path));
}

function CodeBlock({ layer, node, path, t, isNew, onClose }) {
  const key = expressionDraftKey(layer.id, node.id, path);
  const draft = useDraft(key);
  const setDraft = useMotionCodeStore((s) => s.setDraft);
  const clearDraft = useMotionCodeStore((s) => s.clearDraft);
  const saved = codeOf(node, path);
  const setting = settingOf(path);
  const text = draft ?? saved;
  const changed = draft != null && draft !== saved;
  const [checkError, setCheckError] = useState(null);
  const [savedNote, setSavedNote] = useState(false);
  const live = useProblem(node.id, path);
  const timer = useRef(null);
  const id = fieldId(path);
  const scene = layer.scene;

  // A dry run before saving, on this part at the playhead, reading the other parts as they are.
  const check = (code) => checkExpression(code, {
    value: valueAt(node, path, t), nodeId: node.id, name: node.name, path, time: t,
    index: scene.nodes.findIndex((n) => n.id === node.id), width: scene.width, height: scene.height, duration: layer.end - layer.start,
    lookup: (ref, p, at) => { const other = scene.nodes.find((n) => n.id === ref || n.name === ref); return other ? valueAt(other, p, at) : undefined; }
  });
  const validate = async (code) => {
    if (code.length > MAX_EXPRESSION_LENGTH) { setCheckError(`The code is too long: keep it under ${MAX_EXPRESSION_LENGTH.toLocaleString()} characters.`); return false; }
    if (!code.trim()) { setCheckError('Write some code, or press Remove to take the code off.'); return false; }
    const r = await check(code);
    setCheckError(r.ok ? null : r.error);
    return r.ok;
  };
  const save = async () => {
    if (!(await validate(text))) return;
    motionLayers.editMotionScene(layer.id, (s) => setCode(s, node.id, path, text));
    clearDraft(key);
    setSavedNote(true);
    if (isNew) onClose?.();
  };
  const remove = () => {
    clearDraft(key);
    setCheckError(null);
    if (saved) motionLayers.editMotionScene(layer.id, (s) => setCode(s, node.id, path, ''));
    onClose?.();
  };
  const onKeyDown = useCodeKeys(save);
  const shownError = checkError || (!changed && live) || null;

  return (
    <div className="flex flex-col gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] p-2.5" data-code-block={path}>
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className={`${GROUP_LABEL} inline-flex items-center gap-1.5`}>
          <Icon name="braces" size={13} /> {propLabel(path)}
        </label>
        {changed && <span className="text-[11px] font-semibold text-[var(--text-secondary)]">Not saved yet</span>}
      </div>
      <textarea
        id={id} spellCheck={false} autoCapitalize="off" autoCorrect="off" autoComplete="off" rows={3} className={CODE_AREA} value={text}
        aria-invalid={shownError ? 'true' : 'false'} aria-describedby={`${id}-note ${id}-status`}
        onChange={(e) => {
          const next = e.target.value;
          setDraft(key, next);
          setSavedNote(false);
          // Once a problem shows, it is re-checked as the code is typed.
          if (checkError) { clearTimeout(timer.current); timer.current = setTimeout(() => validate(next), 250); }
        }}
        onBlur={() => { if (changed) validate(text); }}
        onKeyDown={onKeyDown}
      />
      <p className={HINT} id={`${id}-note`}>{setting.note} <code className="font-mono">value</code> is what it is set to now. {RUN_KEYS} saves.</p>
      <div id={`${id}-status`} aria-live="polite">
        {shownError && <p className={ERROR_TEXT} role="alert"><Icon name="alert" size={14} className="mt-px shrink-0" />{shownError}</p>}
        {!shownError && savedNote && <p className={OK_TEXT} role="status"><Icon name="check" size={14} className="mt-px shrink-0" />Saved. It runs on every frame.</p>}
      </div>
      <select id={`${id}-example`} aria-label={`Examples for ${propLabel(path).toLowerCase()}`} className={SELECT} value=""
        onChange={(e) => { const x = EXPRESSION_EXAMPLES.find((ex) => ex.id === e.target.value); if (x) { setDraft(key, x.code); setCheckError(null); setSavedNote(false); } }}>
        <option value="">Examples…</option>
        {examplesFor(setting.fits).map((x) => <option key={x.id} value={x.id}>{x.label}: {x.code}</option>)}
      </select>
      <ExpressionAi
        idPrefix={`${id}-ai`}
        draftKey={`exprai:${layer.id}:${node.id}:${path}`}
        context={{
          settingLabel: propLabel(path), path, note: setting.note, fits: setting.fits, current: valueAt(node, path, t), partName: node.name,
          otherParts: scene.nodes.filter((n) => n.id !== node.id && n.visible !== false).map((n) => n.name || n.id),
          duration: layer.end - layer.start, width: scene.width, height: scene.height, code: text
        }}
        check={check}
        onCode={(code) => { setDraft(key, code); setCheckError(null); setSavedNote(false); }}
      />
      <div className="flex gap-2">
        <button type="button" id={`${id}-save`} className={`${PRIMARY_BTN} flex-1`} disabled={!changed && !isNew} onClick={save}>Save</button>
        {changed && saved && (
          <button type="button" id={`${id}-discard`} className={`${SECONDARY_BTN} px-3`} onClick={() => { clearDraft(key); setCheckError(null); }}>Undo my changes</button>
        )}
        <button type="button" id={`${id}-remove`} className={`${SECONDARY_BTN} px-3 inline-flex items-center gap-1.5`} onClick={remove}>
          <Icon name="trash" size={14} /> {saved ? 'Remove' : 'Cancel'}
        </button>
      </div>
    </div>
  );
}

export function PartCodeCard({ layer, playhead }) {
  const node = findNode(layer.scene, appState.selectedMotionNodeId);
  const [adding, setAdding] = useState(null);
  const drafts = useMotionCodeStore((s) => s.drafts);
  const setDraft = useMotionCodeStore((s) => s.setDraft);
  if (!node) return null;
  const t = Math.max(0, Math.min(layer.end - layer.start, playhead - layer.start));
  const coded = codedProps(node);
  // Code started but never saved (kept through a refresh) shows again.
  const prefix = expressionDraftKey(layer.id, node.id, '');
  const pending = Object.keys(drafts).filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length)).filter((p) => !coded.includes(p));
  const open = [...coded, ...pending, ...(adding && !coded.includes(adding) && !pending.includes(adding) ? [adding] : [])];
  const free = settingsFor(node).filter((s) => !open.includes(s.path));
  return (
    <div className={CARD} id="motion-part-code">
      <span className={SECTION_TITLE}>Code</span>
      <p className={HINT}>Make a setting move by itself: write what it should be on each frame, like <code className="font-mono">wiggle(2, 30)</code>. Its keyframes still count: the code gets them as <code className="font-mono">value</code>.</p>
      {open.map((path) => (
        <CodeBlock key={path} layer={layer} node={node} path={path} t={t} isNew={!coded.includes(path)}
          onClose={() => { if (adding === path) setAdding(null); }} />
      ))}
      {free.length > 0 && (
        <label className="flex flex-col gap-1.5">
          <span className={GROUP_LABEL}>Add code to</span>
          <select id="motion-code-add" className={SELECT} value=""
            onChange={(e) => {
              const path = e.target.value;
              if (!path) return;
              const first = examplesFor(settingOf(path).fits)[0];
              setDraft(expressionDraftKey(layer.id, node.id, path), first ? first.code : 'value');
              setAdding(path);
            }}>
            <option value="">Pick a setting…</option>
            {free.map((s) => <option key={s.path} value={s.path}>{propLabel(s.path)}</option>)}
          </select>
        </label>
      )}
      <CodeHelp id="motion-part-code-help" />
    </div>
  );
}
