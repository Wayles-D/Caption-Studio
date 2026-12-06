/**
 * THE BASIC CARD FOR CAPTIONS (V2.9.24): every caption, or (with one
 * selected) that caption alone — position, scale, rotation and opacity, the
 * same card a text, a picture, a shape and the video have. Lives in the
 * Position tool beside the 3D and Curve cards, so it is there on a phone too.
 */
import { BasicCard } from './BasicCard.jsx';
import { useCaptionScope, CaptionScopeRow } from './CaptionScope.jsx';
import { captionBasicTarget, captionFadesTarget } from '../js/components/basicTransform.js';
import { FadesCard } from './FadesCard.jsx';

export function CaptionBasicCard() {
  const { selectedId, scope, setScope, eventId } = useCaptionScope(['captionTransforms', 'captionOpacity', 'captionScale', 'captionFadeIn', 'captionFadeOut']);
  return (
    <>
      <BasicCard target={captionBasicTarget(eventId)} idPrefix="caption">
        <CaptionScopeRow idPrefix="caption-basic" scope={scope} selectedId={selectedId} setScope={setScope}
          noneHint="Moves, sizes, turns or fades every caption. Select one caption on the video to change it alone." />
      </BasicCard>
      {/* Its fades (V2.9.27): this caption's, or every caption's — the same choice as above. */}
      <FadesCard target={captionFadesTarget(eventId)} idPrefix="caption"
        hint={eventId ? 'This caption fades in and out on its own.' : 'Every caption fades in as it appears and out as it goes.'} />
    </>
  );
}
