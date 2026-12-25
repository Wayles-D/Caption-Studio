import { useEffect, useState } from 'react';
import { subscribe } from '../js/state.js';
import { getSurfaces, pinLayer, unpinLayer, layerPin } from '../js/components/surfaceTracking.js';
import { Icon } from './Icon.jsx';
import { CARD, SECTION_TITLE, HINT, GROUP_LABEL, SELECT, SECONDARY_BTN } from './LayerInspectorControls.jsx';

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/**
 * PIN INTO A SURFACE (V2.9.70), the same card on the text, picture, shape and
 * graphic panels: pick a surface tracked in Objects and the layer is drawn
 * into its four corners on every frame (src/js/components/surfaceTracking.js).
 *
 * @param {string} kind  'text' | 'image' | 'shape' | 'graphic'
 * @param {string} id    the layer's id
 * @param {string} what  how the hint names it ("this text")
 */
export function PinToSurfaceCard({ kind, id, what = 'it' }) {
  // The surfaces change when one is tracked in Objects; the pin with Undo.
  const [, force] = useState(0);
  useEffect(() => subscribe('*', () => force((n) => n + 1)), []);
  const list = getSurfaces();
  const pin = layerPin(kind, id);
  const [picked, setPicked] = useState(null);
  const [status, setStatus] = useState(null);
  const target = list.find((s) => s.key === picked) || list.find((s) => s.key === pin?.surfaceKey) || list[0];

  const doPin = () => {
    const result = pinLayer(kind, id, target.key);
    setStatus(result.ok
      ? { ok: true, text: `Pinned into ${target.label} from ${clock(result.from)} to ${clock(result.to)}. Undo takes it out.` }
      : { ok: false, text: result.problem });
  };
  const doUnpin = () => {
    unpinLayer(kind, id);
    setStatus({ ok: true, text: 'Taken out of the surface: drawn flat again. Undo puts it back.' });
  };

  return (
    <div className={CARD} id="pin-surface-card">
      <span className={SECTION_TITLE}>Pin into a surface</span>
      <p className={HINT}>Draws {what} into the four corners of a surface you tracked in Objects, so it lies on the road, wall or screen and moves with it.</p>
      {pin && (
        <p className="text-[12px] font-semibold text-[var(--text-primary)] m-0" id="pin-surface-current">
          Pinned into {pin.label}. It fills the surface; its size and place on the video don’t apply while it is pinned.
        </p>
      )}
      {pin && (
        <p className={HINT} id="pin-surface-behind-hint">
          Want a car or a person to pass over it? Put it behind them with Behind a subject in this panel.
        </p>
      )}
      {!list.length ? (
        <p className={HINT} id="pin-surface-empty">
          No surface is tracked yet. Open Objects, press Mark a surface, drag the four dots onto its corners and press Track surface, then come back here.
        </p>
      ) : (
        <>
          <span className={GROUP_LABEL}>Surface</span>
          <select id="pin-surface-pick" className={SELECT} value={target.key} onChange={(e) => setPicked(e.target.value)} aria-label="Surface to pin into">
            {list.map((s) => <option key={s.key} value={s.key}>{`${s.label} (${clock(s.startTime)} to ${clock(s.endTime)} of the video)`}</option>)}
          </select>
          <div className="flex gap-2">
            <button type="button" id="pin-surface-apply" className={`${SECONDARY_BTN} flex-1 inline-flex items-center justify-center gap-1.5`} onClick={doPin}>
              <Icon name="pin" size={14} /> {pin ? 'Pin again' : 'Pin it'}
            </button>
            {pin && (
              <button type="button" id="pin-surface-remove" className={`${SECONDARY_BTN} flex-1`} onClick={doUnpin}>Unpin</button>
            )}
          </div>
          <p className={HINT}>Tracked the surface again, or moved the video? Press Pin again to follow the new corners.</p>
        </>
      )}
      {status && (
        <p id="pin-surface-status" role={status.ok ? 'status' : 'alert'} className={`text-[12px] m-0 ${status.ok ? 'text-[var(--text-secondary)]' : 'text-[var(--error)]'}`}>{status.text}</p>
      )}
    </div>
  );
}
