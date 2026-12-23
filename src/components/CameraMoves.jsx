/**
 * CAMERA MOVES (V2.9.46, shared/cameraMoves.js): the video reframed by what is
 * said. One project-wide choice and how far it goes, each change one Undo.
 */
import { useEditorStore } from '../store/editorStore.js';
import { updateState } from '../js/state.js';
import { CAMERA_MOVES, CAMERA_STRENGTHS } from '../../shared/cameraMoves.js';
import { RADIO_GRID, RADIO_TAB, RADIO_TAB_INPUT, RADIO_TAB_SPAN } from './SidebarInspector.jsx';
import { GROUP_LABEL, HINT } from './LayerInspectorControls.jsx';

function Choice({ name, label, items, value, onPick }) {
  return (
    <div className={RADIO_GRID} role="radiogroup" aria-label={label}>
      {items.map((item) => (
        <label key={item.id} className={RADIO_TAB} title={item.description}>
          <input type="radio" name={name} value={item.id} className={RADIO_TAB_INPUT} checked={value === item.id} onChange={() => onPick(item.id)} />
          <span className={RADIO_TAB_SPAN}>{item.label}</span>
        </label>
      ))}
    </div>
  );
}

export function CameraMoves() {
  const move = useEditorStore((s) => s.cameraMove) || 'none';
  const strength = useEditorStore((s) => s.cameraStrength) || 'medium';
  return (
    <div className="flex flex-col gap-2" id="camera-moves">
      <span className={GROUP_LABEL}>Camera</span>
      <Choice name="camera-move" label="Camera move" items={CAMERA_MOVES} value={move} onPick={(cameraMove) => updateState({ cameraMove })} />
      {move !== 'none' && (
        <Choice name="camera-strength" label="How far the camera moves" items={CAMERA_STRENGTHS} value={strength} onPick={(cameraStrength) => updateState({ cameraStrength })} />
      )}
      <p className={HINT}>{CAMERA_MOVES.find((m) => m.id === move)?.description} It follows your captions, so it moves with them when you cut.</p>
    </div>
  );
}
