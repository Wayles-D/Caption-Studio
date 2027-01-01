/**
 * Top bar — brand and project on the left, the session's actions on the
 * right, with exactly ONE filled button (Export): the eye should land on the
 * thing that finishes the job. Everything else is quiet until hovered.
 *
 * Reset still delegates to the exact same src/js/state.js function
 * (resetStyles) — an imperative action, not itself reactive state.
 *
 * Undo/Redo live in the timeline header, next to the Keyframe/Advanced
 * buttons (see src/js/components/timelinePanel.js) — they are history for
 * the same edits the timeline is the primary surface for.
 *
 * Videos are imported on the app home (src/components/home/AppHome.jsx):
 * each one is a new project.
 *
 * "Export" is App.jsx's handleDownloadVideo, which renders the current
 * edits fresh before serving the file, so Export always produces up-to-date
 * output in one click.
 */
import { PreviewJob } from './Notices.jsx';
import { useEffect, useState } from 'react';
import { appState, resetStyles, subscribe, updateState } from '../js/state.js';
import { currentProjectId, NAME_MAX } from '../js/projectPersistence.js';
import { goToProjectsHome } from '../js/projectRoute.js';
import { useProjectsStore } from '../store/projectsStore.js';
import { useThemeStore } from '../store/themeStore.js';
import { BrandMark } from './BrandMark.jsx';
import { Icon } from './Icon.jsx';
import { openMotionStudio } from '../js/motionStudioRoute.js';
import * as motionLayers from '../js/components/motionLayers.js';
import { BetaBadge } from './ui/BetaBadge.jsx';
import { GuidesMenu } from './GuidesMenu.jsx';
import { getTimelineTime } from '../js/timelineClock.js';

// Quiet chrome: no border, no fill until hovered. Labels collapse to icons
// on narrow screens (the aria-label still names them).
const GHOST = `h-ctl px-3 rounded-lg border-0 bg-transparent text-[var(--text-secondary)] text-[13px] font-medium
  flex items-center gap-1.5 cursor-pointer transition-colors duration-[var(--dur-fast)]
  hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:bg-[var(--bg-pressed)] disabled:opacity-50`;
const ICON_BTN = `size-ctl rounded-lg border-0 bg-transparent text-[var(--text-secondary)] grid place-items-center
  cursor-pointer transition-colors duration-[var(--dur-fast)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]`;
const PRIMARY = `h-ctl-lg px-5 rounded-lg border-0 bg-[var(--accent-gradient)] text-[var(--text-on-accent)] text-[14px] font-semibold
  flex items-center gap-2 cursor-pointer shadow-[var(--shadow-glow)] transition-[background-color,transform] duration-[var(--dur-fast)]
  hover:bg-[var(--accent-hover)] active:scale-[0.98] disabled:opacity-60`;

/**
 * PROJECTS (V2.8.0) — every video is its own project, kept on this computer
 * (src/js/projectPersistence.js). "Projects" goes back to the projects home;
 * "New project" does too, where a new video is chosen. Neither loses
 * anything: the open project is saved first, and stays in the library.
 */
function useProjectLoaded() {
  const [loaded, setLoaded] = useState(() => !!appState.isLoaded);
  useEffect(() => subscribe('isLoaded', () => setLoaded(!!appState.isLoaded)), []);
  return loaded;
}

function ProjectNameField() {
  const saved = useProjectsStore((s) => s.openName);
  const [draft, setDraft] = useState(null);
  const value = draft ?? saved ?? '';
  const error = draft !== null && !draft.trim() ? 'Give your project a name.' : null;
  const commit = () => {
    if (draft === null) return;
    if (error) return;
    useProjectsStore.getState().rename(currentProjectId(), draft);
    setDraft(null);
  };
  if (saved === null) return null;
  return (
    <div className="relative min-w-0 max-w-[280px] max-sm:hidden">
      <input
        type="text" id="project-title-input" aria-label="Project name" maxLength={NAME_MAX}
        aria-invalid={!!error} aria-describedby={error ? 'project-title-error' : undefined}
        className={`[field-sizing:content] min-w-[90px] max-w-full h-ctl bg-transparent border rounded-lg text-[var(--text-primary)]
          font-[family-name:var(--font-main)] text-[13px] font-medium px-2 transition-colors duration-[var(--dur-fast)]
          outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-input)]
          ${error ? 'border-[var(--error)]' : 'border-transparent focus:border-[var(--border-color-hover)]'}`}
        value={value}
        title="Rename project"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => { if (error) setDraft(null); else commit(); }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') { setDraft(null); e.currentTarget.blur(); }
        }}
      />
      {error && (
        <span id="project-title-error" role="alert" className="absolute left-2 top-[calc(100%+4px)] whitespace-nowrap text-[11.5px] text-[var(--error)] bg-[var(--bg-raised)] border border-[var(--border-color)] rounded-md px-2 py-1 shadow-[var(--shadow-md)] z-10">
          {error} Leave it empty to keep the old name.
        </span>
      )}
    </div>
  );
}

function ProjectsButton() {
  const loaded = useProjectLoaded();
  const [busy, setBusy] = useState(false);
  if (!loaded) return null;
  return (
    <button
      type="button" id="btn-toolbar-projects" className={GHOST} disabled={busy}
      onClick={() => { setBusy(true); goToProjectsHome(); }}
      aria-label="All projects" title="All projects (your work is saved)"
    >
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></svg>
      <span className="max-md:hidden">Projects</span>
    </button>
  );
}

function NewProjectButton() {
  const loaded = useProjectLoaded();
  const [busy, setBusy] = useState(false);
  if (!loaded) return null;
  return (
    <button
      type="button" id="btn-toolbar-new" className={GHOST} disabled={busy}
      onClick={() => { setBusy(true); goToProjectsHome(); }}
      aria-label="New project" title="Start a new project (this one is saved and stays in your projects)"
    >
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14M5 12h14" /></svg>
      <span className="max-sm:hidden">New project</span>
    </button>
  );
}

export function ThemeButton({ id = 'theme-toggle' }) {
  const theme = useThemeStore((s) => s.theme);
  const toggleTheme = useThemeStore((s) => s.toggleTheme);
  const light = theme === 'light';
  return (
    <button
      type="button" id={id} className={ICON_BTN}
      onClick={() => {
        toggleTheme();
        // Kept in step for anything that still reads it from the editor state.
        updateState({ theme: light ? 'dark' : 'light' }, { recordHistory: false });
      }}
      aria-label={light ? 'Switch to dark mode' : 'Switch to light mode'}
      title={light ? 'Dark mode' : 'Light mode'}
    >
      {light ? (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>
      ) : (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
      )}
    </button>
  );
}

/**
 * MOTION STUDIO (V2.9.33): opens the picked motion on its own page, else the
 * one under the playhead, else the first; with none yet, a new empty one.
 */
function MotionStudioButton() {
  const loaded = useProjectLoaded();
  const open = () => {
    const all = motionLayers.getMotionLayers();
    const now = getTimelineTime();
    const pick = motionLayers.getSelectedMotionLayer()
      || all.find((m) => now >= m.start && now <= m.end)
      || all[0]
      || motionLayers.addBlankMotion();
    openMotionStudio(pick.id);
  };
  return (
    <button type="button" id="btn-toolbar-motion-studio" className={GHOST} disabled={!loaded} onClick={open}
      aria-label="Motion Studio" title="Motion Studio (beta): build and animate motion graphics on their own page">
      <Icon name="studio" size={15} strokeWidth={1.8} />
      <span className="max-md:hidden">Motion Studio</span>
      <BetaBadge className="max-md:hidden" />
    </button>
  );
}

export function Toolbar({ onExportVideo, guides = false, job = false }) {
  return (
    <>
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <div className="flex items-center gap-2 shrink-0 text-[var(--text-primary)]">
          {/* The mark is decorative here: the wordmark beside it already says
              "bhYnd", so a screen reader would hear it twice. */}
          <BrandMark className="h-7 w-7" />
          <span className="font-semibold text-[16px] tracking-[-0.02em]">bhYnd</span>
        </div>

        <span className="h-5 w-px bg-[var(--border-color)] shrink-0 max-sm:hidden" aria-hidden="true" />

        <ProjectsButton />

        <ProjectNameField />
        {/* The smoother copy being made (V2.9.145), on desktop. */}
        {job && <PreviewJob />}
      </div>

      <div className="flex items-center gap-1 shrink-0">
        <MotionStudioButton />

        {/* Composition guides and snapping (V2.9.42), on desktop while a video is open. */}
        {guides && <GuidesMenu inToolbar />}

        <button type="button" id="btn-toolbar-reset" onClick={() => resetStyles()} className={GHOST} aria-label="Reset caption style" title="Reset the caption style to its defaults">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 109-9 9.75 9.75 0 00-6.74 2.74L3 8" /><path d="M3 3v5h5" /></svg>
          <span className="max-md:hidden">Reset style</span>
        </button>

        <NewProjectButton />

        <ThemeButton />

        <span className="h-5 w-px bg-[var(--border-color)] mx-1.5" aria-hidden="true" />

        {/* Phones: the download arrow alone (V2.8.8) — it says what it does; the word comes back from 768px. */}
        <button type="button" id="btn-toolbar-export" onClick={() => onExportVideo?.()} className={`${PRIMARY} max-md:px-3`} aria-label="Export video">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
          <span className="max-md:hidden">Export</span>
        </button>
      </div>
    </>
  );
}
