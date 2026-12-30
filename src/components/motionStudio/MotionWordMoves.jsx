/**
 * MOVE A WORD (V2.9.120): tap a word, tap what it does. Each choice plays the
 * word itself, drawn by the same renderer as the video. When someone is
 * speaking, the move starts as the word is said, and one switch brings all
 * the words in with the voice. Rules: shared/motionStudio/wordMoves.js.
 */
import { useEffect, useRef, useState } from 'react';
import * as motionLayers from '../../js/components/motionLayers.js';
import { hasSpokenWords, spokenWords } from '../../js/components/voiceFollow.js';
import { heardDuring, timesFor } from '../../../shared/motionStudio/voice.js';
import { setWordMove, setWordsWithVoice, wordMoveOf } from '../../../shared/motionStudio/edit.js';
import { WORD_MOVES, ALL_WORDS, MOVE_COLOURS, stretchLetter } from '../../../shared/motionStudio/wordMoves.js';
import { findWords, defaultMeasure } from '../../../shared/motionStudio/typeset.js';
import { motionCanvasFont } from '../../../shared/motionStudio/textFont.js';
import { normalizeScene } from '../../../shared/motionStudio/scene.js';
import { drawMotionScene } from '../../../shared/motionStudio/render.js';
import { CARD, SECTION_TITLE, HINT, GROUP_LABEL, SMALL_BTN, ColorRow, Toggle } from '../LayerInspectorControls.jsx';
import { NumberField, TextRow, PickButton } from '../MotionParts.jsx';
import { registerThumb, prepareThumbCanvas } from '../thumbLoop.js';
import { wordsOf } from './MotionTextStyles.jsx';
import { Icon } from '../Icon.jsx';

const MAX_CHIPS = 80;
const same = (a, b) => a && a.words === b.words && (a.nth || 0) === (b.nth || 0);
const W = 300; const H = 150;

/** The word doing it, over and over, in its own font. */
function MoveThumb({ kind, word, face, to }) {
  const ref = useRef(null);
  const key = JSON.stringify(face);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return undefined;
    const shown = word.length > 12 ? `${word.slice(0, 11)}…` : word;
    const times = 4; const text = { ...JSON.parse(key), content: shown, size: 100, color: '#FFFFFF' };
    const measure = defaultMeasure(); const font = motionCanvasFont(text, 100);
    const widest = Math.max(measure(font, shown) + (kind === 'stretch' ? times * measure(font, [...shown][stretchLetter(shown)] || 'o') : 0), kind === 'turn' ? measure(font, to) : 0, 1);
    const size = Math.min(64, (100 * W * 0.8) / widest);
    const def = WORD_MOVES.find((m) => m.id === kind);
    const scene = normalizeScene({ width: W, height: H, nodes: [{ id: 'w', name: 'w', kind: 'text', transform: { x: W / 2, y: H / 2 + size * 0.34 }, text: { ...text, size },
      wordMoves: [{ words: ALL_WORDS, kind, start: 0.5, each: Math.min(1.5, def.each), times, to, color: MOVE_COLOURS[0] }] }] });
    return registerThumb((t) => {
      const { ctx } = prepareThumbCanvas(canvas, 140, 70);
      drawMotionScene(ctx, scene, { width: canvas.width, height: canvas.height, time: t });
    });
  }, [kind, word, key, to]);
  return <canvas ref={ref} aria-hidden="true" className="block w-full aspect-[2/1] rounded-[6px] bg-[linear-gradient(135deg,#1b1d24,#3a3f4b)]" />;
}

export function WordMovesCard({ layer, node, content, t }) {
  const words = wordsOf(content);
  const [picked, setPicked] = useState(null);
  const [openField, setOpenField] = useState(null);
  const moves = node.wordMoves || [];
  const targets = [...words.slice(0, MAX_CHIPS).map((w) => ({ label: w.word, words: w.word, nth: w.nth })), ...(words.length > 1 ? [{ label: 'All the words', words: ALL_WORDS }] : [])];
  const target = targets.find((x) => same(picked, x)) || targets.find((x) => moves.some((m) => same(m, x))) || targets[0];
  const move = target && wordMoveOf(node, target);
  const lost = moves.filter((m) => m.words !== ALL_WORDS && !findWords(content, m).length);
  const key = { words: target?.words, nth: target?.nth };
  const word = !target ? '' : target.words === ALL_WORDS ? content.replace(/\s+/g, ' ').trim() : target.words;
  const letters = [...word].filter((c) => c.trim());
  const [into, setInto] = useState('');
  const speaking = hasSpokenWords();
  const heard = () => (speaking ? timesFor(content, heardDuring(spokenWords(), layer.start, layer.end)) : null);

  // The move and "follow the voice" are one change, so one Undo takes back both.
  const write = (fn, { follow = false, ...o } = {}) => {
    if (follow && !layer.follow) motionLayers.updateMotionLayer(layer.id, { follow: true, scene: fn(layer.scene) }, o);
    else motionLayers.editMotionScene(layer.id, fn, o);
  };
  const change = (patch, o) => write((s) => setWordMove(s, node.id, key, patch, t), o);
  const choose = (kind) => {
    if (move?.kind === kind) { change(null); return; }
    const said = !move && !!heard();
    change({ kind, ...(move ? {} : { start: Math.round(t * 100) / 100, ...(said ? { said } : {}) }), ...(kind === 'turn' ? { to: into.trim() || 'something new' } : {}) }, { follow: said });
  };
  const withVoice = !!layer.follow && node.textAnim?.in?.by === 'word';

  return (
    <div className={CARD} id="motion-part-word-moves">
      <span className={SECTION_TITLE}>Move a word</span>
      {!words.length ? <p className={HINT}>Type some words first.</p> : (
        <>
          <p className={HINT}>Tap a word, then what it does.</p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Word to move">
            {targets.map((x, i) => {
              const has = moves.some((m) => same(m, x));
              return <PickButton key={`${x.words}-${x.nth || 0}-${i}`} data-move-word={x.words} on={same(target, x)} className={has && !same(target, x) ? 'underline' : ''} onClick={() => setPicked(x)}>{x.label}</PickButton>;
            })}
          </div>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="What it does">
            {WORD_MOVES.map((m) => (
              <button key={m.id} type="button" data-word-move={m.id} aria-pressed={move?.kind === m.id} title={m.hint} onClick={() => choose(m.id)}
                className={`flex flex-col gap-1.5 p-1.5 rounded-[var(--radius-sm)] border bg-[var(--bg-input)] cursor-pointer text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent-color)] ${move?.kind === m.id ? 'border-[var(--accent-color)]' : 'border-[var(--border-color)] hover:border-[var(--border-color-hover)]'}`}>
                <MoveThumb kind={m.id} word={word} face={{ font: node.text?.font, weight: node.text?.weight, italic: node.text?.italic }} to={(move?.kind === 'turn' && move.to) || into.trim() || 'new'} />
                <span className={`text-[12px] font-semibold ${move?.kind === m.id ? 'text-[var(--accent-color)]' : 'text-[var(--text-primary)]'}`}>{m.label}</span>
              </button>
            ))}
          </div>
          {move && (
            <div className="flex flex-col gap-2.5" id="motion-word-move-settings">
              <p className={HINT}>{WORD_MOVES.find((m) => m.id === move.kind).hint}</p>
              {move.kind === 'turn' && <TextRow key={`to-${key.words}-${key.nth}`} id="motion-word-move-to" label="Turns into" required max={60} value={move.to} onCommit={(v) => { setInto(v); change({ to: v }); }} />}
              {move.kind === 'stretch' && (
                <>
                  {letters.length <= 24 && (
                    <div className="flex flex-col gap-1.5">
                      <span className={GROUP_LABEL}>Letter that stretches</span>
                      <div className="flex flex-wrap gap-1" role="group" aria-label="Letter that stretches">
                        {letters.map((c, i) => <PickButton key={i} data-move-letter={i} on={(move.letter ?? stretchLetter(letters.join(''))) === i} onClick={() => change({ letter: i })}>{c}</PickButton>)}
                      </div>
                    </div>
                  )}
                  <NumberField id="motion-word-move-times" label="How many more" min={1} max={60} digits={0} value={move.times} onCommit={(v) => change({ times: v })} />
                </>
              )}
              {move.kind === 'slice' && <Toggle id="motion-word-move-stay" label="Stay cut" on={!!move.stay} onChange={(on) => change({ stay: on })} />}
              {(move.kind === 'slice' || move.kind === 'turn') && (
                <ColorRow id="motion-word-move-colour" label={move.kind === 'slice' ? 'Blade colour' : 'New letters'} value={(move.color || String(node.text?.color || '#FFFFFF').slice(0, 7)).toUpperCase()} openField={openField} setOpenField={setOpenField} apply={(v, o) => change({ color: v }, o)} />
              )}
              {(speaking || move.said) && <Toggle id="motion-word-move-said" label="Start when it is said" on={!!move.said} onChange={(on) => change({ said: on }, { follow: on })} />}
              {!move.said && (
                <div className="flex items-end gap-2">
                  <div className="flex-1"><NumberField id="motion-word-move-start" label="Starts at" unit="s" min={0} max={36000} digits={2} value={move.start} onCommit={(v) => change({ start: v })} /></div>
                  <button type="button" id="motion-word-move-here" className={`${SMALL_BTN} px-3 shrink-0`} onClick={() => change({ start: Math.round(t * 100) / 100 })}>Playhead</button>
                </div>
              )}
              <NumberField id="motion-word-move-each" label="Takes" unit="s" min={0.05} max={30} digits={2} value={move.each} onCommit={(v) => change({ each: v })} />
              <button type="button" id="motion-word-move-remove" className={`${SMALL_BTN} px-3 self-start inline-flex items-center gap-1.5`} onClick={() => change(null)}><Icon name="trash" size={14} /> Take this move away</button>
            </div>
          )}
          {speaking && (
            <>
              <Toggle id="motion-words-with-voice" label="Bring the words in with the voice" on={withVoice}
                onChange={(on) => write((s) => setWordsWithVoice(s, node.id, on, Math.round(t * 100) / 100), { follow: on })} />
              <p className={HINT} id="motion-words-voice-note">{heard() ? 'Each word arrives as it is said, and stays in time if you move the voice.' : 'These words are not said while this motion is on, so there is nothing to time them to yet.'}</p>
            </>
          )}
        </>
      )}
      {lost.map((m) => (
        <div key={`${m.words}-${m.nth || 0}`} className="flex items-center justify-between gap-2" data-lost-move={m.words}>
          <span className="text-[12px] text-[var(--error)]">“{m.words}” is no longer in the text, so its move rests.</span>
          <button type="button" className={`${SMALL_BTN} px-3 shrink-0`} onClick={() => write((s) => setWordMove(s, node.id, { words: m.words, nth: m.nth }, null))}>Take it away</button>
        </div>
      ))}
    </div>
  );
}
