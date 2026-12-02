/**
 * LIST CARDS (V2.8.6) — the Add › List tool. "Here are five…" found in what
 * was said (the analysis marks and your wording; "Find with AI" for the AI's
 * own reading) becomes five cards that pop up on "five" and fill in as each
 * item is said. Everything about them is yours: how many, their shape and
 * corners, colour, numbers; row, column, wrapping grid or scatter, size,
 * proportions, gap, alignment, position; how they come in; how the cards
 * still to come, the one being talked about and the ones already said look;
 * their sounds; connectors between them; and each card's title, moment,
 * picture or icon.
 *
 * Every change is one Undo (src/js/components/listCards.js). Sliders save
 * when let go; titles when you leave the field or press Enter.
 */
import { useRef, useState, useSyncExternalStore } from 'react';
import { appState, subscribe } from '../js/state.js';
import { useShapeLayerStore } from '../store/shapeLayerStore.js';
import {
  normalizeListList, LIST_ARRANGEMENTS, LIST_ALIGNS, UPCOMING_LOOKS, CURRENT_LOOKS, DONE_LOOKS, LIST_ENTRANCES,
  CONNECTOR_STYLES, CARD_SHAPES, MAX_LIST_ITEMS, textColourFor
} from '../../shared/listCards.js';
import { SHAPE_LABELS, ROUNDABLE_KINDS } from '../../shared/shapeLayer.js';
import { KEYWORD_ICON_SET } from '../../shared/motion/keywordIcons.js';
import { listSoundsByCategory, getSoundDefinition } from '../../shared/soundRegistry.js';
import { previewSound } from '../js/components/audioEngine.js';
import * as listApi from '../js/components/listCards.js';
import { getTimelineTime, sourceTimeAt } from '../js/timelineClock.js';
import { CARD, SECTION_TITLE, HINT, GROUP_LABEL, PRIMARY_BTN, SECONDARY_BTN, ColorRow } from './LayerInspectorControls.jsx';
import { RADIO_GRID, RADIO_TAB, RADIO_TAB_INPUT, RADIO_TAB_SPAN } from './SidebarInspector.jsx';
import { ToggleSwitch } from './ToggleSwitch.jsx';
import { ConfirmDialog } from './ui/ConfirmDialog.jsx';
import { ShapeGlyph } from './ShapeInspector.jsx';
import { KeywordIconGlyph } from './KeywordIconGlyph.jsx';
import { Popover, PopoverTrigger, PopoverContent } from './ui/popover.jsx';
import { usePlayheadTime } from '../lib/usePlayheadTime.js';
import { listAtTime, hasListKeyframes, cardAtTime, hasCardKeyframes } from '../../shared/listCards.js';
import { LayerOrderControls } from './LayerControls.jsx';
import { useListSelectionStore } from '../store/listSelectionStore.js';
import { Icon } from './Icon.jsx';
import { IMAGE_ACCEPT } from '../../shared/imageFormats.js';

const subscribeWords = (cb) => subscribe('words', cb);
const getWords = () => appState.words;
const SOUND_GROUPS = listSoundsByCategory();
const BTN = `${SECONDARY_BTN} px-3`;
const CHIP = `h-7 px-2 bg-transparent border border-[var(--border-color)] text-[var(--text-secondary)] font-semibold text-[11px] rounded-[var(--radius-sm)] cursor-pointer hover:border-[var(--accent-color)] hover:text-[var(--accent-color)] disabled:opacity-40 disabled:cursor-default`;
const STEP_BTN = `${SECONDARY_BTN} w-9 text-[15px]`;

const mmss = (t) => {
  if (t == null) return 'not said';
  const s = Math.max(0, t);
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
};

function Radios({ name, value, options, onChange, columns = 4 }) {
  return (
    <div className={RADIO_GRID} role="radiogroup" aria-label={name} style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <label key={o.id} className={RADIO_TAB}>
          <input type="radio" name={name} value={o.id} className={RADIO_TAB_INPUT} checked={value === o.id} onChange={() => onChange(o.id)} />
          <span className={RADIO_TAB_SPAN}>{o.label}</span>
        </label>
      ))}
    </div>
  );
}

function Field({ label, children }) {
  return <div className="flex flex-col gap-1.5"><span className={GROUP_LABEL}>{label}</span>{children}</div>;
}

/**
 * A slider that changes the cards LIVE as it moves (V2.9.5 — it used to wait
 * until let go, so you could not see what you were choosing). One Undo per
 * drag: the lists as they were when the drag began are put back (no history)
 * and the final value recorded once — the pattern every other panel's
 * sliders use. The keyboard (arrows) records each step.
 */
function Range({ id, label, value, min, max, step = 1, format = (v) => v, onLive }) {
  const startRef = useRef(null);
  const lastRef = useRef(null);
  const finish = () => {
    const start = startRef.current;
    startRef.current = null;
    if (!start || lastRef.current == null) return;
    listApi.restoreListsSnapshot(start);
    onLive(lastRef.current, { recordHistory: true });
    lastRef.current = null;
  };
  return (
    <div className="flex flex-col gap-1">
      <div className="flex justify-between text-[12px]"><label htmlFor={id} className="text-[var(--text-secondary)]">{label}</label><span className="text-[var(--text-primary)] tabular-nums">{format(value)}</span></div>
      <input id={id} type="range" min={min} max={max} step={step} value={value}
        onPointerDown={() => { startRef.current = listApi.listsSnapshot(); lastRef.current = null; }}
        onPointerUp={finish} onPointerCancel={finish}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (startRef.current) lastRef.current = v;
          onLive(v, { recordHistory: !startRef.current });
        }}
        className="w-full accent-[var(--accent-color)]" />
    </div>
  );
}

function Switch({ id, label, checked, onChange }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-[12px] text-[var(--text-secondary)]">{label}</span>
      <ToggleSwitch id={id} checked={checked} onChange={(e) => onChange(e.target.checked)} title={label} />
    </div>
  );
}

/** A sound from the whole library (or none), with a play button to hear it. */
function SoundPicker({ id, label, value, onChange }) {
  return (
    <Field label={label}>
      <div className="flex gap-2">
        <select id={id} value={value || ''} onChange={(e) => onChange(e.target.value || null)}
          className="flex-1 min-w-0 h-8 px-2 rounded-[var(--radius-sm)] bg-[var(--bg-input)] text-[var(--text-primary)] border border-[var(--border-color)] text-[12px]">
          <option value="">None</option>
          {SOUND_GROUPS.map((g) => (
            <optgroup key={g.id} label={g.label}>
              {g.sounds.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </optgroup>
          ))}
        </select>
        <button type="button" className={BTN} aria-label={`Play ${value ? getSoundDefinition(value).label : 'sound'}`} disabled={!value} onClick={() => value && previewSound(value)}><Icon name="play" size={14} /></button>
      </div>
    </Field>
  );
}

/** A card's title: saved on leaving the field or Enter; empty is fine (the card shows its number). */
function TitleField({ listId, item, index }) {
  const [draft, setDraft] = useState(null);
  const value = draft ?? item.title;
  const commit = () => { if (draft !== null && draft.trim() !== item.title) listApi.updateListItem(listId, item.id, { title: draft.trim() }); setDraft(null); };
  return (
    <input id={`list-title-${index}`} type="text" value={value} maxLength={40} placeholder={`Card ${index + 1} title`} aria-label={`Card ${index + 1} title`}
      onChange={(e) => setDraft(e.target.value)} onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setDraft(null); }}
      className="flex-1 min-w-0 h-8 px-2 rounded-[var(--radius-sm)] bg-[var(--bg-input)] text-[var(--text-primary)] text-[12.5px] font-semibold outline-none border border-[var(--border-color)] focus:border-[var(--border-color-hover)]" />
  );
}

/**
 * ONE CARD'S OWN LOOK, AND ITS ANIMATION (V2.9.4) — its colour and text
 * colour, a nudge, size, turn and opacity, on top of the list's look and its
 * automatic states. ◆ keyframes this card alone: set one, move the playhead,
 * change it — e.g. a card already said turns red while the next one glows.
 * Shown as it is at the playhead while it animates.
 */
function CardLook({ list, items, index }) {
  const item = items[0];
  const ids = items.map((it) => it.id);
  const many = items.length > 1;
  const [openField, setOpenField] = useState(null);
  const animated = items.some(hasCardKeyframes);
  const playhead = usePlayheadTime(animated);
  const shown = cardAtTime(list, item, playhead);
  // The same change on every card in hand (one card, or the selected ones) — one Undo.
  const set = (patch, o) => listApi.updateListItems(list.id, ids, patch, o);
  const shapeNow = item.shape || list.shape;
  const colourRow = (id, label, value, field) => (
    <ColorRow id={id} label={label} value={value} openField={openField} setOpenField={setOpenField} apply={(hex, o) => set({ [field]: hex }, o)} />
  );
  return (
    <div className="flex flex-col gap-2.5 pt-2 border-t border-[var(--border-subtle)]" data-card-look={index}>
      {/* Its own shape (V2.9.5): a hexagon among circles, if you like. */}
      <div className="flex flex-col gap-1.5">
        <span className={GROUP_LABEL}>Shape</span>
        <div className="grid grid-cols-6 gap-1.5" role="radiogroup" aria-label={many ? 'Shape of the selected cards' : `Card ${index + 1} shape`}>
          {CARD_SHAPES.map((k) => (
            <button key={k} type="button" role="radio" aria-checked={shapeNow === k} title={SHAPE_LABELS[k]} data-card-shape={k} onClick={() => set({ shape: k })}
              className={`h-8 rounded-[var(--radius-sm)] border grid place-items-center cursor-pointer ${shapeNow === k ? 'border-[var(--accent-color)] text-[var(--text-primary)] bg-[var(--bg-card-hover)]' : 'border-[var(--border-color)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}>
              <ShapeGlyph kind={k} size={15} />
            </button>
          ))}
        </div>
      </div>
      {colourRow(`card-${index}-colour`, 'Card colour', shown.cardColour || list.cardColour, 'cardColour')}
      {colourRow(`card-${index}-text-colour`, 'Text colour', shown.textColour || list.textColour, 'textColour')}
      <Range id={`card-${index}-dx`} label="Move across" value={shown.dx} min={-50} max={50} step={0.5} format={(v) => `${Math.round(v)}%`} onLive={(v, o) => set({ dx: v }, o)} />
      <Range id={`card-${index}-dy`} label="Move up and down" value={shown.dy} min={-50} max={50} step={0.5} format={(v) => `${Math.round(v)}%`} onLive={(v, o) => set({ dy: v }, o)} />
      <Range id={`card-${index}-scale`} label="Size" value={shown.scale} min={0.2} max={3} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onLive={(v, o) => set({ scale: v }, o)} />
      <Range id={`card-${index}-rotation`} label="Turn" value={shown.rotation} min={-180} max={180} format={(v) => `${Math.round(v)}°`} onLive={(v, o) => set({ rotation: v }, o)} />
      <Range id={`card-${index}-opacity`} label="Opacity" value={shown.opacity} min={0} max={100} format={(v) => `${Math.round(v)}%`} onLive={(v, o) => set({ opacity: v }, o)} />
      <span className="text-[12px] text-[var(--text-secondary)]" id={`card-${index}-animation`}>
        {many ? (animated ? 'Some of these cards are animated' : 'Not animated — Keyframe to start')
          : animated ? `Animated · ${item.keyframes.length} keyframe${item.keyframes.length === 1 ? '' : 's'}` : 'Not animated — Keyframe to start'}
      </span>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" className={`${CHIP} whitespace-nowrap`} data-card-keyframe={index} onClick={() => listApi.keyframeCardsAtPlayhead(list.id, ids)}><span className="inline-flex items-center gap-1"><Icon name="keyframe-add" size={13} />{many ? 'Keyframe these cards' : 'Keyframe this card'}</span></button>
        {animated && <button type="button" className={`${CHIP} whitespace-nowrap`} data-card-keyframes-clear={index} onClick={() => listApi.clearCardsKeyframes(list.id, ids)}>Stop animating</button>}
        <button type="button" className={`${CHIP} whitespace-nowrap`} data-card-reset={index} onClick={() => listApi.resetCardsLook(list.id, ids)}>Back to the list's look</button>
      </div>
    </div>
  );
}

function CardRow({ list, item, index }) {
  const [lookOpen, setLookOpen] = useState(false);
  const picked = useListSelectionStore((s) => s.listId === list.id && s.itemIds.includes(item.id));
  const onlyThis = useListSelectionStore((s) => s.listId === list.id && s.itemIds.length === 1 && s.itemIds[0] === item.id);
  const rowRef = useRef(null);
  // Picked on its own — its mark on the timeline, or the card itself on the
  // video: its look opens and the panel brings it into view.
  const [openedFor, setOpenedFor] = useState(false);
  if (onlyThis && !openedFor) { setOpenedFor(true); setLookOpen(true); }
  if (!onlyThis && openedFor) setOpenedFor(false);
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const [iconsOpen, setIconsOpen] = useState(false);
  const pickPicture = async (file) => {
    if (!file) return;
    setBusy(true); setProblem(null);
    try { await listApi.setListItemPicture(list.id, item.id, file); } catch (err) { setProblem(err?.message || 'That picture could not be added. Try a JPG or PNG.'); }
    setBusy(false);
  };
  return (
    <div ref={(el) => { rowRef.current = el; if (el && onlyThis) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }}
      className={`flex flex-col gap-2 p-2.5 rounded-[var(--radius-sm)] border ${picked ? 'border-[var(--accent-color)]' : 'border-[var(--border-color)]'}`} data-list-item={index}>
      <div className="flex items-center gap-2">
        <input type="checkbox" checked={picked} onChange={() => useListSelectionStore.getState().toggleItem(list.id, item.id)}
          aria-label={`Select card ${index + 1}`} data-card-select={index} className="h-4 w-4 shrink-0 accent-[var(--accent-color)] cursor-pointer" />
        <span className="h-8 w-4 grid place-items-center text-[12px] font-bold text-[var(--text-secondary)]">{index + 1}</span>
        <TitleField listId={list.id} item={item} index={index} />
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11.5px] text-[var(--text-muted)] tabular-nums mr-auto">Said at {mmss(item.at)}</span>
        <button type="button" className={CHIP} data-list-at-playhead={index}
          onClick={() => listApi.updateListItem(list.id, item.id, { at: sourceTimeAt(getTimelineTime()) })}>At playhead</button>
        {item.at != null && <button type="button" className={CHIP} data-list-unsay={index} onClick={() => listApi.updateListItem(list.id, item.id, { at: null })}>Not said</button>}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <input ref={fileRef} type="file" accept={IMAGE_ACCEPT} className="hidden" onChange={(e) => { pickPicture(e.target.files?.[0]); e.target.value = ''; }} />
        <button type="button" className={CHIP} data-list-picture={index} disabled={busy} onClick={() => fileRef.current?.click()}>{busy ? 'Adding…' : item.imageAssetId ? 'Replace picture' : 'Picture'}</button>
        <Popover open={iconsOpen} onOpenChange={setIconsOpen}>
          <PopoverTrigger asChild>
            <button type="button" className={CHIP} data-list-icon={index}>{item.icon ? <span className="inline-flex items-center gap-1"><KeywordIconGlyph name={item.icon} size={14} />Icon</span> : 'Icon'}</button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-[260px] p-2">
            <div className="grid grid-cols-6 gap-1.5" role="group" aria-label="Icon">
              {KEYWORD_ICON_SET.map(([name, label]) => (
                <button key={name} type="button" title={label} data-list-icon-choice={name}
                  onClick={() => { listApi.setListItemIcon(list.id, item.id, name); setIconsOpen(false); }}
                  className="h-9 rounded-[var(--radius-sm)] border border-[var(--border-color)] grid place-items-center cursor-pointer text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-card-hover)]">
                  <KeywordIconGlyph name={name} />
                </button>
              ))}
            </div>
          </PopoverContent>
        </Popover>
        {(item.imageAssetId || item.icon) && <button type="button" className={CHIP} data-list-fill-clear={index} onClick={() => listApi.clearListItemFill(list.id, item.id)}>Colour only</button>}
      </div>
      {problem && <p className={HINT} role="alert">{problem}</p>}
      <button type="button" className={`${CHIP} self-start`} data-card-look-toggle={index} aria-expanded={lookOpen} onClick={() => setLookOpen((o) => !o)}>
        <span className="inline-flex items-center gap-1">{lookOpen ? 'Hide look & animation' : 'Look & animate'}{hasCardKeyframes(item) && <Icon name="keyframe" size={12} />}</span>
      </button>
      {lookOpen && <CardLook list={list} items={[item]} index={index} />}
    </div>
  );
}

function FoundLists({ onAdded }) {
  useSyncExternalStore(subscribeWords, getWords);
  const ai = listApi.useListAiStore();
  const found = listApi.findListsInTranscript();
  const hasWords = (appState.words || []).length > 0;
  return (
    <div className={CARD}>
      <span className={SECTION_TITLE}>List cards</span>
      <p className={HINT}>Say “here are five things…” and five cards pop up, then fill in as you say each one.</p>
      {found.map((f, i) => (
        <div key={`${f.start}-${i}`} className="flex flex-col gap-2 p-2.5 rounded-[var(--radius-sm)] border border-[var(--border-color)]" data-found-list={i}>
          <span className="text-[12.5px] text-[var(--text-primary)]">“{f.announce}…” <span className="text-[var(--text-muted)]">at {mmss(f.start)}</span></span>
          <span className="text-[11.5px] text-[var(--text-secondary)]">{f.count} cards · {f.items.filter(Boolean).length} found: {Array.from({ length: f.count }, (_, k) => f.items[k]?.title || '—').join(' · ')}</span>
          <span className="text-[11px] text-[var(--text-muted)]" data-found-source={f.source}>
            {f.source === 'ai' ? 'Found by the AI.' : f.guessed ? 'Some items are guesses from the sentences that follow — “Find with AI” reads it properly.' : 'Found from your wording.'}
          </span>
          <button type="button" className={PRIMARY_BTN} data-add-found={i} onClick={() => onAdded(listApi.addFoundList(f))}>Add {f.count} cards</button>
        </div>
      ))}
      {!found.length && <p className={HINT} id="list-none-found">No list found yet. Try “Find with AI”, or make one yourself.</p>}
      <div className="flex gap-2">
        <button type="button" id="list-find-ai" className={`${BTN} flex-1`} disabled={!hasWords || ai.busy} onClick={() => listApi.askAiForLists()}>{ai.busy ? 'Reading your video…' : 'Find with AI'}</button>
        <button type="button" id="list-new" className={`${BTN} flex-1`} onClick={() => onAdded(listApi.addListAtPlayhead(3))}>New list</button>
      </div>
      {ai.problem && <p className={HINT} role="alert" id="list-ai-problem">{ai.problem}</p>}
    </div>
  );
}

export function ListPanel() {
  const lists = normalizeListList(useShapeLayerStore((s) => s.lists));
  const selectedId = useListSelectionStore((s) => s.listId);
  const pickedIds = useListSelectionStore((s) => s.itemIds);
  const setSelectedId = (id) => useListSelectionStore.getState().select(id, []);
  const [asking, setAsking] = useState(false);
  const [openField, setOpenField] = useState(null);
  // A colour from the picker: shown live while dragging, saved (one Undo) when the picker closes.
  const colour = (id, label, value, patchFor) => (
    <ColorRow id={id} label={label} value={value} openField={openField} setOpenField={setOpenField}
      apply={(hex, o) => listApi.updateList(list.id, patchFor(hex), o)} />
  );
  const list = lists.find((l) => l.id === selectedId) || lists[lists.length - 1] || null;
  // Animated (V2.9.1): where the set is and how big AT THE PLAYHEAD, following it.
  const animated = hasListKeyframes(list);
  const playhead = usePlayheadTime(animated);
  const shownLayout = list ? listAtTime(list, playhead).layout : null;
  const set = (patch, o) => listApi.updateList(list.id, patch, o);
  const pct = (v) => `${Math.round(v)}%`;

  return (
    <div className="flex flex-col gap-4" id="list-panel">
      <FoundLists onAdded={(l) => l && setSelectedId(l.id)} />

      {list && (
        <>
          <div className={CARD} id="list-editor">
            <div className="flex items-center justify-between gap-2">
              <span className={SECTION_TITLE}>Cards</span>
              {lists.length > 1 && (
                <select aria-label="Which list" value={list.id} onChange={(e) => setSelectedId(e.target.value)}
                  className="h-8 px-2 rounded-[var(--radius-sm)] bg-[var(--bg-input)] text-[var(--text-primary)] border border-[var(--border-color)] text-[12px]">
                  {lists.map((l, i) => <option key={l.id} value={l.id}>{l.name || `List ${i + 1}`}</option>)}
                </select>
              )}
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] text-[var(--text-secondary)]">How many</span>
              <div className="flex items-center gap-1.5">
                <button type="button" className={STEP_BTN} id="list-fewer" aria-label="One card fewer" disabled={list.count <= 1} onClick={() => listApi.setListCount(list.id, list.count - 1)}>−</button>
                <span className="w-6 text-center text-[13px] font-bold tabular-nums" id="list-count">{list.count}</span>
                <button type="button" className={STEP_BTN} id="list-more" aria-label="One card more" disabled={list.count >= MAX_LIST_ITEMS} onClick={() => listApi.setListCount(list.id, list.count + 1)}>+</button>
              </div>
            </div>
            <Field label="Shape">
              <div className="grid grid-cols-6 gap-1.5" role="radiogroup" aria-label="Card shape" id="list-shape">
                {CARD_SHAPES.map((k) => (
                  <button key={k} type="button" role="radio" aria-checked={list.shape === k} title={SHAPE_LABELS[k]} data-list-shape={k} onClick={() => set({ shape: k })}
                    className={`h-9 rounded-[var(--radius-sm)] border grid place-items-center cursor-pointer ${list.shape === k ? 'border-[var(--accent-color)] text-[var(--text-primary)] bg-[var(--bg-card-hover)]' : 'border-[var(--border-color)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}>
                    <ShapeGlyph kind={k} size={18} />
                  </button>
                ))}
              </div>
            </Field>
            {ROUNDABLE_KINDS.includes(list.shape) && (
              <Range id="list-corners" label="Corners" value={list.cornerRadius} min={0} max={50} format={(v) => (v === 0 ? 'Sharp' : `${v}%`)} onLive={(v, o) => set({ cornerRadius: v }, o)} />
            )}
            {/* The text follows the card (light on dark) until you pick your own. */}
            {colour('list-card-colour', 'Card colour', list.cardColour, (hex) => ({ cardColour: hex, ...(list.textColour === textColourFor(list.cardColour) ? { textColour: textColourFor(hex) } : {}) }))}
            {colour('list-text-colour', 'Text colour', list.textColour, (hex) => ({ textColour: hex }))}
            <Switch id="list-numbers" label="Numbers" checked={list.numbers} onChange={(v) => set({ numbers: v })} />
          </div>

          {/* Where it sits among the other layers, and BEHIND A PERSON (V2.9.4) — the same controls text, images and shapes have. */}
          <LayerOrderControls id={list.id} idPrefix="list" />

          <div className={CARD} id="list-layout">
            <span className={SECTION_TITLE}>Layout</span>
            <Radios name="list-arrangement" value={list.layout.arrangement} options={LIST_ARRANGEMENTS} onChange={(arrangement) => set({ layout: { arrangement } })} />
            {list.layout.arrangement === 'grid' && (
              <Range id="list-columns" label="Columns" value={list.layout.columns} min={1} max={Math.max(2, list.count)} onLive={(v, o) => set({ layout: { columns: v } }, o)} />
            )}
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] text-[var(--text-secondary)]">Size</span>
              <button type="button" className={BTN} id="list-size-auto" aria-pressed={list.layout.size == null} onClick={() => set({ layout: { size: null } })}>{list.layout.size == null ? 'Fitted' : 'Fit again'}</button>
            </div>
            <Range id="list-size" label="Card width" value={list.layout.size ?? 24} min={6} max={90} format={pct} onLive={(v, o) => set({ layout: { size: v } }, o)} />
            <Range id="list-ratio" label="Proportions" value={list.layout.ratio} min={0.4} max={2} step={0.05} format={(v) => (v < 0.9 ? 'Wide' : v > 1.1 ? 'Tall' : 'Square')} onLive={(v, o) => set({ layout: { ratio: v } }, o)} />
            <Range id="list-gap" label="Gap" value={list.layout.gap} min={0} max={15} step={0.5} format={pct} onLive={(v, o) => set({ layout: { gap: v } }, o)} />
            <Field label="Align"><Radios name="list-align" value={list.layout.align} options={LIST_ALIGNS} onChange={(align) => set({ layout: { align } })} columns={3} /></Field>
            <Range id="list-x" label="Across" value={shownLayout.x} min={0} max={100} format={pct} onLive={(v, o) => set({ layout: { x: v } }, o)} />
            <Range id="list-y" label="Up and down" value={shownLayout.y} min={0} max={100} format={pct} onLive={(v, o) => set({ layout: { y: v } }, o)} />
            <Range id="list-scale" label="Size" value={shownLayout.scale} min={0.2} max={3} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onLive={(v, o) => set({ layout: { scale: v } }, o)} />
            {/* KEYFRAMES (V2.9.1): the set glides and grows as the list goes on. */}
            <div className="flex flex-col gap-2 pt-1">
              <span className="text-[12px] text-[var(--text-secondary)]" id="list-animation-state">
                {animated ? `Animated · ${list.keyframes.length} keyframe${list.keyframes.length === 1 ? '' : 's'}` : 'Animate position and size'}
              </span>
              <div className="flex gap-1.5">
                <button type="button" className={`${BTN} flex-1 whitespace-nowrap`} id="list-keyframe" onClick={() => listApi.keyframeListAtPlayhead(list.id)}><span className="inline-flex items-center justify-center gap-1"><Icon name="keyframe-add" size={14} />Keyframe</span></button>
                {animated && <button type="button" className={`${BTN} flex-1 whitespace-nowrap`} id="list-keyframes-clear" onClick={() => listApi.clearListKeyframes(list.id)}>Stop animating</button>}
              </div>
            </div>
            <p className={HINT}>Set a keyframe, move the playhead, then move or resize the cards: they glide between the two.</p>
          </div>

          <div className={CARD} id="list-behaviour">
            <span className={SECTION_TITLE}>As you speak</span>
            <Field label="Cards come in"><Radios name="list-entrance" value={list.entrance} options={LIST_ENTRANCES} onChange={(entrance) => set({ entrance })} /></Field>
            <Field label="Still to come"><Radios name="list-upcoming" value={list.states.upcoming} options={UPCOMING_LOOKS} onChange={(upcoming) => set({ states: { upcoming } })} /></Field>
            <Field label="Being talked about"><Radios name="list-current" value={list.states.current} options={CURRENT_LOOKS} onChange={(current) => set({ states: { current } })} /></Field>
            {list.states.current === 'glow' && (
              colour('list-glow-colour', 'Glow colour', list.states.glowColour, (glowColour) => ({ states: { glowColour } }))
            )}
            <Field label="Already said"><Radios name="list-done" value={list.states.done} options={DONE_LOOKS} onChange={(done) => set({ states: { done } })} columns={3} /></Field>
            {list.states.done === 'leave' && (
              <Range id="list-done-after" label="Each leaves after" value={list.states.doneAfter} min={0.5} max={15} step={0.5} format={(v) => `${v}s`} onLive={(v, o) => set({ states: { doneAfter: v } }, o)} />
            )}
            <Range id="list-hold" label="Stays after the last" value={list.hold} min={0.5} max={15} step={0.5} format={(v) => `${v}s`} onLive={(v, o) => set({ hold: v }, o)} />
          </div>

          <div className={CARD} id="list-sounds">
            <span className={SECTION_TITLE}>Sounds</span>
            <SoundPicker id="list-pop-sound" label="As each card pops up" value={list.sounds.pop} onChange={(pop) => set({ sounds: { pop } })} />
            <SoundPicker id="list-reveal-sound" label="As each item is said" value={list.sounds.reveal} onChange={(reveal) => set({ sounds: { reveal } })} />
          </div>

          <div className={CARD} id="list-connectors">
            <span className={SECTION_TITLE}>Connectors</span>
            <Switch id="list-connectors-on" label="Join the cards in order" checked={list.connectors.enabled} onChange={(enabled) => set({ connectors: { enabled } })} />
            {list.connectors.enabled && (
              <>
                <Radios name="list-connector-style" value={list.connectors.style} options={CONNECTOR_STYLES} onChange={(style) => set({ connectors: { style } })} columns={3} />
                <Radios name="list-connector-place" value={list.connectors.place} options={[{ id: 'behind', label: 'Behind the cards' }, { id: 'front', label: 'In front' }]} onChange={(place) => set({ connectors: { place } })} columns={2} />
                <Switch id="list-connector-arrows" label="Arrows" checked={list.connectors.arrows} onChange={(arrows) => set({ connectors: { arrows } })} />
                <Range id="list-connector-width" label="Thickness" value={list.connectors.width} min={1} max={12} onLive={(width, o) => set({ connectors: { width } }, o)} />
                {colour('list-connector-colour', 'Line colour', list.connectors.colour, (c) => ({ connectors: { colour: c } }))}
              </>
            )}
          </div>

          <div className={CARD} id="list-items">
            <span className={SECTION_TITLE}>Each card</span>
            <p className={HINT}>Titles are filled in for you — change any. A card fills in when it is said; “Not said” keeps it waiting.</p>
            {(() => {
              // SEVERAL CARDS AT ONCE (V2.9.5): tick them, then change their shape,
              // colours, size, turn, opacity or animation together.
              const chosen = list.items.filter((it) => selectedId === list.id && pickedIds.includes(it.id));
              if (chosen.length < 2) return null;
              return (
                <div className="flex flex-col gap-2 p-2.5 rounded-[var(--radius-sm)] border border-[var(--accent-color)]" id="list-selected-cards">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12.5px] font-semibold text-[var(--text-primary)]">{chosen.length} cards selected</span>
                    <button type="button" className={CHIP} id="list-selected-clear" onClick={() => useListSelectionStore.getState().select(list.id, [])}>Clear</button>
                  </div>
                  <CardLook list={list} items={chosen} index="selected" />
                </div>
              );
            })()}
            {list.items.map((item, i) => <CardRow key={item.id} list={list} item={item} index={i} />)}
            <button type="button" id="list-remove" className={BTN} onClick={() => setAsking(true)}>Remove list</button>
          </div>
        </>
      )}

      <ConfirmDialog
        id="list-remove-dialog" open={asking} danger
        title="Remove this list?"
        message="Its cards and their sounds come off the video. Undo brings them back."
        confirmLabel="Remove list"
        onConfirm={() => { setAsking(false); listApi.removeList(list.id); }}
        onCancel={() => setAsking(false)}
      />
    </div>
  );
}
