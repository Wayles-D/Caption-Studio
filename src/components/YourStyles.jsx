/**
 * YOUR STYLES (V2.9.59; src/js/components/userStyles.js): the top of
 * Captions > Templates. The person's own saved looks, playing on the sample
 * caption like BHYND's, each with a star and a menu (use, update with this
 * video's look, rename, delete), and "Save this as my style": a name and the
 * parts to keep. Designed in the app's own look; there was no wireframe.
 */
import { useState, useSyncExternalStore } from 'react';
import { appState, subscribe } from '../js/state.js';
import { userStyles, saveUserStyle, updateUserStyle, renameUserStyle, deleteUserStyle, findUserStyleByName } from '../js/components/userStyles.js';
import { STYLE_PARTS, STYLE_NAME_MAX, cleanStyleName, styleAsLook } from '../../shared/userStyles.js';
import { useStyleDraft } from '../store/styleDraftStore.js';
import { CARD, SECTION_TITLE, HINT, INPUT, PRIMARY_BTN, SECONDARY_BTN, SMALL_BTN } from './LayerInspectorControls.jsx';
import { RowActions } from './RowActions.jsx';
import { ConfirmDialog } from './ui/ConfirmDialog.jsx';
import { FavouriteStar } from './FavouriteStar.jsx';
import { Icon } from './Icon.jsx';

const toast = (message) => window.dispatchEvent(new CustomEvent('bhynd:toast', { detail: message }));
const NOT_KEPT = 'This browser is not letting the app keep anything, so it lasts only until you close the page.';

export const useUserStyles = () => useSyncExternalStore(userStyles.subscribe, userStyles.list);
export const useMyStyle = () => useSyncExternalStore((fn) => subscribe('myStyle', fn), () => appState.myStyle || null);

/** One of your styles, as a card (`LookCard` is the Templates panel's own). */
export function UserStyleCard({ style, LookCard, on, disabled, onPick, onRename, onAskDelete, menu = true, ...data }) {
  return (
    <LookCard
      look={styleAsLook(style)} on={on} disabled={disabled} onPick={onPick} data-my-style={style.name} {...data}
      corner={(
        <>
          <FavouriteStar kind="my-style" id={style.id} name={style.name} />
          {menu && <span className="absolute top-0 left-0">
            <RowActions onPicture label={`More actions for ${style.name}`} items={[
              { label: 'Use this style', icon: 'check', onSelect: onPick },
              { label: "Update with this video's look", icon: 'save', onSelect: async () => {
                const saved = await updateUserStyle(style.id);
                toast(saved?.stored ? `"${style.name}" now has this video's look.` : NOT_KEPT);
              } },
              { label: 'Rename', icon: 'rename', onSelect: () => onRename(style) },
              { label: 'Delete', icon: 'trash', danger: true, onSelect: () => onAskDelete(style) }
            ]} />
          </span>}
        </>
      )}
    />
  );
}

/** "Save this as my style": a name and the parts to keep, checked as they are typed. */
function SaveStyleForm() {
  const { open, name, include, change, clear } = useStyleDraft();
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const clean = cleanStyleName(name);
  const nameProblem = !clean ? 'Give your style a name, for example "My reels".' : '';
  const partsProblem = include.length ? '' : 'Tick at least one part to keep.';
  const existing = clean ? findUserStyleByName(clean) : null;

  if (!open) {
    return (
      <button type="button" id="my-style-save-open" className={`${SECONDARY_BTN} w-full inline-flex items-center justify-center gap-2`} onClick={() => change({ open: true })}>
        <Icon name="save" size={15} />Save this as my style
      </button>
    );
  }
  const save = async (e) => {
    e.preventDefault();
    setTouched(true);
    if (nameProblem || partsProblem) return;
    setSaving(true);
    const saved = await saveUserStyle(clean, include);
    setSaving(false);
    if (!saved) return;
    clear();
    setTouched(false);
    toast(!saved.stored ? NOT_KEPT : saved.replaced ? `"${saved.style.name}" replaced with this video's look.` : `Saved "${saved.style.name}". It is in Your styles for every project.`);
  };
  return (
    <form className="flex flex-col gap-2.5 p-3 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-input)]" id="my-style-save-form" onSubmit={save} noValidate>
      <label className="flex flex-col gap-1.5">
        <span className="text-[12px] font-medium text-[var(--text-secondary)]">Name</span>
        <input
          id="my-style-name" className={`${INPUT} px-2.5 text-[13px]`} value={name} maxLength={STYLE_NAME_MAX} autoComplete="off"
          aria-invalid={touched && !!nameProblem} aria-describedby="my-style-name-note"
          onChange={(e) => change({ name: e.target.value })} onBlur={() => setTouched(true)}
        />
      </label>
      <span id="my-style-name-note" className={`text-[12px] ${touched && nameProblem ? 'text-[var(--error)]' : 'text-[var(--text-muted)]'}`} role={touched && nameProblem ? 'alert' : undefined}>
        {touched && nameProblem ? nameProblem : existing ? `You already have "${existing.name}". Saving replaces it.` : 'Kept on this device, for every project.'}
      </span>
      <fieldset className="flex flex-col gap-1.5 m-0 p-0 border-0" aria-describedby="my-style-parts-note">
        <legend className="text-[12px] font-medium text-[var(--text-secondary)] mb-1">Keep</legend>
        {STYLE_PARTS.map((p) => (
          <label key={p.id} className="flex items-start gap-2 min-h-ctl-sm cursor-pointer">
            <input
              type="checkbox" id={`my-style-part-${p.id}`} className="mt-0.5 w-4 h-4 accent-[var(--accent-color)] cursor-pointer shrink-0"
              checked={include.includes(p.id)}
              onChange={(e) => { setTouched(true); change({ include: e.target.checked ? [...include, p.id] : include.filter((x) => x !== p.id) }); }}
            />
            <span className="flex flex-col">
              <span className="text-[13px] text-[var(--text-primary)]">{p.label}</span>
              <span className="text-[12px] text-[var(--text-muted)]">{p.hint}</span>
            </span>
          </label>
        ))}
        {touched && partsProblem && <span id="my-style-parts-note" className="text-[12px] text-[var(--error)]" role="alert">{partsProblem}</span>}
      </fieldset>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className={SECONDARY_BTN} id="my-style-save-cancel" onClick={() => { clear(); setTouched(false); }}>Cancel</button>
        <button type="submit" className={PRIMARY_BTN} id="my-style-save" disabled={saving}>{existing ? 'Replace' : 'Save style'}</button>
      </div>
    </form>
  );
}

/** Renaming one style, in place of the save form. */
function RenameForm({ style, onDone }) {
  const [name, setName] = useState(style.name);
  const [problem, setProblem] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    const out = await renameUserStyle(style.id, name);
    if (!out.ok) { setProblem(out.problem); return; }
    toast(out.stored ? `Renamed to "${cleanStyleName(name)}".` : NOT_KEPT);
    onDone();
  };
  const check = (value) => {
    const clean = cleanStyleName(value);
    const other = clean && findUserStyleByName(clean);
    setProblem(!clean ? 'Give the style a name.' : other && other.id !== style.id ? `You already have a style called "${other.name}". Choose another name.` : '');
  };
  return (
    <form className="flex flex-col gap-2 p-3 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-input)]" id="my-style-rename-form" onSubmit={submit} noValidate>
      <label className="flex flex-col gap-1.5">
        <span className="text-[12px] font-medium text-[var(--text-secondary)]">New name for "{style.name}"</span>
        <input
          id="my-style-rename" className={`${INPUT} px-2.5 text-[13px]`} value={name} maxLength={STYLE_NAME_MAX} autoComplete="off" autoFocus
          aria-invalid={!!problem} aria-describedby="my-style-rename-note"
          onChange={(e) => { setName(e.target.value); if (problem) check(e.target.value); }} onBlur={(e) => check(e.target.value)}
        />
      </label>
      {problem && <span id="my-style-rename-note" className="text-[12px] text-[var(--error)]" role="alert">{problem}</span>}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className={SMALL_BTN} onClick={onDone}>Cancel</button>
        <button type="submit" className={`${SMALL_BTN} !text-[var(--text-primary)]`} id="my-style-rename-save" disabled={!!problem}>Rename</button>
      </div>
    </form>
  );
}

/** The "Your styles" card. `onPick(id)` applies one; `LookCard` draws each. */
export function YourStyles({ LookCard, disabled, onPick, isOn = null }) {
  const styles = useUserStyles();
  const mine = useMyStyle();
  const [renaming, setRenaming] = useState(null);
  const [asking, setAsking] = useState(null);
  const confirmDelete = async () => {
    const style = asking;
    setAsking(null);
    await deleteUserStyle(style.id);
    toast(`Deleted "${style.name}". Videos that already use it keep their look.`);
  };
  return (
    <div className={CARD} id="my-styles">
      <span className={SECTION_TITLE}>Your styles</span>
      <p className={HINT}>
        {styles.length
          ? 'Your own looks, for any video. One click puts one on the whole video; Undo puts your previous look back.'
          : 'Dress a video the way you like (captions, sounds, cuts, colour), then save it here to use on any video in one click.'}
      </p>
      {styles.length > 0 && (
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Your styles">
          {styles.map((s) => (
            <UserStyleCard
              key={s.id} style={s} LookCard={LookCard} on={isOn ? isOn(s.id) : s.id === mine} disabled={disabled}
              onPick={() => onPick(s.id)} onRename={setRenaming} onAskDelete={setAsking}
            />
          ))}
        </div>
      )}
      {renaming ? <RenameForm key={renaming.id} style={renaming} onDone={() => setRenaming(null)} /> : <SaveStyleForm />}
      <ConfirmDialog
        open={!!asking} id="my-style-delete-dialog" danger
        title="Delete this style?"
        message={asking ? `"${asking.name}" will be removed from this device. Videos that already use it keep their look.` : ''}
        confirmLabel="Delete" onConfirm={confirmDelete} onCancel={() => setAsking(null)}
      />
    </div>
  );
}
