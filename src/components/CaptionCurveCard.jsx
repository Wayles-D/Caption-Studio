/**
 * CURVED CAPTIONS (V2.9.19) — the Curve card for the captions, in the
 * Position tool: every caption, or (with one selected) that caption alone,
 * whose curve amount keyframes like its stretch.
 */
import { CurveCard } from './CurveCard.jsx';
import { SECONDARY_BTN } from './LayerInspectorControls.jsx';
import { useCaptionScope, CaptionScopeRow } from './CaptionScope.jsx';
import { captionCurveValue, setCaptionCurve, hasOwnCaptionCurve, isCaptionCurveKeyframed, clearOwnCaptionCurve, CAPTION_CURVE_API } from '../js/components/captionCurve.js';

export function CaptionCurveCard() {
  const { selectedId, scope, setScope, eventId } = useCaptionScope(['textCurve', 'textCurveAmount']);
  const { curve, amount } = captionCurveValue(eventId);
  const own = eventId ? hasOwnCaptionCurve(eventId) : false;

  return (
    <CurveCard
      idPrefix="caption" layerId="captions" api={CAPTION_CURVE_API}
      curve={curve} amount={amount}
      keyframed={eventId ? isCaptionCurveKeyframed(eventId) : false}
      onChange={(fields, o) => setCaptionCurve(eventId, fields, o)}
    >
      <CaptionScopeRow idPrefix="caption-curve" scope={scope} selectedId={selectedId} setScope={setScope}
        noneHint="Bend every caption into an arc, a circle or a wave. Select one caption on the video to give it its own." />
      {own && (
        <button type="button" id="caption-curve-clear-own" className={SECONDARY_BTN} onClick={() => clearOwnCaptionCurve(eventId)}>
          Use every caption’s curve
        </button>
      )}
    </CurveCard>
  );
}
