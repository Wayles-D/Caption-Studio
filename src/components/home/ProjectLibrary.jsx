/**
 * THE PROJECT LIBRARY's pieces, for the app home (V2.8.0; reshaped in
 * V2.8.1): a project as a card (grid) or a row (list), the sort menu, the
 * grid/list switch, and deleting — asked first in the app's own dialog,
 * undoable from the toast until it goes.
 *
 * Every project is kept on this computer (src/js/projectPersistence.js); the
 * list on screen is src/store/projectsStore.js.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useProjectsStore } from '../../store/projectsStore.js';
import { NAME_MAX } from '../../js/projectPersistence.js';
import { BrandMark } from '../BrandMark.jsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.jsx';
import { Popover, PopoverTrigger, PopoverContent } from '../ui/popover.jsx';

const UNDO_MS = 6000;

const pad = (n) => String(n).padStart(2, '0');
/** DD/MM/YYYY · HH:MM */
export function formatEdited(ts) {
  const d = new Date(ts);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} · ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function formatLength(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${pad(s % 60)}`;
}

export const SORTS = [['recent', 'Last edited'], ['name', 'Name'], ['created', 'Date created']];
const SORTERS = {
  recent: (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0),
  name: (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }),
  created: (a, b) => (b.createdAt || 0) - (a.createdAt || 0)
};
export const sortProjects = (projects, sort) => [...projects].sort(SORTERS[sort] || SORTERS.recent);

const MENU_ITEM = `w-full h-9 px-2.5 rounded-lg border-0 bg-transparent text-left text-[13px] font-medium text-[var(--text-primary)]
  flex items-center gap-2.5 cursor-pointer hover:bg-[var(--bg-hover)]`;
const ICON_BTN = `size-ctl shrink-0 rounded-lg border-0 bg-transparent text-[var(--text-secondary)] grid place-items-center cursor-pointer
  hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] data-[state=open]:bg-[var(--bg-hover)]`;

/** A Blob as an image URL for as long as the card shows it. */
function useObjectUrl(blob) {
  const url = useMemo(() => (blob instanceof Blob ? URL.createObjectURL(blob) : null), [blob]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  return url;
}

function RenameField({ initial, onSave, onCancel }) {
  const [value, setValue] = useState(initial);
  const [touched, setTouched] = useState(false);
  const error = !value.trim() ? 'Give your project a name.' : null;
  const save = () => {
    setTouched(true);
    if (!error) onSave(value.trim());
  };
  return (
    <form className="flex flex-col gap-1 min-w-0 flex-1" onSubmit={(e) => { e.preventDefault(); save(); }} noValidate>
      <input
        autoFocus value={value} maxLength={NAME_MAX} aria-label="Project name" data-rename-input
        aria-invalid={touched && !!error} aria-describedby={touched && error ? 'rename-error' : undefined}
        onChange={(e) => setValue(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onCancel(); } }}
        onFocus={(e) => e.target.select()}
        className={`w-full h-ctl px-2 -mx-2 rounded-lg bg-[var(--bg-input)] text-[var(--text-primary)] text-[13px] font-medium outline-none border
          ${touched && error ? 'border-[var(--error)]' : 'border-[var(--border-color-hover)] focus:border-[var(--accent-color)]'}`}
      />
      {touched && error && <span id="rename-error" role="alert" className="text-[12px] text-[var(--error)]">{error}</span>}
    </form>
  );
}

function ProjectMenu({ project, onOpen, onRename, onDuplicate, onSaveFile, onDelete }) {
  const [open, setOpen] = useState(false);
  const pick = (fn) => () => { setOpen(false); fn(); };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={`More for ${project.name}`} data-project-menu className={ICON_BTN}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="19" cy="12" r="1.7" /></svg>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={6} className="w-[176px] p-1.5 bg-[var(--bg-raised)]">
        <div role="menu" aria-label={`${project.name} actions`} className="flex flex-col">
          <button type="button" role="menuitem" className={MENU_ITEM} onClick={pick(() => onOpen(project.id))} data-action="open">Open</button>
          <button type="button" role="menuitem" className={MENU_ITEM} onClick={pick(onRename)} data-action="rename">Rename</button>
          <button type="button" role="menuitem" className={MENU_ITEM} onClick={pick(() => onDuplicate(project.id))} data-action="duplicate">Duplicate</button>
          <button type="button" role="menuitem" className={MENU_ITEM} onClick={pick(() => onSaveFile(project.id))} data-action="save-file">Save as a file</button>
          <span className="h-px my-1 bg-[var(--border-color)]" aria-hidden="true" />
          <button type="button" role="menuitem" className={`${MENU_ITEM} !text-[var(--error)]`} onClick={pick(() => onDelete(project))} data-action="delete">Delete</button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function Thumb({ project, className = '' }) {
  const url = useObjectUrl(project.thumbnail);
  return url ? (
    <img src={url} alt="" draggable={false} className={`absolute inset-0 w-full h-full object-cover ${className}`} />
  ) : (
    <span className="absolute inset-0 grid place-items-center text-[var(--text-muted)] bg-[var(--bg-card)]"><BrandMark className="w-1/3 max-w-12 opacity-40" /></span>
  );
}

function ProjectCard({ project, actions }) {
  const [renaming, setRenaming] = useState(false);
  const length = formatLength(project.duration);
  return (
    <article data-project-card={project.id} className="group relative flex flex-col min-w-0">
      <button
        type="button" onClick={() => actions.onOpen(project.id)} aria-label={`Open ${project.name}`} data-open-project
        className="relative block w-full aspect-[9/12] p-0 border border-[var(--border-color)] rounded-xl cursor-pointer overflow-hidden bg-[var(--bg-card)]
          transition-[border-color,box-shadow,transform] duration-300 group-hover:border-[var(--border-color-hover)] group-hover:-translate-y-0.5 group-hover:shadow-[var(--shadow-md)]
          focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-color)]"
      >
        <Thumb project={project} className="transition-transform duration-700 ease-[cubic-bezier(0.2,0.7,0.2,1)] group-hover:scale-[1.04]" />
        {/* Badges sit on the picture, so they are always light on dark. */}
        {project.demo && <span className="absolute top-2 left-2 px-1.5 h-5 rounded-md bg-black/60 text-white text-[10px] font-semibold tracking-[0.06em] uppercase grid place-items-center">Demo</span>}
        {length && <span className="absolute bottom-2 right-2 px-1.5 h-5 rounded-md bg-black/60 text-white text-[11px] font-medium font-[family-name:var(--font-mono)] grid place-items-center">{length}</span>}
      </button>
      <div className="flex items-start gap-1 pt-2.5">
        {renaming ? (
          <RenameField initial={project.name} onSave={(name) => { setRenaming(false); actions.onRename(project.id, name); }} onCancel={() => setRenaming(false)} />
        ) : (
          <div className="flex flex-col gap-0.5 min-w-0 flex-1">
            <span className="text-[13px] font-medium text-[var(--text-primary)] truncate" title={project.name} data-project-name>{project.name}</span>
            <span className="text-[11.5px] text-[var(--text-muted)] tabular-nums truncate" title={`Edited ${formatEdited(project.updatedAt)}`}>Edited {formatEdited(project.updatedAt).split(' · ')[0]}</span>
          </div>
        )}
        <span className="-mr-1.5 -mt-0.5"><ProjectMenu project={project} {...actions} onRename={() => setRenaming(true)} /></span>
      </div>
    </article>
  );
}

function ProjectRow({ project, actions }) {
  const [renaming, setRenaming] = useState(false);
  return (
    <div role="row" data-project-card={project.id} className="group grid grid-cols-[56px_minmax(0,1fr)_auto] md:grid-cols-[56px_minmax(0,1fr)_200px_80px_auto] items-center gap-4 px-2 py-2 rounded-lg hover:bg-[var(--bg-hover)]">
      <button type="button" onClick={() => actions.onOpen(project.id)} aria-label={`Open ${project.name}`} data-open-project
        className="relative w-14 h-10 p-0 rounded-md overflow-hidden border border-[var(--border-color)] cursor-pointer bg-[var(--bg-card)]">
        <Thumb project={project} />
      </button>
      {renaming ? (
        <RenameField initial={project.name} onSave={(name) => { setRenaming(false); actions.onRename(project.id, name); }} onCancel={() => setRenaming(false)} />
      ) : (
        <button type="button" onClick={() => actions.onOpen(project.id)} className="min-w-0 p-0 border-0 bg-transparent text-left cursor-pointer">
          <span className="block text-[13px] font-medium text-[var(--text-primary)] truncate" data-project-name>{project.name}</span>
          <span className="md:hidden block text-[11.5px] text-[var(--text-muted)] tabular-nums">Edited {formatEdited(project.updatedAt)}</span>
        </button>
      )}
      <span className="max-md:hidden text-[12.5px] text-[var(--text-secondary)] tabular-nums">{formatEdited(project.updatedAt)}</span>
      <span className="max-md:hidden text-[12.5px] text-[var(--text-secondary)] font-[family-name:var(--font-mono)]">{formatLength(project.duration) || '—'}</span>
      <ProjectMenu project={project} {...actions} onRename={() => setRenaming(true)} />
    </div>
  );
}

/** The projects, as cards or rows. `newTile` puts a New project card first (grid only). */
export function ProjectCollection({ projects, layout, actions, newTile = null }) {
  if (layout === 'list') {
    return (
      <div role="table" aria-label="Projects" className="flex flex-col">
        <div role="row" className="max-md:hidden grid grid-cols-[56px_minmax(0,1fr)_200px_80px_32px] gap-4 px-2 pb-2 mb-1 border-b border-[var(--border-subtle)] text-[11.5px] font-medium text-[var(--text-muted)]">
          <span /><span>Name</span><span>Last edited</span><span>Length</span><span />
        </div>
        {projects.map((p) => <ProjectRow key={p.id} project={p} actions={actions} />)}
      </div>
    );
  }
  return (
    <div className="grid gap-x-4 gap-y-6" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(calc(50% - 8px), 156px), 1fr))' }}>
      {newTile}
      {projects.map((p) => <ProjectCard key={p.id} project={p} actions={actions} />)}
    </div>
  );
}

export function SortMenu({ sort, onSort }) {
  const [open, setOpen] = useState(false);
  const label = (SORTS.find(([v]) => v === sort) || SORTS[0])[1];
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" id="projects-sort" aria-label={`Sort projects: ${label}`}
          className="h-ctl px-3 rounded-lg border-0 bg-transparent text-[13px] font-medium text-[var(--text-secondary)] flex items-center gap-1.5 cursor-pointer hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] data-[state=open]:bg-[var(--bg-hover)]">
          {label}
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={6} className="w-[172px] p-1.5 bg-[var(--bg-raised)]">
        <div role="radiogroup" aria-label="Sort projects" className="flex flex-col">
          {SORTS.map(([value, text]) => (
            <button key={value} type="button" role="radio" aria-checked={sort === value} data-sort={value}
              onClick={() => { onSort(value); setOpen(false); }} className={`${MENU_ITEM} justify-between`}>
              {text}
              {sort === value && <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function LayoutSwitch({ layout, onLayout }) {
  const btn = (value, label, icon) => (
    <button type="button" aria-pressed={layout === value} aria-label={label} title={label} data-layout={value} onClick={() => onLayout(value)}
      className={`size-ctl-sm rounded-md border-0 grid place-items-center cursor-pointer transition-colors
        ${layout === value ? 'bg-[var(--bg-raised)] text-[var(--text-primary)] shadow-[var(--shadow-sm)]' : 'bg-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'}`}>
      {icon}
    </button>
  );
  return (
    <div className="flex p-0.5 rounded-lg bg-[var(--bg-hover)]">
      {btn('grid', 'Grid view', <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="4" y="4" width="6.5" height="6.5" rx="1.2" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.2" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.2" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.2" /></svg>)}
      {btn('list', 'List view', <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" /></svg>)}
    </div>
  );
}

/**
 * Open, rename, duplicate and delete — with the delete question and the Undo
 * toast that go with them. Returns the actions and the UI to render once.
 */
export function useProjectActions(onOpen) {
  const { rename, duplicate, trash, restore, purge, saveAsFile, openFile } = useProjectsStore.getState();
  const [problem, setProblem] = useState(null);
  const [asking, setAsking] = useState(null);
  const [undo, setUndo] = useState(null);
  const undoTimer = useRef(null);

  const finishUndo = () => {
    clearTimeout(undoTimer.current);
    setUndo((u) => { if (u) purge(u.card.id); return null; });
  };
  const confirmDelete = async () => {
    const card = asking;
    setAsking(null);
    if (undo) finishUndo();
    await trash(card.id);
    setUndo({ card });
    undoTimer.current = setTimeout(finishUndo, UNDO_MS);
  };
  const undoDelete = () => {
    clearTimeout(undoTimer.current);
    if (undo) restore(undo.card);
    setUndo(null);
  };

  const onSaveFile = async (id) => setProblem(await saveAsFile(id));
  /** Opens a project file (V2.9.129): into the library, then straight into the editor. */
  const onOpenFile = async (file) => {
    if (!file) return;
    setProblem(null);
    const { card, error } = await openFile(file);
    if (card) onOpen(card.id); else setProblem(error);
  };

  const ui = (
    <>
      <ConfirmDialog
        id="project-file-problem"
        open={!!problem}
        title="That did not work"
        message={problem || ''}
        confirmLabel="OK"
        onConfirm={() => setProblem(null)}
        onCancel={() => setProblem(null)}
      />
      <ConfirmDialog
        id="delete-project-dialog"
        open={!!asking}
        title={asking ? `Delete “${asking.name}”?` : ''}
        message="The video and every edit in this project are removed from this device. Your other projects are not affected."
        confirmLabel="Delete project"
        danger
        onConfirm={confirmDelete}
        onCancel={() => setAsking(null)}
      />
      <div
        id="home-toast" role="status" aria-live="polite"
        className={`fixed left-1/2 bottom-6 max-md:bottom-[84px] -translate-x-1/2 z-30 flex items-center gap-3 max-w-[min(520px,calc(100vw-32px))]
          bg-[var(--bg-raised)] border border-[var(--border-color)] text-[var(--text-primary)] pl-4 pr-2 py-2 rounded-xl
          text-[13px] font-medium shadow-[var(--shadow-lg)] transition-[opacity,translate] duration-300
          ${undo ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2 pointer-events-none'}`}
      >
        <span className="truncate">{undo ? `Deleted “${undo.card.name}”.` : ''}</span>
        <button type="button" id="home-undo" onClick={undoDelete} tabIndex={undo ? 0 : -1}
          className="h-ctl px-3 rounded-lg border-0 bg-transparent text-[var(--text-primary)] underline underline-offset-2 text-[13px] font-semibold cursor-pointer hover:bg-[var(--bg-hover)]">Undo</button>
      </div>
    </>
  );
  return { actions: { onOpen, onRename: rename, onDuplicate: duplicate, onSaveFile, onOpenFile, onDelete: setAsking }, ui };
}
