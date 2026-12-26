/**
 * WORD CARDS (V2.9.48): a card's look, one tap each (on a scene's panel), and
 * the button that makes one from the sentence a word is in (on the word's).
 */
import { useEffect, useState } from 'react';
import { WORD_CARD_LOOKS } from '../../shared/wordCards.js';
import { resolveFontFace } from '../../shared/fontRegistry.js';
import { applyCardLook, cardLookOf, cardSentenceFor, makeWordCard, captionTextNextTo, addCaptionToCard } from '../js/components/wordCards.js';
import { loadLocalFontFace } from '../js/components/preview.js';
import { CARD, SECTION_TITLE, HINT, SMALL_BTN } from './LayerInspectorControls.jsx';

/** What a look's tile is filled with: its own background; your shot, blurred, stands in as a soft dark blend. */
const tileFill = (bg) => (bg.type === 'speaker' ? 'linear-gradient(140deg, #5B6472, #2A2F38 60%, #6E5A50)' : bg.color);

export function CardLooks({ element }) {
  const current = cardLookOf(element);
  // The tiles' own faces, so each "Ab" is set in the type it stands for.
  useEffect(() => { WORD_CARD_LOOKS.forEach((l) => loadLocalFontFace(l.style.fontFamily)); }, []);
  return (
    <div className={CARD} id="word-card-looks">
      <span className={SECTION_TITLE}>Card look</span>
      <p className={HINT}>One tap sets the background, type, motion and transition. Change any of them below.</p>
      <div className="grid grid-cols-3 gap-2" role="group" aria-label="Card look">
        {WORD_CARD_LOOKS.map((look) => (
          <button
            key={look.id} type="button" data-card-look={look.id} title={look.description} aria-pressed={current === look.id}
            onClick={() => applyCardLook(element.id, look.id)}
            className={`flex flex-col gap-1.5 p-1 rounded-[var(--radius-sm)] border bg-transparent cursor-pointer
              ${current === look.id ? 'border-[var(--accent-color)]' : 'border-[var(--border-color)] hover:border-[var(--border-color-hover)]'}`}
          >
            <span
              aria-hidden="true" className="h-12 w-full rounded-[4px] flex items-center justify-center text-[17px] leading-none"
              style={{
                background: tileFill(look.background), color: look.style.activeWordColor, fontWeight: look.style.fontWeight,
                fontFamily: `'${resolveFontFace(look.style.fontFamily).familyName}'`, textTransform: look.style.textCase === 'uppercase' ? 'uppercase' : 'none'
              }}
            >
              A<span style={{ color: look.style.keywordColor }}>b</span>
            </span>
            <span className="text-[12px] font-medium text-[var(--text-primary)] text-center">{look.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function WordCardButton({ wordIndex }) {
  const [problem, setProblem] = useState(false);
  const { text } = cardSentenceFor({ wordIndex });
  if (!text) return null;
  return (
    <div className="flex flex-col gap-1.5" id="word-card-make">
      <p className={HINT}>
        Show this caption full screen, each word as you say it: <b>“{text}”</b>
      </p>
      <button
        type="button" id="word-to-card" className={`${SMALL_BTN} px-3`}
        onClick={async () => { setProblem(false); if (!(await makeWordCard({ wordIndex }))) setProblem(true); }}
      >
        Make it a word card
      </button>
      {problem && <p className={HINT} role="alert">That caption is hidden or cut out of the video, so there is nothing to show.</p>}
    </div>
  );
}

/**
 * "Add the caption before / after" (V2.9.76), on anything made from captions: the
 * one-tap way to grow it by the caption next to it — what Shift-click does with a
 * keyboard, for a finger. Each button names the words it would add; one Undo each.
 */
export function AddCaptionButtons({ element }) {
  const before = captionTextNextTo(element.id, 'before');
  const after = captionTextNextTo(element.id, 'after');
  if (!before && !after) return null;
  const short = (t) => (t.length > 28 ? `${t.slice(0, 27)}…` : t);
  return (
    <div className="flex flex-col gap-1.5" id="textel-add-caption">
      {before && (
        <button type="button" id="textel-add-caption-before" className={`${SMALL_BTN} px-3 text-left truncate`}
          title={`Take in the caption before it: “${before}”`} onClick={() => addCaptionToCard(element.id, 'before')}>
          Add the caption before: “{short(before)}”
        </button>
      )}
      {after && (
        <button type="button" id="textel-add-caption-after" className={`${SMALL_BTN} px-3 text-left truncate`}
          title={`Take in the caption after it: “${after}”`} onClick={() => addCaptionToCard(element.id, 'after')}>
          Add the caption after: “{short(after)}”
        </button>
      )}
    </div>
  );
}
