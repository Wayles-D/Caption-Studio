/**
 * TEMPLATES (V2.7.1) — whole caption looks in one click (shared/captionTemplates.js):
 * layout, type, colours, motion, keyword marks and gentle sounds together.
 * Each card PLAYS its template on a sample caption, drawn by the renderer the
 * preview and export use; picking one applies it to every caption in the
 * video (src/js/components/captionTemplates.js — one Undo) and plays the
 * caption at the playhead. Everything it sets can be changed afterwards in
 * the other Captions tools.
 */
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { appState, getStyleParams, subscribe } from '../js/state.js';
import { getCSSPreviewFromConfig, CREATOR_PROFILES } from '../../shared/captionConfig.js';
import { loadLocalFontFace } from '../js/components/preview.js';
import { canDrawCaptionFrame, drawCaptionFrame } from '../../shared/captionGraphics.js';
import { CAPTION_TEMPLATES } from '../../shared/captionTemplates.js';
import { applyCaptionTemplate } from '../js/components/captionTemplates.js';
import { getSourceTime, getTimelineTime, seekTimeline, timelineSpanAt } from '../js/timelineClock.js';
import { registerThumb, prepareThumbCanvas, makeOffscreenCanvas, SAMPLE_SPAN } from './thumbLoop.js';
import { CARD, SECTION_TITLE, HINT } from './LayerInspectorControls.jsx';
import { MotionSounds } from './MotionSounds.jsx';
import { GenerateCaptionsCard, useNeedsCaptions } from './GenerateCaptionsCard.jsx';
import { useCaptionGenerationStore } from '../store/captionGenerationStore.js';

// The sample: the small words, the keyword, the small words after — said in
// turn, so the hierarchy forms as the keyword lands.
const SAMPLE = [['to', 0.2], ['understand', 0.45], ['your', 0.85], ['value', 1.05]];
const WORDS = SAMPLE.map(([word, start], wordIndex) => ({ word, text: word, start, end: start + 0.22, wordIndex, isKeyword: word === 'understand', sentenceStart: wordIndex === 0 }));
const PHRASE = { start: 0.12, end: SAMPLE_SPAN.end, words: WORDS, breakAfterIndices: [] };

export function TemplateThumb({ template, height = 104 }) {
  const ref = useRef(null);
  // A frame loop on a real canvas — a genuine mounting side effect.
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return undefined;
    // Its fonts, asked for up front: the base font and the keyword's face
    // (the preview loads a look's fonts only as it draws captions in it).
    const look = CREATOR_PROFILES[template.settings.currentPreset];
    if (template.settings.fontFamily) loadLocalFontFace(template.settings.fontFamily, 'regular');
    const keywordFont = template.settings.keywordFont || look?.keywordStyle?.fontFamily;
    if (keywordFont) loadLocalFontFace(keywordFont, look?.keywordStyle?.face || 'regular');
    return registerThumb((t) => {
      const { ctx, cssW } = prepareThumbCanvas(canvas, 140, height);
      const base = getStyleParams();
      const params = {
        ...base, ...template.settings,
        // App state calls the look `currentPreset`; the renderer reads `preset`.
        preset: template.settings.currentPreset || base.preset,
        fontSize: (parseFloat(base.fontSize) || 14) * 1.75,
        position: 'manual', customPosX: 50, customPosY: 52,
        rotation: 0, captionTransforms: {}, captionAnimationType: 'none', textBlendMode: 'normal'
      };
      const cssConfig = getCSSPreviewFromConfig(params);
      if (!canDrawCaptionFrame(cssConfig)) return;
      drawCaptionFrame(ctx, { canvasWidth: canvas.width, canvasHeight: canvas.height, activePhrase: PHRASE, currentTime: t, cssConfig, params, cssPixelWidth: cssW, createOffscreenCanvas: makeOffscreenCanvas, clearCanvas: false });
    });
  }, [template, height]);
  return (
    // A dark "video" behind the sample in every colour mode — fixed on purpose.
    <canvas ref={ref} aria-hidden="true" data-template-thumb={template.id} className="block w-full rounded-[6px] bg-[linear-gradient(135deg,#1b1d24,#3a3f4b)]" style={{ height }} />
  );
}

/** Plays the caption at the playhead (or the next one) once. */
function replayCaption() {
  const video = document.getElementById('preview-video');
  const phrases = appState.phrases || [];
  if (!video || !phrases.length) return;
  const now = getSourceTime();
  const phrase = phrases.find((p) => now >= p.start && now <= p.end) || phrases.find((p) => p.start > now) || phrases[0];
  const span = timelineSpanAt(phrase.start, phrase.end);
  if (!span) return;
  seekTimeline(Math.max(0, span.start - 0.05));
  video.play().catch(() => {});
  const watch = () => {
    if (video.paused) return;
    if (getTimelineTime() >= span.end + 0.2) { video.pause(); return; }
    requestAnimationFrame(watch);
  };
  requestAnimationFrame(watch);
}

export function TemplatesPanel() {
  const current = useSyncExternalStore((onChange) => subscribe('captionTemplate', onChange), () => appState.captionTemplate || null);
  // No captions yet (V2.9.36): a template click MAKES them, in that template.
  const needsCaptions = useNeedsCaptions();
  const generating = useCaptionGenerationStore((st) => st.status === 'working');
  const pick = (id) => {
    if (needsCaptions) { useCaptionGenerationStore.getState().generate({ template: id }); return; }
    if (applyCaptionTemplate(id)) replayCaption();
  };
  return (
    <div className="flex flex-col gap-3">
      <GenerateCaptionsCard inTemplates />
      <div className={CARD} id="templates-panel">
        <span className={SECTION_TITLE}>Caption templates</span>
        <p className={HINT}>One click styles every caption in your video — layout, type, motion, keyword marks and gentle sounds. Change anything afterwards in the other Captions tools.</p>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Caption templates">
          {CAPTION_TEMPLATES.map((template) => {
            const on = template.id === current;
            return (
              <button
                key={template.id} type="button" role="radio" aria-checked={on} data-template={template.id}
                onClick={() => pick(template.id)} disabled={generating}
                className={`flex flex-col gap-1 p-2.5 text-left rounded-[var(--radius-sm)] border cursor-pointer disabled:cursor-wait disabled:opacity-60 transition-colors duration-150 bg-[var(--bg-input)]
                  ${on ? 'border-[var(--accent-color)]' : 'border-[var(--border-color)] hover:border-[var(--border-color-hover)]'}`}
              >
                <TemplateThumb template={template} />
                <span className={`text-[13px] font-semibold ${on ? 'text-[var(--accent-color)]' : 'text-[var(--text-primary)]'}`}>{template.label}</span>
                <span className="text-[11px] leading-snug text-[var(--text-muted)]">{template.description}</span>
              </button>
            );
          })}
        </div>
        {current && <p className={HINT} id="template-applied">Applied to every caption. Undo puts your previous look back.</p>}
        {/* Its sounds, changed right here (V2.7.2): on/off, the whoosh, which gentle sounds. */}
        {current && (
          <div className="flex flex-col gap-2 p-3 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-input)]" id="template-sounds">
            <MotionSounds />
          </div>
        )}
      </div>
    </div>
  );
}
