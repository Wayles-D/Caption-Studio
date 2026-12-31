/**
 * "Add captions" (V2.9.36) — shown at the top of every Captions tool while
 * the video has none. An import no longer makes captions by itself; this is
 * where the person makes them, when they are ready (after watching and
 * cutting), the way CapCut does:
 *
 *   - in Templates: tap a look below to CHOOSE it (V2.9.80: a tap no longer
 *     makes them), then "Make captions in <look>"; or "Plain captions";
 *   - in the other Captions tools: "Plain captions", or "Choose a template",
 *     which opens Templates.
 *
 * The work itself is in src/store/captionGenerationStore.js, shared by every
 * panel, so progress started in one shows in all of them.
 */
import { useSyncExternalStore } from 'react';
import { Icon } from './Icon.jsx';
import { appState, subscribe } from '../js/state.js';
import { CAPTION_LANGUAGES } from '../../shared/captionLanguages.js';
import { useWorkspaceStore } from '../store/workspaceStore.js';
import { useCaptionGenerationStore, canGenerateCaptions } from '../store/captionGenerationStore.js';
import { CARD, SECTION_TITLE, HINT, PRIMARY_BTN, SECONDARY_BTN, SELECT_INLINE } from './LayerInspectorControls.jsx';

const subscribeProject = (onChange) => {
  const offWords = subscribe('words', onChange);
  const offBase = subscribe('baseName', onChange);
  return () => { offWords(); offBase(); };
};

/** Whether the project is waiting for its captions (a real video with none yet). */
export function useNeedsCaptions() {
  return useSyncExternalStore(subscribeProject, () => canGenerateCaptions(appState));
}

/** The language spoken (V2.9.139): remembered, so someone who always speaks one says it once. */
function LanguageChoice({ id }) {
  const code = useWorkspaceStore((s) => s.captionLanguage);
  const choose = useWorkspaceStore((s) => s.setCaptionLanguage);
  return (
    <label className="flex items-center justify-between gap-3 text-[12px] font-medium text-[var(--text-secondary)]">
      Language spoken
      <select id={id} className={`${SELECT_INLINE} min-w-0 max-w-[60%]`} value={code || ''} onChange={(e) => choose(e.target.value)}>
        <option value="">Find it for me</option>
        {CAPTION_LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
      </select>
    </label>
  );
}

export function GenerateCaptionsCard({ inTemplates = false, framed = false }) {
  const needs = useNeedsCaptions();
  const { status, lookLabel, error, generate, reset, chosen, makeChosen, choose } = useCaptionGenerationStore();
  if (!needs) return null;
  const working = status === 'working';

  const card = (
    <div className={CARD} id={inTemplates ? 'generate-captions-templates' : 'generate-captions'} data-generate-captions>
      <span className={`${SECTION_TITLE} inline-flex items-center gap-2`}>
        <Icon name="captions" className="text-[var(--accent-color)]" />
        Add captions
      </span>
      <p className={HINT}>
        {chosen
          ? `Chosen: ${chosen.label}. Your captions are made in it when you press the button.`
          : inTemplates
            ? 'Your video has no captions yet. Tap a look below to choose it, then make your captions. Nothing is made until you press a button.'
            : 'Your video has no captions yet. Make them from what is said when you are ready, as plain captions or in a template.'}
      </p>

      {working ? (
        <p className="m-0 inline-flex items-center gap-2 text-[13px] font-semibold text-[var(--text-primary)]" role="status" aria-live="polite" id="generate-captions-status">
          <Icon name="loading" className="animate-spin text-[var(--accent-color)]" />
          {lookLabel ? `Making your captions in ${lookLabel}…` : 'Making your captions…'}
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          <LanguageChoice id={inTemplates ? 'caption-language-t' : 'caption-language'} />
          {chosen && (
            <button type="button" className={`${PRIMARY_BTN} w-full`} id={inTemplates ? 'generate-captions-chosen-t' : 'generate-captions-chosen'} onClick={() => makeChosen()}>
              Make captions in {chosen.label}
            </button>
          )}
          <button type="button" className={`${chosen ? SECONDARY_BTN : PRIMARY_BTN} w-full`} id={inTemplates ? 'generate-captions-plain-t' : 'generate-captions-plain'} onClick={() => { choose(null); generate(); }}>
            Plain captions
          </button>
          {!inTemplates && (
            <button
              type="button" className={`${SECONDARY_BTN} w-full inline-flex items-center justify-center gap-2`}
              onClick={() => window.dispatchEvent(new CustomEvent('bhynd:open-tool', { detail: 'caption-templates' }))}
            >
              <Icon name="template" />
              Choose a template
            </button>
          )}
        </div>
      )}

      {status === 'error' && error && (
        <div className="flex items-start gap-2 text-[12px] text-[var(--error)]" role="alert" id="generate-captions-error">
          <Icon name="alert" className="shrink-0 mt-px" />
          <span className="flex-1">{error}</span>
          <button type="button" className="shrink-0 bg-transparent border-0 p-0 text-[12px] font-semibold text-[var(--text-secondary)] underline cursor-pointer" onClick={reset}>Dismiss</button>
        </div>
      )}
      {status === 'empty' && (
        <p className={HINT} role="status" id="generate-captions-empty">No speech was found in this video, so there are no captions to add. You can still add text from Overlay.</p>
      )}
    </div>
  );
  // Above a panel that has no padding of its own.
  return framed ? <div className="px-4 pt-4">{card}</div> : card;
}
