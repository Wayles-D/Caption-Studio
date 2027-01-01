/**
 * THE APP HOME (V2.8.1) — where bhYnd opens, right after the intro: an app
 * window, not a web page. A sidebar (Home, Projects, Templates; the demo and
 * the theme at its foot), a search bar, and the work:
 *
 *   Home       New project, beside three tiles that start straight into a
 *              feature (the new video opens in that tool), then your recent
 *              projects.
 *   Projects   every project, as cards or a list.
 *   Templates  the caption templates, live; pick one, choose a video, and
 *              it is applied the moment the captions are ready.
 *
 * It covers the editor rather than replacing it (like the intro): the editor
 * underneath is fresh, so opening a project is instant. A video dropped
 * anywhere on it starts a new project. It follows the light/dark theme; the
 * photo tiles are dark pictures in both, with light text on them on purpose.
 *
 * The tiles' photos (public/home/) and the "behind you" cut-out — made by
 * bhYnd's own segmentation, backend/scripts/showcase-cutout.js — are real
 * images with the page's own live text over them, never text painted in.
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useProjectsStore } from '../../store/projectsStore.js';
import { useWorkspaceStore } from '../../store/workspaceStore.js';
import { useThemeStore } from '../../store/themeStore.js';
import { usePwaStore } from '../../store/pwaStore.js';
import { useAuthStore } from '../../store/authStore.js';
import { REAL_ACCOUNTS } from '../../js/auth.js';
import { Popover, PopoverTrigger, PopoverContent } from '../ui/popover.jsx';
import { updateState } from '../../js/state.js';
import { CAPTION_TEMPLATES } from '../../../shared/captionTemplates.js';
import { BrandMark, LiveMark } from '../BrandMark.jsx';
import { TemplateThumb } from '../TemplatesPanel.jsx';
import { isProjectFile, PROJECT_FILE_EXTENSION } from '../../js/projectFile.js';
import { useUserStyles } from '../YourStyles.jsx';
import { styleAsLook } from '../../../shared/userStyles.js';
import { ProjectCollection, SortMenu, LayoutSwitch, sortProjects, useProjectActions } from './ProjectLibrary.jsx';
import { APP_VERSION } from '../../appVersion.js';
import { useUpdateStore } from '../../store/updateStore.js';
import { Icon as LucideIcon } from '../Icon.jsx';

/** The version line's dot: shown while a newer version is waiting (V2.9.19). */
const UpdateDot = () => <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-[var(--warning-color)] shrink-0" />;

const RECENT_COUNT = 12;

// ── Icons ────────────────────────────────────────────────────────────────
const Icon = {
  home: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z" /></svg>,
  projects: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><rect x="3.5" y="5" width="17" height="14" rx="2.5" /><path d="M3.5 9.5h17M9 5v4.5" /></svg>,
  templates: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M5 7h14M8 12h8M10 17h4" /></svg>,
  play: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><rect x="3.5" y="5" width="17" height="14" rx="2.5" /><path d="m10.5 9.5 4 2.5-4 2.5z" fill="currentColor" /></svg>,
  moon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>,
  sun: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>,
  plus: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>,
  install: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="6" y="2.5" width="12" height="19" rx="2.5" /><path d="M12 7v7M9 11.5l3 3 3-3" /></svg>,
  search: <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
};

/**
 * A home photo in two sizes; small screens get the small one. Lazy: they sit
 * under the intro anyway, and an eager image would hold back the page's
 * load event behind the photos.
 */
function Photo({ name, focus, className = '' }) {
  return (
    <img
      src={`/home/${name}.webp`} srcSet={`/home/${name}-760.webp 760w, /home/${name}.webp 1376w`} sizes="(max-width: 900px) 70vw, 30vw"
      width="1376" height="768" alt="" draggable={false} decoding="async" loading="lazy"
      className={`absolute inset-0 w-full h-full object-cover ${className}`} style={{ objectPosition: focus }}
    />
  );
}

// ── The start tiles: a photo, and the feature drawn live over it ─────────
// Sized in container units (cqw), so each layer scales with its tile.

function CaptionsLive() {
  let n = 0;
  const rows = [[['you', 'only', 'get'], 'text-[5cqw] self-start'], [['ONE'], 'text-[16cqw] leading-[0.86] text-[#C8FF3D] self-start'], [['first', 'impression'], 'text-[5cqw] self-end']];
  return (
    <span className="absolute left-[8%] top-[11%] flex flex-col gap-[0.6cqw] font-[Montserrat,sans-serif] font-extrabold text-white [text-shadow:0_2px_14px_rgba(0,0,0,0.5)]">
      {rows.map(([words, cls], r) => (
        <span key={r} className={`flex gap-[1.6cqw] ${cls}`}>
          {words.map((w) => <span key={w} className="bhynd-home-word" style={{ animationDelay: `${150 + (n++) * 200}ms` }}>{w}</span>)}
        </span>
      ))}
    </span>
  );
}

function BehindLive({ focus }) {
  return (
    <>
      {/* Near-black: the sky behind him is pale, and white on it would barely show. */}
      <span className="absolute inset-x-0 top-[8%] flex justify-center overflow-hidden" aria-hidden="true">
        <span className="bhynd-home-behind block font-[Anton,sans-serif] uppercase text-[#141416] leading-none whitespace-nowrap text-[30cqw]">Behind</span>
      </span>
      <img src="/home/behind-subject-760.webp" srcSet="/home/behind-subject-760.webp 760w, /home/behind-subject.webp 1376w" sizes="(max-width: 900px) 70vw, 30vw"
        width="1376" height="768" alt="" draggable={false} decoding="async" loading="lazy" className="absolute inset-0 w-full h-full object-cover" style={{ objectPosition: focus }} />
    </>
  );
}

function PausesLive() {
  const parts = [['clip', 3], ['gap', 1], ['clip', 2], ['gap', 1.4], ['clip', 3.4], ['gap', 0.8], ['clip', 2.2]];
  return (
    <span className="absolute left-[6%] right-[42%] top-[40%] flex h-[11cqw] gap-[0.8cqw] p-[1.6cqw] rounded-[2cqw] bg-black/55 border border-white/10">
      {parts.map(([kind, grow], i) => (kind === 'clip'
        ? <span key={i} className="rounded-[1cqw] bg-[#5B6CF0]" style={{ flexGrow: grow, flexBasis: 0 }} />
        : <span key={i} className="bhynd-home-close rounded-[1cqw] border border-dashed border-white/40" style={{ flexGrow: grow, flexBasis: 0, animationDelay: `${600 + i * 90}ms` }} />))}
    </span>
  );
}

/** Three pictures standing in a room, sliding in one after another. */
function StoryLive() {
  return (
    <span className="absolute inset-0 bg-[linear-gradient(180deg,#d3d7dc,#f7f8f9_62%,#dfe2e6_62.5%,#cfd3d8)] [perspective:60cqw]" aria-hidden="true">
      {[['sound', 8, 0], ['behind', 36, 160], ['edit', 64, 320]].map(([photo, left, delay]) => (
        <span key={photo} className="bhynd-home-word absolute top-[16%] w-[30%] h-[46%]" style={{ left: `${left}%`, animationDelay: `${delay}ms` }}>
          <span className="absolute inset-0 overflow-hidden rounded-[0.6cqw] shadow-[0_2cqw_4cqw_rgba(0,0,0,0.28)] [transform:rotateY(24deg)]"><Photo name={photo} focus="60% 40%" /></span>
        </span>
      ))}
    </span>
  );
}

/** Three photos at different depths, and a camera that never stops coming towards them. */
function FlyLive() {
  return (
    <span className="absolute inset-0 bg-[#FF6B4A] bhynd-home-sky [perspective:50cqw] overflow-hidden" aria-hidden="true">
      {['bike', 'flamingo', 'fruit'].map((photo, i) => (
        <img key={photo} src={`/home/fly-${photo}.webp`} width="360" height="450" alt="" draggable={false} decoding="async" loading="lazy"
          className="bhynd-home-fly absolute left-1/2 top-[36%] w-[34%] h-auto rounded-[1.6cqw] shadow-[0_2cqw_6cqw_rgba(0,0,0,0.3)]" style={{ '--side': i % 2 ? '62%' : '-62%', animationDelay: `${-2 * i}s` }} />
      ))}
    </span>
  );
}

const START_TILES = [
  { key: 'fly', title: 'Flying camera', line: 'Pick your photos. It flies from one to the next', blank: 'fly', focus: '50% 50%', Live: FlyLive },
  { key: 'story', title: 'Story from a script', line: 'Paste your words, add pictures. No video needed', blank: 'story', focus: '50% 50%', Live: StoryLive },
  { key: 'captions', title: 'Auto captions', line: 'Captioned word by word, then pick a look', tool: 'caption-templates', photo: 'sound', focus: '70% 45%', Live: CaptionsLive },
  { key: 'behind', title: 'Text behind you', line: 'Click yourself; your title goes behind', tool: 'objects', photo: 'behind', focus: '56% 30%', Live: BehindLive },
  { key: 'pauses', title: 'Remove pauses', line: 'Silences cut out in one pass', tool: 'silence', photo: 'edit', focus: '72% 50%', Live: PausesLive }
];

function StartTile({ tile, onStart }) {
  // The live layer replays each time the tile is hovered or focused.
  const [round, setRound] = useState(0);
  const { Live } = tile;
  return (
    <button
      type="button" data-start-tile={tile.key} onClick={() => onStart(tile.blank ? { blank: tile.blank } : { tool: tile.tool })}
      onPointerEnter={() => setRound((r) => r + 1)} onFocus={() => setRound((r) => r + 1)}
      aria-label={tile.blank ? `${tile.title}: ${tile.line}` : `${tile.title}: choose a video to start`}
      className="group @container relative h-full min-h-[200px] p-0 border-0 rounded-2xl overflow-hidden cursor-pointer text-left bg-[#0B0B0D]
        focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-color)] max-md:w-[78vw] max-md:shrink-0 max-md:snap-start"
    >
      <span className="absolute inset-0 transition-transform duration-700 ease-[cubic-bezier(0.2,0.7,0.2,1)] group-hover:scale-[1.04]">
        {tile.photo && <Photo name={tile.photo} focus={tile.focus} />}
        <Live key={round} focus={tile.focus} />
      </span>
      {/* Always over a photo: light text on a dark fade, in both themes. */}
      <span className="absolute inset-x-0 bottom-0 h-3/5 bg-gradient-to-t from-black/85 via-black/45 to-transparent" />
      <span className="absolute inset-x-0 bottom-0 p-4 flex items-end justify-between gap-3">
        <span className="flex flex-col gap-0.5 min-w-0">
          <span className="text-[15px] font-semibold text-white">{tile.title}</span>
          <span className="text-[12px] leading-snug text-white/70 line-clamp-2">{tile.line}</span>
        </span>
        <span className="shrink-0 h-8 w-8 rounded-full bg-white text-black grid place-items-center opacity-0 translate-y-1 transition-all duration-300 group-hover:opacity-100 group-hover:translate-y-0 group-focus-visible:opacity-100">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
        </span>
      </span>
    </button>
  );
}

function NewProjectCard({ onNew }) {
  return (
    <button
      type="button" id="btn-home-new" onClick={() => onNew()}
      className="group relative overflow-hidden flex flex-col items-start justify-between gap-6 min-h-[200px] p-5 rounded-2xl border-0 cursor-pointer text-left
        bg-[var(--accent-color)] text-[var(--text-on-accent)] transition-[transform,box-shadow] duration-300 hover:shadow-[var(--shadow-lg)] active:scale-[0.99]
        focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-color)] max-md:min-h-[132px] max-md:flex-row max-md:items-center max-md:justify-start"
    >
      {/* The mark, alive, in the card's own ink: it flips with the theme. */}
      <LiveMark className="absolute right-[-14%] top-1/2 -translate-y-1/2 h-[150%] w-auto opacity-[0.16] pointer-events-none" />
      <span className="relative h-12 w-12 rounded-xl bg-[var(--text-on-accent)] text-[var(--accent-color)] grid place-items-center transition-transform duration-300 group-hover:rotate-90">{Icon.plus}</span>
      <span className="relative flex flex-col gap-1">
        <span className="text-[19px] font-semibold tracking-[-0.02em]">New project</span>
        <span className="text-[13px] opacity-70">Choose a video<span className="[@media(pointer:coarse)]:hidden">, or drop one anywhere here</span></span>
      </span>
    </button>
  );
}

function SidebarItem({ icon, label, active, onClick, id }) {
  return (
    <button
      type="button" id={id} onClick={onClick} aria-current={active ? 'page' : undefined}
      className={`w-full h-10 px-3 rounded-lg border-0 flex items-center gap-3 text-[13.5px] font-medium cursor-pointer transition-colors duration-150
        ${active ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]' : 'bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'}`}
    >
      <span className={active ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'}>{icon}</span>{label}
    </button>
  );
}

function ThemeItem({ compact = false }) {
  const theme = useThemeStore((s) => s.theme);
  const toggleTheme = useThemeStore((s) => s.toggleTheme);
  const light = theme === 'light';
  const flip = () => { toggleTheme(); updateState({ theme: light ? 'dark' : 'light' }, { recordHistory: false }); };
  if (compact) {
    return (
      <button type="button" id="home-theme-toggle-compact" onClick={flip} aria-label={light ? 'Switch to dark mode' : 'Switch to light mode'}
        className="h-9 w-9 rounded-lg border-0 bg-transparent text-[var(--text-secondary)] grid place-items-center cursor-pointer hover:bg-[var(--bg-hover)]">
        {light ? Icon.moon : Icon.sun}
      </button>
    );
  }
  return <SidebarItem id="home-theme-toggle" icon={light ? Icon.moon : Icon.sun} label={light ? 'Dark mode' : 'Light mode'} onClick={flip} />;
}

// ── Your account (V2.8.8) ─────────────────────────────────────────────────
const initialsOf = (name) => String(name || '?').trim().split(/s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';

function Avatar({ user, size = 32 }) {
  return (
    <span className="shrink-0 grid place-items-center rounded-full bg-[var(--accent-color)] text-[var(--text-on-accent)] font-semibold" style={{ width: size, height: size, fontSize: size * 0.4 }} aria-hidden="true">
      {initialsOf(user.name)}
    </span>
  );
}

/** Who is signed in — name, @username, plan — and Log out. The sidebar's foot, or the phone's top bar. */
/** The account menu's version row, and — while a newer version waits — how to get it. */
function AccountVersion() {
  const available = useUpdateStore((st) => st.available);
  const latest = useUpdateStore((st) => st.latest);
  return (
    <>
      <div className="flex items-center justify-between px-2 pb-2 text-[12px] text-[var(--text-secondary)]">
        <span>Version</span>
        <span className={`inline-flex items-center gap-1.5 font-mono text-[11.5px] ${available ? 'text-[var(--warning-color)] font-semibold' : 'text-[var(--text-primary)]'}`} id="account-version">
          {available && <UpdateDot />}v{APP_VERSION}
        </span>
      </div>
      {available && (
        <div id="account-update" className="mx-2 mb-2 p-2 rounded-lg bg-[var(--warning-wash)] flex items-center gap-2">
          <span className="text-[var(--warning-color)] shrink-0"><LucideIcon name="alert" size={15} /></span>
          <span className="flex-1 min-w-0 text-[12px] leading-snug text-[var(--text-primary)]">
            {latest ? <>Version <span className="font-mono">{latest}</span> is ready</> : 'A new version is ready'}
          </span>
          <button type="button" id="account-update-now" onClick={() => useUpdateStore.getState().update()}
            className="shrink-0 h-ctl-sm px-3.5 rounded-lg border-0 bg-[var(--accent-color)] text-[var(--text-on-accent)] text-[13px] font-semibold cursor-pointer hover:bg-[var(--accent-hover)]">
            Update
          </button>
        </div>
      )}
    </>
  );
}

/** The sidebar's version; while a newer one waits, a button that updates to it. */
function SidebarVersion() {
  const available = useUpdateStore((st) => st.available);
  const latest = useUpdateStore((st) => st.latest);
  if (!available) {
    return <p className="m-0 mt-auto px-2 pb-2 text-[11px] text-[var(--text-muted)] font-mono" id="sidebar-version">bhYnd v{APP_VERSION}</p>;
  }
  return (
    <button type="button" id="sidebar-update" onClick={() => useUpdateStore.getState().update()}
      title="Update bhYnd — your work is saved first"
      className="mt-auto mx-1 mb-2 p-2 rounded-lg border-0 bg-[var(--warning-wash)] text-left cursor-pointer flex flex-col gap-0.5 hover:brightness-110">
      <span className="inline-flex items-center gap-1.5 text-[11px] font-mono font-semibold text-[var(--warning-color)]" id="sidebar-version">
        <UpdateDot />bhYnd v{APP_VERSION}
      </span>
      <span className="text-[12px] font-semibold text-[var(--text-primary)]">
        {latest ? <>Update to <span className="font-mono">v{latest}</span></> : 'Update available'}
      </span>
    </button>
  );
}

function AccountMenu({ compact = false }) {
  const user = useAuthStore((s) => s.user);
  const signOut = useAuthStore((s) => s.signOut);
  const updateWaiting = useUpdateStore((st) => st.available);
  if (!user) return null;
  // A newer version waiting: a dot on the avatar says to look inside (V2.9.19).
  const avatar = (size) => (
    <span className="relative inline-grid shrink-0">
      <Avatar user={user} size={size} />
      {updateWaiting && <span id="account-update-dot" aria-hidden="true" className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[var(--warning-color)] ring-2 ring-[var(--bg-sidebar)]" />}
    </span>
  );
  return (
    <Popover>
      <PopoverTrigger asChild>
        {compact ? (
          <button type="button" id="account-button" aria-label={`Account: ${user.name}${updateWaiting ? ' (an update is ready)' : ''}`} className="h-9 w-9 grid place-items-center rounded-full border-0 bg-transparent cursor-pointer p-0">
            {avatar(30)}
          </button>
        ) : (
          <button type="button" id="account-button" className="w-full flex items-center gap-2.5 p-2 rounded-lg border-0 bg-transparent text-left cursor-pointer hover:bg-[var(--bg-hover)]">
            {avatar(undefined)}
            <span className="min-w-0 flex flex-col">
              <span className="truncate text-[13.5px] font-medium text-[var(--text-primary)]">{user.name}</span>
              <span className="truncate text-[12px] text-[var(--text-muted)]">{REAL_ACCOUNTS ? user.email : `@${user.username}`}</span>
            </span>
          </button>
        )}
      </PopoverTrigger>
      <PopoverContent align={compact ? 'end' : 'start'} side={compact ? 'bottom' : 'top'} className="w-[240px] p-2" id="account-menu">
        <div className="flex items-center gap-2.5 p-2">
          <Avatar user={user} size={36} />
          <span className="min-w-0 flex flex-col">
            <span className="truncate text-[13.5px] font-semibold text-[var(--text-primary)]">{user.name}</span>
            {!REAL_ACCOUNTS && <span className="truncate text-[12px] text-[var(--text-secondary)]">@{user.username}</span>}
            <span className="truncate text-[12px] text-[var(--text-muted)]">{user.email}</span>
          </span>
        </div>
        <div className="flex items-center justify-between px-2 pb-2 text-[12px] text-[var(--text-secondary)]">
          <span>Plan</span>
          <span className="px-2 py-0.5 rounded-full border border-[var(--border-color)] font-semibold text-[var(--text-primary)]" id="account-plan">{user.plan}</span>
        </div>
        {/* Which bhYnd this is (V2.9.12) — the warning colour while a newer one waits (V2.9.19). */}
        <AccountVersion />
        <div className="h-px bg-[var(--border-color)] mx-1 mb-1" />
        <button type="button" id="account-logout" onClick={signOut}
          className="w-full h-9 px-2 rounded-lg border-0 bg-transparent text-left text-[13px] font-medium text-[var(--text-primary)] cursor-pointer hover:bg-[var(--bg-hover)]">
          Log out
        </button>
      </PopoverContent>
    </Popover>
  );
}

function SectionHeader({ title, count, children }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
      <h2 className="m-0 flex items-baseline gap-2.5 text-[16px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
        {title}{count != null && <span className="text-[13px] font-normal text-[var(--text-muted)] tabular-nums" id="projects-count">{count}</span>}
      </h2>
      <div className="flex items-center gap-2">{children}</div>
    </div>
  );
}

// Sidebar (tablet and up) or tab bar (phone): only one is ever on the page,
// so each control exists once — not twice with one hidden.
const WIDE = '(min-width: 768px)';
const subscribeWide = (cb) => { const m = window.matchMedia(WIDE); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb); };
const useWide = () => useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE).matches, () => true);

/** One look on the home's Templates page: it plays, and starts a new video in it. */
function HomeLookTile({ look, onUse, data }) {
  return (
    <button type="button" {...data} onClick={onUse}
      className="group flex flex-col gap-3 p-2.5 pb-3.5 rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] text-left cursor-pointer transition-[border-color,transform] duration-200 hover:border-[var(--border-color-hover)] hover:-translate-y-0.5">
      <TemplateThumb template={look} height={150} />
      <span className="flex flex-col gap-1 px-1">
        <span className="flex items-center justify-between gap-2 text-[14px] font-semibold text-[var(--text-primary)]">
          <span className="truncate">{look.label}</span>
          <span className="inline-flex items-center gap-0.5 shrink-0 text-[12px] font-medium text-[var(--text-secondary)] opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity">Use with a video<LucideIcon name="chevron-right" size={14} /></span>
        </span>
        <span className="text-[12.5px] leading-snug text-[var(--text-secondary)]">{look.description}</span>
      </span>
    </button>
  );
}

export function AppHome({ ready, onNewProject, onFilesDropped, onOpen, onDemo }) {
  const myStyles = useUserStyles();
  const projects = useProjectsStore((s) => s.projects);
  const loaded = useProjectsStore((s) => s.loaded);
  const sort = useWorkspaceStore((s) => s.homeSort) || 'recent';
  const setSort = useWorkspaceStore((s) => s.setHomeSort);
  const layout = useWorkspaceStore((s) => s.homeLayout) || 'grid';
  const setLayout = useWorkspaceStore((s) => s.setHomeLayout);
  const [view, setView] = useState('home');
  const [query, setQuery] = useState('');
  const [dragging, setDragging] = useState(false);
  const { actions, ui } = useProjectActions(onOpen);
  const canInstall = !!usePwaStore((s) => s.installEvent);
  const install = usePwaStore((s) => s.install);
  const wide = useWide();

  // The library is read from this computer's storage once, on arrival;
  // everything after goes through the store.
  useEffect(() => { useProjectsStore.getState().load({ purgeTrashed: true }); }, []);

  const q = query.trim().toLowerCase();
  const shown = useMemo(() => sortProjects(projects.filter((p) => !q || p.name.toLowerCase().includes(q)), sort), [projects, q, sort]);
  const searching = !!q;
  const empty = loaded && projects.length === 0;

  const controls = (
    <>
      {/* A project saved as a file elsewhere (V2.9.129). Any file can be picked: phones grey out an extension they do not know. */}
      <label className="h-ctl px-3 rounded-lg text-[13px] font-medium text-[var(--text-secondary)] flex items-center whitespace-nowrap cursor-pointer hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] focus-within:outline-2 focus-within:outline-[var(--accent-color)]">
        Open a file
        <input type="file" id="open-project-file" className="sr-only" aria-label={`Open a project file (${PROJECT_FILE_EXTENSION})`}
          onChange={(e) => { const [file] = e.target.files; e.target.value = ''; actions.onOpenFile(file); }} />
      </label>
      {!empty && <SortMenu sort={sort} onSort={setSort} />}
      {!empty && <LayoutSwitch layout={layout} onLayout={setLayout} />}
    </>
  );
  const noMatch = <p className="m-0 py-12 text-center text-[13.5px] text-[var(--text-secondary)]">No projects match “{query.trim()}”.</p>;
  const emptyNote = (
    <div id="projects-empty" className="flex flex-col items-center text-center gap-2 py-14 rounded-2xl border border-dashed border-[var(--border-color-hover)]">
      <span className="text-[14px] font-medium text-[var(--text-primary)]">No projects yet</span>
      <span className="text-[13px] text-[var(--text-secondary)] max-w-[360px]">Start one above. Every video you open becomes a project here, saved on this device as you edit.</span>
    </div>
  );
  const skeleton = (
    <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(156px, 1fr))' }} aria-hidden="true">
      {[0, 1, 2, 3, 4].map((k) => <span key={k} className="aspect-[9/12] rounded-xl bg-[var(--bg-card)] animate-pulse" />)}
    </div>
  );
  const enter = (delay) => (ready ? { className: 'bhynd-home-rise', style: { animationDelay: `${delay}ms` } } : { className: 'opacity-0' });

  const homeView = (
    <>
      {!searching && (
        <section aria-label="Start" {...enter(0)} className={`${enter(0).className} mb-10`}>
          <div className="grid gap-4 md:grid-cols-3 2xl:grid-cols-[1.15fr_1fr_1fr_1fr_1fr_1fr] max-md:flex max-md:flex-col">
            <NewProjectCard onNew={onNewProject} />
            <div className="contents max-md:flex max-md:gap-3 max-md:overflow-x-auto max-md:snap-x max-md:snap-mandatory max-md:-mx-4 max-md:px-4 max-md:pb-1 max-md:[scrollbar-width:none]">
              {START_TILES.map((t) => <StartTile key={t.key} tile={t} onStart={onNewProject} />)}
            </div>
          </div>
        </section>
      )}
      <section aria-label={searching ? 'Search results' : 'Recent projects'} {...enter(90)} className={enter(90).className}>
        <SectionHeader title={searching ? 'Search results' : 'Recent projects'}>
          {!searching && projects.length > RECENT_COUNT && (
            <button type="button" onClick={() => setView('projects')} className="h-ctl px-3 rounded-lg border-0 bg-transparent text-[13px] font-medium text-[var(--text-secondary)] cursor-pointer hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]">View all</button>
          )}
          {controls}
        </SectionHeader>
        {!loaded ? skeleton : empty ? emptyNote : shown.length === 0 ? noMatch
          : <ProjectCollection projects={searching ? shown : shown.slice(0, RECENT_COUNT)} layout={layout} actions={actions} />}
      </section>
    </>
  );

  const projectsView = (
    <section aria-label="All projects">
      <SectionHeader title="Projects" count={loaded ? projects.length : null}>{controls}</SectionHeader>
      {!loaded ? skeleton : empty ? emptyNote : shown.length === 0 ? noMatch : (
        <ProjectCollection
          projects={shown} layout={layout} actions={actions}
          newTile={!searching && (
            <button type="button" id="tile-new-project" onClick={() => onNewProject()} aria-label="New project"
              className="group flex flex-col items-center justify-center gap-2 aspect-[9/12] rounded-xl border border-dashed border-[var(--border-color-hover)] bg-transparent text-[var(--text-secondary)] cursor-pointer hover:border-[var(--text-secondary)] hover:text-[var(--text-primary)]">
              <span className="transition-transform duration-300 group-hover:rotate-90">{Icon.plus}</span>
              <span className="text-[12.5px] font-medium">New project</span>
            </button>
          )}
        />
      )}
    </section>
  );

  const lookGrid = (looks, intentOf, data) => (
    <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 240px), 1fr))' }}>
      {looks.map((t) => <HomeLookTile key={t.id} look={t} onUse={() => onNewProject(intentOf(t))} data={{ [data]: t.id }} />)}
    </div>
  );
  const templatesView = (
    <>
      {/* YOUR STYLES (V2.9.59): start a new video in one of your own looks. */}
      {myStyles.length > 0 && (
        <section aria-label="Your styles" className="mb-10" id="home-my-styles">
          <SectionHeader title="Your styles" />
          <p className="m-0 -mt-2 mb-5 text-[13px] text-[var(--text-secondary)] max-w-[560px]">Your own looks. Pick one, then choose a video: it opens already dressed in it.</p>
          {lookGrid(myStyles.map(styleAsLook), (t) => ({ myStyle: t.id }), 'data-home-my-style')}
        </section>
      )}
      <section aria-label="Caption templates">
        <SectionHeader title="Caption templates" />
        <p className="m-0 -mt-2 mb-5 text-[13px] text-[var(--text-secondary)] max-w-[560px]">Pick a look, then choose a video. It is applied to every caption the moment your captions are ready, and you can change anything after.</p>
        {lookGrid(CAPTION_TEMPLATES, (t) => ({ template: t.id }), 'data-home-template')}
      </section>
    </>
  );

  const NAV = [['home', 'Home', Icon.home], ['projects', 'Projects', Icon.projects], ['templates', 'Templates', Icon.templates]];
  return (
    <div
      id="projects-home"
      className="bhynd-home fixed inset-0 z-[150] flex bg-[var(--bg-app)] text-[var(--text-primary)] font-[family-name:var(--font-main)] antialiased"
      onDragOver={(e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={(e) => { if (!e.relatedTarget) setDragging(false); }}
      onDrop={(e) => { e.preventDefault(); setDragging(false); const files = [...e.dataTransfer.files]; if (isProjectFile(files[0])) actions.onOpenFile(files[0]); else if (files.length) onFilesDropped(files); }}
    >
      {/* SIDEBAR (tablet and up) */}
      {wide && <aside className="w-[232px] shrink-0 flex flex-col gap-1 p-3 border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)]">
        <div className="flex items-center gap-2 h-12 px-2 mb-3 text-[var(--text-primary)]">
          <BrandMark className="h-7 w-7" />
          <span className="font-semibold text-[16px] tracking-[-0.02em]">bhYnd</span>
        </div>
        <nav aria-label="Home sections" className="flex flex-col gap-0.5">
          {NAV.map(([key, label, icon]) => <SidebarItem key={key} id={`home-nav-${key}`} icon={icon} label={label} active={view === key} onClick={() => setView(key)} />)}
        </nav>
        {/* The version, quietly, just above the divider — where editors keep it (V2.9.12);
            while a newer one waits, it says so and updates from there (V2.9.19). */}
        <SidebarVersion />
        <div className="flex flex-col gap-0.5 pt-3 border-t border-[var(--border-subtle)]">
          {canInstall && <SidebarItem id="btn-install-app" icon={Icon.install} label="Install app" onClick={install} />}
          <SidebarItem id="btn-use-demo" icon={Icon.play} label="Try Demo Video" onClick={onDemo} />
          <ThemeItem />
          <div className="mt-2 pt-2 border-t border-[var(--border-subtle)]"><AccountMenu /></div>
        </div>
      </aside>}

      <div className="flex-1 min-w-0 flex flex-col">
        {/* TOP BAR */}
        <header className="h-16 shrink-0 flex items-center gap-3 px-4 md:px-8 border-b border-[var(--border-subtle)]">
          {!wide && <span className="flex items-center gap-2 mr-1"><BrandMark className="h-7 w-7" /></span>}
          <div className="relative flex-1 max-w-[440px]">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none">{Icon.search}</span>
            <input
              type="search" id="projects-search" value={query} onChange={(e) => setQuery(e.target.value)}
              placeholder="Search projects" aria-label="Search projects"
              className="w-full h-10 pl-9 pr-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-color)] text-[13.5px] text-[var(--text-primary)]
                placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--border-color-hover)] transition-colors"
            />
          </div>
          {!wide && <span className="ml-auto flex items-center gap-1">
            {canInstall && (
              <button type="button" id="btn-install-app-compact" onClick={install}
                className="h-ctl px-3.5 rounded-lg border-0 bg-[var(--bg-hover)] text-[var(--text-primary)] text-[13px] font-semibold cursor-pointer">Install</button>
            )}
            <ThemeItem compact />
            <AccountMenu compact />
          </span>}
        </header>

        {/* THE WORK */}
        <main className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-4 md:px-8 pt-6 md:pt-8 pb-28 md:pb-12">
          <div className="max-w-[1280px] mx-auto">
            {searching && view === 'templates' ? projectsView : view === 'projects' ? projectsView : view === 'templates' ? templatesView : homeView}
          </div>
        </main>
      </div>

      {/* PHONE: the sections as a tab bar */}
      {!wide && <nav aria-label="Home sections" className="fixed inset-x-0 bottom-0 z-20 flex border-t border-[var(--border-subtle)] bg-[var(--bg-toolbar)] backdrop-blur-xl pb-[env(safe-area-inset-bottom,0px)]">
        {[...NAV, ['demo', 'Try Demo Video', Icon.play]].map(([key, label, icon]) => (
          <button key={key} type="button" id={key === 'demo' ? 'btn-use-demo' : undefined} onClick={() => (key === 'demo' ? onDemo() : setView(key))} aria-current={view === key ? 'page' : undefined}
            className={`flex-1 h-16 flex flex-col items-center justify-center gap-1 border-0 bg-transparent text-[12px] font-medium cursor-pointer
              ${view === key ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'}`}>
            {icon}<span className="whitespace-nowrap">{label}</span>
          </button>
        ))}
      </nav>}

      {dragging && (
        <div className="fixed inset-0 z-30 grid place-items-center backdrop-blur-sm pointer-events-none" style={{ background: 'color-mix(in srgb, var(--bg-app) 82%, transparent)' }}>
          <div className="flex flex-col items-center gap-3 px-12 py-10 rounded-2xl border-2 border-dashed border-[var(--text-secondary)] text-[var(--text-primary)]">
            {Icon.plus}
            <span className="text-[16px] font-medium">Drop to start a new project</span>
          </div>
        </div>
      )}
      {ui}
    </div>
  );
}
