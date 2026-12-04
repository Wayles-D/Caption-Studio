/**
 * CUT-OUT LOOKS (pro edits 2, shared/objects/subject.js CUTOUT_LOOKS): one
 * tap sets a background effect's whole look — the person on a flat colour,
 * as a silhouette on colour, or on white with a moving wave. Each choice is a
 * card PLAYING it: a stand-in person drawn on that background by the same
 * wave code the video uses. Everything stays editable below the cards.
 */
import { useEffect, useRef } from 'react';
import { CUTOUT_LOOKS, isCutoutLook, drawWave } from '../../shared/objects/subject.js';
import { registerThumb, prepareThumbCanvas, drawStandInFigure, LOOP_SECONDS } from './thumbLoop.js';
import { GROUP_LABEL } from './LayerInspectorControls.jsx';

/** One look, playing: its background, and the stand-in as filmed or as a silhouette. */
function LookThumb({ look }) {
  const ref = useRef(null);
  // Drawing needs the real canvas and a frame loop — a genuine side effect of mounting.
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return undefined;
    const a = look.appearance;
    return registerThumb((t) => {
      const { ctx } = prepareThumbCanvas(canvas);
      const w = canvas.width;
      const h = canvas.height;
      ctx.fillStyle = a.color;
      ctx.fillRect(0, 0, w, h);
      // The wave drifts as it does on the video (a few times faster, so a card shows it).
      if (a.mode === 'wave') drawWave(ctx, a.waveColor, w, h, (t / LOOP_SECONDS) * 4);
      drawStandInFigure(ctx, w, h, a.subject === 'silhouette' ? a.subjectColor : '#8a6a58');
    });
  }, [look]);
  return <canvas ref={ref} aria-hidden="true" data-cutout-thumb={look.id} className="block w-full h-20 rounded-[6px]" />;
}

/**
 * @param {{ appearance: object, onChoose: (appearance: object) => void }} props
 */
export function CutoutLooks({ appearance, onChoose }) {
  return (
    <div className="flex flex-col gap-1.5" id="cutout-looks">
      <span className={GROUP_LABEL}>Looks</span>
      <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Cut-out looks">
        {CUTOUT_LOOKS.map((look) => {
          const on = isCutoutLook(appearance, look);
          return (
            <label
              key={look.id} data-cutout-look={look.id}
              className={`flex flex-col gap-1 p-2 rounded-[var(--radius-sm)] border cursor-pointer transition-colors duration-150
                bg-[var(--bg-input)] focus-within:outline-2 focus-within:outline-[var(--accent-color)]
                ${on ? 'border-[var(--accent-color)]' : 'border-[var(--border-color)] hover:border-[var(--border-color-hover)]'}`}
            >
              <input type="radio" name="cutout-look" value={look.id} className="sr-only" checked={on} onChange={() => onChoose(look.appearance)} />
              <LookThumb look={look} />
              <span className={`text-[12px] font-semibold ${on ? 'text-[var(--accent-color)]' : 'text-[var(--text-primary)]'}`}>{look.label}</span>
              <span className="text-[11px] leading-snug text-[var(--text-muted)]">{look.description}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
