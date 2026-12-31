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
import { EDIT_STYLES } from '../../shared/editStyles.js';
import { cameraScaleAt, cameraZooms } from '../../shared/cameraMoves.js';
import { applyCaptionTemplate, applyEditStyle } from '../js/components/captionTemplates.js';
import { CameraMoves } from './CameraMoves.jsx';
import { getSourceTime, getTimelineTime, seekTimeline, timelineSpanAt } from '../js/timelineClock.js';
import { registerThumb, prepareThumbCanvas, makeOffscreenCanvas, drawStandInVideo, SAMPLE_SPAN } from './thumbLoop.js';
import { CARD, SECTION_TITLE, HINT } from './LayerInspectorControls.jsx';
import { MotionSounds } from './MotionSounds.jsx';
import { CleanUpHint } from './CleanUpPanel.jsx';
import { GenerateCaptionsCard, useNeedsCaptions } from './GenerateCaptionsCard.jsx';
import { useCaptionGenerationStore } from '../store/captionGenerationStore.js';
import { YourStyles, UserStyleCard, useUserStyles, useMyStyle } from './YourStyles.jsx';
import { FavouriteStar, FavouritesRow } from './FavouriteStar.jsx';
import { useFavouriteIds } from '../store/favouritesStore.js';
import { applyUserStyle, getUserStyle, appliedMessage } from '../js/components/userStyles.js';

// The sample: the small words, the keyword, the small words after — said in
// turn, so the hierarchy forms as the keyword lands.
const SAMPLE = [['to', 0.2], ['understand', 0.45], ['your', 0.85], ['value', 1.05]];
const WORDS = SAMPLE.map(([word, start], wordIndex) => ({ word, text: word, start, end: start + 0.22, wordIndex, isKeyword: word === 'understand', sentenceStart: wordIndex === 0 }));
const PHRASE = { start: 0.12, end: SAMPLE_SPAN.end, words: WORDS, breakAfterIndices: [] };

/** An edit style as the template it makes (shared/editStyles.js), so its card is drawn the same way. */
const STYLE_LOOKS = EDIT_STYLES.map((style) => {
  const base = CAPTION_TEMPLATES.find((t) => t.id === style.template);
  return { ...style, settings: { ...base.settings, ...style.settings } };
});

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
    // A style's camera (V2.9.46), on a stand-in for the video.
    const zooms = cameraZooms([PHRASE], template.settings);
    return registerThumb((t) => {
      const { ctx, cssW } = prepareThumbCanvas(canvas, 140, height);
      if (zooms.length) {
        const { width: w, height: h } = canvas;
        const s = cameraScaleAt(zooms, t);
        ctx.save();
        ctx.translate(w / 2, h / 2);
        ctx.scale(s, s);
        ctx.translate(-w / 2, -h / 2);
        drawStandInVideo(ctx, w, h);
        ctx.restore();
      }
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

/**
 * One look to pick, playing on a sample caption: a template's, an edit
 * style's or one of yours. `corner` (V2.9.59): its star and menu, laid over
 * the picture beside the card's button rather than inside it.
 */
function LookCard({ look, on, disabled, onPick, corner = null, ...data }) {
  return (
    <div className="relative">
      <button
        type="button" role="radio" aria-checked={on} {...data} onClick={onPick} disabled={disabled}
        className={`w-full h-full flex flex-col gap-1 p-2.5 text-left rounded-[var(--radius-sm)] border cursor-pointer disabled:cursor-wait disabled:opacity-60 transition-colors duration-150 bg-[var(--bg-input)]
          ${on ? 'border-[var(--accent-color)]' : 'border-[var(--border-color)] hover:border-[var(--border-color-hover)]'}`}
      >
        <TemplateThumb template={look} />
        <span className={`text-[13px] font-semibold ${on ? 'text-[var(--accent-color)]' : 'text-[var(--text-primary)]'}`}>{look.label}</span>
        <span className="text-[11px] leading-snug text-[var(--text-muted)]">{look.description}</span>
      </button>
      {corner}
    </div>
  );
}

export function TemplatesPanel() {
  const current = useSyncExternalStore((onChange) => subscribe('captionTemplate', onChange), () => appState.captionTemplate || null);
  const style = useSyncExternalStore((onChange) => subscribe('editStyle', onChange), () => appState.editStyle || null);
  // No captions yet: a tap only CHOOSES the look (V2.9.80); the card's
  // "Make captions" makes them in it. Browsing never starts them.
  const needsCaptions = useNeedsCaptions();
  const generating = useCaptionGenerationStore((st) => st.status === 'working');
  const chosen = useCaptionGenerationStore((st) => st.chosen);
  const choose = (kind, id, label) => useCaptionGenerationStore.getState().choose({ kind, id, label });
  const pick = (id) => {
    if (needsCaptions) { choose('template', id, CAPTION_TEMPLATES.find((t) => t.id === id)?.label || 'this template'); return; }
    if (applyCaptionTemplate(id)) replayCaption();
  };
  const pickStyle = (id) => {
    if (needsCaptions) { choose('style', id, STYLE_LOOKS.find((l) => l.id === id)?.label || 'this style'); return; }
    if (applyEditStyle(id)) replayCaption();
  };
  // One of your own (V2.9.59): its settings are put on when the captions are made.
  const mine = useMyStyle();
  const myStyles = useUserStyles();
  const pickMine = (id) => {
    const style = getUserStyle(id);
    if (needsCaptions) { choose('mine', id, style?.name || 'your style'); return; }
    const result = applyUserStyle(id);
    window.dispatchEvent(new CustomEvent('bhynd:toast', { detail: appliedMessage(style, result) }));
    if (result) replayCaption();
  };
  // Which card shows as picked: the chosen look while there are no captions;
  // else the one already on (a project started in your style shows it).
  const isApplied = (kind, id) => (kind === 'mine' ? id === mine : kind === 'style' ? !mine && id === style : !mine && !style && id === current);
  const isOn = (kind, id) => (needsCaptions && chosen ? chosen.kind === kind && chosen.id === id : isApplied(kind, id));
  // FAVOURITES (V2.9.59): the starred looks of every kind, first.
  const favTemplates = useFavouriteIds('template');
  const favStyles = useFavouriteIds('edit-style');
  const favMine = useFavouriteIds('my-style');
  const starred = [
    ...favMine.map((id) => myStyles.find((s) => s.id === id)).filter(Boolean).map((s) => (
      <UserStyleCard key={`m:${s.id}`} style={s} LookCard={LookCard} on={isOn('mine', s.id)} disabled={generating} onPick={() => pickMine(s.id)} menu={false} data-my-style={undefined} data-favourite-card={`my-style:${s.id}`} />
    )),
    ...favStyles.map((id) => STYLE_LOOKS.find((l) => l.id === id)).filter(Boolean).map((look) => (
      <LookCard key={`s:${look.id}`} look={look} on={isOn('style', look.id)} disabled={generating} onPick={() => pickStyle(look.id)} corner={<FavouriteStar kind="edit-style" id={look.id} name={look.label} />} data-favourite-card={`edit-style:${look.id}`} />
    )),
    ...favTemplates.map((id) => CAPTION_TEMPLATES.find((t) => t.id === id)).filter(Boolean).map((t) => (
      <LookCard key={`t:${t.id}`} look={t} on={isOn('template', t.id)} disabled={generating} onPick={() => pick(t.id)} corner={<FavouriteStar kind="template" id={t.id} name={t.label} />} data-favourite-card={`template:${t.id}`} />
    ))
  ];
  return (
    <div className="flex flex-col gap-3">
      <GenerateCaptionsCard inTemplates />
      <CleanUpHint />
      {starred.length > 0 && (
        <div className={CARD} id="templates-favourites">
          <FavouritesRow count={starred.length}>{starred}</FavouritesRow>
        </div>
      )}
      <YourStyles LookCard={LookCard} disabled={generating} onPick={pickMine} isOn={(id) => isOn('mine', id)} />
      {/* EDIT STYLES (V2.9.46): captions, camera and cuts together. */}
      <div className={CARD} id="edit-styles">
        <span className={SECTION_TITLE}>Edit styles</span>
        <p className={HINT}>One click edits the whole video: captions, sounds, a camera that moves on what you say, and what happens at your cuts.</p>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Edit styles">
          {STYLE_LOOKS.map((look) => (
            <LookCard key={look.id} look={look} on={isOn('style', look.id)} disabled={generating} onPick={() => pickStyle(look.id)} data-edit-style={look.id} corner={<FavouriteStar kind="edit-style" id={look.id} name={look.label} />} />
          ))}
        </div>
        {style && !needsCaptions && <p className={HINT} id="edit-style-applied">Applied to the whole video. Undo puts your previous look back.</p>}
        {style && <CameraMoves />}
      </div>
      <div className={CARD} id="templates-panel">
        <span className={SECTION_TITLE}>Caption templates</span>
        <p className={HINT}>One click styles every caption in your video — layout, type, motion, keyword marks and gentle sounds. Change anything afterwards in the other Captions tools.</p>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Caption templates">
          {CAPTION_TEMPLATES.map((template) => (
            <LookCard key={template.id} look={template} on={isOn('template', template.id)} disabled={generating} onPick={() => pick(template.id)} data-template={template.id} corner={<FavouriteStar kind="template" id={template.id} name={template.label} />} />
          ))}
        </div>
        {current && !style && !needsCaptions && <p className={HINT} id="template-applied">Applied to every caption. Undo puts your previous look back.</p>}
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
