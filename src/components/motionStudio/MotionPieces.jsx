/**
 * PIECES (V2.9.118): things to put in a motion with one press: the ready-made ones
 * (a chat bubble, a button, a phone…) and the ones a person kept themselves. Each card is drawn by the
 * motion renderer. See shared/motionStudio/pieces.js and src/js/motionPieces.js.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import * as motionLayers from '../../js/components/motionLayers.js';
import { putPiece, pickedPiece } from '../../js/components/motionPicked.js';
import { listMotionPieces, subscribeMotionPieces, saveMotionPiece, deleteMotionPiece, findMotionPiece, PIECE_NAME_MAX } from '../../js/motionPieces.js';
import { drawMotionScene } from '../../../shared/motionStudio/render.js';
import { BLOCKS, addPiece, pieceHasPictures } from '../../../shared/motionStudio/pieces.js';
import { boxOnFrame, shiftPart } from '../../../shared/motionStudio/arrange.js';
import { makeOffscreenCanvas, prepareThumbCanvas } from '../thumbLoop.js';
import { Icon } from '../Icon.jsx';
import { RowActions } from '../RowActions.jsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.jsx';
import { CARD, SECTION_TITLE, GROUP_LABEL, HINT, SMALL_BTN } from '../LayerInspectorControls.jsx';

/** The piece as it is once it has come on, filling the card. */
function drawPiece(canvas, piece) {
  const { ctx } = prepareThumbCanvas(canvas, 100, 72);
  const at = piece.at ?? 3;
  const whole = addPiece({ width: piece.w, height: piece.h, nodes: [] }, piece);
  const box = whole.id && boxOnFrame(whole.scene, whole.id, at);
  if (!box) return;
  // A frame of the card's own shape, with the piece in its middle.
  const k = Math.min(canvas.width / (box.w * 1.25), canvas.height / (box.h * 1.25));
  const width = canvas.width / k; const height = canvas.height / k;
  const scene = shiftPart({ ...whole.scene, width, height }, whole.id, width / 2 - box.x - box.w / 2, height / 2 - box.y - box.h / 2);
  drawMotionScene(ctx, scene, { width: canvas.width, height: canvas.height, time: at, sources: { canvas: makeOffscreenCanvas, glyph: motionLayers.motionGlyphs.glyph } });
}

function PieceThumb({ piece }) {
  const ref = useRef(null);
  // Drawing on the real canvas, once now and once its font is in.
  useEffect(() => {
    let live = true;
    const draw = () => { if (live && ref.current) drawPiece(ref.current, piece); };
    draw();
    document.fonts?.ready?.then(draw);
    return () => { live = false; };
  }, [piece]);
  return <canvas ref={ref} aria-hidden="true" className="block w-full h-[64px] rounded-[6px] bg-[linear-gradient(135deg,#2b3040,#565d70)]" />;
}

const cardLook = 'flex flex-col gap-1 w-full p-1.5 text-left border border-[var(--border-color)] rounded-[var(--radius-sm)] bg-[var(--bg-input)] cursor-pointer hover:border-[var(--accent-color)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent-color)]';

export function PiecesCard({ layer }) {
  const mine = useSyncExternalStore(subscribeMotionPieces, listMotionPieces);
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [asking, setAsking] = useState(null);
  const picked = motionLayers.pickedMotionNodes(layer);
  const put = (piece, label) => { if (putPiece(layer.id, piece)) setNote(`${label} is in, starting at the playhead.`); };
  const save = async () => {
    const piece = pickedPiece(layer.id);
    const saved = piece && await saveMotionPiece(name, piece);
    if (!saved) { setNote('That is too much for one piece: keep it to 200 parts.'); return; }
    setName('');
    setNote(!saved.stored ? 'This browser is not letting the app store anything, so it lasts only until you close the page.'
      : pieceHasPictures(saved.piece) ? `Saved "${saved.piece.name}". Its pictures stay in this project: pick new ones when you use it in another.` : `Saved "${saved.piece.name}". It is here in every project.`);
  };
  return (
    <div className={CARD} id="motion-pieces">
      <span className={SECTION_TITLE}>Ready-made pieces</span>
      <div className="grid grid-cols-3 gap-1.5">
        {BLOCKS.map((b) => (
          <button key={b.id} type="button" data-block={b.id} title={b.hint} aria-label={`Add: ${b.label}. ${b.hint}`} className={cardLook} onClick={() => put(b, b.label)}>
            <PieceThumb piece={b} />
            <span className="block w-full truncate text-[11.5px] font-medium text-[var(--text-primary)]">{b.label}</span>
          </button>
        ))}
      </div>
      <span className={`${GROUP_LABEL} mt-1`}>Your pieces</span>
      {mine.length > 0 && (
        <div className="grid grid-cols-3 gap-1.5">
          {mine.map((p) => (
            <div key={p.id} className="relative" data-my-piece={p.name}>
              <button type="button" aria-label={`Add: ${p.name}`} className={cardLook} onClick={() => put(p, p.name)}>
                <PieceThumb piece={p} />
                <span className="block w-full truncate text-[11.5px] font-medium text-[var(--text-primary)]">{p.name}</span>
              </button>
              <span className="absolute -top-1 -right-1"><RowActions onPicture label={`More actions for ${p.name}`} items={[{ label: 'Delete', icon: 'trash', danger: true, onSelect: () => setAsking(p) }]} /></span>
            </div>
          ))}
        </div>
      )}
      {picked.length > 0 ? (
        <div className="flex gap-1.5">
          <input id="motion-piece-name" aria-label="Name for this piece" placeholder={picked.length > 1 ? `Name these ${picked.length} parts` : 'Name the picked part'} value={name} maxLength={PIECE_NAME_MAX}
            onChange={(e) => { setName(e.target.value); setNote(''); }} onKeyDown={(e) => { if (e.key === 'Enter' && name.trim()) save(); }}
            className="flex-1 min-w-0 h-ctl-sm px-2.5 bg-[var(--bg-input)] border border-[var(--border-color)] rounded-[var(--radius-sm)] text-[13px] text-[var(--text-primary)] outline-none focus:border-[var(--accent-color)]" />
          <button type="button" id="motion-piece-save" disabled={!name.trim()} onClick={save} className={`${SMALL_BTN} px-3 inline-flex items-center gap-1 disabled:opacity-40 disabled:cursor-default`}><Icon name="save" size={13} /> {findMotionPiece(name) ? 'Replace' : 'Save'}</button>
        </div>
      ) : <p className={HINT}>Pick parts you made, then keep them here to use again, animation and all.</p>}
      <p role="status" className={note ? HINT : 'sr-only'}>{note}</p>
      <ConfirmDialog open={!!asking} id="motion-piece-delete-dialog" danger title="Delete this piece?" message={asking ? `"${asking.name}" will be removed from this device. Motions that already use it keep it.` : ''}
        confirmLabel="Delete" onConfirm={async () => { const p = asking; setAsking(null); await deleteMotionPiece(p.id); setNote(`Deleted "${p.name}".`); }} onCancel={() => setAsking(null)} />
    </div>
  );
}
