/**
 * THE CURVE OF THE KEYFRAME UNDER THE PLAYHEAD (V2.9.41) — the timeline's
 * button beside the "move keyframe" arrows: the shared EasingPicker (named
 * curves, a custom curve, a spring), set on that keyframe of whatever is
 * selected — captions, words, the video, texts, pictures, shapes, sounds,
 * effects — through keyframeEngine.setKeyframeEasingAt. One Undo per change.
 *
 * A keyframe's curve is the move INTO it from the keyframe before (the way
 * the engine has always read it, shared/keyframes.js), so the first keyframe
 * says so instead of seeming to do nothing.
 *
 * Rendered by TimelinePanel.jsx into the slot the timeline's own header
 * keeps for it (#timeline-keyframe-curve-slot), shown only while the
 * playhead is on a keyframe.
 */
import { createPortal } from 'react-dom';
import { useKeyframeCurveStore } from '../store/keyframeCurveStore.js';
import { setKeyframeEasingAt } from '../js/components/keyframeEngine.js';
import { EasingPicker } from './EasingPicker.jsx';

export function KeyframeCurveButton({ slot }) {
  const at = useKeyframeCurveStore((s) => s.at);
  const easing = useKeyframeCurveStore((s) => s.easing);
  const first = useKeyframeCurveStore((s) => s.first);
  if (!slot || at == null) return null;
  return createPortal(
    <EasingPicker
      id="timeline-keyframe-curve"
      label={null}
      compact
      title="Curve into this keyframe"
      value={easing || 'ease-out'}
      onChange={(spec) => setKeyframeEasingAt(at, spec)}
      hint={first
        ? 'This is the first keyframe. A curve shapes the move into a keyframe from the one before, so this one changes nothing until there is a keyframe before it.'
        : 'How it moves into this keyframe from the one before: steady, slowing down, speeding up, or with a bounce.'}
    />,
    slot
  );
}
