import { useState } from 'react';
import { animateThis } from '../js/components/animateThis.js';
import { Icon } from './Icon.jsx';
import { CARD, SECTION_TITLE, HINT, SECONDARY_BTN, SMALL_BTN } from './LayerInspectorControls.jsx';

/**
 * THE "ANIMATE THIS" BUTTON (V2.9.66), the same on every panel that has one:
 * a text, a caption word, a shape, a graphic and a picture. It turns the
 * thing into a Motion Studio motion that looks the same (see animateThis.js).
 *
 * @param {object}  target   { type, id } or { type: 'word', wordIndex }
 * @param {string}  what     how the hint names it ("this text", "“hello”")
 * @param {boolean} [inline] a row inside another card instead of a card of its own
 */
export function AnimateThis({ target, what = 'it', inline = false }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const run = async () => {
    if (busy) return;
    setBusy(true); setProblem(null);
    const result = await animateThis(target);
    setBusy(false);
    if (!result.ok) setProblem(result.problem);
  };
  const body = (
    <>
      <p className={HINT}>
        Turns {what} into a motion part that looks exactly the same, at the same place and time. Then animate it in 3D,
        with a camera, motion blur or copies. Its look is kept as it is at the playhead; Undo brings the original back.
      </p>
      <button type="button" id="animate-this" aria-busy={busy} disabled={busy}
        className={`${inline ? `${SMALL_BTN} px-3` : SECONDARY_BTN} inline-flex items-center justify-center gap-1.5`} onClick={run}>
        <Icon name="animate" size={14} /> {busy ? 'Making it a motion…' : 'Animate this'}
      </button>
      {problem && <p className={HINT} role="alert" id="animate-this-problem">{problem}</p>}
    </>
  );
  if (inline) return <div className="flex flex-col gap-1.5" id="animate-this-card">{body}</div>;
  return (
    <div className={CARD} id="animate-this-card">
      <span className={SECTION_TITLE}>Animate this</span>
      {body}
    </div>
  );
}
