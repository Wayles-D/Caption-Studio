/**
 * WORDS THAT LOOK DIFFERENT, AND PARTS THAT KNOW EACH OTHER'S SIZE
 * (V2.9.116) — the cards for shared/motionStudio/typeset.js and fit.js:
 *
 *   WordStylesCard  tap a word: its own colour, gradient, font, size, marker
 *   GrowRows        the line grows as words arrive; the colour they arrive in
 *   HugRows         a square or circle as big as what is inside it
 *   FlowCard        a group's parts in a row or a column
 *
 * Every write goes through shared/motionStudio/edit.js: one Undo a change.
 */
import { useState } from 'react';
import { CARD, SECTION_TITLE, HINT, GROUP_LABEL, SMALL_BTN, ColorRow, Choice, Toggle } from '../LayerInspectorControls.jsx';
import { NumberField, TextRow, SelectRow, PickButton, GradientFill } from '../MotionParts.jsx';
import { GRADIENT_LOOKS } from '../../../shared/motionStudio/gradient.js';
import { findWords, MAX_WORD_STYLES } from '../../../shared/motionStudio/typeset.js';
import { listFontOptions } from '../../../shared/fontRegistry.js';
import { fontHasItalic, motionTextFont } from '../../../shared/motionStudio/textFont.js';
import { Icon } from '../Icon.jsx';

const MAX_CHIPS = 80;

/** The words of a text without their punctuation: [{ word, nth, at }], nth only when a word is there twice. */
export function wordsOf(content) {
  const found = [...content.matchAll(/[\p{L}\p{N}](?:[\p{L}\p{N}'’.-]*[\p{L}\p{N}])?/gu)].map((m) => ({ word: m[0], at: m.index }));
  return found.map((w) => {
    const all = findWords(content, { words: w.word });
    return { ...w, nth: all.length > 1 ? all.findIndex(([from]) => from === w.at) + 1 : undefined };
  });
}

export function WordStylesCard({ node, content, t, change }) {
  const [picked, setPicked] = useState(0);
  const [openField, setOpenField] = useState(null);
  const styles = node.wordStyles || [];
  const at = Math.min(picked, styles.length - 1);
  const s = styles[at];
  const words = wordsOf(content);
  const styleAt = (w) => styles.findIndex((x) => findWords(content, x).some(([from, to]) => w.at >= from && w.at < to));
  const patch = (p, o) => change(at, p, o);
  const fill = s?.gradient ? 'gradient' : s?.color ? 'colour' : 'same';
  const own = String(node.text?.color || '#FFFFFF').slice(0, 7).toUpperCase();
  const fonts = listFontOptions().map((f) => ({ value: f.value, label: f.label }));
  const pen = s?.marker;
  const missing = s && !findWords(content, s).length;
  return (
    <div className={CARD} id="motion-part-words-card">
      <span className={SECTION_TITLE}>Style a word</span>
      <p className={HINT}>{words.length ? 'Tap a word to give it its own colour, gradient, font, size or marker.' : 'Type some words first.'}</p>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Words">
        {words.slice(0, MAX_CHIPS).map((w) => {
          const i = styleAt(w);
          return (
            <PickButton key={w.at} data-word={w.word} on={i >= 0 && i === at} className={i >= 0 && i !== at ? 'underline' : ''}
              disabled={i < 0 && styles.length >= MAX_WORD_STYLES}
              onClick={() => { if (i < 0) change(styles.length, { words: w.word, nth: w.nth, color: '#FF3366' }); setPicked(i < 0 ? styles.length : i); }}>
              {w.word}
            </PickButton>
          );
        })}
      </div>
      {s && (
        <>
          <TextRow key={`w-${at}`} id="motion-word-words" label="Words" required value={s.words}
            onCommit={(v) => patch({ words: v.trim(), nth: undefined })} />
          {missing
            ? <p role="alert" className="text-[12px] text-[var(--error)]" id="motion-word-missing">These words are not in the text. Change them here or take this style away.</p>
            : <p className={HINT}>Type more words here to style a phrase.</p>}
          <Choice idPrefix="motion-word-fill" label="Fill" columns={3} value={fill}
            options={[{ value: 'same', label: 'Same' }, { value: 'colour', label: 'Colour' }, { value: 'gradient', label: 'Gradient' }]}
            onChoose={(v) => patch(v === 'gradient' ? { color: undefined, gradient: s.gradient || { type: 'linear', colors: GRADIENT_LOOKS[0].colors.slice(), angle: 90 } } : { gradient: undefined, color: v === 'colour' ? s.color || '#FF3366' : undefined })} />
          {fill === 'colour' && <ColorRow id="motion-word-colour" label="Colour" value={(s.color || own).toUpperCase()} openField={openField} setOpenField={setOpenField} apply={(v, o) => patch({ color: v }, o)} />}
          {fill === 'gradient' && <GradientFill idBase="motion-word-gradient" value={s.gradient} write={(g, o) => patch({ gradient: g }, o)} openField={openField} setOpenField={setOpenField} />}
          <SelectRow id="motion-word-font" label="Font" value={s.font || ''} options={[{ value: '', label: "The text's font" }, ...fonts]}
            onChange={(v) => patch(v ? { font: v, italic: !!s.italic && fontHasItalic(v) } : { font: undefined, italic: undefined })} />
          {fontHasItalic(s.font || motionTextFont(node.text).displayName) && (
            // An italic face is picked by the font's own name, so that is written beside it.
            <Toggle id="motion-word-italic" label="Italic" on={!!s.italic} onChange={(on) => patch({ italic: on, font: s.font || motionTextFont(node.text).displayName })} />
          )}
          <NumberField id="motion-word-size" label="Size, next to the rest" unit="%" min={20} max={500} digits={0} value={(s.size || 1) * 100} onCommit={(v) => patch({ size: v === 100 ? undefined : v / 100 })} />
          <Choice idPrefix="motion-word-marker" label="Marker pen" columns={3} value={pen?.kind || 'none'}
            options={[{ value: 'none', label: 'None' }, { value: 'highlight', label: 'Highlight' }, { value: 'underline', label: 'Underline' }]}
            onChoose={(v) => patch({ marker: v === 'none' ? null : { kind: v } })} />
          {pen && (
            <>
              <ColorRow id="motion-word-marker-colour" label="Marker colour" value={pen.color.toUpperCase()} openField={openField} setOpenField={setOpenField} apply={(v, o) => patch({ marker: { color: v } }, o)} />
              <Toggle id="motion-word-marker-timed" label="Draw it at a moment" on={pen.start !== undefined} onChange={(on) => patch({ marker: { start: on ? Math.round(t * 100) / 100 : undefined } })} />
              {pen.start !== undefined && (
                <>
                  <NumberField id="motion-word-marker-start" label="Starts at" unit="s" min={0} max={36000} digits={2} value={pen.start} onCommit={(v) => patch({ marker: { start: v } })} />
                  <NumberField id="motion-word-marker-each" label="Takes" unit="s" min={0.02} max={10} digits={2} value={pen.each} onCommit={(v) => patch({ marker: { each: v } })} />
                </>
              )}
            </>
          )}
          <button type="button" id="motion-word-remove" className={`${SMALL_BTN} px-3 self-start inline-flex items-center gap-1.5`} onClick={() => { change(at, null); setPicked(0); }}>
            <Icon name="trash" size={14} /> Take this style away
          </button>
        </>
      )}
    </div>
  );
}

/** Coming in: the line makes room word by word, and the colour each piece arrives in. */
export function GrowRows({ entry, change }) {
  const [openField, setOpenField] = useState(null);
  return (
    <>
      <Toggle id="motion-text-anim-grow" label="Keep what has arrived in the middle" on={!!entry.grow} onChange={(on) => change({ grow: on || undefined })} />
      <Toggle id="motion-text-anim-tint" label="Arrive in another colour" on={!!entry.color} onChange={(on) => change({ color: on ? '#FF3366' : undefined })} />
      {entry.color && <ColorRow id="motion-text-anim-colour" label="Arrives in" value={entry.color.toUpperCase()} openField={openField} setOpenField={setOpenField} apply={(v, o) => change({ color: v }, o)} />}
    </>
  );
}

/** A square or circle that is as big as something else, with space round it. */
export function HugRows({ node, others, num, change }) {
  const value = !node.hug ? 'off' : node.hug.target || 'inside';
  return (
    <>
      <SelectRow id="motion-part-hug" label="Fit round" value={value}
        options={[{ value: 'off', label: 'Nothing (its own size)' }, { value: 'inside', label: 'What is inside it' }, ...others.map((nd) => ({ value: nd.id, label: nd.name || nd.id }))]}
        onChange={(v) => change(v === 'off' ? null : { target: v === 'inside' ? undefined : v })} />
      {node.hug && (
        <>
          {num('hug.padX', 'Space at the sides', { unit: 'px', min: 0, max: 5000, digits: 0 })}
          {num('hug.padY', 'Space above and below', { unit: 'px', min: 0, max: 5000, digits: 0 })}
          <p className={HINT}>It grows and shrinks with {node.hug.target ? 'that part' : 'the parts inside it (put them there with Links, Inside)'}, so its own width and height rest.</p>
        </>
      )}
    </>
  );
}

/** A group whose parts stand in a row or a column by their real size. */
export function FlowCard({ node, num, change }) {
  const flow = node.flow;
  const row = flow?.dir !== 'column';
  return (
    <div className={CARD} id="motion-part-flow">
      <span className={SECTION_TITLE}>Lay out</span>
      <Choice idPrefix="motion-flow" label="Lay out" columns={3} value={flow ? flow.dir : 'free'}
        options={[{ value: 'free', label: 'Freely' }, { value: 'row', label: 'In a row' }, { value: 'column', label: 'In a column' }]}
        onChoose={(v) => { if (v !== (flow ? flow.dir : 'free')) change(v === 'free' ? null : { dir: v }); }} />
      {flow && (
        <>
          {num('flow.gap', 'Space between', { unit: 'px', min: -2000, max: 5000, digits: 0 })}
          <Choice idPrefix="motion-flow-align" label="Grows from" columns={3} value={flow.align}
            options={[{ value: 'start', label: row ? 'Left' : 'Top' }, { value: 'center', label: 'Middle' }, { value: 'end', label: row ? 'Right' : 'Bottom' }]}
            onChoose={(v) => change({ align: v })} />
          <Choice idPrefix="motion-flow-cross" label="Lined up by" columns={3} value={flow.cross}
            options={[{ value: 'start', label: row ? 'Tops' : 'Left edges' }, { value: 'middle', label: 'Middles' }, { value: 'end', label: row ? 'Bottoms' : 'Right edges' }]}
            onChoose={(v) => change({ cross: v })} />
        </>
      )}
      <p className={HINT}>{flow ? 'Parts keep their distance even when words grow. Across and Up and down move one from its place.' : "A row or column places the parts by their real size, so nothing overlaps."}</p>
    </div>
  );
}
