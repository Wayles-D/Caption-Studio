/**
 * CAPTIONS IN 3D (V2.9.18) — the same 3D card a text, an image, a shape and
 * the video have, for the captions: every caption, or (with one selected)
 * that caption alone, whose tilt can be keyframed like its position.
 * Lives in the Position tool, beside where a caption sits on the video.
 */
import { Transform3DCard } from './Transform3DCard.jsx';
import { SECONDARY_BTN } from './LayerInspectorControls.jsx';
import { useCaptionScope, CaptionScopeRow } from './CaptionScope.jsx';
import { caption3dValue, setCaption3d, hasOwnCaption3d, isCaption3dKeyframed, clearOwnCaption3d, CAPTION_3D_API } from '../js/components/caption3d.js';

export function Caption3DCard() {
  const { selectedId, scope, setScope, eventId } = useCaptionScope(['captionTransform3d']);
  const own = eventId ? hasOwnCaption3d(eventId) : false;

  return (
    <Transform3DCard
      idPrefix="caption" layerId="captions" api={CAPTION_3D_API}
      value={caption3dValue(eventId)}
      keyframed={eventId ? isCaption3dKeyframed(eventId) : false}
      onChange={(fields, o) => setCaption3d(eventId, fields, o)}
    >
      <CaptionScopeRow idPrefix="caption-3d" scope={scope} selectedId={selectedId} setScope={setScope}
        noneHint="Tilt, turn or push back every caption. Select one caption on the video to give it its own." />
      {own && (
        <button type="button" id="caption-3d-clear-own" className={SECONDARY_BTN} onClick={() => clearOwnCaption3d(eventId)}>
          Use every caption’s 3D
        </button>
      )}
    </Transform3DCard>
  );
}
