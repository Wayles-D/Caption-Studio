/**
 * CURVED TEXT (V2.9.19, shared/textCurve.js) — one card for captions (in the
 * Position tool) and texts (in the Text & Cinematic panel). Every shape and
 * motion card PLAYS the sample on that curve (MotionThumb.jsx), drawn by the
 * renderer the video uses — what a card shows is what picking it gives.
 *
 * The caller passes the curve as shown now, how to write it, and the slider
 * `api` it uses (one Undo per drag); `children` go under the title (which
 * captions it applies to).
 */
import { CARD, SECTION_TITLE, HINT, GROUP_LABEL, TOGGLE_BTN_BASE, TOGGLE_BTN_ON, TOGGLE_BTN_OFF, Slider } from './LayerInspectorControls.jsx';
import { MotionThumb } from './MotionThumb.jsx';
import { CURVE_SHAPES, CURVE_MOTIONS, defaultCurveAmount } from '../../shared/textCurve.js';

/** One choice — its live sample, name and what it does. */
function CurveChoice({ id, item, on, thumb, onChoose }) {
  return (
    <button
      type="button" id={id} aria-pressed={on} onClick={onChoose}
      className={`text-left flex flex-col gap-1 p-2.5 rounded-[var(--radius-sm)] border cursor-pointer transition-colors duration-150 bg-[var(--bg-input)]
        ${on ? 'border-[var(--accent-color)]' : 'border-[var(--border-color)] hover:border-[var(--border-color-hover)]'}`}
    >
      <MotionThumb curve={thumb} />
      <span className={`text-[13px] font-semibold ${on ? 'text-[var(--accent-color)]' : 'text-[var(--text-primary)]'}`}>{item.label}</span>
      <span className="text-[11px] leading-snug text-[var(--text-muted)]">{item.description}</span>
    </button>
  );
}

/**
 * @param {{ idPrefix: string, curve: object, amount: number, onChange: (fields: object, opts?: object) => void,
 *           api: { get: Function, update: Function }, layerId: string, keyframed?: boolean, children?: any }} props
 *   curve — normalized textCurve ({ shape, waves, motion, speed }); amount — as shown now.
 */
export function CurveCard({ idPrefix, curve, amount, onChange, api, layerId, keyframed = false, children = null }) {
  const id = (s) => `${idPrefix}-curve-${s}`;
  const shape = curve.shape;
  const curved = shape !== 'none';
  const sample = (over) => ({ shape, amount, motion: 'none', ...over });
  const chooseShape = (next) => {
    if (next === shape) return;
    // A new shape starts at its own sensible amount.
    onChange({ textCurve: { shape: next }, ...(next !== 'none' ? { textCurveAmount: defaultCurveAmount(next) } : {}) });
  };
  const round = (v) => Math.round(v);

  return (
    <div className={CARD} id={id('card')}>
      <span className={SECTION_TITLE}>Curve</span>
      {children}
      <div className="grid grid-cols-2 gap-2" role="group" aria-label="Curve shape">
        {CURVE_SHAPES.map((item) => (
          <CurveChoice
            key={item.id} id={id(`shape-${item.id}`)} item={item} on={shape === item.id}
            thumb={item.id === 'none' ? null : { shape: item.id, amount: shape === item.id ? amount : defaultCurveAmount(item.id), motion: 'none' }}
            onChoose={() => chooseShape(item.id)}
          />
        ))}
      </div>

      {shape === 'arc' && (
        <Slider id={id('bend')} layerId={layerId} api={api} label="Bend" value={amount} min={-100} max={100} step={1}
          format={(v) => (v > 0 ? `${round(v)} up` : v < 0 ? `${round(-v)} down` : 'flat')}
          onLive={(v, o) => onChange({ textCurveAmount: v }, o)} />
      )}
      {shape === 'circle' && (
        <>
          <Slider id={id('round')} layerId={layerId} api={api} label="How far round" value={Math.abs(amount)} min={20} max={100} step={1} unit="%"
            onLive={(v, o) => onChange({ textCurveAmount: amount < 0 ? -v : v }, o)} />
          <div className="flex items-center justify-between gap-3">
            <span className={GROUP_LABEL}>Text sits</span>
            <div className="flex gap-2 w-44" role="group" aria-label="Text sits">
              {[['outside', 'Outside', 1], ['inside', 'Inside', -1]].map(([key, label, sign]) => (
                <button key={key} type="button" id={id(`side-${key}`)} aria-pressed={Math.sign(amount || 1) === sign}
                  className={`${TOGGLE_BTN_BASE} ${Math.sign(amount || 1) === sign ? TOGGLE_BTN_ON : TOGGLE_BTN_OFF}`}
                  onClick={() => onChange({ textCurveAmount: Math.abs(amount || 100) * sign })}>{label}</button>
              ))}
            </div>
          </div>
        </>
      )}
      {shape === 'wave' && (
        <>
          <Slider id={id('height')} layerId={layerId} api={api} label="Height" value={amount} min={5} max={100} step={1}
            onLive={(v, o) => onChange({ textCurveAmount: v }, o)} />
          <Slider id={id('waves')} layerId={layerId} api={api} label="Waves" value={curve.waves} min={0.5} max={4} step={0.5}
            format={(v) => String(v)}
            onLive={(v, o) => onChange({ textCurve: { waves: v } }, o)} />
        </>
      )}

      {curved && (
        <>
          <span className={GROUP_LABEL}>Motion</span>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Curve motion">
            {CURVE_MOTIONS.map((item) => (
              <CurveChoice
                key={item.id} id={id(`motion-${item.id}`)} item={item} on={curve.motion === item.id}
                thumb={sample({ motion: item.id })}
                onChoose={() => onChange({ textCurve: { motion: item.id } })}
              />
            ))}
          </div>
          {(curve.motion === 'flow' || curve.motion === 'ripple') && (
            <Slider id={id('speed')} layerId={layerId} api={api} label="Speed" value={curve.speed} min={0.25} max={3} step={0.25}
              format={(v) => `${v}×`}
              onLive={(v, o) => onChange({ textCurve: { speed: v } }, o)} />
          )}
          <p className={HINT}>
            {keyframed
              ? 'The curve is animated: a change here becomes a keyframe at the playhead.'
              : 'Press Keyframe on the timeline to animate how far it curves, like any other value.'}
          </p>
        </>
      )}
    </div>
  );
}
