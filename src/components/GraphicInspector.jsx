/**
 * GRAPHICS (V2.9.29) — the gallery of ready-made pieces and the selected
 * graphic's editor. Every gallery card PLAYS its piece (drawn by
 * shared/graphicLayer.js's drawGraphicLayer, the preview's and the export's
 * own call), so what a card shows is what picking it adds. The editor: its
 * words and icon, its colours, how long its way in and out take (and, for the
 * typed card, how fast it types), then the cards every object has — Basic,
 * Fades and its place in the layer stack.
 *
 * V2.9.30: picking FOR a caption or a word (graphicLayers.js's
 * pickGraphicFor), the cards play that caption's own words and turn it into
 * the piece. Each colour has its opacity and a darker / lighter, and the
 * piece's main surface can be glass.
 *
 * V2.9.44 (part B): the counter, bar chart, line chart, photo card and logo
 * outro. Numbers and chart rows are checked as they are typed (plain words,
 * nothing blocks: a counter that is not a number shows as typed); the photo
 * card and the logo outro take a picture (importImageAsset, as shapes do).
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { subscribe, appState } from '../js/state.js';
import * as graphicLayers from '../js/components/graphicLayers.js';
import { duplicateObject } from '../js/components/objectClipboard.js';
import { graphicBasicTarget, layerFadesTarget } from '../js/components/basicTransform.js';
import { GRAPHIC_TEMPLATES, GRAPHIC_KINDS, GRAPHIC_ICON_KINDS, GRAPHIC_GLASS_SURFACE, GRAPHIC_PICTURE_KINDS, GRAPHIC_BUILD_KINDS, GRAPHIC_DATA_FIELDS, parseCounterValue, parseChartData, createGraphicLayer, graphicFromCaption, drawGraphicLayer, resolveGraphicGeometry } from '../../shared/graphicLayer.js';
import { importImageAsset } from '../js/components/imageLayers.js';
import { IMAGE_ACCEPT } from '../../shared/imageFormats.js';
import { NEUTRAL_TONE } from '../../shared/glass.js';
import { GlassCard } from './GlassCard.jsx';
import { KEYWORD_ICON_SET } from '../../shared/motion/keywordIcons.js';
import { registerThumb, prepareThumbCanvas, makeOffscreenCanvas } from './thumbLoop.js';
import { BasicCard } from './BasicCard.jsx';
import { FadesCard } from './FadesCard.jsx';
import { LayerOrderControls } from './LayerControls.jsx';
import { KeywordIconGlyph } from './KeywordIconGlyph.jsx';
import { CARD, SECTION_TITLE, HINT, SECONDARY_BTN, SMALL_BTN, GROUP_LABEL, ColorRow, TimeField, GestureSlider, Slider as SharedSlider } from './LayerInspectorControls.jsx';
import { ObjectMotionGallery } from './ObjectMotionGallery.jsx';

const GRAPHIC_API = { get: graphicLayers.getGraphicLayer, update: graphicLayers.updateGraphicLayer };
const MotionSlider = (props) => <SharedSlider api={GRAPHIC_API} {...props} />;

const INPUT = 'h-9 w-full bg-[var(--bg-input)] border border-[var(--border-color)] rounded-[var(--radius-sm)] text-[var(--text-primary)] text-[13px] px-2.5 outline-none focus:border-[var(--accent-color)]';
const COLOUR_LABELS = { textColor: 'Text colour', accent: 'Accent colour', accentText: 'Text on the accent', panel: 'Panel colour' };
// Where a piece calls a colour something plainer (V2.9.44).
const KIND_COLOUR_LABELS = {
  counter: { accent: 'Number colour', panel: 'Card colour' },
  barchart: { accent: 'Bar colour', panel: 'Card colour' },
  linechart: { accent: 'Line colour', panel: 'Card colour' },
  photocard: { panel: 'Card colour', textColor: 'Caption colour' },
  logooutro: { accent: 'Badge colour', accentText: 'Letter colour' }
};
const BUILD_LABELS = { counter: 'Counting time', barchart: 'Bars grow over', linechart: 'Line draws over' };
const errorText = 'text-[12px] text-[var(--error)]';

/** A plain-words problem with what was typed in a field (null when it is fine). */
function fieldProblem(kind, key, value) {
  if (kind === 'counter' && key === 'value') {
    if (!String(value).trim()) return 'Type the number to count up to, like 1,000.';
    return parseCounterValue(value) ? null : 'Type a number, like 1,000 or 4.5. Until then it shows as typed, without counting.';
  }
  if (GRAPHIC_DATA_FIELDS[kind] === key) {
    const items = String(value).split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean);
    const parsed = parseChartData(value);
    if (parsed.length < 2) return 'Write a name and then its number, split by commas, like Jan 12, Feb 19.';
    const missing = items.find((s) => !parseChartData(s).length);
    if (missing) return `“${missing}” has no number, so it is left out.`;
    if (items.length > 8) return 'Only the first 8 are shown.';
  }
  return null;
}

/** One words field, checked as it is typed (and from when it is left). */
function WordsField({ graphic, fieldKey, label, onChange }) {
  const [touched, setTouched] = useState(false);
  const value = graphic.content[fieldKey];
  const problem = fieldProblem(graphic.kind, fieldKey, value);
  const show = touched && problem;
  const id = `graphic-${fieldKey}`;
  const isData = GRAPHIC_DATA_FIELDS[graphic.kind] === fieldKey;
  const common = {
    id, value, className: isData || graphic.kind === 'typed' ? `${INPUT} !h-auto py-2` : INPUT,
    'aria-invalid': show ? true : undefined, 'aria-describedby': show ? `${id}-problem` : (isData ? `${id}-hint` : undefined),
    // A textarea takes the panel's font, not the browser's typewriter one.
    style: { fontFamily: 'inherit' },
    onBlur: () => setTouched(true),
    onChange: (e) => { if (problem) setTouched(true); onChange(e.target.value); }
  };
  return (
    <label className="flex flex-col gap-1.5">
      <span className={GROUP_LABEL}>{label}</span>
      {isData || graphic.kind === 'typed'
        ? <textarea rows={isData ? 2 : 3} maxLength={120} {...common} />
        : <input type="text" maxLength={60} inputMode={graphic.kind === 'counter' && fieldKey === 'value' ? 'decimal' : undefined} {...common} />}
      {isData && !show && <span id={`${id}-hint`} className={HINT}>A name then its number, split by commas. Up to 8.</span>}
      {show && <span id={`${id}-problem`} role="alert" className={errorText}>{problem}</span>}
    </label>
  );
}

/** The photo card's picture or the logo outro's logo: choose, replace, or (the logo) go back to the first letter. */
function GraphicPicture({ graphic, setTop }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const isLogo = graphic.kind === 'logooutro';
  const inputId = 'graphic-picture-file';
  const choose = async (file) => {
    if (!file) return;
    setBusy(true); setProblem(null);
    try {
      const { assetId, width, height } = await importImageAsset(file);
      setTop({ picture: { assetId, naturalWidth: width, naturalHeight: height } });
    } catch (err) {
      setProblem(err?.message || 'That picture could not be added. Try another picture.');
    }
    setBusy(false);
  };
  return (
    <div className={CARD} id="graphic-picture">
      <span className={SECTION_TITLE}>{isLogo ? 'Logo' : 'Picture'}</span>
      <p className={HINT}>
        {isLogo
          ? (graphic.picture ? 'Your logo sits in the badge. A logo with a see-through background looks best.' : 'No logo yet: the badge shows the first letter of the name.')
          : (graphic.picture ? 'The picture fills the card, cut to fit.' : 'Pick the picture to show on the card.')}
      </p>
      <input id={inputId} type="file" accept={IMAGE_ACCEPT} className="hidden" onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ''; }} />
      <div className="flex gap-2">
        <button type="button" id="graphic-picture-choose" className={`${SECONDARY_BTN} flex-1`} disabled={busy} onClick={() => document.getElementById(inputId)?.click()}>
          {busy ? 'Adding…' : graphic.picture ? (isLogo ? 'Replace logo' : 'Replace picture') : (isLogo ? 'Choose a logo' : 'Choose a picture')}
        </button>
        {isLogo && graphic.picture && (
          <button type="button" id="graphic-picture-remove" className={`${SECONDARY_BTN} flex-1`} disabled={busy} onClick={() => setTop({ picture: null })}>Use the first letter</button>
        )}
      </div>
      {problem && <p className={errorText} role="alert">{problem}</p>}
    </div>
  );
}
// The gallery's loop: each piece comes in, holds, goes out, then again.
const CYCLE = 3.2;

/** A gallery card playing its piece — with `words`, those words (picking for a caption). */
function GraphicThumb({ kind, words = '' }) {
  const ref = useRef(null);
  // A frame loop on a real canvas: a genuine mounting side effect.
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return undefined;
    const sample = (words && graphicFromCaption({ kind, words: words.split(/\s+/), start: 0, end: CYCLE - 0.2, x: 50, y: 50 }))
      || createGraphicLayer({ kind, start: 0, duration: CYCLE - 0.2, transform: { x: 50, y: 50, scale: 1 } });
    return registerThumb((time) => {
      const { ctx } = prepareThumbCanvas(canvas, 150, 84);
      const w = canvas.width;
      const h = canvas.height;
      // Measured at its normal size on this card, then scaled to fill it.
      const geo = resolveGraphicGeometry(sample, w, h, ctx);
      const scale = Math.min((0.82 * w) / Math.max(1, geo.width), (0.72 * h) / Math.max(1, geo.height));
      const fitted = { ...sample, transform: { ...sample.transform, scale } };
      drawGraphicLayer(ctx, fitted, { canvasWidth: w, canvasHeight: h, time: (time * (CYCLE / 2.6)) % CYCLE, createOffscreenCanvas: makeOffscreenCanvas });
    });
  }, [kind, words]);
  return (
    // A neutral dark stage in every colour mode, like the video behind a graphic.
    <canvas ref={ref} aria-hidden="true" data-graphic-thumb={kind} className="block w-full h-[84px] rounded-[6px] bg-[linear-gradient(135deg,#1b1d24,#3a3f4b)]" />
  );
}

function Gallery({ pickFor }) {
  const forWord = pickFor?.wordIndex != null;
  return (
    <div className={CARD} id="graphic-gallery">
      {pickFor ? (
        <>
          <span className={SECTION_TITLE} id="graphic-pick-title">Pick a graphic for “{pickFor.text}”</span>
          <p className={HINT}>
            {forWord
              ? 'The word goes on the graphic at the same moment and place, and leaves its caption. Undo puts it back.'
              : 'Its words fill the graphic at the same moment and place, and the caption gives way to it. Undo brings the caption back.'}
          </p>
          <button type="button" id="graphic-pick-cancel" className={`${SMALL_BTN} self-start px-3`} onClick={graphicLayers.cancelGraphicPick}>Cancel</button>
        </>
      ) : (
        <>
          <span className={SECTION_TITLE}>Add a graphic</span>
          <p className={HINT}>Each one plays here as it will on your video. It goes in at the playhead.</p>
        </>
      )}
      <div className="grid grid-cols-2 gap-2">
        {GRAPHIC_KINDS.map((kind) => (
          <button
            key={kind} type="button" data-graphic-kind={kind}
            className="flex flex-col gap-1.5 p-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-transparent text-left cursor-pointer hover:border-[var(--accent-color)]"
            onClick={() => graphicLayers.chooseGraphic(kind)}
          >
            <GraphicThumb kind={kind} words={pickFor?.text || ''} />
            <span className="text-[12px] font-semibold text-[var(--text-primary)] px-0.5">{GRAPHIC_TEMPLATES[kind].label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function GraphicEditor({ graphic }) {
  const [openField, setOpenField] = useState(null);
  const id = graphic.id;
  const tpl = GRAPHIC_TEMPLATES[graphic.kind];
  const setContent = (fields, o) => graphicLayers.patchGraphicLayer(id, 'content', fields, o);
  const setTop = (fields, o) => graphicLayers.updateGraphicLayer(id, { ...fields, keyframes: graphic.keyframes }, o);
  const surface = GRAPHIC_GLASS_SURFACE[graphic.kind];
  // A colour and its tone (V2.9.30) — read fresh, as live drags write on.
  const tonesWith = (key, fields) => {
    const now = graphicLayers.getGraphicLayer(id) || graphic;
    return { ...(now.tones || {}), [key]: { ...NEUTRAL_TONE, ...(now.tones?.[key] || {}), ...fields } };
  };
  const setColour = (key, hex, opacity, o) => {
    const now = graphicLayers.getGraphicLayer(id) || graphic;
    setTop({ style: { ...now.style, [key]: hex }, ...(opacity != null ? { tones: tonesWith(key, { opacity }) } : {}) }, o);
  };
  const setTone = (key, fields, o) => setTop({ tones: tonesWith(key, fields) }, o);
  // Glass on: a fully solid surface is made see-through, or the glass would not show.
  const toggleGlass = (on) => {
    const solid = (graphic.tones?.[surface.key]?.opacity ?? 100) >= 100;
    setTop({ glass: { ...(graphic.glass || {}), enabled: on }, ...(on && solid ? { tones: tonesWith(surface.key, { opacity: 35 }) } : {}) });
  };
  return (
    <>
      <div className={CARD} id="graphic-editor">
        <span className={SECTION_TITLE}>{tpl.label}</span>
        <div className="flex gap-2">
          <TimeField id="graphic-start" label="Start" value={graphic.start} onCommit={(v) => graphicLayers.moveGraphicLayer(id, v)} />
          <TimeField id="graphic-end" label="End" value={graphic.end} onCommit={(v) => graphicLayers.trimGraphicLayer(id, 'end', v)} />
          <TimeField id="graphic-duration" label="Duration" value={graphic.end - graphic.start} onCommit={(v) => graphicLayers.trimGraphicLayer(id, 'end', graphic.start + v)} />
        </div>
        <div className="flex gap-2">
          <button type="button" id="graphic-duplicate" className={`${SECONDARY_BTN} flex-1`} onClick={() => duplicateObject('graphic', id)}>Duplicate</button>
          <button type="button" id="graphic-delete" className={`${SECONDARY_BTN} flex-1`} onClick={() => graphicLayers.removeGraphicLayer(id)}>Delete</button>
        </div>
      </div>

      <div className={CARD} id="graphic-words">
        <span className={SECTION_TITLE}>Words</span>
        {tpl.fields.map(([key, label]) => (
          <WordsField key={`${id}-${key}`} graphic={graphic} fieldKey={key} label={label} onChange={(v) => setContent({ [key]: v })} />
        ))}
        {GRAPHIC_ICON_KINDS.includes(graphic.kind) && (
          <>
            <span className={GROUP_LABEL}>Icon</span>
            <div className="grid grid-cols-6 gap-1.5" role="group" aria-label="Icon" id="graphic-icon-grid">
              {graphic.kind === 'tag' && (
                <button type="button" title="No icon" aria-pressed={!graphic.content.icon} onClick={() => setContent({ icon: '' })}
                  className={`h-ctl rounded-[var(--radius-sm)] border text-[12px] font-semibold cursor-pointer ${!graphic.content.icon ? 'border-[var(--accent-color)] text-[var(--text-primary)] bg-[var(--bg-card-hover)]' : 'border-[var(--border-color)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}>None</button>
              )}
              {KEYWORD_ICON_SET.map(([name, label]) => (
                <button key={name} type="button" title={label} data-graphic-icon={name} aria-pressed={graphic.content.icon === name}
                  onClick={() => setContent({ icon: name })}
                  className={`h-9 rounded-[var(--radius-sm)] border grid place-items-center cursor-pointer ${graphic.content.icon === name ? 'border-[var(--accent-color)] text-[var(--text-primary)] bg-[var(--bg-card-hover)]' : 'border-[var(--border-color)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}>
                  <KeywordIconGlyph name={name} />
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      {GRAPHIC_PICTURE_KINDS.includes(graphic.kind) && <GraphicPicture graphic={graphic} setTop={setTop} />}

      <div className={CARD} id="graphic-colours">
        <span className={SECTION_TITLE}>Colours</span>
        {Object.keys(tpl.style).map((key) => (
          <ColorRow key={key} id={`graphic-${key}`} label={KIND_COLOUR_LABELS[graphic.kind]?.[key] || COLOUR_LABELS[key] || key} value={graphic.style[key]}
            openField={openField} setOpenField={setOpenField}
            tone={graphic.tones?.[key] || NEUTRAL_TONE}
            apply={(hex, o, opacity) => setColour(key, hex, opacity, o)}
            onShade={(v, o) => setTone(key, { shade: v }, o)} />
        ))}
      </div>

      <GlassCard idPrefix="graphic" glass={graphic.glass}
        hint={`The ${surface.name} turns to frosted glass: the video behind it is blurred, and its colour tints it. Lower that colour's opacity for clearer glass.`}
        onToggle={toggleGlass} onChange={(fields, o) => graphicLayers.patchGraphicLayer(id, 'glass', fields, o)} />

      <div className={CARD} id="graphic-animation">
        <span className={SECTION_TITLE}>Animation</span>
        <p className={HINT}>How long it takes to come in and to go out.</p>
        <GestureSlider id="graphic-anim-in" label="Way in" value={graphic.animIn} min={0} max={3} step={0.1}
          format={(v) => (v > 0 ? `${v.toFixed(1)} s` : 'Off')} write={(v, o) => setTop({ animIn: v }, o)} />
        <GestureSlider id="graphic-anim-out" label="Way out" value={graphic.animOut} min={0} max={3} step={0.1}
          format={(v) => (v > 0 ? `${v.toFixed(1)} s` : 'Off')} write={(v, o) => setTop({ animOut: v }, o)} />
        {graphic.kind === 'typed' && (
          <GestureSlider id="graphic-type-speed" label="Typing speed" value={graphic.typeSpeed} min={2} max={80} step={1}
            format={(v) => `${Math.round(v)} letters/s`} write={(v, o) => setTop({ typeSpeed: v }, o)} />
        )}
        {GRAPHIC_BUILD_KINDS.includes(graphic.kind) && (
          <GestureSlider id="graphic-build-for" label={BUILD_LABELS[graphic.kind]} value={graphic.buildFor} min={0.2} max={10} step={0.1}
            format={(v) => `${v.toFixed(1)} s`} write={(v, o) => setTop({ buildFor: v }, o)} />
        )}
      </div>

      {/* The shared motion engine (V2.9.31): every card plays on this graphic. */}
      <ObjectMotionGallery object={graphic} type="graphic" idPrefix="gfx" Slider={MotionSlider}
        onApply={(motions) => graphicLayers.updateGraphicLayer(id, { motions })}
        onSet={(motionKind, fields, opts) => graphicLayers.setGraphicLayerMotion(id, motionKind, fields, opts)} />

      <LayerOrderControls id={id} idPrefix="graphic" />
      <BasicCard target={graphicBasicTarget(id)} idPrefix="gfx"
        hint="Drag it on the video to move it; the corners resize it and the top handle turns it." />
      <FadesCard target={layerFadesTarget('graphic', id)} idPrefix="gfx" />
    </>
  );
}

const subscribeAll = (fn) => subscribe('*', fn);
const snapshot = () => `${appState.selectedGraphicLayerId}|${JSON.stringify(appState.graphicPickFor || null)}|${JSON.stringify((appState.graphicLayers || []).find((g) => g.id === appState.selectedGraphicLayerId) || null)}`;

export function GraphicInspector() {
  // Re-rendered when the picked graphic (or which one is picked) changes.
  useSyncExternalStore(subscribeAll, snapshot);
  const selected = graphicLayers.getGraphicLayer(appState.selectedGraphicLayerId);
  return (
    <div className="flex flex-col gap-3" id="graphic-inspector">
      {selected && <GraphicEditor graphic={selected} />}
      <Gallery pickFor={appState.graphicPickFor} />
    </div>
  );
}
