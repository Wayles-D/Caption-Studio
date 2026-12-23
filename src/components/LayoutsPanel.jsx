/**
 * LAYOUTS (V2.9.52, shared/layout.js) — the Layout tool: the video as a card,
 * as half of a split screen, or small in the corner, for a stretch of the
 * timeline. One tap puts one at the playhead; tapping another while it is on
 * screen changes it. What fills the rest of the frame is the Scenes'
 * Background card (SceneCard.jsx): a colour, a picture, a clip, or the video
 * itself blurred.
 */
import { useEffect, useState } from 'react';
import { appState, subscribe } from '../js/state.js';
import * as textElements from '../js/components/textElements.js';
import { getComposition } from '../js/components/compositionView.js';
import { seekTimeline } from '../js/timelineClock.js';
import { LAYOUT_TYPES, LAYOUT_MOVE, LAYOUT_CORNER, layoutType, layoutWindow, normalizeLayout, layoutsOf, layoutAt } from '../../shared/layout.js';
import { SceneBackground } from './SceneCard.jsx';
import { CARD, SECTION_TITLE, HINT, GROUP_LABEL, SECONDARY_BTN, INPUT, GestureSlider } from './LayerInspectorControls.jsx';

/** A small drawing of the layout in the project's own frame shape: the video with a person in it, and the rest. */
function LayoutThumb({ type }) {
  const { width, height } = getComposition();
  const H = 52;
  const W = Math.min(60, Math.max(24, (H * width) / height));
  const w = layoutWindow(normalizeLayout({ type }));
  const x = (w.x / 100) * W; const y = (w.y / 100) * H;
  const bw = (w.w / 100) * W; const bh = (w.h / 100) * H;
  const r = Math.min(bw, bh);
  const cx = x + bw / 2;
  const clip = `layout-thumb-${type}`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true" className="block mx-auto rounded-[4px]">
      <defs><clipPath id={clip}><rect x={x} y={y} width={bw} height={bh} rx={r * (w.corner / 100)} /></clipPath></defs>
      <rect width={W} height={H} fill="var(--border-color-hover, #555)" />
      {type === 'headline' && <rect x={W * 0.2} y={H * 0.11} width={W * 0.6} height={H * 0.05} rx="1" fill="var(--text-primary)" />}
      <g clipPath={`url(#${clip})`}>
        <rect x={x} y={y} width={bw} height={bh} fill="var(--accent-color)" />
        <circle cx={cx} cy={y + bh * 0.42} r={r * 0.17} fill="var(--bg-input)" opacity=".75" />
        <ellipse cx={cx} cy={y + bh * 0.42 + r * 0.56} rx={r * 0.32} ry={r * 0.33} fill="var(--bg-input)" opacity=".75" />
      </g>
    </svg>
  );
}

/** The seven places, one tap each. */
export function LayoutChoices({ value, onChoose }) {
  return (
    <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Layout">
      {LAYOUT_TYPES.map((t) => {
        const on = value === t.id;
        return (
          <button
            key={t.id} type="button" role="radio" aria-checked={on} id={`layout-${t.id}`} title={t.description} onClick={() => onChoose(t.id)}
            className={`flex flex-col gap-1.5 px-1 py-2 text-center rounded-[var(--radius-sm)] border cursor-pointer transition-colors duration-150 bg-[var(--bg-input)]
              ${on ? 'border-[var(--accent-color)]' : 'border-[var(--border-color)] hover:border-[var(--border-color-hover)]'}`}
          >
            <LayoutThumb type={t.id} />
            <span className={`text-[11px] leading-tight font-semibold ${on ? 'text-[var(--accent-color)]' : 'text-[var(--text-primary)]'}`}>{t.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** One layout's settings. */
export function LayoutSettings({ element }) {
  const l = element.layout;
  const type = layoutType(l.type);
  const write = (field) => (v, o) => textElements.setLayout(element.id, { [field]: v }, o);
  const sides = l.type === 'left' || l.type === 'right';
  // The crop only does something where the window is not the frame's own shape.
  const w = layoutWindow(l);
  const cropped = Math.abs(w.w - w.h) > 0.5;
  return (
    <div className={CARD} id="layout-settings">
      <span className={SECTION_TITLE}>{type.label}</span>
      <GestureSlider id="layout-set-size" label="Your video’s size" value={l.size} min={type.size.min} max={type.size.max} step={1} format={(v) => `${Math.round(v)}%`} write={write('size')} />
      {cropped && (
        <GestureSlider
          id="layout-set-focus" label={sides ? 'Show more of the left or right' : 'Show more of the top or bottom'} value={l.focus} min={0} max={100} step={1}
          format={(v) => (v < 45 ? (sides ? 'Left' : 'Top') : v > 55 ? (sides ? 'Right' : 'Bottom') : 'Middle')} write={write('focus')}
        />
      )}
      <GestureSlider id="layout-set-corner" label="Round corners" value={l.corner} min={LAYOUT_CORNER.min} max={LAYOUT_CORNER.max} step={1} format={(v) => `${Math.round(v)}%`} write={write('corner')} />
      {[['in', 'Moves in over'], ['out', 'Moves back over']].map(([side, label]) => (
        <GestureSlider key={side} id={`layout-set-${side}`} label={label} value={l[side]} min={LAYOUT_MOVE.min} max={LAYOUT_MOVE.max} step={0.05}
          format={(v) => (v > 0 ? `${v.toFixed(2)}s` : 'Cut')} write={write(side)} />
      ))}
    </div>
  );
}

export function LayoutsPanel({ onStyleHeadline }) {
  const [, force] = useState(0);
  const redraw = () => force((n) => n + 1);
  useEffect(() => subscribe('*', redraw), []);
  // Which layout is on screen changes with the playhead too.
  useEffect(() => {
    const video = document.getElementById('preview-video');
    const events = ['seeked', 'pause'];
    events.forEach((e) => video?.addEventListener(e, redraw));
    return () => events.forEach((e) => video?.removeEventListener(e, redraw));
  }, []);

  const elements = textElements.getTextElements();
  const selected = elements.find((el) => el.id === appState.selectedTextElementId && el.layout);
  const here = layoutAt(layoutsOf(elements), textElements.getPlayheadTime());
  const element = selected || elements.find((el) => el.id === here?.id) || null;

  const choose = (type) => {
    if (element) { textElements.setLayout(element.id, { type }); return; }
    const made = textElements.putLayout(type);
    // Shown at once, arrived: the playhead sits where it only starts to move.
    if (made && document.getElementById('preview-video')?.paused) seekTimeline(Math.min(made.end - 0.05, made.start + made.layout.in + 0.05));
  };

  return (
    <div className="flex flex-col gap-3" id="layouts-panel">
      <div className={CARD}>
        <span className={SECTION_TITLE}>{element ? 'Change the layout' : 'Add a layout'}</span>
        <p className={HINT}>
          {element
            ? 'It lasts as long as its clip on the timeline: drag the clip’s ends to change that.'
            : 'Tap one: your video moves there from the playhead, stays a few seconds, then fills the frame again.'}
        </p>
        <LayoutChoices value={element?.layout.type || null} onChoose={choose} />
        {element && (
          <button type="button" id="layout-remove" className={SECONDARY_BTN} onClick={() => textElements.removeTextElement(element.id)}>Remove this layout</button>
        )}
      </div>
      {element && (
        <>
          <SceneBackground element={element} hint="What fills the rest of the frame. A picture or a clip next to you, or a plain colour." />
          <div className={CARD}>
            <label className="flex flex-col gap-1.5">
              <span className={GROUP_LABEL}>Headline</span>
              <input
                id="layout-words" className={INPUT} value={element.text} placeholder="No words"
                onChange={(e) => textElements.updateTextElement(element.id, { text: e.target.value }, { recordHistory: false })}
                onBlur={(e) => textElements.updateTextElement(element.id, { text: e.target.value })}
              />
            </label>
            {element.text.trim() && onStyleHeadline && (
              <button type="button" id="layout-style-headline" className={SECONDARY_BTN} onClick={() => { textElements.selectTextElement(element.id); onStyleHeadline(); }}>Style the headline</button>
            )}
          </div>
          <LayoutSettings element={element} />
        </>
      )}
    </div>
  );
}
