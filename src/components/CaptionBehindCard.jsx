/**
 * CAPTIONS BEHIND THE PERSON (V2.9.132) — every caption, every other one, or
 * the ones picked, passing behind whoever is on screen while staying ordinary
 * captions. The following and the cut-out are the ones text and pictures use
 * (LayerControls.jsx, shared/objects/occlusion.js).
 */
import { useSyncExternalStore } from 'react';
import { appState, subscribe } from '../js/state.js';
import { occlusionForLayer, updateOcclusion, setCaptionBehind, isCaptionBehind } from '../js/components/occlusion.js';
import { BehindSubjectControl } from './LayerControls.jsx';
import { useCaptionScope } from './CaptionScope.jsx';
import { CARD, SECTION_TITLE, GROUP_LABEL, HINT, Choice } from './LayerInspectorControls.jsx';

const subscribeAll = (fn) => subscribe('*', fn);
const snapshot = () => `${JSON.stringify(appState.occlusions || [])}|${(appState.phrases || []).length}|${Object.keys(appState.objectTracks || {}).length}|${JSON.stringify(appState.selectedObject || null)}`;

export function CaptionBehindCard() {
  useSyncExternalStore(subscribeAll, snapshot);
  const { selectedId } = useCaptionScope(['occlusions']);
  if (!(appState.phrases || []).length) return null;
  const relation = occlusionForLayer('captions');
  const behind = relation?.mode === 'behind';
  return (
    <div className={CARD} id="caption-behind-card">
      <span className={SECTION_TITLE}>Behind the person</span>
      <p className={HINT}>Your words pass behind whoever is on screen and stay ordinary captions. Place them high or make them big, so enough of each word shows.</p>
      {behind && (
        <div className="flex flex-col gap-1.5" id="caption-behind-which">
          <span className={GROUP_LABEL}>Which captions</span>
          <Choice idPrefix="caption-behind" label="Which captions" columns={3} value={relation.which}
            options={[{ value: 'all', label: 'All' }, { value: 'alternate', label: 'Every other' }, { value: 'picked', label: 'I pick' }]}
            onChoose={(which) => updateOcclusion(relation.id, { which })} />
          {selectedId ? (
            <label className="flex items-center gap-2 text-[13px] text-[var(--text-primary)] cursor-pointer min-h-8">
              <input type="checkbox" id="caption-behind-this" checked={isCaptionBehind(selectedId)} onChange={(e) => setCaptionBehind(selectedId, e.target.checked)} />
              The selected caption goes behind
            </label>
          ) : <p className={HINT}>Select a caption to choose for that one alone.</p>}
        </div>
      )}
      <BehindSubjectControl id="captions" idPrefix="captions" />
    </div>
  );
}
