import { useEffect, useState } from 'react';
import { subscribe } from '../js/state.js';
import { stickTargets, stickLayer } from '../js/components/stickTo.js';
import { STICK_FOLLOW } from '../../shared/objects/stick.js';
import { Icon } from './Icon.jsx';
import { CARD, SECTION_TITLE, HINT, GROUP_LABEL, SELECT, SECONDARY_BTN, Choice } from './LayerInspectorControls.jsx';

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/**
 * STICK TO AN OBJECT (V2.9.69), the same card on the text, picture, shape and
 * graphic panels: pick something tracked in Objects and the layer moves (and
 * grows) with it, as position keyframes (src/js/components/stickTo.js).
 *
 * @param {string} kind  'text' | 'image' | 'shape' | 'graphic'
 * @param {string} id    the layer's id
 * @param {string} what  how the hint names it ("this text")
 */
export function StickToCard({ kind, id, what = 'it' }) {
  // The list of tracked objects changes when something is tracked in Objects.
  const [, force] = useState(0);
  useEffect(() => subscribe('*', () => force((n) => n + 1)), []);
  const targets = stickTargets();
  const [picked, setPicked] = useState(null);
  const [follow, setFollow] = useState('position');
  const [status, setStatus] = useState(null);
  const target = targets.find((t) => t.key === picked) || targets[0];

  const stick = () => {
    const result = stickLayer(kind, id, target.key, { follow });
    setStatus(result.ok
      ? { ok: true, text: `Stuck to ${target.name} from ${clock(result.from)} to ${clock(result.to)}. Undo takes it off.` }
      : { ok: false, text: result.problem });
  };

  return (
    <div className={CARD} id="stick-to-card">
      <span className={SECTION_TITLE}>Stick to an object</span>
      <p className={HINT}>Makes {what} move with something you tracked in Objects, keeping its place next to it.</p>
      {!targets.length ? (
        <p className={HINT} id="stick-empty">
          Nothing is tracked yet. Open Objects, tap the thing on the video and press Track, then come back here.
        </p>
      ) : (
        <>
          <span className={GROUP_LABEL}>Object</span>
          <select id="stick-object" className={SELECT} value={target.key} onChange={(e) => setPicked(e.target.value)} aria-label="Object to stick to">
            {targets.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
          </select>
          <span className={GROUP_LABEL}>Follow its</span>
          <Choice idPrefix="stick-follow" label="Follow its" columns={2} value={follow} onChoose={setFollow}
            options={STICK_FOLLOW.map((o) => ({ value: o.id, label: o.label }))} />
          <button type="button" id="stick-apply" className={`${SECONDARY_BTN} inline-flex items-center justify-center gap-1.5`} onClick={stick}>
            <Icon name="stick" size={14} /> Stick it
          </button>
          <p className={HINT}>
            It keeps the place it has at the playhead. This adds position keyframes you can fix by hand; tracked the object again? Press Stick it again.
          </p>
        </>
      )}
      {status && (
        <p id="stick-status" role={status.ok ? 'status' : 'alert'} className={`text-[12px] m-0 ${status.ok ? 'text-[var(--text-secondary)]' : 'text-[var(--error)]'}`}>{status.text}</p>
      )}
    </div>
  );
}
