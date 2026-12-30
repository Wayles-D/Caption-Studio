/**
 * Left Sidebar: Caption Inspector accordion (Typography, Style & Colors,
 * Animation Mode, Position & Spacing, AI Keywords, Keyword Style).
 *
 * React port of the vanilla src/js/components/sidebarInspector.js (see the
 * migration plan's Stage 2) — but unlike Toolbar.jsx/RightInspector.jsx,
 * this component does NOT reimplement the slider/radio/select wiring logic
 * in React. Those controls are individually wired by initSidebarInspector()
 * via plain document.getElementById() lookups and a single
 * subscribe('*', ...) resync — logic that's already independent of how the
 * DOM nodes got there. Reimplementing all of it as controlled React state
 * would be a large rewrite of delicate, already-correct code for zero
 * behavioral benefit. Instead, this component renders the exact same markup
 * (converted 1:1 to JSX — same ids, structure) that used to live directly in
 * index.html, then calls the existing initSidebarInspector() once after
 * mount so it finds the same DOM nodes at the same ids it always has.
 * numericControl.js is untouched apart from its own Tailwind class-string
 * updates (Stage 5).
 *
 * Radios/checkboxes/selects here are intentionally uncontrolled
 * (defaultChecked/defaultValue) — initSidebarInspector()'s own
 * syncSidebarUI() owns their live value going forward, the same
 * ownership split Toolbar.jsx already uses for its project-title-input.
 *
 * Stage 5 (Tailwind styling): the accordion's collapse/expand is still
 * driven by sidebarInspector.js toggling a literal `collapsed` class on
 * the `.accordion-item` (now also carrying Tailwind's `group` marker) —
 * `group-[.collapsed]:` variants on the chevron/body react to that same
 * class instead of a hand-written `.accordion-item.collapsed .foo` rule.
 * Preset buttons follow the same pattern via `[&.active]:` for their
 * JS-toggled `active` class.
 *
 * COLOR CONTROLS are the one exception to "don't reimplement in React":
 * the previous hand-rolled vanilla color-picker popover (src/js/components/
 * colorPicker.js + src/js/utils/clickOutside.js, now deleted) had a
 * persistent history of outside-click/Cancel reliability bugs rooted in its
 * own hand-written document-listener dismissal logic and its lack of any
 * temporary-vs-committed value distinction. It's been replaced with
 * <ColorPickerField> — a real React component built on @radix-ui/react-popover
 * (the same battle-tested primitive shadcn/ui's own Popover wraps) and
 * react-colorful (the engine behind the actual shadcn-registry color-picker
 * components, e.g. Kibo UI's) for real HEX/RGB/HSL/alpha editing. Each
 * instance reads its committed value directly from useEditorStore and writes
 * back through the same updateState() this file's other controls already
 * use — no second color-state system.
 */
import { useEffect, useState } from 'react';
import { initSidebarInspector } from '../js/components/sidebarInspector.js';
import { BADGE_BASE_CLASSES } from '../js/components/numericControl.js';
import { getFallbackColorFor, getCurrentProfile } from '../js/utils/colorFallbacks.js';
import { CREATOR_PROFILES } from '../../shared/captionConfig.js';
import { useEditorStore } from '../store/editorStore.js';
import { updateState } from '../js/state.js';
import { ToggleSwitch } from './ToggleSwitch.jsx';
import { HoverSelect } from './HoverSelect.jsx';
import { EASING_GROUPS, easingLabel } from '../../shared/motion/easing.js';
import { CaptionProfiles } from './CaptionProfiles.jsx';
import { Caption3DCard } from './Caption3DCard.jsx';
import { CaptionBehindCard } from './CaptionBehindCard.jsx';
import { CaptionLayoutCard } from './CaptionLayoutCard.jsx';
import { CaptionBasicCard } from './CaptionBasicCard.jsx';
import { CaptionCurveCard } from './CaptionCurveCard.jsx';
import { previewState, committedValue } from '../js/hoverPreview.js';
import { setBuildUpLines } from '../js/components/captionEvents.js';

const WEIGHT_CHOICES = [
  { value: '', label: 'Preset Default' },
  { value: '400', label: 'Regular (400)' },
  { value: '600', label: 'Semi-Bold (600)' },
  { value: '700', label: 'Bold (700)' },
  { value: '800', label: 'Extra-Bold (800)' },
  { value: '900', label: 'Black (900)' }
];
import { ColorPickerField } from './ColorPickerField.jsx';
import { SELECT } from './LayerInspectorControls.jsx';

// Which color fields have a genuine, pre-existing global opacity concept to
// bridge the picker's alpha slider to (see ColorPickerField.jsx's own doc
// comment) — activeWordColor/inactiveWordColor deliberately share the SAME
// textOpacity field, exactly like the sidebar's own "Text Opacity" slider
// already applies to both; outlineColor and (individual-mode) shadowColor
// have no opacity field in the existing architecture at all, so they're
// simply absent from this map rather than inventing one.
const FIELD_OPACITY_MAP = {
  activeWordColor: { field: 'textOpacity', label: 'Text Opacity (shared)' },
  inactiveWordColor: { field: 'textOpacity', label: 'Text Opacity (shared)' },
  backgroundColor: { field: 'backgroundOpacity', label: 'Background Opacity' },
  unifiedShadowColor: { field: 'unifiedShadowOpacity', label: 'Shadow Opacity' },
  keywordColor: { field: 'keywordOpacity', label: 'Keyword Opacity' }
};

/**
 * One <ColorPickerField> wired to a specific appState color field —
 * resolves its committed value (with preset fallback), its matching opacity
 * field (if any per FIELD_OPACITY_MAP), single-open-at-a-time coordination,
 * and writes live changes back through updateState exactly like every other
 * control in this sidebar.
 */
function SidebarColorField({ fieldKey, label, openField, setOpenField }) {
  const committed = useEditorStore((s) => s[fieldKey]);
  const opacityMapping = FIELD_OPACITY_MAP[fieldKey];
  const opacityValue = useEditorStore((s) => (opacityMapping ? s[opacityMapping.field] : null));

  const resolvedHex = committed || getFallbackColorFor(fieldKey);

  return (
    <ColorPickerField
      triggerId={`color-${fieldKey}`}
      label={label}
      value={resolvedHex}
      opacity={opacityMapping ? (opacityValue ?? 100) : null}
      opacityLabel={opacityMapping?.label}
      open={openField === fieldKey}
      onOpenChange={(isOpen) => setOpenField(isOpen ? fieldKey : null)}
      onChange={(hex6, opacity) => {
        const updates = { [fieldKey]: hex6 };
        if (opacityMapping && opacity !== null) updates[opacityMapping.field] = opacity;
        updateState(updates, { recordHistory: false });
      }}
    />
  );
}

// Base intentionally omits border-color/background — those are mutually
// exclusive with PRESET_BTN_ACTIVE below (active vs. inactive), never both
// present on the same element at once. Two same-specificity utility classes
// setting the SAME property (e.g. `border-[var(--border-color)]` always on,
// `border-[var(--accent-color)]` added when active) resolve by whichever
// happens to land later in Tailwind's GENERATED stylesheet, not by which
// one appears later in this className string — a real, silent bug this
// exact shape produced (the active border rendered as if it were never
// applied). Keeping them mutually exclusive sidesteps the ambiguity
// entirely instead of depending on generation order.
// Each tile PREVIEWS a caption look (white, yellow, chrome text...), so it
// sits on a fixed video-dark backdrop in both colour modes, on purpose — on a
// light tile the white presets vanished.
// The tile's name underneath is in the theme's own colours (V2.9.33).
const PRESET_BTN_BASE = `preset-btn group flex flex-col gap-1.5 p-0 bg-transparent border-0 cursor-pointer text-left outline-none`;
const PRESET_SWATCH = `flex items-center justify-center h-11 px-2 rounded-[var(--radius-sm)] bg-[#0E0E11] border transition-[border-color,box-shadow] duration-200`;
const PRESET_BTN_INACTIVE = 'border-[var(--border-color)] group-hover:border-[#5A5A64] group-focus-visible:border-[var(--accent-color)]';
const PRESET_BTN_ACTIVE = 'border-[#0E0E11] shadow-[0_0_0_2px_var(--bg-sidebar),0_0_0_3.5px_var(--accent-color)]';

// One entry per Preset Profile button — driving these from `currentPreset`
// (Zustand) instead of a manually-toggled `.active` class is what makes
// "one state, many DOM effects" reliable here: React just re-renders
// whichever button matches, no imperative sync function to keep in step
// with every place this value can change (a plain click, OR the Rolling
// Stack auto-switch below — see handleCaptionModeChange).
const PRESET_BUTTONS = [
  // label: the name under the tile; sample: the words previewed on it, in the look.
  { key: 'bold-yellow', label: 'Yellow', sample: 'SAY IT LOUD', labelClassName: "text-[#FEF08A] font-extrabold [text-shadow:0_0_4px_#000]" },
  { key: 'caps-white', label: 'White', sample: 'SAY IT LOUD', labelClassName: 'text-white font-extrabold [text-shadow:0_0_4px_#000]' },
  { key: 'bg-black', label: 'Boxed', sample: 'Say it loud', labelClassName: 'text-white font-bold bg-black px-1.5 py-0.5 rounded-sm' },
  { key: 'signature-v1', label: 'Wayles', sample: 'Say it loud', labelClassName: "text-[#FFD60A] [font-family:Poppins,sans-serif] [text-shadow:1px_1px_3px_rgba(0,0,0,0.6)]" },
  { key: 'wayles-poppins', label: 'Poppins', sample: 'Say it loud', labelClassName: "text-white [font-family:Poppins,sans-serif] font-bold [text-shadow:1px_1px_3px_rgba(0,0,0,0.6)]" },
  { key: 'wayles-pen', label: 'Pen', sample: 'Say it loud', labelClassName: "text-white [font-family:'PP_Editorial_New',serif] italic [text-shadow:1px_1px_3px_rgba(0,0,0,0.6)]" },
  { key: 'poppins-editorial', label: 'Editorial', sample: 'Say it loud', labelClassName: "text-white [font-family:Poppins,sans-serif] font-bold [text-shadow:1px_1px_3px_rgba(0,0,0,0.6)]" },
  { key: 'blend-chrome', label: 'Chrome', sample: 'Say it loud', labelClassName: "text-white [font-family:'PP_Editorial_New',serif] italic [text-shadow:1px_1px_3px_rgba(0,0,0,0.6)]" }
];

/**
 * Selecting a preset can cascade into up to three OTHER fields (font family/
 * animation mode/position), each only as a one-time convenience default the
 * preset opts into — see shared/captionConfig.js's CREATOR_PROFILES —
 * still fully overridable afterward like any other control. Shared by the
 * Preset Profile buttons' own onClick AND handleCaptionModeChange below
 * (Rolling Stack's own auto-preset-switch reuses this exact cascade rather
 * than duplicating it).
 */
function applyPresetSelection(presetKey, extraUpdates = {}) {
  const updates = { currentPreset: presetKey, ...extraUpdates };
  const targetProfile = CREATOR_PROFILES[presetKey];
  if (targetProfile?.autoFontFamilyOnSelect) updates.fontFamily = targetProfile.autoFontFamilyOnSelect;
  if (targetProfile?.autoAnimationModeOnSelect) updates.animationMode = targetProfile.autoAnimationModeOnSelect;
  if (targetProfile?.autoPositionOnSelect) updates.position = targetProfile.autoPositionOnSelect;
  updateState(updates);
}

/**
 * Caption Mode is the same "one state, several effects" shape: it drives
 * its own selected tab, the Rolling Stack settings group's visibility
 * below, AND (the first time Rolling Stack is chosen, unless a
 * keyword-driven preset is already active) a cascading preset+font switch —
 * all now plain React reads of `captionMode`/`currentPreset` rather than a
 * DOM-querying sync function.
 */
function handleCaptionModeChange(mode) {
  if (mode === 'rolling-stack' && !getCurrentProfile().keywordDriven) {
    applyPresetSelection('poppins-editorial', { captionMode: mode });
    return;
  }
  updateState({ captionMode: mode });
}

const SETTINGS_GROUP = 'flex flex-col gap-1.5';
const GROUP_LABEL = 'text-[12px] font-medium text-[var(--text-secondary)]';
const LABEL_JUSTIFY = 'flex items-center justify-between';
const FIELD_HINT = 'text-[12px] text-[var(--text-muted)] m-0';
const SLIDER = `appearance-none w-full h-1.5 rounded-[3px] bg-[var(--bg-input)] outline-none cursor-pointer
  [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:rounded-full
  [&::-webkit-slider-thumb]:bg-[var(--accent-color)] [&::-webkit-slider-thumb]:shadow-[0_0_0_3px_var(--accent-glow)]
  [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:transition-transform [&::-webkit-slider-thumb]:duration-150
  hover:[&::-webkit-slider-thumb]:scale-[1.2]`;
export const RADIO_GRID = 'grid grid-cols-2 gap-1.5 bg-[var(--bg-input)] p-1 rounded-[var(--radius-sm)] border border-[var(--border-color)]';
export const RADIO_TAB = 'relative text-center cursor-pointer';
export const RADIO_TAB_INPUT = 'peer absolute opacity-0';
export const RADIO_TAB_SPAN = `block px-2.5 py-1.5 text-[12px] font-bold text-[var(--text-secondary)] rounded-md transition-all duration-200
  peer-checked:bg-[var(--bg-card)] peer-checked:text-[var(--text-primary)] peer-checked:shadow-[var(--shadow-sm)]`;
const COLOR_PICKER_GRID = 'grid grid-cols-4 gap-2.5';
const COLOR_PICKER_ITEM = 'flex flex-col items-center gap-1.5';
const COLOR_PICKER_ITEM_LABEL = 'text-[11px] font-semibold text-[var(--text-secondary)] text-center';
// 'accordion-item'/'accordion-header' carry no styling of their own — kept
// as stable selector hooks for sidebarInspector.js's querySelectorAll('.accordion-header')
// + closest('.accordion-item') collapse-toggle wiring, exactly like
// 'word-chip' elsewhere in this migration.
const ACCORDION_ITEM = `accordion-item group bg-[var(--bg-card)] border border-[var(--border-color)] rounded-[var(--radius-md)] overflow-hidden
  transition-colors duration-200 hover:border-[var(--border-color-hover)]`;
const ACCORDION_HEADER = `accordion-header w-full py-3.5 px-4 bg-transparent border-0 flex items-center justify-between text-[var(--text-primary)]
  font-[family-name:var(--font-main)] font-semibold text-[13px] cursor-pointer`;
const ACCORDION_TITLE = 'flex items-center gap-2 text-[var(--text-primary)]';
const CHEVRON = 'text-[var(--text-secondary)] transition-transform duration-[250ms] ease-[cubic-bezier(0.4,0,0.2,1)] group-[.collapsed]:-rotate-90';
// max-h here is only an arbitrary ceiling so `max-height` has a concrete
// value to transition from/to (CSS can't animate to/from `auto`) — it isn't
// meant to actually cap real content. The original CSS used 800px, which
// silently clipped the "Style & Colors" section once Shadow Mode is set to
// Unified (adds 5 more controls, ~1073px of real content — confirmed via
// computed scrollHeight) with NO way to scroll to the hidden remainder,
// since overflow-hidden here has nothing to do with the outer sidebar's own
// scrolling. Raised well past the tallest realistic case so every section's
// real content always fits.
const ACCORDION_BODY = `px-4 pb-4 flex flex-col gap-3.5 max-h-[3000px] opacity-100 overflow-hidden
  [transition:max-height_0.3s_ease,opacity_0.2s_ease,padding_0.2s_ease]
  group-[.collapsed]:max-h-0 group-[.collapsed]:opacity-0 group-[.collapsed]:pb-0`;

// One entry per mobile bottom-toolbar icon (see App.jsx's MOBILE_TOOLS) —
// `sectionKey` on each AccordionSection below matches one of these ids.
// Exported so App.jsx's toolbar can build its icon strip without duplicating
// the section list here.
export const SIDEBAR_SECTION_KEYS = [
  'typography',
  'style-colors',
  'animation-mode',
  'caption-animation',
  'position-spacing',
  'ai-keywords',
  'keyword-style'
];

// `bare`: when a single section is being shown on its own (the mobile
// bottom-sheet case — see SidebarInspector's `sectionFilter` prop below),
// the section's own collapsible header would just duplicate the sheet's
// title bar, so it's dropped in favor of rendering the body directly.
function AccordionSection({ icon, title, children, bare }) {
  if (bare) {
    return <div className="flex flex-col gap-3.5 p-4">{children}</div>;
  }
  return (
    <div className={ACCORDION_ITEM}>
      <button type="button" className={ACCORDION_HEADER}>
        <span className={ACCORDION_TITLE}>
          {icon}
          {title}
        </span>
        <svg className={CHEVRON} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="6 9 12 15 18 9" /></svg>
      </button>
      <div className={ACCORDION_BODY}>{children}</div>
    </div>
  );
}

/**
 * @param {string} [sectionFilter] - When set (mobile bottom-sheet mode),
 * renders ONLY the one AccordionSection whose sectionKey matches (bare, with
 * no outer "Caption Inspector" header) instead of the full accordion list.
 */
export function SidebarInspector({ sectionFilter } = {}) {
  // Re-wires whenever `sectionFilter` changes, not just on first mount:
  // switching bottom-toolbar tools directly (Style -> Text -> Style, with
  // no intermediate close) does NOT unmount/remount this component — React
  // reuses the same instance across different `sectionFilter` props since
  // neither the component type nor its position in the tree changes, only
  // its render OUTPUT (which section's DOM is actually present). A bare
  // `[]` dependency array only ever wired up whichever section happened to
  // be visible on the FIRST tool opened this "session" (e.g. Style), and
  // every section shown afterward via a direct tool switch (e.g. Text, with
  // its caption-mode radios) got new DOM nodes with NO listeners ever
  // attached to them — the preset auto-switch-on-Rolling-Stack, and every
  // other Typography control, silently never fired. initSidebarInspector()
  // is safe to call repeatedly (it fully re-queries + re-attaches on every
  // call, see its own doc comment) so re-running it here is exactly correct
  // rather than needing separate mount-vs-update logic.
  useEffect(() => {
    initSidebarInspector();
  }, [sectionFilter]);

  // Which color field's picker is open, if any — coordinated here (rather
  // than each ColorPickerField owning independent open state) so opening one
  // swatch's picker always discards/closes any other that was still open,
  // exactly like the old vanilla picker's single-popover-at-a-time behavior.
  const [openColorField, setOpenColorField] = useState(null);

  // These three drive multiple DOM effects each (selected-tab highlight,
  // cascading field updates, and/or a settings group's visibility) — read
  // directly from the Zustand store so every one of those effects is a
  // plain re-render, not a DOM query this file has to remember to re-run
  // (see handleCaptionModeChange/applyPresetSelection above and the bugs
  // that pattern already caused once).
  const currentPreset = useEditorStore((s) => s.currentPreset);
  // Settings that show or hide parts of this panel are read as COMMITTED
  // (hoverPreview.js's committedValue): hovering an option previews it on the
  // video, but the panel keeps its layout, so the option under the pointer
  // never moves away mid-hover.
  const captionMode = committedValue('captionMode', useEditorStore((s) => s.captionMode));
  const scaleOverflow = useEditorStore((s) => s.scaleOverflow);
  const keywordCase = useEditorStore((s) => s.keywordCase) || 'auto';
  const textAlign = useEditorStore((s) => s.textAlign) || 'center';
  const keywordColor2 = useEditorStore((s) => s.keywordColor2);
  const stackAlign = useEditorStore((s) => s.stackAlign);
  const captionLayout = committedValue('captionLayout', useEditorStore((s) => s.captionLayout)) || 'flow';
  const emphasisSize = useEditorStore((s) => s.emphasisSize) || 'medium';
  const emphasisGrow = useEditorStore((s) => s.emphasisGrow) !== false;
  const leadAlign = useEditorStore((s) => s.hierarchyLeadAlign) || 'left';
  const trailAlign = useEditorStore((s) => s.hierarchyTrailAlign) || 'right';
  const animationMode = useEditorStore((s) => s.animationMode);
  const buildUpLines = useEditorStore((s) => s.buildUpLines) || 2;
  const fontWeight = useEditorStore((s) => s.fontWeight);
  const blendScope = useEditorStore((s) => s.blendScope);
  const shadowMode = committedValue('shadowMode', useEditorStore((s) => s.shadowMode)) || 'individual';

  const bare = sectionFilter != null;
  const show = (key) => sectionFilter == null || sectionFilter === key;

  return (
    <div>
      {!bare && (
        <div className="py-4 px-5 border-b border-[var(--border-color)] flex items-center justify-between">
          <span className="font-bold text-[13px] uppercase tracking-[0.06em] text-[var(--text-secondary)]">Caption Inspector</span>
          <span className="text-[11px] font-bold text-[var(--status)] flex items-center gap-[5px] bg-[var(--status-wash-bg)] px-2 py-[3px] rounded-xl">
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--status)] shadow-[0_0_8px_var(--status)] animate-[pulse_1.8s_infinite]" /> LIVE WYSIWYG
          </span>
        </div>
      )}

      <div className={bare ? '' : 'p-3 flex flex-col gap-2.5'}>

        {/* 1. Typography Section */}
        {show('typography') && <AccordionSection
          bare={bare}
          title="Typography"
          icon={<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="4 7 4 4 20 4 20 7" /><line x1="9" y1="20" x2="15" y2="20" /><line x1="12" y1="4" x2="12" y2="20" /></svg>}
        >
          <div className={SETTINGS_GROUP}>
            <label className={GROUP_LABEL}>Caption Mode</label>
            <div className={`${RADIO_GRID} grid-cols-3`}>
              <label className={RADIO_TAB}>
                <input type="radio" name="caption-mode" value="sentence" className={RADIO_TAB_INPUT} checked={captionMode === 'sentence' || !captionMode} onChange={() => handleCaptionModeChange('sentence')} />
                <span className={RADIO_TAB_SPAN}>Sentence</span>
              </label>
              <label className={RADIO_TAB}>
                <input type="radio" name="caption-mode" value="word" className={RADIO_TAB_INPUT} checked={captionMode === 'word'} onChange={() => handleCaptionModeChange('word')} />
                <span className={RADIO_TAB_SPAN}>Word</span>
              </label>
              <label className={RADIO_TAB}>
                <input type="radio" name="caption-mode" value="rolling-stack" className={RADIO_TAB_INPUT} checked={captionMode === 'rolling-stack'} onChange={() => handleCaptionModeChange('rolling-stack')} />
                <span className={RADIO_TAB_SPAN}>Rolling Stack</span>
              </label>
            </div>
            <p className={FIELD_HINT}>Word mode shows exactly one transcript word at a time instead of the full caption line. Rolling Stack shows normal words on top and the current keyword below, rolling forward as speech continues. "Bold Social" fonts below work well here.</p>
          </div>

          <div className={SETTINGS_GROUP} id="rolling-stack-settings" style={{ display: captionMode === 'rolling-stack' ? '' : 'none' }}>
            <label className={GROUP_LABEL}>Words per Layer</label>
            <div className={RADIO_GRID}>
              <label className={RADIO_TAB}>
                <input type="radio" name="rolling-stack-layer-count" value="2" className={RADIO_TAB_INPUT} defaultChecked />
                <span className={RADIO_TAB_SPAN}>2</span>
              </label>
              <label className={RADIO_TAB}>
                <input type="radio" name="rolling-stack-layer-count" value="3" className={RADIO_TAB_INPUT} />
                <span className={RADIO_TAB_SPAN}>3</span>
              </label>
            </div>
            <label className={GROUP_LABEL} style={{ marginTop: '12px' }}>Layer Alignment</label>
            <div className={RADIO_GRID}>
              <label className={RADIO_TAB}>
                <input type="radio" name="rolling-stack-alignment" value="left" className={RADIO_TAB_INPUT} />
                <span className={RADIO_TAB_SPAN}>Left</span>
              </label>
              <label className={RADIO_TAB}>
                <input type="radio" name="rolling-stack-alignment" value="center" className={RADIO_TAB_INPUT} defaultChecked />
                <span className={RADIO_TAB_SPAN}>Center</span>
              </label>
              <label className={RADIO_TAB}>
                <input type="radio" name="rolling-stack-alignment" value="right" className={RADIO_TAB_INPUT} />
                <span className={RADIO_TAB_SPAN}>Right</span>
              </label>
            </div>
          </div>

          <div className={SETTINGS_GROUP}>
            <label htmlFor="font-family-select" className={GROUP_LABEL}>Font Family</label>
            <HoverSelect id="font-family-select" className={SELECT} defaultValue="Montserrat" preview={(v) => ({ fontFamily: v })}>
              <optgroup label="Modern Sans">
                <option value="Inter">Inter</option>
                <option value="Outfit">Outfit</option>
                <option value="Plus Jakarta Sans">Plus Jakarta Sans</option>
                <option value="Space Grotesk">Space Grotesk</option>
              </optgroup>
              <optgroup label="Bold Social">
                <option value="Anton">Anton</option>
                <option value="Bebas Neue">Bebas Neue</option>
                <option value="League Spartan">League Spartan</option>
                <option value="Archivo Black">Archivo Black</option>
                <option value="Lilita One">Lilita One</option>
              </optgroup>
              <optgroup label="Tall / Word Mode">
                <option value="Goldnic">Goldnic</option>
                <option value="Dominates">Dominates</option>
                <option value="Pocity">Pocity</option>
                <option value="Druk Wide">Druk Wide</option>
              </optgroup>
              <optgroup label="Premium">
                <option value="Montserrat">Montserrat (Default)</option>
                <option value="Poppins">Poppins</option>
                <option value="Lexend">Lexend</option>
                <option value="Rubik">Rubik</option>
              </optgroup>
              <optgroup label="Editorial & Script">
                <option value="PP Editorial New">PP Editorial New</option>
                <option value="Tempting">Tempting · personal use only</option>
              </optgroup>
              {/* Restricted faces say so here, where they are chosen: fine to
                  design with, a licensing problem to ship. Ketchup Manis is a
                  demo cut with no digits or punctuation at all. */}
              <optgroup label="Retro & Display">
                <option value="Avant Garde">Avant Garde · licence before shipping</option>
                <option value="Ketchup Manis">Ketchup Manis · demo, letters only</option>
              </optgroup>
            </HoverSelect>
          </div>

          <div className={SETTINGS_GROUP}>
            <label htmlFor="select-font-weight" className={GROUP_LABEL}>Font Weight</label>
            <HoverSelect
              id="select-font-weight" className={SELECT}
              value={fontWeight || ''}
              options={WEIGHT_CHOICES}
              onChange={(v) => updateState({ fontWeight: v || null })}
              onPreview={(v) => previewState({ fontWeight: v || null })}
            />
          </div>

          <div className={SETTINGS_GROUP}>
            <CaptionProfiles />
          </div>

          <div className={SETTINGS_GROUP}>
            <div className={LABEL_JUSTIFY}>
              <span className={GROUP_LABEL}>Font Size</span>
              <span className={BADGE_BASE_CLASSES} id="val-font-size">14px</span>
            </div>
            <input type="range" id="input-font-size" min="8" max="120" defaultValue="14" className={SLIDER} />
          </div>

          <div className={SETTINGS_GROUP}>
            <div className={LABEL_JUSTIFY}>
              <span className={GROUP_LABEL}>Word Spacing</span>
              <span className={BADGE_BASE_CLASSES} id="val-word-spacing">4px</span>
            </div>
            <input type="range" id="input-word-spacing" min="0" max="60" defaultValue="4" className={SLIDER} />
          </div>

          <div className={SETTINGS_GROUP}>
            <label className={GROUP_LABEL}>Text Case</label>
            <div className={RADIO_GRID}>
              <label className={RADIO_TAB}>
                <input type="radio" name="text-case" value="uppercase" className={RADIO_TAB_INPUT} defaultChecked />
                <span className={RADIO_TAB_SPAN}>UPPERCASE</span>
              </label>
              <label className={RADIO_TAB}>
                <input type="radio" name="text-case" value="normal" className={RADIO_TAB_INPUT} />
                <span className={RADIO_TAB_SPAN}>Sentence</span>
              </label>
              <label className={RADIO_TAB}>
                <input type="radio" name="text-case" value="lowercase" className={RADIO_TAB_INPUT} />
                <span className={RADIO_TAB_SPAN}>lowercase</span>
              </label>
              {/* AS TYPED: every word exactly as it is in the transcript —
                  "BHYND", "iPhone" — instead of re-cased. */}
              <label className={RADIO_TAB} title="Every word exactly as it is written in the transcript">
                <input type="radio" name="text-case" value="none" className={RADIO_TAB_INPUT} />
                <span className={RADIO_TAB_SPAN}>As typed</span>
              </label>
            </div>
          </div>
        </AccordionSection>}

        {/* 2. Style & Presets Section */}
        {show('style-colors') && <AccordionSection
          bare={bare}
          title="Style & Colors"
          icon={<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 2a14.5 14.5 0 000 20 14.5 14.5 0 000-20" /></svg>}
        >
          <div className={SETTINGS_GROUP}>
            <label className={GROUP_LABEL}>Preset Profile</label>
            <div className="grid grid-cols-2 gap-x-2 gap-y-3" role="radiogroup" aria-label="Preset Profile">
              {PRESET_BUTTONS.map(({ key, label, sample, labelClassName }) => (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={currentPreset === key}
                  aria-label={label}
                  className={PRESET_BTN_BASE}
                  data-preset={key}
                  onClick={() => applyPresetSelection(key)}
                >
                  <span className={`${PRESET_SWATCH} ${currentPreset === key ? PRESET_BTN_ACTIVE : PRESET_BTN_INACTIVE}`} aria-hidden="true">
                    <span className={`text-[13px] leading-none whitespace-nowrap ${labelClassName}`}>{sample}</span>
                  </span>
                  <span className={`text-[12px] leading-tight ${currentPreset === key ? 'font-semibold text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'}`}>{label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className={SETTINGS_GROUP}>
            <label className={GROUP_LABEL}>Custom Palette</label>
            <div className={COLOR_PICKER_GRID}>
              <div className={COLOR_PICKER_ITEM}>
                <label className={COLOR_PICKER_ITEM_LABEL}>Active</label>
                <SidebarColorField fieldKey="activeWordColor" label="Active Word Color" openField={openColorField} setOpenField={setOpenColorField} />
              </div>
              <div className={COLOR_PICKER_ITEM}>
                <label className={COLOR_PICKER_ITEM_LABEL}>Text</label>
                <SidebarColorField fieldKey="inactiveWordColor" label="Inactive Word Color" openField={openColorField} setOpenField={setOpenColorField} />
              </div>
              <div className={COLOR_PICKER_ITEM}>
                <label className={COLOR_PICKER_ITEM_LABEL}>Outline</label>
                <SidebarColorField fieldKey="outlineColor" label="Outline Color" openField={openColorField} setOpenField={setOpenColorField} />
              </div>
              <div className={COLOR_PICKER_ITEM}>
                <label className={COLOR_PICKER_ITEM_LABEL}>Box</label>
                <SidebarColorField fieldKey="backgroundColor" label="Background Color" openField={openColorField} setOpenField={setOpenColorField} />
              </div>
              <div className={COLOR_PICKER_ITEM} id="shadow-color-item" style={{ display: shadowMode === 'individual' ? '' : 'none' }}>
                <label className={COLOR_PICKER_ITEM_LABEL}>Shadow</label>
                <SidebarColorField fieldKey="shadowColor" label="Shadow Color" openField={openColorField} setOpenField={setOpenColorField} />
              </div>
            </div>
          </div>

          <div className={SETTINGS_GROUP}>
            <div className={LABEL_JUSTIFY}>
              <span className={GROUP_LABEL}>Outline Width</span>
              <span className={BADGE_BASE_CLASSES} id="val-outline-size">6px</span>
            </div>
            <input type="range" id="input-outline-size" min="0" max="50" defaultValue="6" className={SLIDER} />
            <p className={FIELD_HINT}>Set to 0 to disable the outline completely. Has no effect while a Box color is active.</p>
          </div>

          <div className={SETTINGS_GROUP}>
            <label className={GROUP_LABEL}>Shadow Mode</label>
            <div className={RADIO_GRID}>
              <label className={RADIO_TAB}>
                <input type="radio" name="shadow-mode" value="none" className={RADIO_TAB_INPUT} checked={shadowMode === 'none'} onChange={() => updateState({ shadowMode: 'none' })} />
                <span className={RADIO_TAB_SPAN}>None</span>
              </label>
              <label className={RADIO_TAB}>
                <input type="radio" name="shadow-mode" value="individual" className={RADIO_TAB_INPUT} checked={shadowMode === 'individual'} onChange={() => updateState({ shadowMode: 'individual' })} />
                <span className={RADIO_TAB_SPAN}>Individual</span>
              </label>
              <label className={RADIO_TAB}>
                <input type="radio" name="shadow-mode" value="unified" className={RADIO_TAB_INPUT} checked={shadowMode === 'unified'} onChange={() => updateState({ shadowMode: 'unified' })} />
                <span className={RADIO_TAB_SPAN}>Unified</span>
              </label>
            </div>
            <p className={FIELD_HINT}>Individual gives each character its own shadow. Unified renders one continuous shadow behind the whole caption.</p>
          </div>

          <div className={SETTINGS_GROUP}>
            <label className={GROUP_LABEL}>Text Blend Mode</label>
            <HoverSelect id="text-blend-mode-select" className={SELECT} defaultValue="normal" preview={(v) => ({ textBlendMode: v === 'normal' ? null : v })}>
              <option value="normal">Normal</option>
              <option value="screen">Screen</option>
              <option value="overlay">Overlay</option>
              <option value="lighten">Lighten</option>
              <option value="difference">Difference</option>
              <option value="multiply">Multiply</option>
            </HoverSelect>
            <p className={FIELD_HINT}>Blends caption text with the video colors underneath it, like the "blend mode text" effect in CapCut/Premiere.</p>
          </div>

          <div className={SETTINGS_GROUP}>
            <label className={GROUP_LABEL}>Blend Applies To</label>
            <div className={RADIO_GRID}>
              <label className={RADIO_TAB}>
                <input type="radio" name="blend-scope" value="all" className={RADIO_TAB_INPUT} checked={blendScope !== 'keywords'} onChange={() => updateState({ blendScope: 'all' })} />
                <span className={RADIO_TAB_SPAN}>All text</span>
              </label>
              <label className={RADIO_TAB}>
                <input type="radio" name="blend-scope" value="keywords" className={RADIO_TAB_INPUT} checked={blendScope === 'keywords'} onChange={() => updateState({ blendScope: 'keywords' })} />
                <span className={RADIO_TAB_SPAN}>Keywords only</span>
              </label>
            </div>
            <p className={FIELD_HINT}>Keywords only: just the keywords blend with the video (e.g. Difference); the other words stay solid. Needs keyword highlighting on and a blend mode other than Normal.</p>
          </div>

          <div id="individual-shadow-controls" hidden={shadowMode !== 'individual'} className="flex flex-col gap-3.5">
            <div className={SETTINGS_GROUP}>
              <div className={LABEL_JUSTIFY}>
                <span className={GROUP_LABEL}>Shadow Intensity</span>
                <span className={BADGE_BASE_CLASSES} id="val-shadow-size">0px</span>
              </div>
              <input type="range" id="input-shadow-size" min="0" max="100" defaultValue="0" className={SLIDER} />
            </div>

            <div className={SETTINGS_GROUP}>
              <div className={LABEL_JUSTIFY}>
                <span className={GROUP_LABEL}>Shadow Offset X</span>
                <span className={BADGE_BASE_CLASSES} id="val-shadow-offset-x">0px</span>
              </div>
              <input type="range" id="input-shadow-offset-x" min="-100" max="100" defaultValue="0" className={SLIDER} />
            </div>

            <div className={SETTINGS_GROUP}>
              <div className={LABEL_JUSTIFY}>
                <span className={GROUP_LABEL}>Shadow Offset Y</span>
                <span className={BADGE_BASE_CLASSES} id="val-shadow-offset-y">0px</span>
              </div>
              <input type="range" id="input-shadow-offset-y" min="-100" max="100" defaultValue="0" className={SLIDER} />
            </div>
          </div>

          <div id="unified-shadow-controls" hidden={shadowMode !== 'unified'} className="flex flex-col gap-3.5">
            <div className={SETTINGS_GROUP}>
              <label className={GROUP_LABEL}>Unified Shadow Color</label>
              <div className={COLOR_PICKER_GRID}>
                <div className={COLOR_PICKER_ITEM}>
                  <label className={COLOR_PICKER_ITEM_LABEL}>Shadow</label>
                  <SidebarColorField fieldKey="unifiedShadowColor" label="Unified Shadow Color" openField={openColorField} setOpenField={setOpenColorField} />
                </div>
              </div>
            </div>

            <div className={SETTINGS_GROUP}>
              <div className={LABEL_JUSTIFY}>
                <span className={GROUP_LABEL}>Shadow Opacity</span>
                <span className={BADGE_BASE_CLASSES} id="val-unified-shadow-opacity">45%</span>
              </div>
              <input type="range" id="input-unified-shadow-opacity" min="0" max="100" defaultValue="45" className={SLIDER} />
            </div>

            <div className={SETTINGS_GROUP}>
              <div className={LABEL_JUSTIFY}>
                <span className={GROUP_LABEL}>Shadow Blur</span>
                <span className={BADGE_BASE_CLASSES} id="val-unified-shadow-blur">6px</span>
              </div>
              <input type="range" id="input-unified-shadow-blur" min="0" max="100" defaultValue="6" className={SLIDER} />
            </div>

            <div className={SETTINGS_GROUP}>
              <div className={LABEL_JUSTIFY}>
                <span className={GROUP_LABEL}>Shadow Offset X</span>
                <span className={BADGE_BASE_CLASSES} id="val-unified-shadow-offset-x">0px</span>
              </div>
              <input type="range" id="input-unified-shadow-offset-x" min="-100" max="100" defaultValue="0" className={SLIDER} />
            </div>

            <div className={SETTINGS_GROUP}>
              <div className={LABEL_JUSTIFY}>
                <span className={GROUP_LABEL}>Shadow Offset Y</span>
                <span className={BADGE_BASE_CLASSES} id="val-unified-shadow-offset-y">4px</span>
              </div>
              <input type="range" id="input-unified-shadow-offset-y" min="-100" max="100" defaultValue="4" className={SLIDER} />
            </div>
          </div>

          <div className={SETTINGS_GROUP}>
            <div className={LABEL_JUSTIFY}>
              <span className={GROUP_LABEL}>Text Opacity</span>
              <span className={BADGE_BASE_CLASSES} id="val-text-opacity">100%</span>
            </div>
            <input type="range" id="input-text-opacity" min="0" max="100" defaultValue="100" className={SLIDER} />
          </div>

          <div className={SETTINGS_GROUP}>
            <div className={LABEL_JUSTIFY}>
              <span className={GROUP_LABEL}>Background Opacity</span>
              <span className={BADGE_BASE_CLASSES} id="val-background-opacity">100%</span>
            </div>
            <input type="range" id="input-background-opacity" min="0" max="100" defaultValue="100" className={SLIDER} />
            <p className={FIELD_HINT}>Only visible when a Box color is active.</p>
          </div>
        </AccordionSection>}

        {/* 3. Animation Modes Section */}
        {show('animation-mode') && <AccordionSection
          bare={bare}
          title="Animation Mode"
          icon={<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" /></svg>}
        >
          <div className={SETTINGS_GROUP}>
            <div className={RADIO_GRID}>
              <label className={RADIO_TAB}>
                <input type="radio" name="anim-mode" value="karaoke" className={RADIO_TAB_INPUT} defaultChecked />
                <span className={RADIO_TAB_SPAN}>Karaoke</span>
              </label>
              <label className={RADIO_TAB}>
                <input type="radio" name="anim-mode" value="pop" className={RADIO_TAB_INPUT} />
                <span className={RADIO_TAB_SPAN}>Pop</span>
              </label>
              <label className={RADIO_TAB}>
                <input type="radio" name="anim-mode" value="instant" className={RADIO_TAB_INPUT} />
                <span className={RADIO_TAB_SPAN}>Instant</span>
              </label>
              <label className={RADIO_TAB}>
                <input type="radio" name="anim-mode" value="typewriter" className={RADIO_TAB_INPUT} />
                {/* Saved as "typewriter" (older projects); shown as what it does. */}
                <span className={RADIO_TAB_SPAN} title="Whole sentences that build up word by word as you speak">Build up</span>
              </label>
            </div>
          </div>

          {animationMode === 'typewriter' && (
            <div className={SETTINGS_GROUP} id="build-up-lines">
              <label className={GROUP_LABEL}>Lines</label>
              <div className={RADIO_GRID}>
                {[1, 2, 3].map((n) => (
                  <label key={n} className={RADIO_TAB}>
                    <input type="radio" name="build-up-lines" value={n} className={RADIO_TAB_INPUT} checked={buildUpLines === n} onChange={() => setBuildUpLines(n)} />
                    <span className={RADIO_TAB_SPAN}>{n === 1 ? '1 line' : `${n} lines`}</span>
                  </label>
                ))}
              </div>
              <p className={FIELD_HINT}>The most lines a caption takes as it builds up. Fewer lines, fewer words on screen at once.</p>
            </div>
          )}

          <div className={SETTINGS_GROUP}>
            <div className={LABEL_JUSTIFY}>
              <span className={GROUP_LABEL}>Pop Scaling</span>
              <span className={BADGE_BASE_CLASSES} id="val-pop-scale">118%</span>
            </div>
            <input type="range" id="input-pop-scale" min="100" max="300" defaultValue="118" className={SLIDER} />
          </div>
        </AccordionSection>}

        {/* 3b. Caption Entrance Animation Section — deliberately separate from
            "Animation Mode" above: that section controls per-word highlight
            TIMING (karaoke/pop/instant/typewriter); this controls how the
            caption BLOCK as a whole enters (see shared/captionAnimation.js). */}
        {show('caption-animation') && <AccordionSection
          bare={bare}
          title="Caption Animation"
          icon={<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M5 12h14M12 5l7 7-7 7" /></svg>}
        >
          <div className={SETTINGS_GROUP}>
            <label htmlFor="caption-animation-type-select" className={GROUP_LABEL}>Entrance Animation</label>
            <HoverSelect id="caption-animation-type-select" className={SELECT} defaultValue="none" preview={(v) => ({ captionAnimationType: v })}>
              <option value="none">None</option>
              <option value="fade">Fade</option>
              <option value="pop">Pop</option>
              <option value="scale">Scale</option>
              <option value="slide-up">Slide Up</option>
              <option value="slide-down">Slide Down</option>
              <option value="slide-left">Slide Left</option>
              <option value="slide-right">Slide Right</option>
            </HoverSelect>
            <p className={FIELD_HINT}>How each caption enters the frame. Applies to the whole caption block (text, keyword styling, shadow, outline together) — not an individual word.</p>
          </div>

          <div className={SETTINGS_GROUP} id="caption-animation-duration-group">
            <div className={LABEL_JUSTIFY}>
              <span className={GROUP_LABEL}>Duration</span>
              <span className={BADGE_BASE_CLASSES} id="val-caption-animation-duration">250ms</span>
            </div>
            <input type="range" id="input-caption-animation-duration" min="50" max="1000" step="10" defaultValue="250" className={SLIDER} />
            <p className={FIELD_HINT}>Automatically clamped to a caption's own on-screen duration, so a short caption never keeps animating past its own end.</p>
          </div>

          <div className={SETTINGS_GROUP} id="caption-animation-easing-group">
            <label htmlFor="caption-animation-easing-select" className={GROUP_LABEL}>Easing</label>
            <HoverSelect id="caption-animation-easing-select" className={SELECT} defaultValue="ease-out" preview={(v) => ({ captionAnimationEasing: v })}>
              {/* Every named curve of the shared motion engine (V2.9.31), grouped; hover one to see it on the video. */}
              {EASING_GROUPS.map((group) => (
                <optgroup key={group.id} label={group.label}>
                  {group.curves.map((curve) => <option key={curve} value={curve}>{easingLabel(curve)}</option>)}
                </optgroup>
              ))}
            </HoverSelect>
          </div>
        </AccordionSection>}

        {/* 4. Position & Offset Section */}
        {show('position-spacing') && <AccordionSection
          bare={bare}
          title="Position & Spacing"
          icon={<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 19V5M5 12l7-7 7 7" /></svg>}
        >
          <div className={SETTINGS_GROUP}>
            <label className={GROUP_LABEL}>Vertical Alignment</label>
            <div className={RADIO_GRID}>
              <label className={RADIO_TAB}>
                <input type="radio" name="sub-pos" value="top" className={RADIO_TAB_INPUT} />
                <span className={RADIO_TAB_SPAN}>Top</span>
              </label>
              <label className={RADIO_TAB}>
                <input type="radio" name="sub-pos" value="center" className={RADIO_TAB_INPUT} />
                <span className={RADIO_TAB_SPAN}>Center</span>
              </label>
              <label className={RADIO_TAB}>
                <input type="radio" name="sub-pos" value="bottom" className={RADIO_TAB_INPUT} defaultChecked />
                <span className={RADIO_TAB_SPAN}>Bottom</span>
              </label>
              <label className={RADIO_TAB}>
                <input type="radio" name="sub-pos" value="manual" className={RADIO_TAB_INPUT} />
                <span className={RADIO_TAB_SPAN}>Manual</span>
              </label>
            </div>
            <p className={FIELD_HINT} id="manual-pos-hint" hidden>Drag the caption directly in the preview to reposition it.</p>
          </div>

          {/* V2.6.8: Emphasis layout — each keyword on its own bigger line. */}
          <div className={SETTINGS_GROUP} id="caption-layout">
            <label className={GROUP_LABEL}>Layout</label>
            <div className={RADIO_GRID}>
              {[['flow', 'Flow'], ['emphasis', 'Emphasis'], ['hierarchy', 'Hierarchy'], ['stacked', 'Stacked']].map(([value, label]) => (
                <label key={value} className={RADIO_TAB}>
                  <input type="radio" name="caption-layout" value={value} className={RADIO_TAB_INPUT} checked={captionLayout === value} onChange={() => updateState({ captionLayout: value })} />
                  <span className={RADIO_TAB_SPAN}>{label}</span>
                </label>
              ))}
            </div>
            <p className={FIELD_HINT}>Emphasis puts each keyword on a line of its own, bigger, with the other words stacked neatly around it. Hierarchy makes a caption's keyword huge, with the words before it small above and the words after it small below — choose where they sit under Words above and Words below. Stacked piles the words up tight, the ones that matter huge.</p>
          </div>
          {['emphasis', 'hierarchy', 'stacked'].includes(captionLayout) && (
            <div className={SETTINGS_GROUP} id="emphasis-options">
              <label className={GROUP_LABEL}>Keyword size</label>
              <div className={RADIO_GRID}>
                {[['medium', 'Medium'], ['large', 'Large']].map(([value, label]) => (
                  <label key={value} className={RADIO_TAB}>
                    <input type="radio" name="emphasis-size" value={value} className={RADIO_TAB_INPUT} checked={emphasisSize === value} onChange={() => updateState({ emphasisSize: value })} />
                    <span className={RADIO_TAB_SPAN}>{label}</span>
                  </label>
                ))}
              </div>
              {captionLayout !== 'stacked' && (<>
              <div className={LABEL_JUSTIFY}>
                <span className={GROUP_LABEL}>Grow when said</span>
                <ToggleSwitch id="toggle-emphasis-grow" checked={emphasisGrow} onChange={(e) => updateState({ emphasisGrow: e.target.checked })} title="Keywords grow onto their own line as they are said" />
              </div>
              <p className={FIELD_HINT}>On: each keyword starts in line and grows onto its own line as it is said, the other words making room. Off: keywords are on their own line from the start.</p>
              </>)}
            </div>
          )}
          {captionLayout === 'stacked' && (
            <div className={SETTINGS_GROUP} id="stack-align">
              <label className={GROUP_LABEL}>Rows</label>
              <div className={RADIO_GRID}>
                {[['stagger', 'Stepped'], ['left', 'Left'], ['center', 'Center'], ['right', 'Right']].map(([v, l]) => (
                  <label key={v} className={RADIO_TAB}>
                    <input type="radio" name="stack-align" value={v} className={RADIO_TAB_INPUT} checked={(stackAlign || 'stagger') === v} onChange={() => updateState({ stackAlign: v })} />
                    <span className={RADIO_TAB_SPAN}>{l}</span>
                  </label>
                ))}
              </div>
              <p className={FIELD_HINT}>Your keywords are the big words. A caption without one makes its longest word big. Turn on Build up under Animate and the words arrive as they are said.</p>
            </div>
          )}
          {/* V2.7.2: where the hierarchy's small words sit against the big keyword. */}
          {captionLayout === 'hierarchy' && (
            <div className={SETTINGS_GROUP} id="hierarchy-align">
              {[['lead', 'Words above', leadAlign, 'hierarchyLeadAlign'], ['trail', 'Words below', trailAlign, 'hierarchyTrailAlign']].map(([which, label, value, field]) => (
                <div key={which} className="flex flex-col gap-1.5">
                  <label className={GROUP_LABEL}>{label}</label>
                  <div className={RADIO_GRID} style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
                    {[['left', 'Left'], ['center', 'Center'], ['right', 'Right']].map(([v, l]) => (
                      <label key={v} className={RADIO_TAB}>
                        <input type="radio" name={`hierarchy-${which}-align`} value={v} className={RADIO_TAB_INPUT} checked={value === v} onChange={() => updateState({ [field]: v })} />
                        <span className={RADIO_TAB_SPAN}>{l}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
              <p className={FIELD_HINT}>Where the small words sit against the big keyword: the words before it (above) and after it (below).</p>
            </div>
          )}

          <div className={SETTINGS_GROUP}>
            <label className={GROUP_LABEL}>Text Alignment</label>
            <div className={RADIO_GRID}>
              {[['left', 'Left'], ['center', 'Center'], ['right', 'Right'], ['justify', 'Justify']].map(([value, label]) => (
                <label key={value} className={RADIO_TAB}>
                  <input type="radio" name="caption-align" value={value} className={RADIO_TAB_INPUT} checked={textAlign === value} onChange={() => updateState({ textAlign: value })} />
                  <span className={RADIO_TAB_SPAN}>{label}</span>
                </label>
              ))}
            </div>
          </div>

          <div className={SETTINGS_GROUP}>
            <label className={GROUP_LABEL}>When Text Reaches the Edge</label>
            <div className={RADIO_GRID}>
              <label className={RADIO_TAB}>
                <input type="radio" name="scale-overflow" value="stack" className={RADIO_TAB_INPUT} checked={scaleOverflow !== 'keep'} onChange={() => updateState({ scaleOverflow: 'stack' })} />
                <span className={RADIO_TAB_SPAN}>Stack</span>
              </label>
              <label className={RADIO_TAB}>
                <input type="radio" name="scale-overflow" value="keep" className={RADIO_TAB_INPUT} checked={scaleOverflow === 'keep'} onChange={() => updateState({ scaleOverflow: 'keep' })} />
                <span className={RADIO_TAB_SPAN}>Keep on one line</span>
              </label>
            </div>
            <p className={FIELD_HINT}>
              When you make a keyword or a phrase bigger and it reaches the edge of the video: Stack wraps it onto another line, Keep leaves it on one line to run off the edge.
            </p>
          </div>

          <div className={SETTINGS_GROUP}>
            <div className={LABEL_JUSTIFY}>
              <span className={GROUP_LABEL}>Vertical Offset</span>
              <span className={BADGE_BASE_CLASSES} id="val-margin-v">300px</span>
            </div>
            <input type="range" id="input-margin-v" min="0" max="1900" defaultValue="300" className={SLIDER} />
          </div>
        </AccordionSection>}

        {/* 3D for captions (V2.9.18): every caption, or the selected one. */}
        {show('position-spacing') && <CaptionBasicCard />}
        {show('position-spacing') && <CaptionLayoutCard />}
        {show('position-spacing') && <CaptionBehindCard />}
        {show('position-spacing') && <Caption3DCard />}
        {/* Curved captions (V2.9.19): an arc, a circle or a wave — moving along it if chosen. */}
        {show('position-spacing') && <CaptionCurveCard />}

        {/* 5. AI Keyword Highlighting Section */}
        {show('ai-keywords') && <AccordionSection
          bare={bare}
          title="AI Keywords"
          icon={<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" /></svg>}
        >
          <div className={SETTINGS_GROUP}>
            <div className={LABEL_JUSTIFY}>
              <span className={GROUP_LABEL}>Highlight Important Words</span>
              <ToggleSwitch id="toggle-keyword-highlighting" defaultChecked title="Toggle AI keyword highlighting" />
            </div>
          </div>

          <div className={SETTINGS_GROUP}>
            <label className={GROUP_LABEL}>Keyword Color</label>
            <div className={COLOR_PICKER_GRID}>
              <div className={COLOR_PICKER_ITEM}>
                <label className={COLOR_PICKER_ITEM_LABEL}>Color</label>
                <SidebarColorField fieldKey="keywordColor" label="Keyword Color" openField={openColorField} setOpenField={setOpenColorField} />
              </div>
              {keywordColor2 && (
                <div className={COLOR_PICKER_ITEM}>
                  <label className={COLOR_PICKER_ITEM_LABEL}>To</label>
                  <SidebarColorField fieldKey="keywordColor2" label="Second Keyword Color" openField={openColorField} setOpenField={setOpenColorField} />
                </div>
              )}
            </div>
            <div className={LABEL_JUSTIFY}>
              <span className={GROUP_LABEL}>Two colours</span>
              <ToggleSwitch id="toggle-keyword-gradient" checked={!!keywordColor2} onChange={(e) => updateState({ keywordColor2: e.target.checked ? '#FFFFFF' : null })} title="Keywords run from one colour into a second" />
            </div>
          </div>

          {/* V2.6.7: keywords' case, in every look — over the look's own default. */}
          <div className={SETTINGS_GROUP} id="keyword-case">
            <label className={GROUP_LABEL}>Keyword Case</label>
            <div className={RADIO_GRID}>
              {[['auto', "Look's default"], ['uppercase', 'UPPERCASE'], ['lowercase', 'lowercase'], ['none', 'As typed'], ['match', 'Same as captions']].map(([value, label]) => (
                <label key={value} className={RADIO_TAB}>
                  <input type="radio" name="keyword-case" value={value} className={RADIO_TAB_INPUT} checked={keywordCase === value} onChange={() => updateState({ keywordCase: value })} />
                  <span className={RADIO_TAB_SPAN}>{label}</span>
                </label>
              ))}
            </div>
            <p className={FIELD_HINT}>How keywords are written. Look's default keeps what the caption look chose (Poppins + Editorial writes them lowercase).</p>
          </div>
        </AccordionSection>}

        {/* 6. Keyword Style Section (keyword-driven presets, e.g. WAYLES) */}
        {show('keyword-style') && <AccordionSection
          bare={bare}
          title="Keyword Style"
          icon={<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 19l7-7 3 3-7 7-3-3z" /><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z" /><path d="M2 2l7.586 7.586" /><circle cx="11" cy="11" r="2" /></svg>}
        >
          <div className={SETTINGS_GROUP}>
            <div className={LABEL_JUSTIFY}>
              <span className={GROUP_LABEL}>Active Word Highlight</span>
              <ToggleSwitch id="toggle-active-highlight" defaultChecked title="Toggle the base active/inactive word highlight" />
            </div>
            <p className={FIELD_HINT}>Disabled by default on keyword-driven presets like WAYLES, where keyword styling is the primary emphasis system. Can be re-enabled manually.</p>
          </div>

          <div className={SETTINGS_GROUP}>
            <label htmlFor="select-keyword-font" className={GROUP_LABEL}>Keyword Font</label>
            <HoverSelect id="select-keyword-font" className={SELECT} defaultValue="" preview={(v) => ({ keywordFont: v || null })}>
              <option value="">Preset Default</option>
              <option value="Poppins">Poppins</option>
              <option value="PP Editorial New">PP Editorial New</option>
              <option value="Montserrat">Montserrat</option>
              <option value="Bebas Neue">Bebas Neue</option>
              <option value="Anton">Anton</option>
              <option value="Inter">Inter</option>
              <option value="Caveat">Caveat</option>
            </HoverSelect>
          </div>

          <div className={SETTINGS_GROUP}>
            <label htmlFor="select-keyword-weight" className={GROUP_LABEL}>Keyword Weight</label>
            <HoverSelect id="select-keyword-weight" className={SELECT} defaultValue="" preview={(v) => ({ keywordWeight: v || null })}>
              <option value="">Preset Default</option>
              <option value="400">Regular (400)</option>
              <option value="600">Semi-Bold (600)</option>
              <option value="700">Bold (700)</option>
              <option value="800">Extra-Bold (800)</option>
              <option value="900">Black (900)</option>
            </HoverSelect>
          </div>

          <div className={SETTINGS_GROUP}>
            <div className={LABEL_JUSTIFY}>
              <span className={GROUP_LABEL}>Keyword Scale</span>
              <span className={BADGE_BASE_CLASSES} id="val-keyword-scale">120%</span>
            </div>
            <input type="range" id="input-keyword-scale" min="100" max="300" defaultValue="120" className={SLIDER} />
          </div>

          <div className={SETTINGS_GROUP}>
            <label htmlFor="select-keyword-animation" className={GROUP_LABEL}>Keyword Animation</label>
            <HoverSelect id="select-keyword-animation" className={SELECT} defaultValue="pop" preview={(v) => ({ keywordAnimation: v || null })}>
              <option value="pop">Pop</option>
              <option value="none">None</option>
            </HoverSelect>
          </div>

          <div className={SETTINGS_GROUP}>
            <div className={LABEL_JUSTIFY}>
              <span className={GROUP_LABEL}>Keyword Shadow</span>
              <ToggleSwitch id="toggle-keyword-shadow" title="Toggle a soft shadow on keyword words" />
            </div>
          </div>

          <div className={SETTINGS_GROUP}>
            <div className={LABEL_JUSTIFY}>
              <span className={GROUP_LABEL}>Keyword Outline</span>
              <ToggleSwitch id="toggle-keyword-outline" title="Toggle an outline on keyword words" />
            </div>
          </div>

          <div className={SETTINGS_GROUP}>
            <div className={LABEL_JUSTIFY}>
              <span className={GROUP_LABEL}>Keyword Opacity</span>
              <span className={BADGE_BASE_CLASSES} id="val-keyword-opacity">100%</span>
            </div>
            <input type="range" id="input-keyword-opacity" min="0" max="100" defaultValue="100" className={SLIDER} />
          </div>
        </AccordionSection>}

      </div>
    </div>
  );
}
