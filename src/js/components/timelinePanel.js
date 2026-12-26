/**
 * THE timeline — the primary keyframe editing surface (see this app's
 * keyframe architecture: shared/keyframes.js for the engine,
 * src/js/components/keyframeEngine.js for the generic target dispatcher
 * this module is the sole UI consumer of). A real editor timeline: a
 * persistent "Video" target chip, the current canvas selection's label, a
 * ruler + playhead synced to the SAME #preview-video element every other
 * part of the app already treats as the source of time, and four property
 * lanes (Position/Scale/Rotation/Opacity) showing real, manipulable ◆
 * markers — click to seek, drag to retime, Delete to remove.
 *
 * DOM-driven (not React) for the same reason preview.js/canvasTransform.js
 * already are: a live drag/scrub loop fights React reconciliation for no
 * benefit. Mounted once from src/components/TimelinePanel.jsx into a fixed
 * container; rebuilds its own children imperatively.
 */
import * as keyframeEngine from './keyframeEngine.js';
import { deselectVideoTarget } from './videoTransform.js';
import { undo, redo, getHistoryState, appState, updateState, getStyleParams, subscribe, captureDocument, commitAsOneUndo } from '../state.js';
import { layoutType } from '../../../shared/layout.js';
import { getCSSPreviewFromConfig } from '../../../shared/captionConfig.js';
import { resolvePhraseParams } from '../../../shared/captionTransform.js';
import { resolveTextElementParams } from '../../../shared/textElement.js';
import { entranceFromParams, normalizeMotion } from '../../../shared/motion/motion.js';
import {
  getFilmstripWindow,
  chooseSecondsPerTile,
  tileTimesForWindow,
  filmstripTileWidth,
  FILMSTRIP_TILE_HEIGHT_PX
} from './filmstrip.js';
import * as audioTimeline from './audioTimeline.js';
import { previewSound } from './audioEngine.js';
import { promptForAudioFile } from './audioImport.js';
import { getSoundDefinition } from '../../../shared/soundRegistry.js';
import { getAudioTrackDuration } from '../../../shared/audioTimeline.js';
import { makeWordCard } from './wordCards.js';
import * as textElements from './textElements.js';
import * as videoSound from './videoSound.js';
import * as imageLayers from './imageLayers.js';
import * as shapeLayers from './shapeLayers.js';
import * as graphicLayers from './graphicLayers.js';
import * as motionLayers from './motionLayers.js';
import { openMotionStudio } from '../motionStudioRoute.js';
import { GRAPHIC_TEMPLATES } from '../../../shared/graphicLayer.js';
import * as objectEffects from './objectEffects.js';
import { SHAPE_KINDS, SHAPE_LABELS } from '../../../shared/shapeLayer.js';
import * as captionEvents from './captionEvents.js';
import { phase } from '../debug/hangWatch.js';
import * as rhythm from './rhythm.js';
import { getWaveformPeaks, drawWaveform } from './audioWaveform.js';
import { toggleShortcutsDialog } from './keyboardShortcuts.js';
import { soundEventDuration, isSoundEventTrimmed, silencedSoundIds } from '../../../shared/audioTimeline.js';
import { soundingListSpans } from '../../../shared/listCards.js';
import { resolveSoundUrl } from '../../../shared/soundRegistry.js';

// Where the sound files are served from — the same base the audio engine uses.
const SFX_SOUNDS_BASE_URL = import.meta.env.VITE_SOUNDS_BASE_URL || '/sounds';
import { splitSelectedAtPlayhead, canSplitSelected } from './splitClip.js';
import { captionIdOfOverrideKey } from '../../../shared/captionTransform.js';
import { getTimelineTime, getTimelineDuration, seekTimeline, seekSource, isCrossingCut, getSegments, getPictureSegments, isPictureLinked, pictureSourceAt, isUncut, sourceTimeAt, timelineTimeAt, getSourceDuration } from '../timelineClock.js';
import * as videoEditing from './videoEditing.js';
import * as audioKeyframeTarget from './audioKeyframeTarget.js';
import * as listCards from './listCards.js';
import { useListSelectionStore } from '../../store/listSelectionStore.js';
import { useMultiSelectStore, multiRefs } from '../../store/multiSelectStore.js';
import { getSelectedRefs, toggleLockSelection, onSelectionChange, toggleRefInSelection } from './canvasTransform.js';
import { isLocked, makeRef, parseRef } from './objectGroups.js';
import { iconSvg } from '../icons.js';
import { useCutSelectionStore, openCutTransition } from '../../store/cutSelectionStore.js';
import { listCuts, getCutEffectBefore } from './cutEffects.js';

/** The object a timeline clip (or a list card's mark) stands for, as a ref (objectGroups.js), or null. */
function refFromClip(target) {
  const mark = target.closest('.timeline-list-card-mark');
  if (mark) {
    const list = listCards.getList(mark.closest('.timeline-text-clip.is-list')?.dataset.clipId);
    const item = list?.items[Number(mark.dataset.listCard)];
    return item ? makeRef('listcard', `${list.id}|${item.id}`) : null;
  }
  const clip = target.closest('.timeline-text-clip');
  const id = clip?.dataset.clipId;
  // A list, and a motion scene (V2.10), are not grouped or copied from here yet.
  if (!id || clip.classList.contains('is-list') || clip.classList.contains('is-motion')) return null;
  if (clip.classList.contains('is-image')) return makeRef('image', id);
  if (clip.classList.contains('is-shape')) return makeRef('shape', id);
  if (clip.classList.contains('is-graphic')) return makeRef('graphic', id);
  if (clip.classList.contains('is-transcript')) return makeRef('caption', id);
  return makeRef('text', id);
}

// SELECT SEVERAL BY FINGER (V2.9.76): a finger has no Shift key, and a long
// press on a clip picks it up to move it — so on a touch screen the timeline
// has a Select button. While it is on, each tap on a clip adds it to the
// selection or takes it out, and Group, Lock, Delete, Duplicate and a word
// card made from captions act on all of them.
let pickSeveral = false;
let refreshPickSeveral = () => {};
function setPickSeveral(on) {
  pickSeveral = !!on;
  refreshPickSeveral();
}

// Locked clips show a lock; clips in a multi-selection are outlined (V2.9.8).
// Lanes rebuild only when their data changes, so this pass runs on its own,
// a few times a second, and only touches a clip whose state changed.
let lastClipMarkPass = 0;
function markClipStates() {
  const now = performance.now();
  if (now - lastClipMarkPass < 200 || !els?.scroll) return;
  lastClipMarkPass = now;
  const many = new Set(multiRefs());
  els.scroll.querySelectorAll('.timeline-text-clip, .timeline-list-card-mark').forEach((el) => {
    if (el.classList.contains('is-list')) return;
    const ref = refFromClip(el);
    if (!ref) return;
    const locked = isLocked(ref);
    if (el.classList.contains('is-locked') !== locked) {
      el.classList.toggle('is-locked', locked);
      if (locked) el.setAttribute('data-locked', 'true'); else el.removeAttribute('data-locked');
    }
    el.classList.toggle('is-multi-selected', many.has(ref));
  });
}
import { deleteSelection, deletableSelection, selectedKeyframe, setSelectedKeyframe, onKeyframeSelection } from './deleteSelection.js';
import { duplicateSelection, duplicatableSelection, copyEdits, openPasteEdits, canPasteEdits, selectedObjects, useEditClipboard } from './objectClipboard.js';
import { useSilenceStore } from '../../store/silenceStore.js';
import { useKeyframeCurveStore } from '../../store/keyframeCurveStore.js';
import { sourceSpanToTimeline, MIN_SEGMENT_SECONDS } from '../../../shared/timelineMap.js';

const LANES = [
  { key: 'position', label: 'Position', properties: [
    { property: 'positionX', fieldLabel: 'X' },
    { property: 'positionY', fieldLabel: 'Y' }
  ] },
  { key: 'scale', label: 'Scale', properties: [{ property: 'scale', fieldLabel: '' }] },
  { key: 'rotation', label: 'Rotation', properties: [{ property: 'rotation', fieldLabel: '' }] },
  { key: 'opacity', label: 'Opacity', properties: [{ property: 'opacity', fieldLabel: '' }] }
];

// Numeric range/unit per property, by target-kind FAMILY — position is the
// only axis whose real-world unit differs (word: relative px offset; caption
// and video: percentage of the frame) — see shared/keyframes.js's own
// field-name mapping table for why.
const RANGE_BY_FAMILY = {
  word: {
    positionX: { min: -400, max: 400, step: 1, unit: 'px' }, positionY: { min: -400, max: 400, step: 1, unit: 'px' },
    scale: { min: 0.3, max: 3, step: 0.05, unit: 'x' }, rotation: { min: -180, max: 180, step: 1, unit: '°' },
    opacity: { min: 0, max: 100, step: 1, unit: '%' }
  },
  caption: {
    positionX: { min: 0, max: 100, step: 0.5, unit: '%' }, positionY: { min: 0, max: 100, step: 0.5, unit: '%' },
    scale: { min: 0.3, max: 3, step: 0.05, unit: 'x' }, rotation: { min: -180, max: 180, step: 1, unit: '°' },
    opacity: { min: 0, max: 100, step: 1, unit: '%' }
  },
  video: {
    positionX: { min: -100, max: 100, step: 0.5, unit: '%' }, positionY: { min: -100, max: 100, step: 0.5, unit: '%' },
    scale: { min: 0.3, max: 3, step: 0.05, unit: 'x' }, rotation: { min: -180, max: 180, step: 1, unit: '°' },
    opacity: { min: 0, max: 100, step: 1, unit: '%' }
  }
};

function familyFor(kind) {
  if (kind === 'video') return 'video';
  // A text element is positioned, scaled and rotated in exactly the same
  // units a caption is (frame percentage, multiplier, degrees — see
  // shared/textElement.js's resolveTextElementParams), so it shares the
  // caption ranges rather than needing a family of its own.
  // ...and so is a picture or a shape (V2.9.0): % of the frame, a multiplier, degrees.
  if (kind === 'caption' || kind === 'text' || kind === 'image' || kind === 'shape' || kind === 'graphic' || kind === 'effect') return 'caption';
  return 'word'; // word | keyword | group
}

function formatTime(t) {
  const m = Math.floor(t / 60);
  const s = (t % 60).toFixed(2).padStart(5, '0');
  return `${m}:${s}`;
}

function formatValue(value, property) {
  if (!Number.isFinite(value)) return ''; // a target without this value (a sound has no position)
  if (property === 'scale') return (Math.round(value * 100) / 100).toFixed(2);
  return String(Math.round(value * 10) / 10);
}

let els = null;
let laneEls = {}; // key -> { track, inputs: { property: inputEl } }
let activeOptions = null; // see initTimelinePanel's options param
let rafId = null;
let dragMarker = null; // { fromTime }
let lastTargetHostKey = null;
let advancedExpanded = false;

// TIMELINE ZOOM. 1 means "the whole clip fits the panel exactly", which is
// how the timeline has always behaved; above that the rows grow wider than
// the panel and it pans horizontally instead of squeezing everything into
// the available width.
//
// This is what makes a long video editable at all: at 1x a 40-second clip
// gives each caption a few dozen pixels, so its text wraps into an unreadable
// stack and its trim handles are a couple of pixels wide. Zooming in is the
// only way to see what you are actually editing.
//
// A pure VIEW setting — not undo-tracked, never exported, and deliberately
// not part of the document: how far you happen to be zoomed in is not an edit
// to the video.
const TIMELINE_ZOOM_MIN = 1;
const TIMELINE_ZOOM_STEP = 1.5;

// THE STARTING ZOOM. "Fit" squeezes the whole video into the panel, so a
// 3½-minute video opened as slivers of captions and sounds nobody could
// read. Like CapCut, the timeline now opens at a READABLE density instead —
// this many pixels per second of video (what 7.6x of Fit gave a 3½-minute
// clip on a laptop) — whatever the video's length. A video short enough to
// be readable at Fit simply opens at Fit.
//
// That starting view is what the zoom label calls 1.0x; + and − count from
// it (1.5x, 2.3x...), and − still goes all the way out to Fit.
const DEFAULT_PX_PER_SECOND = 44;
// How far past the starting view you can zoom in, and never less than the
// 16x of Fit it always allowed.
const ZOOM_IN_BEYOND_DEFAULT = 8;
const TIMELINE_ZOOM_MAX_FLOOR = 16;
let defaultZoom = 1;
let defaultZoomAppliedFor = null;

function zoomMax() {
  return Math.max(TIMELINE_ZOOM_MAX_FLOOR, defaultZoom * ZOOM_IN_BEYOND_DEFAULT);
}

/** The starting zoom for a video this long in a panel this wide (a multiple of Fit). */
function defaultZoomFor(duration) {
  if (!els?.scroll || !(duration > 0)) return 1;
  const viewportTrack = Math.max(1, els.scroll.clientWidth - gutterPx());
  return Math.max(1, (DEFAULT_PX_PER_SECOND * duration) / viewportTrack);
}

function zoomLabel(zoom) {
  if (zoom <= 1.001) return 'Fit';
  return `${(zoom / defaultZoom).toFixed(1)}x`;
}

/**
 * Opens each newly loaded video at its starting zoom — once per video, so a
 * zoom the person chose is never overridden (not even when the editing proxy
 * replaces the original mid-session: same video, same length, same key).
 */
function applyDefaultZoomOnce(duration) {
  if (!(duration > 0) || !els?.scroll || els.scroll.clientWidth <= 0) return;
  const key = Math.round(duration * 10);
  if (key === defaultZoomAppliedFor) return;
  defaultZoomAppliedFor = key;
  defaultZoom = defaultZoomFor(duration);
  applyTimelineZoom(defaultZoom);
  // Start at the start, not wherever the centre anchor put the view.
  if (centredPlayhead()) centreOnTime(getTimelineTime());
  else setScrollLeft(0);
}
// The lane-name column. Its width is responsive (168px on laptops, narrower
// on tablets and phones — see --tl-gutter in style.css), so it is read from
// the stylesheet rather than assumed.
const TIMELINE_GUTTER_FALLBACK_PX = 168;
function gutterPx() {
  const v = els?.scroll ? parseFloat(getComputedStyle(els.scroll).getPropertyValue('--tl-gutter')) : NaN;
  return Number.isFinite(v) && v > 0 ? v : TIMELINE_GUTTER_FALLBACK_PX;
}
let timelineZoom = 1;

// THE PLAYHEAD STAYS IN THE MIDDLE ON A TOUCH SCREEN (V2.9.76), as phone
// editors do it (CapCut, VN, InShot): the timeline slides under a fixed
// playhead, so swiping it IS scrubbing the video, and playing slides it along.
// Each end has half a screen of room, so the start and the end can both reach
// the middle. A mouse keeps the moving playhead. Decided by the device's main
// pointer, so a laptop with a touch screen stays as it was.
const coarsePointer = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(pointer: coarse)') : null;
const centredPlayhead = () => !!coarsePointer?.matches;
let edgeRoom = 0; // the room at each end, px (half the visible track when centred)
// While a finger (or its glide) moves the timeline, it leads: the follow does
// not pull the timeline back to where the video's seek has got to.
let fingerScrubUntil = 0;
const fingerScrubbing = () => performance.now() < fingerScrubUntil;

/**
 * Sizes every row for the current zoom, anchored so the same instant stays
 * under the same point on screen.
 *
 * Only the ROW WIDTH is written. Everything inside a row is positioned as a
 * percentage of it (see timeToPercent), so the clips, ruler ticks, filmstrip
 * tiles and keyframe markers all stretch together for free — there is no
 * per-element zoom maths anywhere, and nothing else in this file had to learn
 * about zoom at all.
 *
 * @param {number} nextZoom
 * @param {number|null} anchorClientX - Viewport x to keep fixed (the pointer for a wheel-zoom, the panel's centre for a button).
 */
function applyTimelineZoom(nextZoom, anchorClientX = null) {
  const clamped = Math.max(TIMELINE_ZOOM_MIN, Math.min(zoomMax(), nextZoom));
  if (!els?.scroll) return;

  const scrollRect = els.scroll.getBoundingClientRect();
  // clientWidth, NOT the border-box rect: the rect includes the vertical
  // scrollbar, so sizing rows from it made them a scrollbar-width too wide
  // and left the timeline horizontally scrollable even at 1x, where it is
  // supposed to fit the panel exactly.
  const viewportTrack = Math.max(1, els.scroll.clientWidth - gutterPx());
  const anchorX = anchorClientX == null ? scrollRect.left + scrollRect.width / 2 : anchorClientX;
  const roomBefore = edgeRoom;
  const roomAfter = centredPlayhead() ? Math.round(viewportTrack / 2) : 0;

  // The timeline position under the anchor, as a fraction of the track, BEFORE
  // the resize — so zooming feels like it happens around that point rather
  // than yanking the view back to wherever the scroll happened to be.
  const beforeTrackWidth = viewportTrack * timelineZoom;
  const beforeOffset = els.scroll.scrollLeft + (anchorX - scrollRect.left) - gutterPx() - roomBefore;
  const anchorFraction = beforeTrackWidth > 0 ? beforeOffset / beforeTrackWidth : 0;

  timelineZoom = clamped;
  edgeRoom = roomAfter;
  const rowWidth = gutterPx() + 2 * edgeRoom + viewportTrack * clamped;
  els.scroll.style.setProperty('--timeline-row-width', `${rowWidth}px`);
  els.scroll.style.setProperty('--tl-edge-room', `${edgeRoom}px`);
  els.scroll.classList.toggle('is-centred', centredPlayhead());

  const afterTrackWidth = viewportTrack * clamped;
  const desired = (anchorFraction * afterTrackWidth) - (anchorX - scrollRect.left) + gutterPx() + edgeRoom;
  // A deliberate scroll the follow must not mistake for the user taking over.
  setScrollLeft(Math.max(0, desired));
  // Centred: the playhead's moment stays in the middle, whatever the zoom.
  if (centredPlayhead()) centreOnTime(getTimelineTime());

  if (els.zoomLevel) els.zoomLevel.textContent = zoomLabel(clamped);
  if (els.zoomOutBtn) els.zoomOutBtn.disabled = clamped <= TIMELINE_ZOOM_MIN;
  if (els.zoomInBtn) els.zoomInBtn.disabled = clamped >= zoomMax();

  // Clip geometry is percentage-based and therefore already correct, but the
  // STACKING packer measures laid-out boxes — two clips that overlapped at
  // 1x may not overlap once stretched, so the rows have to be repacked.
  lastTextSignature = null;
  lastImageSignature = null;
  lastShapeSignature = null;
  lastGraphicSignature = null;
  lastEffectSignature = null;
  lastAudioSignature = null;
}

/** Re-applies the current zoom after the panel itself changes size. */
function refreshTimelineZoom() {
  applyTimelineZoom(timelineZoom);
}

// --- PLAYHEAD AUTO-FOLLOW --------------------------------------------------
//
// Once the timeline can be wider than its panel (see applyTimelineZoom), the
// playhead walks off the right edge during playback and the user has to chase
// it by hand. From here on the viewport follows it instead.
//
// The anchor is a FRACTION of the visible track, never a pixel literal, so it
// adapts to the panel's width, the zoom level, a window resize and any screen
// size for free. And it is expressed against the same time -> pixel
// conversion the playhead itself is positioned by (timeToX over the ruler's
// own measured width), so there is no second notion of where a given instant
// lives — zoom is handled by construction rather than by a parallel
// pixels-per-second calculation.
//
// ANCHOR == THRESHOLD, deliberately. The obvious design ("start following at
// 75%, then centre the playhead") snaps the content sideways by the distance
// between the two the instant following begins. Making the point where
// following STARTS the same point the playhead then sits at means the
// transition is continuous: the playhead advances normally to the anchor,
// stops there, and the content begins sliding underneath it with no jump.
const FOLLOW_ANCHOR_FRACTION = 0.62;

// True while the viewport should chase the playhead. Manual scrolling during
// playback turns it off so the timeline doesn't fight a user trying to look
// somewhere else; pressing play or seeking turns it back on (see
// initTimelinePanel's listeners), which is the moment the user has asked to
// be looking at the playhead again.
let autoFollow = true;

// Our own scrollLeft writes fire 'scroll' exactly like a user's do, so where
// we last put the viewport is remembered: a scroll that finds it there is
// ours, one that finds it anywhere else is the user's. (Told apart by a flag
// held for a frame, a user's scroll was missed whenever it fell in a frame the
// follow also wrote in, which while following is nearly all of them, and the
// timeline pulled itself back.)
let ownScrollLeft = 0;

const isOwnScroll = () => Math.abs(els.scroll.scrollLeft - ownScrollLeft) < 1.5;

function setScrollLeft(value) {
  if (Math.abs(value - els.scroll.scrollLeft) >= 0.5) els.scroll.scrollLeft = value;
  // Read back: the browser rounds it and keeps it within the content.
  ownScrollLeft = els.scroll.scrollLeft;
}

/**
 * Keeps the playhead visible while the video plays, and brings it back into
 * view after a seek.
 *
 * @param {number} contentX - The playhead's x within the scrolled content, already computed by refreshPlayhead from the video's real currentTime.
 * @param {boolean} force - Bring it into view regardless of playback/auto-follow state (a seek).
 */
function followPlayhead(contentX, force = false) {
  const scroll = els?.scroll;
  if (!scroll) return;
  const maxScroll = scroll.scrollWidth - scroll.clientWidth;
  // Centred: the timeline always slides so the playhead's moment is in the
  // middle — playing, after a tap, after a seek — unless a finger is moving it.
  if (centredPlayhead()) {
    if (fingerScrubbing()) return;
    const middle = gutterPx() + edgeRoom;
    setScrollLeft(Math.max(0, Math.min(maxScroll, contentX - middle)));
    return;
  }
  // Fitted timeline — the whole clip is on screen, so there is nothing to
  // follow and no scrollbar to move.
  if (maxScroll <= 1) return;

  const video = getVideo();
  const playing = !!video && !video.paused && !video.ended;
  if (!force && (!playing || !autoFollow)) return;

  const trackWidth = Math.max(1, scroll.clientWidth - gutterPx());
  const anchor = gutterPx() + trackWidth * FOLLOW_ANCHOR_FRACTION;
  const viewportX = contentX - scroll.scrollLeft;

  if (force) {
    // A seek can land anywhere, including behind the current view. If the
    // target is already comfortably on screen, leave the viewport alone —
    // re-centring on every scrub would yank the timeline around while the
    // user is dragging.
    if (viewportX >= gutterPx() && viewportX <= scroll.clientWidth) return;
    setScrollLeft(Math.max(0, Math.min(maxScroll, contentX - anchor)));
    return;
  }

  // Before the anchor the playhead simply advances across a stationary
  // timeline, exactly as it always has. At and past it, the scroll position
  // is derived from the playhead's own position every frame, so the content
  // slides continuously instead of jumping in steps.
  if (viewportX < anchor) return;
  // Scrolled by hand since the last frame, its event not in yet: leave it there.
  if (!isOwnScroll()) { autoFollow = false; return; }
  setScrollLeft(Math.max(0, Math.min(maxScroll, contentX - anchor)));
}

/** Centred: slides the timeline so moment `t` is under the playhead in the middle. */
function centreOnTime(t) {
  const duration = getVideo() ? getTimelineDuration() : 0;
  if (!els?.scroll || !(duration > 0)) return;
  const trackWidth = Math.max(1, els.scroll.clientWidth - gutterPx()) * timelineZoom;
  setScrollLeft(Math.max(0, timeToX(Math.max(0, Math.min(duration, t)), trackWidth, duration)));
}

/** Centred: the moment under the playhead in the middle, from where the timeline is scrolled. */
function timeAtMiddle() {
  const duration = getVideo() ? getTimelineDuration() : 0;
  if (!els?.scroll || !(duration > 0)) return null;
  const trackWidth = Math.max(1, els.scroll.clientWidth - gutterPx()) * timelineZoom;
  return xToTime(Math.max(0, Math.min(trackWidth, els.scroll.scrollLeft)), trackWidth, duration);
}

/** Re-arms following and pulls the playhead into view — after play or a seek. */
function resumeFollow() {
  autoFollow = true;
  // Wherever it was scrolled to meanwhile is where following starts from.
  if (els?.scroll) ownScrollLeft = els.scroll.scrollLeft;
  const video = getVideo();
  const duration = video ? getTimelineDuration() : 0;
  if (!els?.ruler || !(duration > 0)) return;
  const rulerRect = els.ruler.getBoundingClientRect();
  const scrollRect = els.scroll.getBoundingClientRect();
  if (!rulerRect.width) return;
  const x = timeToX(getTimelineTime(), rulerRect.width, duration);
  followPlayhead((rulerRect.left - scrollRect.left) + els.scroll.scrollLeft + x, true);
}

/** Shows/hides every precision numeric field per the current advancedExpanded state — a pure display toggle, never touches appState. */
function applyAdvancedState() {
  if (els?.advancedBtn) els.advancedBtn.classList.toggle('active', advancedExpanded);
  document.querySelectorAll('.timeline-precision-field').forEach((el) => {
    el.style.display = advancedExpanded ? '' : 'none';
  });
}

let lastPrecisionTarget = undefined; // the external container currently holding the precision groups, or null when they live inline
let lastPlaybackTarget = undefined; // the external container currently holding playbackRow, or null when it lives in the timeline's own header

/**
 * Moves the WHOLE playback row (Play/Undo/Redo — see buildDom's
 * playbackRow) either into `target` (a React-owned bar rendered directly
 * above the timeline, mobile/tablet only — see App.jsx) or back into this
 * timeline's own header (`target` is null/undefined, desktop's single-row
 * layout). Reparents the exact same buttons/listeners rather than building
 * a second copy, same pattern as relocatePrecisionFields above.
 */
function relocatePlaybackRow(target) {
  if (target === lastPlaybackTarget) return;
  lastPlaybackTarget = target;

  if (target) {
    target.appendChild(els.playbackRow);
  } else if (els.header) {
    els.header.insertBefore(els.playbackRow, els.header.firstChild);
  }
}

/**
 * Moves every lane's precision-field group either into `target` (a React-
 * owned container element, grouped under a small per-lane heading so the
 * fields still make sense out of context) or back into their own lane's
 * inline gutter (`target` is null/undefined) — the desktop Advanced side
 * panel and mobile/tablet's inline Advanced toggle are two DISPLAY
 * LOCATIONS for the exact same input elements, not two separate UIs kept
 * in sync, so there's nothing to duplicate or drift.
 */
function relocatePrecisionFields(target) {
  if (target === lastPrecisionTarget) return;
  lastPrecisionTarget = target;

  LANES.forEach((lane) => {
    const { gutter, precisionGroup, label } = laneEls[lane.key];
    const existingHeader = precisionGroup.querySelector(':scope > .timeline-advanced-group-header');

    if (target) {
      if (!existingHeader) {
        const header = document.createElement('div');
        header.className = 'timeline-advanced-group-header';
        header.textContent = label;
        precisionGroup.insertBefore(header, precisionGroup.firstChild);
      }
      precisionGroup.classList.add('timeline-precision-group--panel');
      target.appendChild(precisionGroup);
      // Independent of advancedExpanded (which stays false — mobile's own
      // toggle — the whole time the panel owns these fields) since the
      // panel's own open/closed state is what gates whether this function
      // is even called with a non-null target at all.
      precisionGroup.querySelectorAll('.timeline-precision-field').forEach((el) => { el.style.display = ''; });
    } else {
      if (existingHeader) existingHeader.remove();
      precisionGroup.classList.remove('timeline-precision-group--panel');
      gutter.appendChild(precisionGroup);
      applyAdvancedState(); // restore mobile/tablet's own inline hidden/shown state
    }
  });
}

function getVideo() {
  return document.getElementById('preview-video');
}

function buildDom(container, options) {
  container.innerHTML = '';
  container.classList.add('timeline-panel');

  const header = document.createElement('div');
  header.className = 'timeline-header';

  // Split into two row groups — on desktop these sit side by side (one
  // visual row, exactly like before); on mobile/tablet they stack, with
  // playback controls in their own compact row directly above the busier
  // controls row instead of everything overflowing/wrapping in one packed
  // line. The stacking itself isn't CSS — relocatePlaybackRow() physically
  // moves `playbackRow`'s DOM node out of this header into App.jsx's
  // mobilePlaybackRowRef container on mobile/tablet (see its own doc
  // comment and the isDesktop check in tick() below).
  const playbackRow = document.createElement('div');
  playbackRow.className = 'timeline-header-row timeline-header-row--playback';

  const controlsRow = document.createElement('div');
  controlsRow.className = 'timeline-header-row timeline-header-row--controls';

  // Play/Pause — the only playback trigger left in the app since the
  // floating preview-bar (play/seek/download) was removed in favor of this
  // timeline handling both scrubbing (the ruler/playhead below) and now
  // play/pause too. Toggles the SAME #preview-video element the ruler
  // scrubs and canvasTransform/preview.js already treat as the single
  // source of playback truth.
  const playBtn = document.createElement('button');
  playBtn.type = 'button';
  playBtn.className = 'timeline-play-btn';
  playBtn.id = 'timeline-play-btn';
  playBtn.setAttribute('aria-label', 'Play/Pause');
  playBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><polygon id="timeline-play-icon-poly" points="5,3 19,12 5,21" /></svg>';
  playBtn.addEventListener('click', () => {
    const video = getVideo();
    if (!video) return;
    if (video.paused) video.play().catch(() => {});
    else video.pause();
  });
  playbackRow.appendChild(playBtn);

  const timeBox = document.createElement('div');
  timeBox.className = 'timeline-time';
  const timeReadout = document.createElement('span');
  timeReadout.className = 'timeline-time-readout';
  timeReadout.id = 'timeline-time-readout';
  const durationReadout = document.createElement('span');
  durationReadout.className = 'timeline-duration-readout';
  durationReadout.id = 'timeline-duration-readout';
  timeBox.appendChild(timeReadout);
  timeBox.appendChild(durationReadout);
  playbackRow.appendChild(timeBox);

  const transportDivider = document.createElement('span');
  transportDivider.className = 'timeline-zone-divider';
  playbackRow.appendChild(transportDivider);

  // Undo/Redo — moved here (off the top nav) since they're history controls
  // for the same keyframe/style edits this timeline is the primary editing
  // surface for. canUndo/canRedo have no reactive event of their own to
  // subscribe to beyond the 'history' pub/sub React used to use
  // (see Toolbar.jsx's history) — polling getHistoryState() once per tick()
  // is simpler here and matches every other piece of live state (playhead,
  // target label, disabled inputs) this file already refreshes that way.
  const undoBtn = document.createElement('button');
  undoBtn.type = 'button';
  undoBtn.className = 'timeline-history-btn';
  undoBtn.id = 'timeline-undo-btn';
  undoBtn.title = 'Undo (Ctrl+Z)';
  undoBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 7v6h6" /><path d="M21 17a9 9 0 00-9-9 9 9 0 00-6 2.3L3 13" /></svg>';
  undoBtn.addEventListener('click', () => undo());
  playbackRow.appendChild(undoBtn);

  const redoBtn = document.createElement('button');
  redoBtn.type = 'button';
  redoBtn.className = 'timeline-history-btn';
  redoBtn.id = 'timeline-redo-btn';
  redoBtn.title = 'Redo (Ctrl+Y)';
  redoBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 7v6h-6" /><path d="M3 17a9 9 0 019-9 9 9 0 016 2.3l3 2.7" /></svg>';
  redoBtn.addEventListener('click', () => redo());
  playbackRow.appendChild(redoBtn);

  // Every key the editor answers to (keyboardShortcuts.js) — also on ?.
  const keysBtn = document.createElement('button');
  keysBtn.type = 'button';
  keysBtn.className = 'timeline-history-btn';
  keysBtn.id = 'timeline-shortcuts-btn';
  keysBtn.title = 'Keyboard shortcuts (?)';
  keysBtn.setAttribute('aria-label', 'Keyboard shortcuts');
  keysBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="6" width="20" height="12" rx="2" /><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10" /></svg>';
  keysBtn.addEventListener('click', () => toggleShortcutsDialog());

  // SPLIT the selected clip where the playhead stands (splitClip.js).
  const splitBtn = document.createElement('button');
  splitBtn.type = 'button';
  splitBtn.className = 'timeline-history-btn';
  splitBtn.id = 'timeline-split-btn';
  splitBtn.title = 'Split the selected clip at the playhead (S)';
  splitBtn.setAttribute('aria-label', 'Split at playhead');
  splitBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="6" r="3" /><circle cx="6" cy="18" r="3" /><path d="M8.12 8.12 12 12" /><path d="M20 4 8.12 15.88" /><path d="M14.8 14.8 20 20" /></svg>';
  splitBtn.addEventListener('click', () => splitSelectedAtPlayhead(getTimelineTime()));
  playbackRow.appendChild(splitBtn);

  // SELECT SEVERAL (touch screens only; see pickSeveral above).
  const selectBtn = document.createElement('button');
  selectBtn.type = 'button';
  selectBtn.className = 'timeline-history-btn timeline-edit-btn timeline-touch-only';
  selectBtn.id = 'timeline-select-btn';
  selectBtn.addEventListener('click', () => {
    if (!pickSeveral) {
      // What is already selected is the first of the several.
      const first = getSelectedRefs();
      if (first.length === 1) toggleRefInSelection(first[0], { includeLocked: true });
    }
    setPickSeveral(!pickSeveral);
  });
  refreshPickSeveral = () => {
    const count = multiRefs().length || getSelectedRefs().length;
    selectBtn.innerHTML = `${iconSvg(pickSeveral ? 'check' : 'select-several', { size: 14 })}<span class="timeline-delete-label">${pickSeveral ? (count ? `Done (${count})` : 'Done') : 'Select'}</span>`;
    const label = pickSeveral ? 'Stop selecting several — tap clips to add or remove them' : 'Select several clips: tap each one';
    selectBtn.title = label;
    selectBtn.setAttribute('aria-label', label);
    selectBtn.setAttribute('aria-pressed', String(pickSeveral));
    selectBtn.classList.toggle('active', pickSeveral);
  };
  refreshPickSeveral();
  useMultiSelectStore.subscribe(() => refreshPickSeveral());
  onSelectionChange(() => refreshPickSeveral());
  playbackRow.appendChild(selectBtn);

  // DELETE what is selected (deleteSelection.js) — the Delete key's own
  // action, as a button: a phone has no Delete key. Greyed out, and named
  // for what it would remove, as the selection changes.
  const deleteBtn = document.createElement('button');
  deleteBtn.type = 'button';
  deleteBtn.className = 'timeline-history-btn timeline-delete-btn';
  deleteBtn.id = 'timeline-delete-btn';
  deleteBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6M14 11v6" /></svg>';
  deleteBtn.addEventListener('click', () => deleteSelection());
  const refreshDeleteBtn = () => {
    const what = deletableSelection();
    deleteBtn.disabled = !what;
    const name = what ? `Delete the selected ${what}` : 'Select something to delete it';
    deleteBtn.title = what ? `${name} (Delete)` : name;
    deleteBtn.setAttribute('aria-label', name);
  };
  refreshDeleteBtn();
  subscribe('stateChanged', refreshDeleteBtn);
  useListSelectionStore.subscribe(() => { refreshDeleteBtn(); lastListSignature = null; });
  onKeyframeSelection(refreshDeleteBtn);
  playbackRow.appendChild(deleteBtn);

  // LOCK what is selected (V2.9.8) — it can no longer be picked or moved on
  // the video; its clip here still selects it, and this unlocks it.
  const lockBtn = document.createElement('button');
  lockBtn.type = 'button';
  lockBtn.className = 'timeline-history-btn timeline-lock-btn';
  lockBtn.id = 'timeline-lock-btn';
  lockBtn.addEventListener('click', () => toggleLockSelection());
  const LOCK_ICON = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>';
  const UNLOCK_ICON = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 7.5-2" /></svg>';
  let lockState = null;
  const refreshLockBtn = () => {
    const refs = getSelectedRefs();
    const locked = refs.length > 0 && refs.every(isLocked);
    const state = `${refs.length > 0}|${locked}`;
    if (state === lockState) return;
    lockState = state;
    lockBtn.disabled = !refs.length;
    lockBtn.innerHTML = `${locked ? UNLOCK_ICON : LOCK_ICON}<span class="timeline-delete-label">${locked ? 'Unlock' : 'Lock'}</span>`;
    const name = !refs.length ? 'Select something to lock it' : locked ? 'Unlock the selection (Ctrl+Shift+L)' : 'Lock the selection so it cannot be moved on the video (Ctrl+Shift+L)';
    lockBtn.title = name;
    lockBtn.setAttribute('aria-label', name);
    lockBtn.setAttribute('aria-pressed', String(locked));
  };
  refreshLockBtn();
  subscribe('stateChanged', refreshLockBtn);
  useListSelectionStore.subscribe(refreshLockBtn);
  useMultiSelectStore.subscribe(() => { refreshDeleteBtn(); refreshLockBtn(); });
  onSelectionChange(refreshLockBtn);
  playbackRow.appendChild(lockBtn);

  // DUPLICATE, COPY EDITS, PASTE EDITS (V2.9.25, objectClipboard.js) — on
  // every object, as buttons beside Delete so a phone has them too. Greyed
  // out, and named for what they would act on, as the selection changes.
  const makeSelectionBtn = (id, icon, label, onClick) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'timeline-history-btn timeline-edit-btn';
    b.id = id;
    b.innerHTML = `${iconSvg(icon, { size: 14 })}<span class="timeline-delete-label">${label}</span>`;
    b.addEventListener('click', onClick);
    playbackRow.appendChild(b);
    return b;
  };
  const name = (b, enabled, text) => { b.disabled = !enabled; b.title = text; b.setAttribute('aria-label', text); };
  const duplicateBtn = makeSelectionBtn('timeline-duplicate-btn', 'duplicate', 'Duplicate', () => duplicateSelection());
  const copyEditsBtn = makeSelectionBtn('timeline-copy-edits-btn', 'copy-edits', 'Copy edits', () => copyEdits());
  const pasteEditsBtn = makeSelectionBtn('timeline-paste-edits-btn', 'paste-edits', 'Paste edits', () => openPasteEdits());
  let editsState = null;
  const refreshEditBtns = () => {
    const what = duplicatableSelection();
    const one = selectedObjects().length === 1;
    const paste = canPasteEdits();
    const state = `${what}|${one}|${paste}`;
    if (state === editsState) return;
    editsState = state;
    name(duplicateBtn, !!what, what ? `Duplicate the selected ${what} — the copy is stacked under it, ready to drag (Ctrl+D)` : 'Select something to duplicate it');
    name(copyEditsBtn, one, one ? 'Copy the edits made to it — its keyframes, look, motion, place (Ctrl+Alt+C)' : 'Select one thing to copy its edits');
    name(pasteEditsBtn, paste, paste ? 'Paste the copied edits onto what is selected (Ctrl+Alt+V)' : useEditClipboard.getState().edits ? 'Select something those edits can go on' : 'Copy the edits of something first');
  };
  refreshEditBtns();
  subscribe('stateChanged', refreshEditBtns);
  useListSelectionStore.subscribe(refreshEditBtns);
  useMultiSelectStore.subscribe(refreshEditBtns);
  useEditClipboard.subscribe(refreshEditBtns);
  onSelectionChange(refreshEditBtns);

  // On a phone it scrolls sideways too (V2.9.25: Duplicate, Copy edits and
  // Paste edits joined Delete and Lock), with the same arrows.
  // The wrap is what moves to the phone's bar above the timeline (relocatePlaybackRow).
  const playbackWrap = withScrollHints(playbackRow, 'timeline-playback-wrap');
  header.appendChild(playbackWrap);

  // Only meaningful on desktop where both rows sit inline (separates the
  // playback cluster from the target/keyframe cluster) — hidden by the same
  // mobile media query that stacks the two rows, since a vertical divider
  // between two stacked rows has nothing to visually separate.
  const historyDivider = document.createElement('div');
  historyDivider.className = 'timeline-header-divider';
  header.appendChild(historyDivider);

  const videoChip = document.createElement('button');
  videoChip.type = 'button';
  videoChip.className = 'timeline-target-chip';
  videoChip.id = 'timeline-video-chip';
  videoChip.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="12" height="12" rx="2" /><path d="m15 10 6-3v10l-6-3" /></svg><span class="timeline-btn-label">Video</span>';
  videoChip.title = 'Select the video itself as a keyframe target';
  videoChip.setAttribute('aria-label', 'Video');
  videoChip.addEventListener('click', () => keyframeEngine.selectVideoTarget());
  controlsRow.appendChild(videoChip);

  const targetLabel = document.createElement('span');
  targetLabel.className = 'timeline-target-label';
  targetLabel.id = 'timeline-target-label';
  controlsRow.appendChild(targetLabel);

  // Mobile/tablet-only stand-in for targetLabel above (see style.css: one or
  // the other is display:none depending on viewport) — the full sentence
  // ("Select a caption/word or the Video chip to begin", or a long target
  // label) doesn't fit next to Keyframe/Advanced/time on a phone width, so
  // it collapses into this small info icon; click or hover reveals the same
  // text in a popover instead of it just being cut off or forcing wrap.
  const targetInfo = document.createElement('div');
  targetInfo.className = 'timeline-target-info';
  const targetInfoBtn = document.createElement('button');
  targetInfoBtn.type = 'button';
  targetInfoBtn.className = 'timeline-target-info-btn';
  targetInfoBtn.setAttribute('aria-label', 'Current selection');
  targetInfoBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10" /><line x1="12" y1="11" x2="12" y2="16" /><circle cx="12" cy="7.5" r="1.3" fill="currentColor" stroke="none" /></svg>';
  const targetTooltip = document.createElement('div');
  targetTooltip.className = 'timeline-target-tooltip';
  targetTooltip.id = 'timeline-target-tooltip';
  targetInfoBtn.addEventListener('click', () => targetInfo.classList.toggle('open'));
  targetInfo.appendChild(targetInfoBtn);
  targetInfo.appendChild(targetTooltip);
  controlsRow.appendChild(targetInfo);

  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'timeline-add-keyframe-btn';
  addBtn.id = 'timeline-add-keyframe-btn';
  addBtn.innerHTML = `${iconSvg('keyframe-add', { size: 14 })}<span class="timeline-btn-label">Keyframe</span>`;
  addBtn.dataset.state = 'add';
  addBtn.setAttribute('aria-label', 'Add a keyframe');
  // CapCut's toggle: on a keyframe it removes it, anywhere else it adds one.
  addBtn.addEventListener('click', () => {
    keyframeEngine.toggleKeyframeAtPlayhead();
    setSelectedKeyframe(null);
  });
  controlsRow.appendChild(addBtn);

  // MOVE THE KEYFRAME (V2.9.19): with the playhead on one, two arrows retime
  // it a frame per tap — held, they keep going, faster — and the playhead
  // goes with it. No catching a small diamond (on a phone a drag there moves
  // the clip). One Undo per press. Alt + left/right does the same.
  const makeKeyframeNudge = (id, label, icon, direction) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'timeline-keyframe-nudge';
    b.id = id;
    b.hidden = true;
    b.title = label;
    b.setAttribute('aria-label', label);
    b.innerHTML = iconSvg(icon, { size: 14 });
    let timer = null;
    let before = null;
    let steps = 0;
    const step = () => { steps += 1; keyframeEngine.nudgeKeyframeAtPlayhead(direction * keyframeEngine.KEYFRAME_NUDGE_STEP * (steps > 12 ? 3 : 1)); };
    const stop = () => {
      if (!before) return;
      clearTimeout(timer);
      timer = null;
      commitAsOneUndo(before);
      before = null;
    };
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      before = captureDocument();
      steps = 0;
      step();
      const repeat = () => { step(); timer = setTimeout(repeat, 70); };
      timer = setTimeout(repeat, 380);
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach((type) => b.addEventListener(type, stop));
    // From the keyboard (Enter / Space): one step.
    b.addEventListener('click', (e) => {
      if (e.detail !== 0) return;
      const kept = captureDocument();
      keyframeEngine.nudgeKeyframeAtPlayhead(direction * keyframeEngine.KEYFRAME_NUDGE_STEP);
      commitAsOneUndo(kept);
    });
    return b;
  };
  const keyframeEarlierBtn = makeKeyframeNudge('timeline-keyframe-earlier', 'Move keyframe earlier', 'chevron-left', -1);
  const keyframeLaterBtn = makeKeyframeNudge('timeline-keyframe-later', 'Move keyframe later', 'chevron-right', 1);
  // THE CURVE INTO THE KEYFRAME (V2.9.41): KeyframeCurveButton.jsx is drawn
  // here (TimelinePanel.jsx) while the playhead is on a keyframe.
  const keyframeCurveSlot = document.createElement('span');
  keyframeCurveSlot.id = 'timeline-keyframe-curve-slot';
  keyframeCurveSlot.className = 'timeline-keyframe-curve-slot';
  addBtn.after(keyframeEarlierBtn, keyframeLaterBtn, keyframeCurveSlot);

  // "+ Cinematic": a cinematic text interlude starting exactly at the
  // playhead (see textElements.js's addInterlude). In the header rather than
  // only in a lane gutter, so it is always in reach — the Cinematic lane
  // itself only takes up room once a project has an interlude (see
  // refreshTextLane), which keeps every other lane where it always was.
  const addInterludeBtn = document.createElement('button');
  addInterludeBtn.type = 'button';
  addInterludeBtn.className = 'timeline-add-keyframe-btn timeline-add-interlude-btn';
  addInterludeBtn.id = 'timeline-add-interlude-btn';
  addInterludeBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M8 10h8M10 14h4" /></svg><span class="timeline-btn-label">Scene</span>';
  addInterludeBtn.setAttribute('aria-label', 'Add a scene at the playhead');
  addInterludeBtn.title = 'A scene at the playhead — a full-frame card over your video; the audio keeps playing';
  addInterludeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    textElements.addInterlude();
  });
  // One "Insert at playhead" cluster instead of three loose buttons.
  const insertGroup = document.createElement('div');
  insertGroup.className = 'timeline-insert-group';
  insertGroup.setAttribute('role', 'group');
  insertGroup.setAttribute('aria-label', 'Insert at the playhead');
  const insertLabel = document.createElement('span');
  insertLabel.className = 'timeline-insert-label';
  insertLabel.textContent = 'Insert';
  insertGroup.appendChild(insertLabel);
  insertGroup.appendChild(addInterludeBtn);
  controlsRow.appendChild(insertGroup);

  // "+ Image" — a picture at the playhead (shared/imageLayer.js). Its lane
  // only takes room once the project has one, like the Cinematic lane.
  const addImageBtn = document.createElement('button');
  addImageBtn.type = 'button';
  addImageBtn.className = 'timeline-add-keyframe-btn timeline-add-image-btn';
  addImageBtn.id = 'timeline-add-image-btn';
  addImageBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="m21 16-5-5-9 9" /></svg><span class="timeline-btn-label">Image</span>';
  addImageBtn.setAttribute('aria-label', 'Add an image at the playhead');
  addImageBtn.title = 'Add a picture at the playhead (any picture: photos, PNG, GIF, HEIC and more)';
  addImageBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    imageLayers.promptForImageFile();
  });
  insertGroup.appendChild(addImageBtn);

  // "+ Shape" — a generated shape at the playhead (shared/shapeLayer.js),
  // picked from a short menu of the kinds there are.
  const addShapeBtn = document.createElement('button');
  addShapeBtn.type = 'button';
  addShapeBtn.className = 'timeline-add-keyframe-btn timeline-add-shape-btn';
  addShapeBtn.id = 'timeline-add-shape-btn';
  addShapeBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="10" height="10" rx="1.5" /><circle cx="16" cy="16" r="5" /></svg><span class="timeline-btn-label">Shape</span>';
  addShapeBtn.setAttribute('aria-label', 'Add a shape at the playhead');
  addShapeBtn.title = 'Add a shape at the playhead';
  addShapeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleShapeMenu(addShapeBtn);
  });
  insertGroup.appendChild(addShapeBtn);

  // "+ Graphic" (V2.9.29): the Graphics panel, whose gallery plays each piece.
  const addGraphicBtn = document.createElement('button');
  addGraphicBtn.type = 'button';
  addGraphicBtn.className = 'timeline-add-keyframe-btn timeline-add-graphic-btn';
  addGraphicBtn.id = 'timeline-add-graphic-btn';
  addGraphicBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="13" width="14" height="6" rx="1.5" /><path d="M3 9h9" /><path d="M3 5h6" /><path d="m18 4 1.2 2.6L22 8l-2.8 1.2L18 12l-1.2-2.8L14 8l2.8-1.4z" /></svg><span class="timeline-btn-label">Graphic</span>';
  addGraphicBtn.setAttribute('aria-label', 'Add a graphic at the playhead');
  addGraphicBtn.title = 'Add a graphic at the playhead: a highlight label, a lower-third, a tag, a typed card or an icon tile';
  addGraphicBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    window.dispatchEvent(new CustomEvent('bhynd:open-graphics'));
  });
  insertGroup.appendChild(addGraphicBtn);

  // MOTION (V2.10, Motion Studio): the Motion panel — scenes where letters
  // become shapes, shapes morph and the video opens out of a shape.
  const addMotionBtn = document.createElement('button');
  addMotionBtn.type = 'button';
  addMotionBtn.className = 'timeline-add-keyframe-btn timeline-add-motion-btn';
  addMotionBtn.id = 'timeline-add-motion-btn';
  addMotionBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="17" cy="15" r="4" /><path d="M3 7c3 0 4 8 9 8" /><circle cx="4" cy="7" r="1" /></svg><span class="timeline-btn-label">Studio</span>';
  addMotionBtn.setAttribute('aria-label', 'Add a motion at the playhead');
  addMotionBtn.title = 'Add a motion at the playhead: a full stop that becomes a rolling ball, a shape that opens onto the video';
  addMotionBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    window.dispatchEvent(new CustomEvent('bhynd:open-motion'));
  });
  insertGroup.appendChild(addMotionBtn);

  // Precision (X/Y/scale%/rotation°) numeric fields: shown inline (hidden by
  // default) on mobile/tablet, the same as always — the primary way to set
  // these values is direct manipulation on the canvas (drag/resize/rotate —
  // see videoCanvasControls.js and the existing canvasTransform.js
  // gestures), this toggle just reveals them for anyone who wants to type
  // an exact value. On desktop (per options.isDesktopGetter), there's room
  // for a real side panel instead, so the click routes to React's
  // onAdvancedToggle and relocatePrecisionFields (driven from tick(), see
  // below) moves these exact fields there instead of toggling them inline.
  // Zoom controls sit with the other view controls, left of Advanced.
  const zoomControls = document.createElement('div');
  zoomControls.className = 'timeline-zoom-controls';
  const makeZoomBtn = (id, label, title) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'timeline-zoom-btn';
    b.id = id;
    b.textContent = label;
    b.title = title;
    return b;
  };
  const zoomOutBtn = makeZoomBtn('timeline-zoom-out', '\u2212', 'Zoom out (show more of the timeline)');
  const zoomInBtn = makeZoomBtn('timeline-zoom-in', '+', 'Zoom in (stretch the timeline so clips are readable)');
  const zoomLevel = document.createElement('span');
  zoomLevel.className = 'timeline-zoom-level';
  zoomLevel.id = 'timeline-zoom-level';
  zoomLevel.textContent = 'Fit';
  zoomOutBtn.addEventListener('click', () => applyTimelineZoom(timelineZoom / TIMELINE_ZOOM_STEP));
  zoomInBtn.addEventListener('click', () => applyTimelineZoom(timelineZoom * TIMELINE_ZOOM_STEP));
  // Double-clicking the level is the quick way back to "everything visible".
  // Double-clicking the level is the quick way back to the starting zoom.
  zoomLevel.title = 'Double-click to go back to the starting zoom';
  zoomLevel.addEventListener('dblclick', () => applyTimelineZoom(defaultZoom));
  zoomControls.appendChild(zoomOutBtn);
  zoomControls.appendChild(zoomLevel);
  zoomControls.appendChild(zoomInBtn);

  // RHYTHM (src/js/components/rhythm.js): jump the playhead to the previous /
  // next beat, and snap dragged clips to beats. Shown only once the audio
  // has a usable rhythm — see refreshRhythmControls.
  const rhythmControls = document.createElement('div');
  rhythmControls.className = 'timeline-zoom-controls timeline-rhythm-controls';
  rhythmControls.id = 'timeline-rhythm-controls';
  rhythmControls.hidden = true;
  const prevBeatBtn = makeZoomBtn('timeline-prev-beat', '', 'Playhead to the previous beat');
  const nextBeatBtn = makeZoomBtn('timeline-next-beat', '', 'Playhead to the next beat');
  // Icons, not music-note glyphs; the title / accessible name says what they do.
  prevBeatBtn.innerHTML = iconSvg('beat-back', { size: 14 });
  nextBeatBtn.innerHTML = iconSvg('beat-next', { size: 14 });
  prevBeatBtn.setAttribute('aria-label', prevBeatBtn.title);
  nextBeatBtn.setAttribute('aria-label', nextBeatBtn.title);
  const snapBtn = makeZoomBtn('timeline-snap-beats', 'Snap', 'Snap clips to beats while dragging');
  snapBtn.classList.add('timeline-snap-btn');
  const jump = (dir) => {
    const video = getVideo();
    if (!video) return;
    const beat = dir < 0 ? rhythm.previousBeatBefore(getTimelineTime()) : rhythm.nextBeatAfter(getTimelineTime());
    if (beat) seekTimeline(beat.time);
  };
  prevBeatBtn.addEventListener('click', () => jump(-1));
  nextBeatBtn.addEventListener('click', () => jump(1));
  snapBtn.addEventListener('click', () => rhythm.setSnapToBeats(!appState.snapToBeats));
  rhythmControls.appendChild(prevBeatBtn);
  rhythmControls.appendChild(nextBeatBtn);
  rhythmControls.appendChild(snapBtn);
  controlsRow.appendChild(rhythmControls);
  controlsRow.appendChild(zoomControls);

  const advancedBtn = document.createElement('button');
  advancedBtn.type = 'button';
  advancedBtn.className = 'timeline-advanced-toggle';
  advancedBtn.id = 'timeline-advanced-toggle';
  advancedBtn.textContent = 'Advanced';
  advancedBtn.title = 'Show precise numeric values (position/scale/rotation)';
  advancedBtn.addEventListener('click', () => {
    if (options?.isDesktopGetter?.()) {
      options.onAdvancedToggle?.();
      return;
    }
    advancedExpanded = !advancedExpanded;
    applyAdvancedState();
  });
  controlsRow.appendChild(advancedBtn);
  controlsRow.appendChild(keysBtn);


  header.appendChild(withScrollHints(controlsRow));

  container.appendChild(header);

  const scroll = document.createElement('div');
  scroll.className = 'timeline-scroll';
  scroll.id = 'timeline-scroll';

  const rulerRow = document.createElement('div');
  rulerRow.className = 'timeline-ruler-row';
  const rulerGutter = document.createElement('div');
  rulerGutter.className = 'timeline-ruler-gutter';
  // PHONES (V2.8.8): the lane names fold away to their icons so the clips get
  // the width; this corner button opens them again (remembered). Shown on
  // phone widths only (style.css); wider screens always show the names.
  const labelsBtn = document.createElement('button');
  labelsBtn.type = 'button';
  labelsBtn.className = 'timeline-labels-toggle';
  labelsBtn.id = 'timeline-labels-toggle';
  labelsBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" /><path class="timeline-labels-chevron" d="m14 10 2 2-2 2" /></svg>';
  const showLabels = (open) => {
    container.classList.toggle('lanes-labelled', open);
    labelsBtn.setAttribute('aria-pressed', String(open));
    const name = open ? 'Show lane icons only' : 'Show lane names';
    labelsBtn.setAttribute('aria-label', name);
    labelsBtn.title = name;
  };
  showLabels(readLabelsOpen());
  labelsBtn.addEventListener('click', () => {
    const open = !container.classList.contains('lanes-labelled');
    writeLabelsOpen(open);
    showLabels(open);
    // The name column changed width: the rows are sized from it.
    requestAnimationFrame(() => applyTimelineZoom(timelineZoom));
  });
  rulerGutter.appendChild(labelsBtn);
  const ruler = document.createElement('div');
  ruler.className = 'timeline-ruler';
  ruler.id = 'timeline-ruler';
  // The beats, as small ticks along the ruler's foot (see refreshBeatMarkers).
  const beatLayer = document.createElement('div');
  beatLayer.className = 'timeline-beat-layer';
  beatLayer.id = 'timeline-beat-layer';
  ruler.appendChild(beatLayer);
  rulerRow.appendChild(rulerGutter);
  rulerRow.appendChild(ruler);
  scroll.appendChild(rulerRow);

  // Video filmstrip — real frames sampled across the clip, rendered as a row
  // under the ruler so the timeline reads like a video editor's. Shares the
  // ruler's grid (168px gutter + 1fr track) so tiles line up exactly with the
  // ruler ticks and keyframe markers, and lives inside `scroll` so the single
  // existing playhead crosses it with no second indicator. Purely a VIEW of
  // #preview-video's timeline — see filmstrip.js on why it owns no time state.
  const filmstripRow = document.createElement('div');
  filmstripRow.className = 'timeline-filmstrip-row';
  const filmstripGutter = document.createElement('div');
  filmstripGutter.className = 'timeline-filmstrip-gutter';
  // The same label element (and so the same icon and spacing) as every lane.
  const filmstripLabel = document.createElement('span');
  filmstripLabel.className = 'timeline-lane-label';
  filmstripLabel.textContent = 'Video';
  filmstripGutter.appendChild(filmstripLabel);
  // The filmstrip track itself clips its tiles (overflow:hidden gives the
  // strip its rounded outer edge), so keyframe markers can't live INSIDE it —
  // one at t=0 or t=duration would be sliced in half by that clip. This
  // positioned wrapper holds both the strip and the marker overlay as
  // siblings sharing one coordinate space, so markers sit ON the video row
  // (CapCut-style: keyframes belong to the clip they animate, not to a lane
  // of their own) without being subject to the strip's clipping.
  const filmstripStack = document.createElement('div');
  filmstripStack.className = 'timeline-filmstrip-stack';
  const filmstripTrack = document.createElement('div');
  filmstripTrack.className = 'timeline-filmstrip-track';
  filmstripTrack.id = 'timeline-filmstrip-track';
  // THE keyframe track — one ◆ per keyframe ENTRY (whatever properties it
  // holds), not four per-property tracks. The Position/Scale/Rotation/Opacity
  // rows below still exist for VALUE EDITING (the Advanced numeric fields —
  // see relocatePrecisionFields) but host no markers. `pointer-events` is off
  // on the overlay itself and back on for each marker (see style.css), so
  // clicking the empty space between markers still scrubs the filmstrip
  // underneath exactly as it did before the markers moved here.
  const keyframeTrack = document.createElement('div');
  keyframeTrack.className = 'timeline-keyframe-overlay';
  keyframeTrack.id = 'timeline-keyframe-overlay';
  // THE VIDEO'S PIECES (V2.5.0, src/js/components/videoEditing.js): one box
  // per piece of the edit list over the strip, with its trim handles. The
  // layer itself lets the pointer through, so pressing the strip still
  // scrubs; only the handles take it.
  const piecesLayer = document.createElement('div');
  piecesLayer.className = 'timeline-video-pieces';
  piecesLayer.id = 'timeline-video-pieces';
  // SCENES IN THE VIDEO'S OWN ROW (V2.9.25): a scene takes the picture's
  // place for its span, so its clip sits on the strip, over the footage it
  // replaces — not on a lane of its own. A track like any clip lane (the
  // clips' drag code looks for one), letting the pointer through between clips.
  const sceneLayer = document.createElement('div');
  sceneLayer.className = 'timeline-lane-track timeline-scene-layer';
  // The scenes' track id it always had: scenes live here now.
  sceneLayer.id = 'timeline-interlude-track';
  filmstripStack.appendChild(filmstripTrack);
  filmstripStack.appendChild(piecesLayer);
  filmstripStack.appendChild(sceneLayer);
  filmstripStack.appendChild(keyframeTrack);
  // The video row gets the same gutter-mounted "+" as every other lane, so
  // "add content to this track" is one consistent gesture — and, like the
  // others, stays put while the strip pans beneath it.
  const addVideoBtn = buildAddButton('timeline-add-video-btn', 'Upload a video');
  filmstripGutter.appendChild(addVideoBtn);
  filmstripRow.dataset.lane = 'video';
  addCollapseToggle(filmstripRow, filmstripGutter, 'video', 'Video');
  filmstripRow.appendChild(filmstripGutter);
  filmstripRow.appendChild(filmstripStack);
  scroll.appendChild(filmstripRow);

  const lanesEl = document.createElement('div');
  lanesEl.id = 'timeline-lanes';
  laneEls = {};

  // The two AUDIO lanes, directly under the video row — see buildAudioLane.
  // Two separate lanes, never one: "+ Sound" places a short effect at an
  // instant, "+ Audio" lays a long imported track across a span. They are
  // different editing gestures and are kept visually and structurally
  // distinct for that reason.
  const sfxLane = buildAudioLane('sfx', 'SFX', 'Add a sound effect at the playhead');
  const audioLane = buildAudioLane('audio', 'Audio', 'Import a music, ambience or voiceover file');
  // THE VIDEO'S OWN SOUND (V2.9.25, src/js/components/videoSound.js): its own
  // lane, right under the picture — split it, silence a part, set a part's
  // level, fades and volume keyframes. It has no "+": it is the video's.
  const videoSoundLane = buildAudioLane('videosound', 'Video sound', '');
  videoSoundLane.addBtn.hidden = true;
  videoSoundLane.addBtn.style.display = 'none';

  // Text overlays get their own lane, above the audio lanes: they're a
  // VISUAL element, so they belong next to the picture rather than under the
  // sound. Built with buildAudioLane because a span-shaped clip lane is a
  // span-shaped clip lane — only what the clips MEAN differs.
  const textLane = buildAudioLane('text', 'Text', 'Add a text overlay at the playhead');

  // Manually placed CAPTIONS get a lane of their own, above the overlays.
  // They are the same record type (shared/textElement.js — one model, two
  // kinds) and share every gesture, so this is presentation only: a caption
  // and an overlay differ in what they MEAN, and putting a caption you timed
  // yourself on its own row next to the transcript is what makes that
  // difference visible while editing.
  const captionsLane = buildAudioLane('captions', 'Captions', 'Add a caption at the playhead');

  // CINEMATIC TEXT INTERLUDES get the top lane, directly under the picture:
  // for their span they REPLACE the picture (see shared/textElement.js), so
  // they belong next to it. Same record type and same gestures as the two
  // text lanes below — this lane is presentation only.
  const interludeLane = buildAudioLane('interlude', 'Scenes', 'Add a scene at the playhead — a full-frame card over your video, the audio keeps playing');
  interludeLane.addBtn.id = 'timeline-add-interlude-lane-btn';
  // Hidden until the project has an interlude (see refreshTextLane).
  interludeLane.row.hidden = true;
  // Its own track gives up the id to the strip's scene layer (V2.9.25).
  interludeLane.track.id = 'timeline-interlude-lane-track';
  // IMAGE LAYERS get the lane directly under the picture they sit on — and,
  // like the Cinematic lane, only take room once there is one.
  const imagesLane = buildAudioLane('images', 'Images', 'Add a picture at the playhead');
  imagesLane.row.hidden = true;
  lanesEl.appendChild(videoSoundLane.row);
  lanesEl.appendChild(imagesLane.row);
  // SHAPE LAYERS: their own lane, like images — and only once there is one.
  const shapesLane = buildAudioLane('shapes', 'Shapes', 'Add a shape at the playhead');
  shapesLane.row.hidden = true;
  lanesEl.appendChild(shapesLane.row);
  // GRAPHICS (V2.9.29): their own lane, only once there is one.
  const graphicsLane = buildAudioLane('graphics', 'Graphics', 'Add a graphic at the playhead');
  graphicsLane.row.hidden = true;
  lanesEl.appendChild(graphicsLane.row);
  // MOTION (V2.10, Motion Studio): its own lane, only once there is one.
  const motionLane = buildAudioLane('motions', 'Motion', 'Add a motion at the playhead');
  motionLane.row.hidden = true;
  lanesEl.appendChild(motionLane.row);
  // LISTS OF CARDS (V2.9.5): their own lane, only once there is one — a list
  // is one clip (one thing to select, delete, put behind someone), its cards
  // marks on it at the moments they are said (each one tapped to edit it,
  // dragged to change when it lights up).
  const listsLane = buildAudioLane('lists', 'Lists', 'Add a list of cards at the playhead');
  listsLane.row.hidden = true;
  lanesEl.appendChild(listsLane.row);
  // OBJECT-AWARE EFFECTS: their own lane, only once there is one. They are
  // added from the Objects panel — an effect needs a tracked object — so the
  // lane has no "+" of its own.
  const effectsLane = buildAudioLane('effects', 'Effects', 'Effects are added from the Objects panel');
  effectsLane.row.hidden = true;
  effectsLane.addBtn.hidden = true;
  effectsLane.addBtn.style.display = 'none';
  lanesEl.appendChild(effectsLane.row);
  lanesEl.appendChild(interludeLane.row);
  lanesEl.appendChild(captionsLane.row);
  lanesEl.appendChild(textLane.row);
  lanesEl.appendChild(sfxLane.row);
  lanesEl.appendChild(audioLane.row);

  // Off-DOM parent for the property rows — see the appendChild below for why
  // they're built but never shown in the timeline. Keeping them in a real
  // container (rather than leaving them orphaned) is what lets
  // relocatePrecisionFields put them back when the Advanced panel closes.
  const detachedPropertyRows = document.createElement('div');

  LANES.forEach((lane) => {
    const row = document.createElement('div');
    // `timeline-property-lane` is what hides this row's (unused) track — the
    // markers live on the filmstrip now, and the audio lanes above are the
    // only other rows with a real, interactive track.
    row.className = 'timeline-lane timeline-property-lane';
    row.dataset.lane = lane.key;

    const gutter = document.createElement('div');
    gutter.className = 'timeline-lane-gutter';
    const label = document.createElement('span');
    label.className = 'timeline-lane-label';
    label.textContent = lane.label;
    gutter.appendChild(label);

    // Precision fields live in this dedicated group (not appended directly
    // into `gutter`) so relocatePrecisionFields() can move the WHOLE group
    // — same input elements, same listeners, same `inputs` map entries —
    // between here (inline, mobile/tablet's Advanced toggle) and the
    // desktop Advanced side panel, rather than needing two separate sets of
    // inputs kept in sync with each other.
    const precisionGroup = document.createElement('div');
    precisionGroup.className = 'timeline-precision-group';

    const inputs = {};
    lane.properties.forEach(({ property, fieldLabel }) => {
      if (fieldLabel) {
        const miniLabel = document.createElement('span');
        miniLabel.className = 'timeline-precision-field';
        miniLabel.style.fontSize = '9px';
        miniLabel.style.color = 'var(--text-muted)';
        miniLabel.textContent = fieldLabel;
        precisionGroup.appendChild(miniLabel);
      }
      const input = document.createElement('input');
      input.type = 'number';
      input.className = 'timeline-lane-input timeline-precision-field';
      input.dataset.property = property;
      // A number input can fire a spurious extra 'change' on blur (e.g. the
      // browser re-committing the same value when focus moves to a marker
      // being clicked elsewhere on the timeline) — without this guard that
      // re-fire would call setValue() a second time, but now at WHATEVER
      // the playhead happens to be at that later moment (often no longer
      // the time the user actually intended), silently corrupting an
      // unrelated keyframe. Only real value changes reach setValue().
      input.dataset.lastCommitted = '';
      input.addEventListener('change', () => {
        const raw = input.value;
        if (raw === input.dataset.lastCommitted) return;
        const value = parseFloat(raw);
        if (!Number.isFinite(value)) return;
        input.dataset.lastCommitted = raw;
        keyframeEngine.setValue(property, value);
      });
      precisionGroup.appendChild(input);
      inputs[property] = input;
    });
    gutter.appendChild(precisionGroup);

    const track = document.createElement('div');
    track.className = 'timeline-lane-track';

    row.appendChild(gutter);
    row.appendChild(track);
    // NOT added to the timeline. These four rows (Position / Scale /
    // Rotation / Opacity) were only ever a label plus numeric fields — their
    // own track is CSS-hidden and hosts no markers, the keyframe diamonds
    // live on the filmstrip row instead — so as timeline rows they cost
    // vertical space and showed nothing. The fields themselves are still
    // built, still live, and still reachable: relocatePrecisionFields() moves
    // these exact elements into the Advanced side panel, which is now their
    // only home. Keyframing is completely untouched by this.
    detachedPropertyRows.appendChild(row);

    laneEls[lane.key] = { track, inputs, gutter, precisionGroup, label: lane.label };
  });

  scroll.appendChild(lanesEl);

  // Single playhead line, absolutely positioned within `scroll` (spans the
  // ruler + every lane below it — one shared coordinate space).
  const playhead = document.createElement('div');
  playhead.className = 'timeline-playhead';
  playhead.id = 'timeline-playhead';
  scroll.appendChild(playhead);

  container.appendChild(scroll);

  return {
    header, playbackRow: playbackWrap, playBtn, undoBtn, redoBtn, splitBtn, videoChip, targetLabel, targetTooltip,
    addBtn, keyframeEarlierBtn, keyframeLaterBtn, advancedBtn, timeReadout, durationReadout, ruler, beatLayer, rhythmControls, snapBtn, scroll, playhead, keyframeTrack, filmstripTrack, piecesLayer,
    sfxTrack: sfxLane.track, audioTrack: audioLane.track, textTrack: textLane.track,
    videoSoundTrack: videoSoundLane.track, videoSoundRow: videoSoundLane.row,
    // Scenes are drawn on the video strip (V2.9.25); their old row stays hidden.
    captionsTrack: captionsLane.track, interludeTrack: sceneLayer, interludeRow: interludeLane.row, addInterludeBtn: interludeLane.addBtn,
    imagesTrack: imagesLane.track, imagesRow: imagesLane.row, addImagesLaneBtn: imagesLane.addBtn,
    shapesTrack: shapesLane.track, shapesRow: shapesLane.row, addShapesLaneBtn: shapesLane.addBtn,
    graphicsTrack: graphicsLane.track, graphicsRow: graphicsLane.row, addGraphicsLaneBtn: graphicsLane.addBtn,
    motionTrack: motionLane.track, motionRow: motionLane.row, addMotionLaneBtn: motionLane.addBtn,
    listsTrack: listsLane.track, listsRow: listsLane.row, addListsLaneBtn: listsLane.addBtn,
    effectsTrack: effectsLane.track, effectsRow: effectsLane.row,
    addSoundBtn: sfxLane.addBtn, addAudioBtn: audioLane.addBtn, addTextBtn: textLane.addBtn,
    addCaptionBtn: captionsLane.addBtn, addVideoBtn,
    zoomInBtn, zoomOutBtn, zoomLevel
  };
}

/**
 * One audio lane row: a gutter with its name and its own "+" action, and a
 * full-width track the clips are drawn into. Identical structure for both
 * lanes so they read as one system; only the label, the button and what the
 * button does differ.
 */
// --- Collapsing a lane -------------------------------------------------------
//
// Any lane — the video strip included — folds down to a slim strip that still
// shows WHERE its clips are, so a busy lane (a project's SFX can run to dozens
// of clips) can be put out of the way to work on another. Which lanes are
// folded is an editor preference, remembered per browser, not project data.
const COLLAPSED_STORAGE_KEY = 'bhynd.timeline.collapsed';

function readCollapsedLanes() {
  try {
    const list = JSON.parse(window.localStorage.getItem(COLLAPSED_STORAGE_KEY) || '[]');
    return new Set(Array.isArray(list) ? list : []);
  } catch {
    return new Set();
  }
}

function writeCollapsedLanes(set) {
  try { window.localStorage.setItem(COLLAPSED_STORAGE_KEY, JSON.stringify([...set])); } catch { /* preference only */ }
}

function setLaneCollapsed(row, button, key, label, collapsed) {
  row.classList.toggle('is-collapsed', collapsed);
  button.setAttribute('aria-expanded', String(!collapsed));
  button.setAttribute('aria-label', `${collapsed ? 'Expand' : 'Collapse'} ${label}`);
  button.title = collapsed ? `Expand ${label}` : `Collapse ${label}`;
}

/** Puts the fold toggle at the front of a lane's label column, restoring how the user last left it. */
function addCollapseToggle(row, gutter, key, label) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'timeline-lane-collapse';
  button.dataset.collapseLane = key;
  button.innerHTML = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
  // Never a scrub or a clip gesture underneath.
  button.addEventListener('pointerdown', (e) => e.stopPropagation());
  button.addEventListener('click', (e) => {
    e.stopPropagation();
    const collapsed = readCollapsedLanes();
    const next = !row.classList.contains('is-collapsed');
    if (next) collapsed.add(key); else collapsed.delete(key);
    writeCollapsedLanes(collapsed);
    setLaneCollapsed(row, button, key, label, next);
  });
  setLaneCollapsed(row, button, key, label, readCollapsedLanes().has(key));
  gutter.insertBefore(button, gutter.firstChild);
  return button;
}

function buildAudioLane(key, label, addTitle) {
  const row = document.createElement('div');
  row.className = 'timeline-lane timeline-audio-lane';
  row.dataset.lane = key;

  const gutter = document.createElement('div');
  gutter.className = 'timeline-lane-gutter';
  const labelEl = document.createElement('span');
  labelEl.className = 'timeline-lane-label';
  labelEl.textContent = label;
  gutter.appendChild(labelEl);

  const track = document.createElement('div');
  track.className = 'timeline-lane-track timeline-audio-track';
  track.id = `timeline-${key}-track`;

  // The add control lives in the GUTTER, beside the lane's name.
  //
  // It used to sit inside the strip, on the reasoning that the strip is where
  // content goes so that is where the control to add content belongs. That
  // held while the timeline always fitted its panel. It stopped holding the
  // moment the timeline could pan: the strip scrolls, so an in-strip control
  // scrolls away with it — it drifted left across the labels and then off
  // screen entirely, leaving no way to add anything at the playhead, which is
  // exactly when you want to.
  //
  // The gutter is already sticky (it is the label column), so a control
  // mounted here is always reachable at any zoom or scroll position, and
  // unlike a sticky in-strip button it can never sit on top of a clip.
  gutter.appendChild(buildAddButton(`timeline-add-${key}-btn`, addTitle));
  addCollapseToggle(row, gutter, key, label);

  row.appendChild(gutter);
  row.appendChild(track);
  return { row, track, addBtn: gutter.querySelector('.timeline-add-clip-btn'), gutter };
}

/**
 * The in-strip "+" control. Pinned to the strip's left edge and deliberately
 * subdued until hovered: it sits in the same space clips occupy, so it has to
 * read as an affordance rather than compete with the content. It is above the
 * clips in z-order and stops its own pointer events, so clicking it never
 * also scrubs the timeline or starts a clip drag underneath.
 */
function buildAddButton(id, title) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'timeline-add-clip-btn';
  btn.id = id;
  btn.title = title;
  btn.setAttribute('aria-label', title);
  btn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M12 5v14M5 12h14" /></svg>';
  // pointerdown (not just click) — the lane tracks and the filmstrip both
  // scrub on pointerdown, which would otherwise fire underneath this button.
  btn.addEventListener('pointerdown', (e) => e.stopPropagation());
  return btn;
}

function timeToX(time, trackWidth, duration) {
  if (!duration || duration <= 0) return 0;
  return Math.max(0, Math.min(trackWidth, (time / duration) * trackWidth));
}

function xToTime(x, trackWidth, duration) {
  if (!duration || trackWidth <= 0) return 0;
  return Math.max(0, Math.min(duration, (x / trackWidth) * duration));
}

let lastTickKey = '';
const RULER_LABEL_MIN_PX = 64;

function refreshRulerTicks(duration) {
  // The ruler's full (zoomed) width, bucketed so a resize or zoom re-spaces
  // the labels but an ordinary frame doesn't rebuild them.
  const rulerWidth = els.ruler.offsetWidth || 0;
  const key = `${duration}|${Math.round(rulerWidth / 32)}`;
  if (key === lastTickKey) return;
  lastTickKey = key;
  els.ruler.querySelectorAll('.timeline-ruler-tick').forEach((el) => el.remove());
  if (!duration || duration <= 0) return;

  // As many labels as fit at least RULER_LABEL_MIN_PX apart (never fewer
  // than two), on a "nice" step.
  const fits = Math.max(2, Math.floor(rulerWidth / RULER_LABEL_MIN_PX));
  const rawStep = duration / fits;
  const niceSteps = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
  const step = niceSteps.find((s) => s >= rawStep) || niceSteps[niceSteps.length - 1];

  for (let t = 0; t <= duration; t += step) {
    const tick = document.createElement('div');
    tick.className = 'timeline-ruler-tick';
    tick.style.left = `${(t / duration) * 100}%`;
    tick.textContent = formatTime(t);
    els.ruler.appendChild(tick);
  }
}

// --- Beat markers -------------------------------------------------------------
//
// The rhythm (src/js/components/rhythm.js) as ticks along the ruler's foot:
// a short faint tick per beat, a taller brighter one per downbeat — enough to
// see the pulse without competing with the clips. Positioned in % of the
// clip, like everything else on the timeline, so zooming needs no redraw;
// rebuilt only when the beats themselves change.
let lastBeatsRef = null;
let lastBeatsDuration = -1;

function refreshBeatMarkers(duration) {
  const beats = rhythm.getTimelineBeats();
  if (beats === lastBeatsRef && duration === lastBeatsDuration) return;
  lastBeatsRef = beats;
  lastBeatsDuration = duration;
  els.beatLayer.replaceChildren();
  if (!(duration > 0)) return;
  const frag = document.createDocumentFragment();
  beats.forEach((b) => {
    const m = document.createElement('div');
    m.className = b.type === 'downbeat' ? 'timeline-beat is-downbeat' : 'timeline-beat';
    m.style.left = `${(b.time / duration) * 100}%`;
    // Stronger beats read a little brighter.
    m.style.opacity = String(0.35 + 0.65 * (b.strength ?? 1));
    frag.appendChild(m);
  });
  els.beatLayer.appendChild(frag);
}

function refreshRhythmControls() {
  const usable = rhythm.getTimelineBeats().length > 0;
  if (els.rhythmControls.hidden === usable) els.rhythmControls.hidden = !usable;
  els.snapBtn.classList.toggle('active', !!appState.snapToBeats);
  els.snapBtn.setAttribute('aria-pressed', String(!!appState.snapToBeats));
}

function refreshPlayhead(currentTime, duration) {
  const rulerRect = els.ruler.getBoundingClientRect();
  const scrollRect = els.scroll.getBoundingClientRect();
  if (!rulerRect.width) return;
  const x = timeToX(currentTime, rulerRect.width, duration);
  const left = (rulerRect.left - scrollRect.left) + els.scroll.scrollLeft + x;
  els.playhead.style.left = `${left}px`;
  // Full height of the CONTENT, not of the visible box. The line is absolute
  // inside the scroll container, where `bottom: 0` resolves against the
  // visible area — so once stacked clips made the lanes taller than the
  // panel, it stopped one screen-height down and scrolled away with the
  // content. Measured off the lanes block (the last content child), never off
  // scrollHeight, which would include the line itself and could never shrink.
  // ...and it ENDS where the last lane ends: it used to run on to the bottom
  // of the panel, a line hanging below the audio clip in empty space.
  const lanes = document.getElementById('timeline-lanes');
  if (lanes) {
    let lastVisible = null;
    for (let i = lanes.children.length - 1; i >= 0 && !lastVisible; i--) {
      if (lanes.children[i].offsetHeight > 0) lastVisible = lanes.children[i];
    }
    // The bottom of the last lane's CLIPS when it has any — a clip sits a
    // little inside its lane, so the lane's own edge left the line poking a
    // few pixels out below the clip — otherwise the lane's own edge.
    const scrollTop = els.scroll.getBoundingClientRect().top - els.scroll.scrollTop;
    let edge = null;
    if (lastVisible) {
      const clips = lastVisible.querySelectorAll('.timeline-audio-clip, .timeline-text-clip, .timeline-sfx-clip');
      clips.forEach((c) => {
        const r = c.getBoundingClientRect();
        if (r.height > 0) edge = Math.max(edge ?? -Infinity, r.bottom);
      });
      if (edge == null) edge = lastVisible.getBoundingClientRect().bottom;
    }
    const bottom = edge != null ? edge - scrollTop : lanes.offsetTop + lanes.offsetHeight;
    const height = Math.ceil(bottom);
    const value = `${height}px`;
    if (els.playhead.style.height !== value) {
      els.playhead.style.height = value;
      els.playhead.style.bottom = 'auto';
    }
  }
  // Driven from the SAME position the playhead was just drawn at, once per
  // frame, so the viewport can never disagree with where the playhead is —
  // and no extra layout is measured to do it.
  followPlayhead(left);
}

function clearMarkers(track) {
  track.querySelectorAll('.timeline-marker').forEach((el) => el.remove());
}

/**
 * Where a time sits across a host's span, as a CSS left: a clamp keeps a
 * diamond exactly on a clip's start or end edge whole instead of half-hidden
 * by the clip's own clipping.
 */
function markerLeft(t, span) {
  // A caption's keyframes are in the ORIGINAL's time, its clip on the
  // timeline (V2.5.0): placed where the edit list puts that moment.
  const at = span.toTimeline ? span.toTimeline(t) : t;
  if (at == null) return null;
  return spanLeft(at, span);
}

/**
 * THE DIAMOND UNDER THE PLAYHEAD (V2.9.16): when the selected thing has a
 * keyframe right at the playhead, that diamond grows and glows, so it shows
 * on both sides of the playhead's line — a fresh keyframe reads as "landed
 * here" at a glance instead of vanishing under the line.
 */
/**
 * Tells the keyframe curve button (KeyframeCurveButton.jsx) which keyframe
 * the playhead is on — its time, its curve, whether it is the first — or
 * that it is on none.
 */
function showKeyframeCurve(onKeyframe) {
  const at = onKeyframe ? keyframeEngine.keyframeTimeAtPlayhead() : null;
  if (at == null) { useKeyframeCurveStore.getState().show(null, null, false); return; }
  const entries = keyframeEngine.getKeyframeEntries();
  const entry = entries.find((e) => Math.abs(e.t - at) < 1e-6);
  const first = !entries.some((e) => Number.isFinite(e.t) && e.t < at - 1e-6);
  useKeyframeCurveStore.getState().show(at, entry?.easing || null, first);
}

function markDiamondAtPlayhead(onKeyframe) {
  const playhead = document.getElementById('timeline-playhead');
  const markers = els?.scroll?.querySelectorAll('.timeline-marker:not(.is-passive)') || [];
  if (!markers.length) return;
  const px = onKeyframe && playhead ? playhead.getBoundingClientRect().left + 1 : null;
  markers.forEach((m) => {
    const r = m.getBoundingClientRect();
    m.classList.toggle('at-playhead', px != null && !m.hidden && Math.abs(r.left + r.width / 2 - px) <= 4);
  });
}

/** A TIMELINE moment's place across the span's host element. */
function spanLeft(at, span) {
  const pct = ((at - span.start) / Math.max(1e-6, span.end - span.start)) * 100;
  return span.clamp ? `clamp(5px, ${pct}%, calc(100% - 5px))` : `${pct}%`;
}

/** The time a keyframe dragged to timeline moment `at` takes, in its own time. */
function spanTimeFor(at, span) {
  return span.toSource ? span.toSource(at) : at;
}

/**
 * A transcript caption's span for its keyframe diamonds: its clip as drawn
 * (captionOnTimeline), with the way between the two times — so a diamond sits
 * on the very moment it was set, even on a caption a cut runs through, and a
 * diamond in footage that was cut away is not shown. null: the caption is not
 * on the timeline at all.
 */
function captionKeyframeSpan(event) {
  const shown = captionOnTimeline(event);
  if (!shown) return null;
  const span = { start: shown.start, end: shown.end, clamp: true };
  if (!isUncut()) {
    span.toTimeline = (t) => timelineTimeAt(t);
    span.toSource = (t) => sourceTimeAt(t);
  }
  return span;
}

/**
 * A keyframe of something that is NOT selected, on its own clip: a small dim
 * diamond that only says "this has a keyframe here". Selecting the object
 * turns its diamonds into the editable ones (buildMarker).
 */
function buildPassiveMarker(t, span) {
  const marker = document.createElement('div');
  marker.className = 'timeline-marker filled is-passive';
  if (markerLeft(t, span) == null) marker.hidden = true;
  marker.style.left = markerLeft(t, span);
  marker.title = `Keyframe @ ${t.toFixed(2)}s — select this to edit it`;
  return marker;
}

/**
 * One editable keyframe of the ACTIVE target, on that target's own clip (or
 * on the video strip, for the video). `span` is the time range the host
 * element covers — the whole clip for the video strip, the clip's own
 * [start, end] for a caption or text clip — so position and drag both map
 * through it.
 */
function buildMarker(entry, span, role) {
  const marker = document.createElement('div');
  marker.className = 'timeline-marker';
  // Every entry on the unified lane always has at least one property value
  // by construction (see shared/keyframes.js's upsertKeyframeEntry) — no
  // per-lane "does THIS lane's property happen to be in this entry" filter
  // needed now that there's one shared track instead of four.
  marker.classList.add('filled');
  // `role` is 'start' | 'end' | null — null for every keyframe strictly
  // BETWEEN the first and last in a sequence of 3+, which are neither. Only
  // 'end' gets a second color (see style.css's --keyframe-end-color); the
  // sequence's first keyframe already reads as "the start" by being the
  // plain accent color every OTHER marker in the app already uses, so it
  // needs no marking of its own beyond the label below. A lone keyframe
  // gets role=null too (refreshLanes never marks it 'end' — nothing to
  // distinguish it FROM).
  if (role === 'end') marker.classList.add('marker-end');
  if (selectedKeyframe() != null && Math.abs(entry.t - selectedKeyframe()) <= 0.03) marker.classList.add('selected');
  const left = markerLeft(entry.t, span);
  if (left == null) marker.hidden = true; // in footage that was cut away
  else marker.style.left = left;
  marker.dataset.time = String(entry.t);
  const roleLabel = role === 'start' ? 'Start ' : role === 'end' ? 'End ' : '';
  marker.title = `${roleLabel}keyframe @ ${entry.t.toFixed(2)}s — click to jump, drag to retime, Delete to remove`;
  marker.tabIndex = 0;

  // A plain click and the start of a drag both begin with the same
  // pointerdown — they're only distinguished by whether the pointer has
  // moved past a small pixel threshold before release. Getting this wrong
  // (treating every click as a micro-drag) used to silently nudge a
  // keyframe's time by a few hundredths of a second on every single click,
  // and — combined with rebuilding markers every animation frame — made
  // clicking/selecting/deleting a marker unreliable. `moved` tracks real
  // pixel movement; `moveKeyframeAt` only fires when it crosses the
  // threshold, so a plain click is a pure no-op on the DATA (selection +
  // seek only, via the `click` listener below).
  const DRAG_THRESHOLD_PX = 3;
  marker.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    marker.setPointerCapture(e.pointerId);
    dragMarker = { fromTime: entry.t, trackEl: marker.parentElement, startClientX: e.clientX, moved: false };
  });
  marker.addEventListener('pointermove', (e) => {
    if (!dragMarker || dragMarker.trackEl !== marker.parentElement) return;
    if (!dragMarker.moved && Math.abs(e.clientX - dragMarker.startClientX) < DRAG_THRESHOLD_PX) return;
    dragMarker.moved = true;
    const rect = marker.parentElement.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    marker.style.left = spanLeft(span.start + (x / rect.width) * (span.end - span.start), span);
  });
  marker.addEventListener('pointerup', (e) => {
    if (!dragMarker) return;
    if (dragMarker.moved) {
      const rect = marker.parentElement.getBoundingClientRect();
      const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
      const newTime = spanTimeFor(span.start + (x / rect.width) * (span.end - span.start), span);
      keyframeEngine.moveKeyframeAt(dragMarker.fromTime, newTime);
      setSelectedKeyframe(newTime);
    }
    dragMarker = null;
  });
  marker.addEventListener('click', (e) => {
    e.stopPropagation();
    // A caption's keyframes are in source time; the video's and a text element's in timeline time.
    const host = keyframeEngine.getActiveTargetHost();
    if (host && !['video', 'text', 'image', 'shape', 'graphic', 'sound', 'audio', 'videosound', 'effect'].includes(host.kind)) seekSource(entry.t);
    else seekTimeline(entry.t);
    setSelectedKeyframe(entry.t);
  });
  marker.addEventListener('keydown', (e) => {
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      // Handled HERE, and only here: left to bubble, the same key reached the
      // document's Delete handler next — which, the keyframe now gone, deleted
      // whatever object was selected (a cinematic card, with its keyframe).
      e.stopPropagation();
      keyframeEngine.deleteKeyframeAt(entry.t);
      setSelectedKeyframe(null);
    }
  });

  return marker;
}

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Delete' && e.key !== 'Backspace') return;
  // Already handled (the Motion Studio page deletes its own parts and keys).
  if (e.defaultPrevented) return;
  // Never steal a keystroke aimed at a text field. This used to check only
  // INPUT, which missed the TEXTAREA the Overlay panel's Content field
  // actually is — so pressing Backspace to fix a typo while typing an
  // overlay's text deleted the whole element off the timeline instead. Any
  // editable surface counts, not a list of tag names that has to be kept up
  // to date with the UI.
  const focused = document.activeElement;
  if (focused && (
    focused.tagName === 'INPUT'
    || focused.tagName === 'TEXTAREA'
    || focused.tagName === 'SELECT'
    || focused.isContentEditable
  )) return;

  // Whatever is selected goes — the same rule as the Delete button
  // (deleteSelection.js, which keeps the order: a keyframe before its
  // object, a piece of the video, an audio clip, a text, a caption, an
  // image, a shape, an object effect). Shift+Delete leaves a gap where a
  // piece of the video was.
  if (deleteSelection({ keepGap: e.shiftKey })) e.preventDefault();
});

// Signature of "what markers should exist right now" (entry times + values +
// which marker is selected) — rebuilding the marker DOM on EVERY animation
// frame (this function used to) meant a marker element could be destroyed
// and replaced mid-click/mid-focus, making it impossible to reliably click,
// focus, drag, or Delete one (confirmed: it made Playwright's own click
// retry forever with "element was detached from the DOM"). Markers are now
// only rebuilt when the underlying keyframe DATA (or the selection
// highlight) actually changes, and never while a marker is being dragged —
// scrubbing the playhead alone never touches this signature, so it doesn't
// disturb an in-progress interaction either.
// --- Which clip a keyframe belongs to ----------------------------------------
//
// Keyframes are drawn ON THE CLIP THEY ANIMATE (CapCut-style): the video's on
// the video strip, a caption's on its caption clip, a text overlay's or
// cinematic card's on its own clip. Before, every target's diamonds went on
// the video strip, so a caption's keyframes looked like the video's.

/** The caption clip (shared/captionEvent.js) a transcript caption, word or group is in. */
function captionEventFor({ phraseStart = null, wordIndex = null }) {
  const events = appState.captionEvents || [];
  if (wordIndex != null) {
    const byWord = events.find((e) => (e.wordIndices || []).includes(wordIndex));
    if (byWord) return byWord;
  }
  if (phraseStart == null) return null;
  // A phrase's transform key is its start in hundredths (shared/captionTransform.js).
  return events.find((e) => Math.round(e.start * 100) === Math.round(phraseStart * 100))
    || events.find((e) => phraseStart >= e.start && phraseStart < e.end)
    || null;
}

function clipElement(id) {
  return id ? els.scroll.querySelector(`[data-clip-id="${CSS.escape(id)}"]`) : null;
}

const VIDEO_HOST_KEY = 'video';

/** The active target's host: the element its diamonds go on, and the time span that element covers. */
function activeKeyframeHost(duration) {
  const host = keyframeEngine.getActiveTargetHost();
  const videoHost = { key: VIDEO_HOST_KEY, el: els.keyframeTrack, span: { start: 0, end: duration } };
  if (!host || host.kind === 'video') return videoHost;
  // A sound's or a track's volume keyframes (V2.9.0) sit on its own clip.
  if (host.kind === 'sound' || host.kind === 'audio' || host.kind === 'videosound') {
    const span = audioKeyframeTarget.audioClipSpan(host.id);
    const el = clipElement(host.id);
    return span && el ? { key: host.id, el, span: { ...span, clamp: true } } : videoHost;
  }
  if (host.kind === 'text' || host.kind === 'image' || host.kind === 'shape' || host.kind === 'graphic' || host.kind === 'effect') {
    const list = host.kind === 'text' ? appState.textElements : host.kind === 'image' ? appState.imageLayers
      : host.kind === 'shape' ? appState.shapeLayers : host.kind === 'graphic' ? appState.graphicLayers : appState.objectEffects;
    const element = (list || []).find((e) => e.id === host.id);
    const el = clipElement(host.id);
    return element && el ? { key: host.id, el, span: { start: element.start, end: element.end, clamp: true } } : videoHost;
  }
  const event = captionEventFor({ phraseStart: host.phrase?.start ?? null, wordIndex: host.wordIndexes?.[0] ?? null });
  const el = event && clipElement(event.id);
  // A caption with no clip of its own on the timeline (no caption events
  // yet) keeps the old home rather than losing its diamonds.
  const span = event && captionKeyframeSpan(event);
  return event && el && span ? { key: event.id, el, span } : videoHost;
}

/**
 * Everything ELSE that has keyframes, grouped by the clip it is on — shown
 * as passive diamonds so a keyframed caption or overlay is recognisable at a
 * glance without selecting it. `activeEntries` is skipped (it is drawn as the
 * editable set).
 */
function passiveKeyframeHosts(duration, activeEntries, activeKey = null) {
  const byKey = new Map();
  // Skipped: only the ACTIVE target's own set (drawn as the editable one). A
  // selected object that is NOT the target (the video was picked after it)
  // keeps its diamonds here — before, it lost them altogether. `ownClip`: a
  // picture, shape, effect or sound, whose clip holds just its own set (so
  // the active one's clip is skipped whole); a caption's clip also holds its
  // words' sets, so there only the very same list is skipped.
  const add = (key, el, span, entries, ownClip = false) => {
    if (!el || !entries?.length || entries === activeEntries || (ownClip && key === activeKey)) return;
    const host = byKey.get(key) || { key, el, span, times: new Set() };
    // Only entries with a real time get a diamond (damaged data must not stop the timeline).
    entries.forEach((k) => { if (k && Number.isFinite(k.t)) host.times.add(k.t); });
    byKey.set(key, host);
  };
  add(VIDEO_HOST_KEY, els.keyframeTrack, { start: 0, end: duration }, appState.videoTransform?.keyframes);
  (appState.textElements || []).forEach((element) => {
    add(element.id, clipElement(element.id), { start: element.start, end: element.end, clamp: true }, element.keyframes);
  });
  // Pictures and shapes (V2.9.0): their keyframes count from their start. The
  // selected one's are the editable set, drawn elsewhere.
  [...(appState.imageLayers || []), ...(appState.shapeLayers || []), ...(appState.graphicLayers || []), ...(appState.objectEffects || [])].forEach((layer) => {
    if (!layer?.keyframes?.length) return;
    add(layer.id, clipElement(layer.id), { start: layer.start, end: layer.end, clamp: true }, layer.keyframes.map((k) => ({ t: k.t + layer.start })), true);
  });
  // Sounds and tracks with volume keyframes (V2.9.0), counted from their start too.
  [...(appState.soundEvents || []), ...(appState.audioTracks || [])].forEach((clip) => {
    if (!clip?.keyframes?.length) return;
    const span = audioKeyframeTarget.audioClipSpan(clip.id);
    if (span) add(clip.id, clipElement(clip.id), { ...span, clamp: true }, clip.keyframes.map((k) => ({ t: k.t + clip.startTime })), true);
  });
  // Parts of the video's own sound (V2.9.25), counted from their start.
  videoSound.getVideoSoundClips().forEach((part) => {
    if (!part.keyframes?.length) return;
    add(part.id, clipElement(part.id), { start: part.start, end: part.end, clamp: true }, part.keyframes.map((k) => ({ t: k.t + part.start })), true);
  });
  Object.entries(appState.captionTransforms || {}).forEach(([key, override]) => {
    if (!override?.keyframes?.length) return;
    // A caption's own key names its caption (shared/captionTransform.js); a
    // word's names its word; an old start-time key is read the old way.
    const captionId = captionIdOfOverrideKey(key);
    const event = captionId != null
      ? (appState.captionEvents || []).find((e) => e.id === captionId) || null
      : /^w\d+$/.test(key)
        ? captionEventFor({ wordIndex: Number(key.slice(1)) })
        : captionEventFor({ phraseStart: Number(key) / 100 });
    const span = event && captionKeyframeSpan(event);
    if (span) add(event.id, clipElement(event.id), span, override.keyframes);
  });
  return [...byKey.values()];
}

/** The marker layer inside a host element (the video strip's overlay IS its layer). */
function markerLayer(hostEl) {
  if (hostEl === els.keyframeTrack) return hostEl;
  let layer = hostEl.querySelector(':scope > .timeline-kf-layer');
  if (!layer) {
    layer = document.createElement('div');
    layer.className = 'timeline-kf-layer';
    hostEl.appendChild(layer);
  }
  return layer;
}

function refreshLanes(duration) {
  // Never while a diamond is being dragged: rebuilding would destroy it
  // mid-gesture. Otherwise each layer is rebuilt only when what it should
  // show changes — and a clip that was itself rebuilt (losing its layer)
  // simply gets a new one. Scrubbing alone changes nothing here.
  if (!dragMarker) {
    const raw = keyframeEngine.getKeyframeEntries();
    // Only entries with a real time are drawn (damaged data must not stop the timeline).
    const entries = Array.isArray(raw) && raw.every((k) => k && Number.isFinite(k.t)) ? raw : (raw || []).filter((k) => k && Number.isFinite(k.t));
    const active = activeKeyframeHost(duration);
    const passive = passiveKeyframeHosts(duration, raw, entries.length ? active.key : null);
    const wanted = new Map();
    const want = (host, build, sig) => {
      const layer = markerLayer(host.el);
      const prev = wanted.get(layer);
      wanted.set(layer, { sig: (prev?.sig || '') + sig, builds: [...(prev?.builds || []), build] });
    };
    if (entries.length) {
      want(active, (layer) => {
        // `entries` is time-sorted (shared/keyframes.js keeps it so), so the
        // first and last really are the earliest and latest.
        const lastIdx = entries.length - 1;
        entries.forEach((entry, idx) => {
          const role = entries.length < 2 ? null : idx === 0 ? 'start' : idx === lastIdx ? 'end' : null;
          layer.appendChild(buildMarker(entry, active.span, role));
        });
      }, JSON.stringify({ a: entries, s: selectedKeyframe(), span: active.span }));
    }
    passive.forEach((host) => {
      const times = [...host.times].sort((a, b) => a - b);
      want(host, (layer) => times.forEach((t) => layer.appendChild(buildPassiveMarker(t, host.span))), JSON.stringify({ p: times, span: host.span }));
    });
    // Rebuild what changed; empty the layers nothing wants any more.
    wanted.forEach(({ sig, builds }, layer) => {
      if (layer.dataset.sig === sig) return;
      clearMarkers(layer);
      builds.forEach((b) => b(layer));
      layer.dataset.sig = sig;
    });
    [els.keyframeTrack, ...els.scroll.querySelectorAll('.timeline-kf-layer')].forEach((layer) => {
      if (wanted.has(layer) || !layer.dataset.sig) return;
      clearMarkers(layer);
      layer.dataset.sig = '';
    });
  }

  // The value fields show the SELECTED target's values — nothing to show without one.
  if (!keyframeEngine.getActiveTarget()) return;
  LANES.forEach((lane) => {
    const { inputs } = laneEls[lane.key];
    lane.properties.forEach(({ property }) => {
      const input = inputs[property];
      if (document.activeElement === input) return;
      const value = keyframeEngine.getCurrentValue(property);
      const formatted = formatValue(value, property);
      input.value = formatted;
      // Keep in sync with whatever's actually displayed — see this input's
      // 'change' listener for why (guards against a spurious re-fired
      // 'change' on blur writing a stale value back into the wrong keyframe).
      input.dataset.lastCommitted = formatted;
    });
  });
}

// --- Audio lanes (sound effects + audio tracks) ----------------------------
// Same rebuild discipline as the keyframe markers above, for the same reason:
// a clip element destroyed and recreated mid-gesture cannot be clicked,
// dragged or deleted reliably. Clips are rebuilt only when the underlying
// audio DATA (or the selection highlight) actually changes, and never while a
// clip is being dragged or trimmed — so scrubbing and playback never disturb
// an in-progress interaction.
let lastAudioSignature = null;
let lastTextSignature = null;
let dragClip = null; // { id, kind, mode: 'move'|'trim-start'|'trim-end', startClientX, moved, grabOffsetSeconds }

const CLIP_DRAG_THRESHOLD_PX = 3;
// A FINGER on a clip (V2.8.8): a press selects it; holding still this long
// picks it up to drag; moving more than the slop first is a scroll instead.
const LONG_PRESS_MS = 350;
const LONG_PRESS_SLOP_PX = 10;
// A finger that moves less than this between press and lift is a tap, not a swipe.
const TAP_SLOP_PX = 8;

/** Removes every clip from a lane track, leaving its in-strip "+" button in place. */
function clearClips(track) {
  track.querySelectorAll('.timeline-sfx-clip, .timeline-audio-clip, .timeline-text-clip').forEach((el) => el.remove());
}

// One sub-row of a lane, in px. A lane holds as many of these as it needs to
// keep overlapping clips apart (see stackClips).
const CLIP_ROW_HEIGHT_PX = 30;
const CLIP_ROW_GAP_PX = 3;

/**
 * Lays a lane's clips out in as few sub-rows as possible so that none of them
 * visually covers another, and returns how many rows that took.
 *
 * Why this exists: clips are positioned by TIME, so two that overlap in time
 * land on top of each other and only the topmost can be clicked or dragged —
 * the one behind becomes uneditable with no way to get at it. Stacking them
 * is what CapCut does, and it needs no extra interaction: a lane with no
 * overlaps still renders as a single row and looks exactly as it did.
 *
 * Packing is done on each clip's ON-SCREEN span, not its time span. A sound
 * effect is a point in time but renders as a pill of real width, so two
 * effects a few hundredths of a second apart genuinely overlap on screen
 * while their times do not. Measuring the laid-out elements is what makes
 * "do these collide" mean the same thing the user sees.
 *
 * @param {HTMLElement} track - The lane strip the clips were just appended to.
 * @param {HTMLElement[]} clips - Those clips, any order.
 * @returns {number} Rows used (>= 1), for sizing the lane.
 */
function stackClips(track, clips) {
  if (!clips.length) return 1;

  const trackWidth = track.clientWidth || 1;
  const spans = clips.map((el) => {
    // offsetLeft/offsetWidth are the real laid-out box, so a pill's minimum
    // rendered width counts even when its clip has no duration at all.
    const left = el.offsetLeft;
    return { el, left, right: left + Math.max(el.offsetWidth, 1) };
  }).sort((a, b) => a.left - b.left);

  // Greedy first-fit: a clip joins the first row whose last clip already
  // ended before it starts, else it opens a new row. One pixel of slack so
  // two clips that merely touch don't get split onto separate rows.
  const rowEnds = [];
  spans.forEach((span) => {
    let row = rowEnds.findIndex((end) => span.left >= end - 1);
    if (row === -1) {
      rowEnds.push(span.right);
      row = rowEnds.length - 1;
    } else {
      rowEnds[row] = span.right;
    }
    const rowTop = row * (CLIP_ROW_HEIGHT_PX + CLIP_ROW_GAP_PX) + CLIP_ROW_GAP_PX;
    if (span.el.classList.contains('timeline-sfx-clip')) {
      // A sound-effect pill keeps its own small fixed height and is centred
      // on its anchor by `transform: translateY(-50%)`, so it gets the row's
      // CENTRE line rather than its top edge, and no height at all.
      span.el.style.top = `${rowTop + CLIP_ROW_HEIGHT_PX / 2}px`;
    } else {
      span.el.style.top = `${rowTop}px`;
      span.el.style.height = `${CLIP_ROW_HEIGHT_PX}px`;
    }
    span.el.dataset.stackRow = String(row);
  });
  void trackWidth;
  return Math.max(1, rowEnds.length);
}

/**
 * Grows a lane AND its strip to fit however many sub-rows its clips needed.
 *
 * Both, not just the lane: the strip is the clips' positioning container, so
 * a strip left at its old height lets a second-row clip render OUTSIDE it —
 * where it is drawn over whatever follows in the document and is no longer
 * hit-testable at all (measured: lane 69px, strip still 24px, and the
 * stacked pill's own centre resolved to the panel underneath the timeline).
 */
function sizeLaneForRows(track, rows) {
  const height = rows * (CLIP_ROW_HEIGHT_PX + CLIP_ROW_GAP_PX) + CLIP_ROW_GAP_PX;
  track.style.minHeight = `${height}px`;
  const lane = track.closest('.timeline-lane');
  if (lane) lane.style.minHeight = `${height}px`;
  // EVERY ROW LABELLED (V2.9.28, as a track in DaVinci): when clips overlap
  // and the lane grows rows, each extra row gets the lane's icon and its
  // number in the name column, level with it; the lane's name sits on its
  // first row. (Replaces the phone's single row-count badge.)
  const gutter = lane?.querySelector(':scope > .timeline-lane-gutter');
  if (!gutter) return;
  if (rows > 1) lane.dataset.rows = String(rows); else delete lane.dataset.rows;
  const tags = gutter.querySelectorAll(':scope > .timeline-lane-row-tag');
  if (tags.length === rows - 1) return;
  tags.forEach((tag) => tag.remove());
  for (let r = 1; r < rows; r++) {
    const tag = document.createElement('span');
    tag.className = 'timeline-lane-row-tag';
    tag.setAttribute('aria-hidden', 'true');
    tag.style.top = `${r * (CLIP_ROW_HEIGHT_PX + CLIP_ROW_GAP_PX) + CLIP_ROW_GAP_PX}px`;
    tag.style.height = `${CLIP_ROW_HEIGHT_PX}px`;
    tag.innerHTML = `<i class="timeline-lane-row-icon"></i><span>${r + 1}</span>`;
    gutter.appendChild(tag);
  }
}

// Whether a phone shows the lane names (true) or only their icons (the default).
const LABELS_KEY = 'bhynd-timeline-lane-names';
function readLabelsOpen() {
  try { return localStorage.getItem(LABELS_KEY) === 'open'; } catch { return false; }
}
function writeLabelsOpen(open) {
  try { localStorage.setItem(LABELS_KEY, open ? 'open' : 'icons'); } catch { /* not remembered */ }
}

/** Seconds -> percentage across a lane track, clamped so a clip can't render outside its own lane. */
function timeToPercent(time, duration) {
  if (!duration || duration <= 0) return 0;
  return Math.max(0, Math.min(100, (time / duration) * 100));
}

/**
 * Shared pointer wiring for both clip kinds. `mode` decides what a drag
 * MEANS (move the whole clip, or pull one of its edges), but the
 * click-vs-drag discrimination, the live-preview-then-commit split, and the
 * select-and-seek click behavior are identical for all of them — and
 * identical to how the keyframe markers above already behave, so clips and
 * keyframes feel like the same timeline rather than two different ones.
 */
function attachClipPointerHandlers(el, clip, kind, mode) {
  // On a phone a finger drag on the timeline is a SCROLL; a clip is moved
  // only after a long press picks it up. Without this, the clip moved AND the
  // timeline scrolled under it, so it slid the opposite way to the finger.
  const byFinger = (e) => e.pointerType === 'touch' && mode === 'move';
  // Selecting this clip (a mouse: on press; a finger: on a tap or once picked up, so a swipe across the timeline selects nothing).
  // `reveal`: its panel comes up too (App.jsx) — on a click, and on a phone on a TAP
  // (V2.9.77); not when a long press picks it up to move it.
  const selectThis = (reveal = true) => {
    // Pressing a clip moves on from any selected keyframe: Delete now means the clip.
    setSelectedKeyframe(null);
    // ...and from a selected list (V2.9.5).
    useListSelectionStore.getState().clear();
    // ...and from the Video chip (V2.9.20): this clip is now what Keyframe and
    // its arrows act on — they kept going to the video strip once it had been
    // picked, because the video is asked first (keyframeEngine.js).
    deselectVideoTarget();
    // Each clip family owns its own selection key, so selecting a text clip
    // never leaves a stale audio selection behind that Delete would hit
    // first (and vice versa).
    if (kind === 'image') {
      // Releases every other selection in the same write.
      imageLayers.selectImageLayer(clip.id);
    } else if (kind === 'shape') {
      shapeLayers.selectShapeLayer(clip.id);
    } else if (kind === 'graphic') {
      graphicLayers.selectGraphicLayer(clip.id);
    } else if (kind === 'motion') {
      motionLayers.selectMotionLayer(clip.id);
    } else if (kind === 'effect') {
      objectEffects.selectObjectEffect(clip.id);
    } else if (kind === 'text') {
      textElements.selectTextElement(clip.id);
      audioTimeline.selectClip(null);
      captionEvents.selectCaptionEvent(null);
    } else if (kind === 'caption') {
      captionEvents.selectCaptionEvent(clip.id);
      textElements.selectTextElement(null);
      audioTimeline.selectClip(null);
    } else {
      audioTimeline.selectClip(clip.id);
      textElements.selectTextElement(null);
      captionEvents.selectCaptionEvent(null);
    }
    // ...and its panel comes up, even if it was already selected (App.jsx).
    if (reveal) window.dispatchEvent(new CustomEvent('bhynd:clip-clicked', { detail: { kind, id: clip.id } }));
  };
  el.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    // One of several selected (V2.9.12): the press keeps them all, and a drag moves them all.
    const group = mode === 'move' ? groupForClip(kind, clip.id) : null;
    if (!byFinger(e)) el.setPointerCapture(e.pointerId);
    if (!byFinger(e) && !group) selectThis();
    const rect = el.parentElement.getBoundingClientRect();
    const duration = (getVideo() ? getTimelineDuration() : 0);
    const pointerTime = xToTime(e.clientX - rect.left, rect.width, duration);
    dragClip = {
      id: clip.id,
      kind,
      mode,
      startClientX: e.clientX,
      moved: false,
      // Where inside the clip the user grabbed it, so a move keeps that point
      // under the cursor instead of snapping the clip's head to the pointer.
      // Audio clips carry `startTime`; text elements carry `start` (they're
      // phrase-shaped, since the renderer consumes them as one). Read either
      // rather than forcing one vocabulary onto the other — getting this
      // wrong yields NaN, which silently collapses the clip to 0.
      grabOffsetSeconds: mode === 'move' ? pointerTime - (clip.startTime ?? clip.start ?? 0) : 0,
      // The text list as it was BEFORE the gesture — see endDrag.
      textBefore: kind === 'text' ? appState.textElements : null,
      // ...and the sounds, which a text move carries along if they are linked.
      soundsBefore: kind === 'text' ? appState.soundEvents : null,
      // The image list, for the same rewind-then-commit.
      imagesBefore: kind === 'image' ? appState.imageLayers : null,
      shapesBefore: kind === 'shape' ? appState.shapeLayers : null,
      graphicsBefore: kind === 'graphic' ? appState.graphicLayers : null,
      motionBefore: kind === 'motion' ? appState.motionLayers : null,
      effectsBefore: kind === 'effect' ? appState.objectEffects : null,
      // A caption: its list, its words' timing (a move carries them) and its
      // edits and keyframes (which move with it) — the same rewind-then-commit,
      // so Undo puts the caption back where it was, not one pointermove back.
      captionBefore: kind === 'caption'
        ? { captionEvents: appState.captionEvents, words: appState.words, captionTransforms: appState.captionTransforms }
        : null,
      group,
      groupBefore: group ? captureDocument() : null
    };
    if (byFinger(e)) {
      const press = dragClip;
      press.pending = true;
      press.startClientY = e.clientY;
      press.timer = setTimeout(() => {
        if (dragClip !== press || !press.pending) return;
        // Picked up: it lifts, the phone ticks, and from here the finger moves the clip, not the timeline.
        press.pending = false;
        if (!press.group) selectThis(false);
        el.classList.add('is-lifted');
        try { el.setPointerCapture(e.pointerId); } catch { /* the finger already left */ }
        try { navigator.vibrate?.(12); } catch { /* no vibration here */ }
      }, LONG_PRESS_MS);
    }
  });

  // Once a clip is picked up, the finger must not also scroll the timeline
  // (or the page): the one place a touch's scrolling can still be stopped.
  el.addEventListener('touchmove', (e) => {
    if (dragClip && dragClip.id === clip.id && dragClip.timer && !dragClip.pending) e.preventDefault();
  }, { passive: false });
  // A long press is a pick-up, never the phone's own press-and-hold menu.
  el.addEventListener('contextmenu', (e) => { if (dragClip?.id === clip.id) e.preventDefault(); });

  el.addEventListener('pointermove', (e) => {
    if (!dragClip || dragClip.id !== clip.id) return;
    if (dragClip.pending) {
      // Moved before the long press: a scroll. Let the timeline have it.
      if (Math.abs(e.clientX - dragClip.startClientX) > LONG_PRESS_SLOP_PX || Math.abs(e.clientY - dragClip.startClientY) > LONG_PRESS_SLOP_PX) {
        clearTimeout(dragClip.timer);
        dragClip = null;
      }
      return;
    }
    if (!dragClip.moved && Math.abs(e.clientX - dragClip.startClientX) < CLIP_DRAG_THRESHOLD_PX) return;
    dragClip.moved = true;
    el.classList.add('is-dragging');
    applyClipDrag(e.clientX, el, { recordHistory: false });
    positionDraggedClip(el, dragClip.kind, dragClip.id);
  });

  const endDrag = (e) => {
    if (!dragClip || dragClip.id !== clip.id) return;
    clearTimeout(dragClip.timer);
    el.classList.remove('is-lifted');
    // A finger's tap (let go before the long press): select it now.
    if (dragClip.pending && e.type === 'pointerup') {
      const ref = pickSeveral ? refFromClip(el) : null;
      if (ref) toggleRefInSelection(ref, { includeLocked: true });
      else selectThis();
    }
    // The final position is committed as ONE history entry; every intermediate
    // move during the drag was recorded with recordHistory:false, so undo
    // steps back over the whole gesture rather than one pointermove of it.
    if (dragClip.moved && dragClip.group) {
      // Several moved together: the result, as one Undo.
      applyClipDrag(e.clientX, el, { recordHistory: false });
      // Word cards among them take their words along (V2.9.76), inside the same Undo.
      textElements.carryCardWordsAfterGroupMove(dragClip.groupBefore?.values?.textElements, dragClip.group.filter((m) => m.kind === 'text').map((m) => m.id));
      commitAsOneUndo(dragClip.groupBefore);
      dragClip.group.forEach((m) => { const other = clipElementFor(m.kind, m.id); if (other) clearDragDecoration(other); });
    } else if (dragClip.moved) {
      // A text clip's live drag has already written its result with history
      // off, so a history snapshot taken now would equal the outcome and Undo
      // would do nothing (measured: the first Undo after a trim changed
      // nothing, the second deleted the element). Rewind to the pre-gesture
      // list first (history off), then commit the result (history on) — the
      // same fix the canvas gestures use (see canvasTransform.js).
      if (dragClip.kind === 'text' && dragClip.textBefore) {
        updateState({ textElements: dragClip.textBefore, soundEvents: dragClip.soundsBefore }, { recordHistory: false });
      }
      if (dragClip.kind === 'image' && dragClip.imagesBefore) {
        updateState({ imageLayers: dragClip.imagesBefore }, { recordHistory: false });
      }
      if (dragClip.kind === 'shape' && dragClip.shapesBefore) {
        updateState({ shapeLayers: dragClip.shapesBefore }, { recordHistory: false });
      }
      if (dragClip.kind === 'graphic' && dragClip.graphicsBefore) {
        updateState({ graphicLayers: dragClip.graphicsBefore }, { recordHistory: false });
      }
      if (dragClip.kind === 'motion' && dragClip.motionBefore) {
        updateState({ motionLayers: dragClip.motionBefore }, { recordHistory: false });
      }
      if (dragClip.kind === 'effect' && dragClip.effectsBefore) {
        updateState({ objectEffects: dragClip.effectsBefore }, { recordHistory: false });
      }
      if (dragClip.kind === 'caption' && dragClip.captionBefore) {
        updateState({ ...dragClip.captionBefore }, { recordHistory: false });
      }
      applyClipDrag(e.clientX, el, { recordHistory: true });
      if (dragClip.kind === 'caption') freeCaptionIfStacked(dragClip.id);
    }
    clearDragDecoration(el);
    dragClip = null;
  };
  el.addEventListener('pointerup', endDrag);
  el.addEventListener('pointercancel', endDrag);

  el.addEventListener('click', (e) => {
    e.stopPropagation();
    // A plain click (no drag) selects the clip and puts the playhead WHERE YOU
    // CLICKED — inside it, so what you clicked is on the canvas, and a cut
    // (S) lands exactly there. It used to jump to the clip's start, so a
    // click in the middle of a long audio clip threw the playhead back to its
    // beginning. The one exception: a point inside an ENTRANCE (still
    // invisible) moves on to the first frame it is fully shown.
    if (dragClip?.moved) return;
    const video = getVideo();
    if (!video || mode !== 'move') return;
    const start = clip.startTime ?? clip.start ?? 0;
    const shown = clipShownTime(kind, clip, start);
    const track = el.parentElement.getBoundingClientRect();
    const clicked = xToTime(e.clientX - track.left, track.width, getTimelineDuration());
    const end = clip.end ?? null;
    let target = Math.max(clicked, shown);
    if (end != null && target >= end) target = Math.max(shown, end - 0.01);
    seekTimeline(target);
  });
}

/**
 * A CAPTION DROPPED OVER ANOTHER CAPTION (V2.9.2) — "let's start working
 * together", with "working" dragged onto "together" to show the two at once.
 *
 * Captions are drawn one at a time (each is a line of the transcript), so
 * the one underneath used to vanish while the dropped one played. Dropped
 * so it overlaps another, the caption becomes FREE TEXT instead — the same
 * thing "Make it free text" in the Word panel does: its look, its timing and
 * its animation kept, still following the caption style — placed just above
 * the caption it now shares the screen with, so the two are stacked at once
 * and either can be dragged on the video. Its own history step is folded into
 * the drop's, so ONE Undo puts the caption back where it came from.
 */
/** Where a caption's line sits up and down the frame (%, about its middle): its own place, or the style's top / middle / bottom. */
function captionCentreY(event) {
  const phrase = (appState.phrases || []).find((p) => Math.abs(p.start - event.start) < 0.02) || { start: event.start, end: event.end, words: [] };
  const params = resolvePhraseParams(getStyleParams(), phrase, event.start);
  if (params.position === 'manual' && Number.isFinite(Number(params.customPosY))) return Number(params.customPosY);
  const overlay = getCSSPreviewFromConfig(params).overlay || {};
  const pct = (v) => (typeof v === 'string' && v.endsWith('%') ? parseFloat(v) : null);
  if (pct(overlay.top) != null) return pct(overlay.top) + (overlay.transform === 'translate(-50%, -50%)' ? 0 : 3);
  if (pct(overlay.bottom) != null) return 100 - pct(overlay.bottom) - 3;
  return 50;
}

function freeCaptionIfStacked(captionId) {
  const events = appState.captionEvents || [];
  const moved = events.find((e) => e.id === captionId);
  if (!moved) return;
  const under = events.find((e) => e.id !== captionId && e.start < moved.end - 0.01 && e.end > moved.start + 0.01);
  if (!under) return;
  const element = textElements.convertCaptionToTextElement(captionId, 'overlay', { recordHistory: false });
  if (!element) return;
  // Stacked: just above the caption underneath, wherever that one sits.
  const below = captionCentreY(under);
  const x = textElements.getCurrentTextElementValue('positionX');
  if (Number.isFinite(below)) textElements.setTextElementValues({ positionX: Number.isFinite(x) ? x : 50, positionY: Math.max(5, below - 9) }, { recordHistory: false });
  // Stacked words hold together: it stays on screen until the caption under it ends (trim it shorter if you like).
  const underEnd = Math.min(timelineTimeAt(under.end) ?? under.end, getTimelineDuration() || Infinity);
  if (underEnd > element.end) textElements.updateTextElement(element.id, { end: underEnd }, { recordHistory: false });
  window.dispatchEvent(new CustomEvent('bhynd:toast', { detail: `“${element.text.trim()}” is now free text, so it shows with the caption under it. Drag it anywhere on the video; Undo puts it back.` }));
}

/**
 * Where a click on a clip puts the playhead: its first frame, or — for
 * anything that ENTERS (fades, pops, slides in) — the first frame its entrance
 * has finished. An entrance starts fully transparent, so its first frame
 * shows nothing: a cinematic interlude clicked on the timeline showed only
 * its background, the text invisible until the playhead was nudged forward.
 * Capped at the clip's middle so a short clip with a long entrance still
 * lands inside itself. Sounds and audio keep their start — there, the start
 * is what you want to hear.
 */
function clipShownTime(kind, clip, start) {
  let entrance = null;
  if (kind === 'text') {
    entrance = entranceFromParams(resolveTextElementParams(getStyleParams(), clip, start));
  } else if (kind === 'caption') {
    entrance = entranceFromParams(getStyleParams());
  } else if (kind === 'image' || kind === 'shape') {
    entrance = (clip.motions || []).map(normalizeMotion).find((m) => m?.kind === 'entrance') || null;
  }
  if (!entrance || !(entrance.duration > 0)) return start;
  // The entrance runs from the clip's time origin (the later half of a split
  // carries on its original's), so it may already be over at the clip's start.
  const origin = Number.isFinite(clip.timeOrigin) ? clip.timeOrigin : start;
  const entranceEnd = origin + entrance.duration;
  if (entranceEnd <= start) return start;
  const end = Number.isFinite(clip.end) ? clip.end : start + entrance.duration;
  return Math.min(entranceEnd, start + (end - start) / 2);
}

/** The clip kinds a beat snap applies to — the visual objects. */
const SNAP_KINDS = new Set(['text', 'image', 'shape', 'graphic', 'motion', 'effect']);
/** How close, on screen, a beat must be to catch an edge. */
const SNAP_PX = 8;

/**
 * The clip's span right now, whatever kind it is — what the live drag reads
 * back after the model has clamped the move.
 */
function clipSpan(kind, id) {
  if (kind === 'sound') {
    const e = (appState.soundEvents || []).find((x) => x.id === id);
    if (!e) return null;
    return { start: e.startTime, end: e.startTime + (soundEventDuration(e) ?? 0.4) };
  }
  if (kind === 'audio') {
    const t = (appState.audioTracks || []).find((x) => x.id === id);
    return t ? { start: t.start, end: t.start + (t.duration || 0) } : null;
  }
  if (kind === 'caption') {
    const c = captionOnTimeline((appState.captionEvents || []).find((x) => x.id === id));
    return c ? { start: c.start, end: c.end } : null;
  }
  const list = kind === 'text' ? appState.textElements : kind === 'image' ? appState.imageLayers
    : kind === 'shape' ? appState.shapeLayers : kind === 'graphic' ? appState.graphicLayers : kind === 'motion' ? appState.motionLayers : kind === 'effect' ? appState.objectEffects : null;
  const item = (list || []).find((x) => x.id === id);
  return item ? { start: item.start, end: item.end } : null;
}

/**
 * THE CLIP FOLLOWS THE POINTER. The lanes do not rebuild during a drag (a
 * rebuild would destroy the very element being held — see the refresh
 * guards), which used to mean a clip sat still until the gesture ended and
 * then jumped to its new place: you could not see what you were doing.
 *
 * So the dragged element is moved DIRECTLY instead, from the span the model
 * has already clamped — the same left/width the lane would give it on the
 * next rebuild, so nothing shifts when the drag ends. A small readout shows
 * the time, as the playhead does.
 */
function positionDraggedClip(el, kind, id) {
  const duration = (getVideo() ? getTimelineDuration() : 0);
  const span = clipSpan(kind, id);
  if (!span || duration <= 0) return;
  const left = timeToPercent(span.start, duration);
  const width = Math.max(1, timeToPercent(span.end, duration) - left);
  el.style.left = `${left}%`;
  el.style.width = `${width}%`;
  el.dataset.dragTime = span.start.toFixed(2);
  let badge = el.querySelector('.timeline-clip-dragtime');
  if (!badge) {
    badge = document.createElement('span');
    badge.className = 'timeline-clip-dragtime';
    el.appendChild(badge);
  }
  badge.textContent = `${span.start.toFixed(2)}s → ${span.end.toFixed(2)}s`;
}

/** Takes the live drag decoration off a clip once the gesture is over. */
function clearDragDecoration(el) {
  el.querySelector('.timeline-clip-dragtime')?.remove();
  delete el.dataset.dragTime;
  el.classList.remove('is-dragging');
}

function clipLength(kind, id) {
  const list = kind === 'text' ? appState.textElements : kind === 'image' ? appState.imageLayers : kind === 'shape' ? appState.shapeLayers
    : kind === 'graphic' ? appState.graphicLayers : kind === 'motion' ? appState.motionLayers : kind === 'effect' ? appState.objectEffects : null;
  const item = (list || []).find((x) => x.id === id);
  return item ? item.end - item.start : null;
}

/*
 * SEVERAL CLIPS MOVED TOGETHER IN TIME (V2.9.12). A clip that is one of a
 * multi-selection (Shift/Ctrl-click, a drag box, a group) carries the others
 * with it: every one shifts by the same amount, the whole set stopping at the
 * start and end of the timeline so the gaps between them never change. Each
 * moves through its own module, as when dragged alone; the drop is one Undo.
 * List cards are timed by their list and stay where they are.
 */
const GROUP_TIME_KINDS = new Set(['image', 'shape', 'graphic', 'text', 'caption']);

/** The selected clips a drag on this one moves — with their spans now — or null when it is not one of several. */
function groupForClip(kind, id) {
  if (!GROUP_TIME_KINDS.has(kind)) return null;
  const refs = multiRefs();
  if (!refs.includes(makeRef(kind, id))) return null;
  const members = refs
    .filter((r) => !isLocked(r))
    .map((r) => { const { type, id: rid } = parseRef(r); return GROUP_TIME_KINDS.has(type) ? { kind: type, id: rid, span: clipSpan(type, rid) } : null; })
    .filter((m) => m && m.span);
  return members.length > 1 ? members : null;
}

/** A clip's element on the timeline, by what it is. */
function clipElementFor(kind, id) {
  const cls = kind === 'image' ? '.is-image' : kind === 'shape' ? '.is-shape' : kind === 'graphic' ? '.is-graphic' : kind === 'caption' ? '.is-transcript' : ':not(.is-image):not(.is-shape):not(.is-graphic):not(.is-transcript):not(.is-list)';
  return els?.scroll?.querySelector(`.timeline-text-clip${cls}[data-clip-id="${CSS.escape(id)}"]`) || null;
}

/** Moves every clip of the drag's group so the grabbed one starts at `nextStart`. */
function moveGroupBy(nextStart, duration, options) {
  const group = dragClip.group;
  const grabbed = group.find((m) => m.kind === dragClip.kind && m.id === dragClip.id);
  if (!grabbed) return;
  const first = Math.min(...group.map((m) => m.span.start));
  const last = Math.max(...group.map((m) => m.span.end));
  const delta = Math.max(-first, Math.min(duration - last, nextStart - grabbed.span.start));
  group.forEach((m) => {
    const at = m.span.start + delta;
    if (m.kind === 'image') imageLayers.moveImageLayer(m.id, at, options);
    else if (m.kind === 'shape') shapeLayers.moveShapeLayer(m.id, at, options);
    else if (m.kind === 'graphic') graphicLayers.moveGraphicLayer(m.id, at, options);
    else if (m.kind === 'text') textElements.moveTextElement(m.id, at, options);
    else if (m.kind === 'caption') {
      const source = sourceTimeAt(at);
      if (source != null) captionEvents.moveCaptionEventTo(m.id, source, options);
    }
    // The lanes are not rebuilt mid-drag: each clip is placed where it now is.
    const other = clipElementFor(m.kind, m.id);
    if (other) { other.classList.add('is-dragging'); positionDraggedClip(other, m.kind, m.id); }
  });
}

/** Translates the pointer's X into the timeline edit this drag represents. */
function applyClipDrag(clientX, el, options) {
  const track = el.closest('.timeline-lane-track');
  if (!track) return;
  const rect = track.getBoundingClientRect();
  const duration = (getVideo() ? getTimelineDuration() : 0);
  if (!rect.width || duration <= 0) return;
  const rawPointerTime = xToTime(Math.max(0, Math.min(rect.width, clientX - rect.left)), rect.width, duration);

  // BEAT SNAP (src/js/components/rhythm.js) — only when the user has turned
  // it on, only for visual objects (images, shapes, text and cinematic
  // cards; never sounds, audio or the transcript's captions), and only when
  // a beat is within SNAP_PX on screen at the current zoom.
  const snaps = SNAP_KINDS.has(dragClip.kind);
  const threshold = (SNAP_PX / rect.width) * duration;
  const pointerTime = snaps && dragClip.mode !== 'move' ? rhythm.maybeSnapToBeat(rawPointerTime, threshold) : rawPointerTime;

  if (dragClip.mode === 'move' && dragClip.group) {
    moveGroupBy(rawPointerTime - dragClip.grabOffsetSeconds, duration, options);
    return;
  }
  if (dragClip.mode === 'move') {
    let nextStart = rawPointerTime - dragClip.grabOffsetSeconds;
    if (snaps && appState.snapToBeats) {
      // Whichever edge is nearer a beat lands on it.
      const length = clipLength(dragClip.kind, dragClip.id);
      const byStart = rhythm.maybeSnapToBeat(nextStart, threshold) - nextStart;
      const byEnd = length != null ? rhythm.maybeSnapToBeat(nextStart + length, threshold) - (nextStart + length) : 0;
      const moves = [byStart, byEnd].filter((d) => d !== 0);
      if (moves.length) nextStart += moves.reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a));
    }
    if (dragClip.kind === 'sound') audioTimeline.moveSoundEvent(dragClip.id, nextStart, options);
    else if (dragClip.kind === 'text') textElements.moveTextElement(dragClip.id, nextStart, options);
    else if (dragClip.kind === 'image') imageLayers.moveImageLayer(dragClip.id, nextStart, options);
    else if (dragClip.kind === 'shape') shapeLayers.moveShapeLayer(dragClip.id, nextStart, options);
    else if (dragClip.kind === 'graphic') graphicLayers.moveGraphicLayer(dragClip.id, nextStart, options);
    else if (dragClip.kind === 'motion') motionLayers.moveMotionLayer(dragClip.id, nextStart, options);
    else if (dragClip.kind === 'effect') objectEffects.moveObjectEffect(dragClip.id, nextStart, options);
    // A caption lives in the ORIGINAL's time: the timeline moment is mapped back (V2.5.0).
    else if (dragClip.kind === 'caption') captionEvents.moveCaptionEventTo(dragClip.id, sourceTimeAt(nextStart), options);
    else audioTimeline.moveAudioTrack(dragClip.id, nextStart, options);
    return;
  }

  // Text has no source media behind it, so trimming its head is a plain
  // retime — unlike an audio clip, where dragging the left edge also has to
  // move the source offset to keep the audio under the cursor still.
  if (dragClip.kind === 'text') {
    textElements.trimTextElement(dragClip.id, dragClip.mode === 'trim-start' ? 'start' : 'end', pointerTime, options);
    return;
  }
  // A picture has no media timing either: trimming an edge is a plain retime.
  if (dragClip.kind === 'image') {
    imageLayers.trimImageLayer(dragClip.id, dragClip.mode === 'trim-start' ? 'start' : 'end', pointerTime, options);
    return;
  }
  if (dragClip.kind === 'shape') {
    shapeLayers.trimShapeLayer(dragClip.id, dragClip.mode === 'trim-start' ? 'start' : 'end', pointerTime, options);
    return;
  }
  if (dragClip.kind === 'graphic') {
    graphicLayers.trimGraphicLayer(dragClip.id, dragClip.mode === 'trim-start' ? 'start' : 'end', pointerTime, options);
    return;
  }
  if (dragClip.kind === 'motion') {
    motionLayers.trimMotionLayer(dragClip.id, dragClip.mode === 'trim-start' ? 'start' : 'end', pointerTime, options);
    return;
  }
  if (dragClip.kind === 'effect') {
    objectEffects.trimObjectEffect(dragClip.id, dragClip.mode === 'trim-start' ? 'start' : 'end', pointerTime, options);
    return;
  }

  // A caption's words stay where they are when its edges move — trimming
  // changes how long it is on screen, not when it was spoken (see
  // shared/captionEvent.js's trimCaptionEvent).
  if (dragClip.kind === 'sound') {
    audioTimeline.trimSoundEvent(dragClip.id, dragClip.mode === 'trim-start' ? 'start' : 'end', pointerTime, options);
    return;
  }
  if (dragClip.kind === 'caption') {
    captionEvents.trimCaptionEventEdge(dragClip.id, dragClip.mode === 'trim-start' ? 'start' : 'end', sourceTimeAt(pointerTime), options);
    return;
  }

  audioTimeline.trimAudioTrack(dragClip.id, dragClip.mode === 'trim-start' ? 'start' : 'end', pointerTime, options);
}

/**
 * The SOUND's own waveform inside its clip, so a cut can be made where the
 * sound actually is rather than by guesswork. Drawn as fractions of the
 * source file (see drawWaveform), so trimming slides the trace with it.
 */
function paintSoundWaveform(el, event) {
  const source = getSoundDefinition(event.soundId)?.duration;
  if (!(source > 0)) return;
  const canvas = document.createElement('canvas');
  canvas.className = 'timeline-sfx-clip-wave';
  el.appendChild(canvas);
  const rate = event.playbackRate || 1;
  const from = Math.min(1, (event.trimStart || 0) / source);
  const heard = (soundEventDuration(event) ?? 0) * rate;
  const to = Math.min(1, ((event.trimStart || 0) + heard) / source);
  const draw = (peaks) => {
    if (!peaks || !canvas.isConnected) return;
    drawWaveform(canvas, peaks, { startFraction: from, endFraction: Math.max(from + 1e-6, to) });
  };
  getWaveformPeaks(resolveSoundUrl(event.soundId, SFX_SOUNDS_BASE_URL)).then((peaks) => {
    if (!peaks || !canvas.isConnected) return;
    draw(peaks);
    // The lane rebuilds its clips on every edit, so this canvas is replaced
    // often. An observer left watching a detached canvas keeps it — and the
    // peaks array it closes over — alive for the rest of the session, one per
    // clip per rebuild. It disconnects itself once its canvas is gone.
    const observer = new ResizeObserver(() => {
      if (!canvas.isConnected) { observer.disconnect(); return; }
      draw(peaks);
    });
    observer.observe(canvas);
  });
}

function buildSoundClip(event, duration, isSelected, isCovered = false) {
  const el = document.createElement('div');
  el.className = 'timeline-sfx-clip';
  if (isSelected) el.classList.add('selected');
  if (!event.enabled) el.classList.add('disabled');
  // Silent: another automatic sound plays at this moment (V2.9.7).
  if (isCovered) el.classList.add('is-covered');
  // An automatically-placed effect is marked so the user can tell at a glance
  // what came from the transcript analysis and what they placed themselves.
  if (event.source === 'ai' || event.source === 'motion' || event.source === 'list') el.classList.add('auto');
  el.style.left = `${timeToPercent(event.startTime, duration)}%`;
  el.dataset.clipId = event.id;

  const definition = getSoundDefinition(event.soundId);
  el.title = `${definition.label} @ ${event.startTime.toFixed(2)}s${event.source === 'ai' ? ' (auto)' : event.source === 'motion' ? ' (motion)' : event.source === 'list' ? ' (list)' : ''}${isCovered ? ' — SILENT: another sound plays at this moment (move it to hear it)' : ''} — drag to retime, click to jump, Delete to remove`;
  el.tabIndex = 0;

  const dot = document.createElement('span');
  dot.className = 'timeline-sfx-clip-dot';
  const label = document.createElement('span');
  label.className = 'timeline-sfx-clip-label';
  label.textContent = definition.label;
  el.appendChild(dot);
  el.appendChild(label);

  // Replace, on the capsule itself. The same action already existed in the
  // Audio inspector's list, but that is not where you are looking when you
  // hear the wrong sound — you are looking at the clip that made it. Opens
  // the library panel in replace mode (see SoundLibraryPanel), so it is the
  // same picker and the same list, not a second workflow.
  //
  // pointerdown is stopped, not just click: attachClipPointerHandlers starts a
  // drag on pointerdown, so without this, pressing the button would begin
  // retiming the clip under the cursor.
  const replaceBtn = document.createElement('button');
  replaceBtn.type = 'button';
  replaceBtn.className = 'timeline-sfx-clip-replace';
  replaceBtn.title = `Replace ${definition.label}`;
  replaceBtn.setAttribute('aria-label', `Replace ${definition.label}`);
  replaceBtn.dataset.replaceClip = event.id;
  replaceBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h13l-3-3M20 16H7l3 3"/></svg>';
  replaceBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
  replaceBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    audioTimeline.selectClip(event.id);
    activeOptions?.onSoundReplace?.(event.id);
  });
  el.appendChild(replaceBtn);

  attachClipPointerHandlers(el, event, 'sound', 'move');

  // A sound effect is a REAL CLIP, always: as long as the sound it plays,
  // showing that sound's waveform, with a trim handle at each end. It used
  // to be a fixed capsule, which meant there was nothing to take hold of and
  // no way to see where the sound actually was inside it — so a riser could
  // not be made to land where it had to.
  const played = soundEventDuration(event);
  if (played > 0) {
    el.classList.add('is-trimming');
    el.style.width = `${Math.max(0.6, timeToPercent(event.startTime + played, duration) - timeToPercent(event.startTime, duration))}%`;
    paintSoundWaveform(el, event);
    ['start', 'end'].forEach((edge) => {
      const handle = document.createElement('span');
      handle.className = `timeline-audio-clip-handle ${edge}`;
      handle.dataset.sfxHandle = edge;
      handle.title = edge === 'start'
        ? 'Trim the start — the sound keeps its place and plays from further in, so its tail stays put'
        : 'Trim the end';
      attachClipPointerHandlers(handle, event, 'sound', edge === 'start' ? 'trim-start' : 'trim-end');
      el.appendChild(handle);
    });
    if (isSoundEventTrimmed(event)) {
      const full = document.createElement('button');
      full.type = 'button';
      full.className = 'timeline-sfx-clip-full';
      full.dataset.sfxFull = event.id;
      full.title = 'Back to its full length';
      full.innerHTML = iconSvg('full-length', { size: 11, strokeWidth: 2.2 });
      full.setAttribute('aria-label', 'Back to its full length');
      full.addEventListener('pointerdown', (e) => e.stopPropagation());
      full.addEventListener('click', (e) => { e.stopPropagation(); audioTimeline.resetSoundEventTrim(event.id); });
      el.appendChild(full);
    }
  }

  el.addEventListener('dblclick', (e) => {
    e.stopPropagation();
    previewSound(event.soundId, event.volume);
  });
  return el;
}

/**
 * Loads (once, cached) and paints this clip's waveform, then keeps it correct
 * as the clip's on-screen width changes.
 *
 * A ResizeObserver rather than a one-off draw: the clip's pixel width changes
 * both from window resizes AND from trimming, and a canvas whose backing store
 * no longer matches its box gets stretched by the browser into a blurry,
 * misaligned trace. Observing the element itself covers every cause without
 * the timeline needing to know what they are.
 */
function paintClipWaveform(canvas, track) {
  if (!track.url) return;

  const sourceDuration = track.sourceDuration;
  const draw = (peaks) => {
    if (!peaks || !canvas.isConnected) return;
    // Fractions of the SOURCE file, so the drawn shape always corresponds to
    // the audio this clip actually plays (see drawWaveform's own note).
    const total = sourceDuration || 0;
    const startFraction = total > 0 ? Math.min(1, track.trimStart / total) : 0;
    const endFraction = total > 0 && track.trimEnd != null ? Math.min(1, track.trimEnd / total) : 1;
    drawWaveform(canvas, peaks, {
      startFraction,
      endFraction: Math.max(startFraction + 1e-6, endFraction)
    });
  };

  getWaveformPeaks(track.url).then((peaks) => {
    if (!peaks) return;
    draw(peaks);
    // The clip is rebuilt (and this observer replaced) whenever the underlying
    // data changes, so the observer only has to outlive resizes of THIS
    // element — it is disconnected automatically when the element is GC'd.
    const observer = new ResizeObserver(() => draw(peaks));
    observer.observe(canvas);
  });
}

function buildAudioClip(track, duration, isSelected) {
  const el = document.createElement('div');
  el.className = 'timeline-audio-clip';
  if (isSelected) el.classList.add('selected');
  if (!track.enabled) el.classList.add('disabled');
  el.style.left = `${timeToPercent(track.startTime, duration)}%`;

  // A clip whose source length isn't known yet (metadata still decoding) gets
  // a minimum visible width rather than a zero-width, unclickable sliver.
  const clipDuration = getAudioTrackDuration(track);
  const widthPct = clipDuration == null
    ? 8
    : Math.max(1, timeToPercent(track.startTime + clipDuration, duration) - timeToPercent(track.startTime, duration));
  el.style.width = `${widthPct}%`;
  el.dataset.clipId = track.id;
  el.title = `${track.name} @ ${track.startTime.toFixed(2)}s — drag to move, drag an edge to trim, Delete to remove`;
  el.tabIndex = 0;

  // The real waveform of whatever part of the file this clip actually plays.
  // Drawn behind the label so the name stays readable over it.
  const wave = document.createElement('canvas');
  wave.className = 'timeline-audio-clip-wave';
  el.appendChild(wave);
  paintClipWaveform(wave, track);

  const label = document.createElement('span');
  label.className = 'timeline-audio-clip-label';
  label.textContent = track.name;
  el.appendChild(label);

  attachClipPointerHandlers(el, track, 'audio', 'move');

  // Trim handles are their own elements with their own pointer wiring so a
  // grab on an edge never also registers as a move of the whole clip.
  ['start', 'end'].forEach((edge) => {
    const handle = document.createElement('div');
    handle.className = `timeline-audio-clip-handle ${edge}`;
    handle.title = edge === 'start' ? 'Trim the start' : 'Trim the end';
    attachClipPointerHandlers(handle, track, 'audio', edge === 'start' ? 'trim-start' : 'trim-end');
    el.appendChild(handle);
  });

  return el;
}

/**
 * One text-overlay / manual-caption clip. A span bar with trim handles,
 * exactly like an audio track's — the gestures expected on a timed clip
 * don't change just because the payload is text, so it reuses
 * attachClipPointerHandlers rather than growing its own.
 */
function buildTextClip(element, duration, isSelected) {
  const el = document.createElement('div');
  el.className = 'timeline-text-clip';
  if (isSelected) el.classList.add('selected');
  if (!element.enabled) el.classList.add('disabled');
  if (element.kind === 'caption') el.classList.add('is-caption');
  if (element.kind === 'interlude') {
    el.classList.add('is-interlude');
    // Its own background colour is the clip's swatch, so two interludes read
    // apart on the lane at a glance.
    el.style.setProperty('--interlude-swatch', element.background?.color || '#FFFFFF');
  }

  el.style.left = `${timeToPercent(element.start, duration)}%`;
  el.style.width = `${Math.max(1, timeToPercent(element.end, duration) - timeToPercent(element.start, duration))}%`;
  el.dataset.clipId = element.id;
  el.tabIndex = 0;
  el.title = `${element.text || '(empty)'} · ${element.start.toFixed(2)}s → ${element.end.toFixed(2)}s`
    + ' — drag to move, drag an edge to retime, Delete to remove';

  const label = document.createElement('span');
  label.className = 'timeline-text-clip-label';
  // An interlude's text can be several lines; the lane shows it as one.
  label.textContent = String(element.text || '').replace(/\s+/g, ' ').trim()
    || (element.kind === 'caption' ? 'Caption' : element.layout ? layoutType(element.layout.type).label : element.kind === 'interlude' ? 'Scene' : 'Text');
  el.appendChild(label);

  attachClipPointerHandlers(el, element, 'text', 'move');

  ['start', 'end'].forEach((edge) => {
    const handle = document.createElement('div');
    handle.className = `timeline-text-clip-handle ${edge}`;
    handle.title = edge === 'start' ? 'Change when it appears' : 'Change when it disappears';
    attachClipPointerHandlers(handle, element, 'text', edge === 'start' ? 'trim-start' : 'trim-end');
    el.appendChild(handle);
  });

  return el;
}

/**
 * One clip for one image layer — the same `.timeline-text-clip` element
 * (and so the same gestures, trim handles, selection and stacking) as a text
 * clip, routed as kind 'image'; the picture itself is its thumbnail.
 */
function buildImageClip(layer, duration, isSelected) {
  const el = document.createElement('div');
  el.className = 'timeline-text-clip is-image';
  if (isSelected) el.classList.add('selected');
  if (!layer.enabled) el.classList.add('disabled');
  el.style.left = `${timeToPercent(layer.start, duration)}%`;
  el.style.width = `${Math.max(1, timeToPercent(layer.end, duration) - timeToPercent(layer.start, duration))}%`;
  el.dataset.clipId = layer.id;
  el.tabIndex = 0;
  el.title = `${layer.name || 'Image'} · ${layer.start.toFixed(2)}s → ${layer.end.toFixed(2)}s — drag to move, drag an edge to retime, Delete to remove`;
  const thumbUrl = imageLayers.getImagePictureUrl(layer.assetId);
  if (thumbUrl) {
    const thumb = document.createElement('span');
    thumb.className = 'timeline-image-clip-thumb';
    thumb.style.backgroundImage = `url("${thumbUrl}")`;
    el.appendChild(thumb);
  }
  const label = document.createElement('span');
  label.className = 'timeline-text-clip-label';
  label.textContent = layer.name || 'Image';
  el.appendChild(label);
  attachClipPointerHandlers(el, layer, 'image', 'move');
  ['start', 'end'].forEach((edge) => {
    const handle = document.createElement('div');
    handle.className = `timeline-text-clip-handle ${edge}`;
    handle.title = edge === 'start' ? 'Change when it appears' : 'Change when it disappears';
    attachClipPointerHandlers(handle, layer, 'image', edge === 'start' ? 'trim-start' : 'trim-end');
    el.appendChild(handle);
  });
  return el;
}

/** One clip for one shape layer — the same clip element and gestures, kind 'shape'. Its fill colour is its swatch. */
function buildShapeClip(shape, duration, isSelected) {
  const el = document.createElement('div');
  el.className = 'timeline-text-clip is-shape';
  if (isSelected) el.classList.add('selected');
  if (!shape.enabled) el.classList.add('disabled');
  el.style.left = `${timeToPercent(shape.start, duration)}%`;
  el.style.width = `${Math.max(1, timeToPercent(shape.end, duration) - timeToPercent(shape.start, duration))}%`;
  el.style.setProperty('--shape-swatch', shape.appearance.fill.enabled ? shape.appearance.fill.color : 'transparent');
  el.dataset.clipId = shape.id;
  el.tabIndex = 0;
  el.title = `${SHAPE_LABELS[shape.kind]} · ${shape.start.toFixed(2)}s → ${shape.end.toFixed(2)}s — drag to move, drag an edge to retime, Delete to remove`;
  const swatch = document.createElement('span');
  swatch.className = `timeline-shape-clip-swatch kind-${shape.kind}`;
  el.appendChild(swatch);
  const label = document.createElement('span');
  label.className = 'timeline-text-clip-label';
  label.textContent = SHAPE_LABELS[shape.kind];
  el.appendChild(label);
  attachClipPointerHandlers(el, shape, 'shape', 'move');
  ['start', 'end'].forEach((edge) => {
    const handle = document.createElement('div');
    handle.className = `timeline-text-clip-handle ${edge}`;
    handle.title = edge === 'start' ? 'Change when it appears' : 'Change when it disappears';
    attachClipPointerHandlers(handle, shape, 'shape', edge === 'start' ? 'trim-start' : 'trim-end');
    el.appendChild(handle);
  });
  return el;
}

/** One clip for one graphic (V2.9.29) — the same clip element and gestures, kind 'graphic'; its accent colour is its swatch. */
function buildGraphicClip(graphic, duration, isSelected) {
  const el = document.createElement('div');
  el.className = 'timeline-text-clip is-graphic';
  if (isSelected) el.classList.add('selected');
  if (!graphic.enabled) el.classList.add('disabled');
  el.style.left = `${timeToPercent(graphic.start, duration)}%`;
  el.style.width = `${Math.max(1, timeToPercent(graphic.end, duration) - timeToPercent(graphic.start, duration))}%`;
  el.style.setProperty('--shape-swatch', graphic.style.accent || 'transparent');
  el.dataset.clipId = graphic.id;
  el.tabIndex = 0;
  const name = GRAPHIC_TEMPLATES[graphic.kind]?.label || 'Graphic';
  el.title = `${name} · ${graphic.start.toFixed(2)}s → ${graphic.end.toFixed(2)}s — drag to move, drag an edge to retime, Delete to remove`;
  const swatch = document.createElement('span');
  swatch.className = 'timeline-shape-clip-swatch kind-rounded';
  el.appendChild(swatch);
  const label = document.createElement('span');
  label.className = 'timeline-text-clip-label';
  // Its own words (not its icon's name), else its template's name.
  const words = Object.entries(graphic.content).filter(([k, v]) => k !== 'icon' && typeof v === 'string' && v).map(([, v]) => v).join(' · ');
  label.textContent = words || name;
  el.appendChild(label);
  attachClipPointerHandlers(el, graphic, 'graphic', 'move');
  ['start', 'end'].forEach((edge) => {
    const handle = document.createElement('div');
    handle.className = `timeline-text-clip-handle ${edge}`;
    handle.title = edge === 'start' ? 'Change when it appears' : 'Change when it disappears';
    attachClipPointerHandlers(handle, graphic, 'graphic', edge === 'start' ? 'trim-start' : 'trim-end');
    el.appendChild(handle);
  });
  return el;
}

/** One clip for one motion scene (V2.10) — the same clip element and gestures, kind 'motion'. */
let lastMotionPress = { id: null, at: 0, x: 0, y: 0 };
function buildMotionClip(layer, duration, isSelected) {
  const el = document.createElement('div');
  el.className = 'timeline-text-clip is-motion';
  if (isSelected) el.classList.add('selected');
  if (!layer.enabled) el.classList.add('disabled');
  el.style.left = `${timeToPercent(layer.start, duration)}%`;
  el.style.width = `${Math.max(1, timeToPercent(layer.end, duration) - timeToPercent(layer.start, duration))}%`;
  el.style.setProperty('--shape-swatch', layer.params?.ballColor || layer.params?.color || '#A78BFA');
  el.dataset.clipId = layer.id;
  el.tabIndex = 0;
  el.title = `${layer.name} · ${layer.start.toFixed(2)}s → ${layer.end.toFixed(2)}s — double-click to open it in Motion Studio, drag to move, drag an edge to retime, Delete to remove`;
  const swatch = document.createElement('span');
  swatch.className = 'timeline-shape-clip-swatch kind-rounded';
  el.appendChild(swatch);
  const label = document.createElement('span');
  label.className = 'timeline-text-clip-label';
  label.textContent = layer.params?.text || layer.name;
  el.appendChild(label);
  attachClipPointerHandlers(el, layer, 'motion', 'move');
  // Double-click (or Enter on it) opens it on its own page (V2.9.33). Told by
  // the motion, not the element: the first click's selection rebuilds the lane.
  el.addEventListener('pointerdown', (e) => {
    const now = performance.now();
    const again = lastMotionPress.id === layer.id && now - lastMotionPress.at < 450 && Math.hypot(e.clientX - lastMotionPress.x, e.clientY - lastMotionPress.y) < 6;
    lastMotionPress = again ? { id: null, at: 0, x: 0, y: 0 } : { id: layer.id, at: now, x: e.clientX, y: e.clientY };
    if (again) requestAnimationFrame(() => openMotionStudio(layer.id));
  }, true);
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); openMotionStudio(layer.id); } });
  ['start', 'end'].forEach((edge) => {
    const handle = document.createElement('div');
    handle.className = `timeline-text-clip-handle ${edge}`;
    handle.title = edge === 'start' ? 'Change when it appears' : 'Change when it disappears';
    attachClipPointerHandlers(handle, layer, 'motion', edge === 'start' ? 'trim-start' : 'trim-end');
    el.appendChild(handle);
  });
  return el;
}

/**
 * A LIST's clip (V2.9.5): from its announcement to its end, a mark for each
 * card at the moment it is said. The clip selects the list; a mark selects
 * that card (its look opens in the List panel) and, dragged, changes when it
 * lights up — live, one Undo per drag.
 */
function buildListClip(list, duration, selection) {
  const el = document.createElement('div');
  el.className = 'timeline-text-clip is-list';
  const selectedList = selection.listId === list.id;
  if (selectedList) el.classList.add('selected');
  const start = list.t.announce;
  const end = list.t.end;
  el.style.left = `${timeToPercent(start, duration)}%`;
  el.style.width = `${Math.max(1, timeToPercent(end, duration) - timeToPercent(start, duration))}%`;
  el.dataset.clipId = list.id;
  el.tabIndex = 0;
  el.title = `${list.name || 'List'} · ${list.count} cards — tap to edit the list, a mark to edit that card`;
  const label = document.createElement('span');
  label.className = 'timeline-text-clip-label';
  label.textContent = `List · ${list.count}`;
  el.appendChild(label);
  el.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    selectListOnTimeline(list.id, []);
  });
  el.addEventListener('click', (e) => e.stopPropagation());
  list.items.forEach((item, i) => {
    const at = list.t.items[i];
    if (at == null) return;
    const mark = document.createElement('button');
    mark.type = 'button';
    mark.className = 'timeline-list-card-mark';
    if (selectedList && selection.itemIds.includes(item.id)) mark.classList.add('selected');
    mark.style.left = `${((at - start) / Math.max(1e-6, end - start)) * 100}%`;
    mark.dataset.listCard = String(i);
    mark.textContent = String(i + 1);
    mark.title = `Card ${i + 1}${item.title ? ` · ${item.title}` : ''} — tap to edit it, drag to change when it lights up`;
    mark.setAttribute('aria-label', `Card ${i + 1}`);
    let press = null;
    mark.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      mark.setPointerCapture(e.pointerId);
      press = { x: e.clientX, moved: false, snapshot: listCards.listsSnapshot(), last: null };
      // The lane must not be rebuilt under the finger mid-drag (the selection below would).
      draggingListMark = true;
      selectListOnTimeline(list.id, [item.id]);
    });
    mark.addEventListener('pointermove', (e) => {
      if (!press) return;
      if (!press.moved && Math.abs(e.clientX - press.x) < 4) return;
      press.moved = true;
      const rect = el.parentElement.getBoundingClientRect();
      const t = Math.max(start, Math.min(end, xToTime(e.clientX - rect.left, rect.width, duration)));
      press.last = sourceTimeAt(t);
      listCards.updateListItem(list.id, item.id, { at: press.last }, { recordHistory: false });
    });
    const finish = () => {
      if (!press) return;
      const done = press;
      press = null;
      draggingListMark = false;
      lastListSignature = null;
      if (done.moved && done.last != null) {
        listCards.restoreListsSnapshot(done.snapshot);
        listCards.updateListItem(list.id, item.id, { at: done.last }, { recordHistory: true });
      } else {
        seekTimeline(at);
      }
    };
    mark.addEventListener('pointerup', finish);
    mark.addEventListener('pointercancel', finish);
    mark.addEventListener('click', (e) => e.stopPropagation());
    el.appendChild(mark);
  });
  return el;
}

/** A list (and some of its cards) selected from the timeline — every other selection let go, so Delete means the list. */
function selectListOnTimeline(listId, itemIds) {
  setSelectedKeyframe(null);
  updateState({ selectedTextElementId: null, selectedCaptionEventId: null, selectedAudioClipId: null, selectedImageLayerId: null, selectedShapeLayerId: null, selectedGraphicLayerId: null, selectedObjectEffectId: null, selectedVideoSoundId: null }, { recordHistory: false });
  useListSelectionStore.getState().select(listId, itemIds);
}

let lastListSignature = null;
let draggingListMark = false;
function refreshListLane(duration) {
  if (draggingListMark) return;
  const lists = listCards.getLists().filter((l) => l.t);
  const selection = useListSelectionStore.getState();
  const signature = JSON.stringify({ lists: lists.map((l) => [l.id, l.count, l.name, l.t]), sel: [selection.listId, selection.itemIds], duration });
  if (signature === lastListSignature || dragClip) return;
  lastListSignature = signature;
  clearClips(els.listsTrack);
  els.listsRow.hidden = lists.length === 0;
  if (!(duration > 0) || !lists.length) return;
  const clips = lists.map((l) => {
    const clip = buildListClip(l, duration, selection);
    els.listsTrack.appendChild(clip);
    return clip;
  });
  sizeLaneForRows(els.listsTrack, stackClips(els.listsTrack, clips));
}

// GRAPHICS (V2.9.29): their own lane, only once there is one — as shapes.
let lastGraphicSignature = null;
function refreshGraphicLane(duration) {
  const graphics = appState.graphicLayers || [];
  const selectedId = appState.selectedGraphicLayerId;
  const signature = JSON.stringify({ graphics, selectedId, duration });
  if (signature === lastGraphicSignature || dragClip) return;
  lastGraphicSignature = signature;
  clearClips(els.graphicsTrack);
  els.graphicsRow.hidden = graphics.length === 0;
  if (!(duration > 0) || !graphics.length) return;
  const clips = graphics.map((g) => {
    const clip = buildGraphicClip(g, duration, g.id === selectedId);
    els.graphicsTrack.appendChild(clip);
    return clip;
  });
  sizeLaneForRows(els.graphicsTrack, stackClips(els.graphicsTrack, clips));
}

// MOTION (V2.10): its own lane, only once there is one.
let lastMotionSignature = null;
function refreshMotionLane(duration) {
  const layers = appState.motionLayers || [];
  const selectedId = appState.selectedMotionLayerId;
  const signature = JSON.stringify({ layers, selectedId, duration });
  if (signature === lastMotionSignature || dragClip) return;
  lastMotionSignature = signature;
  clearClips(els.motionTrack);
  els.motionRow.hidden = layers.length === 0;
  if (!(duration > 0) || !layers.length) return;
  const clips = layers.map((m) => {
    const clip = buildMotionClip(m, duration, m.id === selectedId);
    els.motionTrack.appendChild(clip);
    return clip;
  });
  sizeLaneForRows(els.motionTrack, stackClips(els.motionTrack, clips));
}

let lastShapeSignature = null;
function refreshShapeLane(duration) {
  const shapes = appState.shapeLayers || [];
  const selectedId = appState.selectedShapeLayerId;
  const signature = JSON.stringify({ shapes, selectedId, duration });
  if (signature === lastShapeSignature || dragClip) return;
  lastShapeSignature = signature;
  clearClips(els.shapesTrack);
  els.shapesRow.hidden = shapes.length === 0;
  if (!(duration > 0) || !shapes.length) return;
  const clips = shapes.map((shape) => {
    const clip = buildShapeClip(shape, duration, shape.id === selectedId);
    els.shapesTrack.appendChild(clip);
    return clip;
  });
  sizeLaneForRows(els.shapesTrack, stackClips(els.shapesTrack, clips));
}

/**
 * One clip for one object-aware effect — the same clip element and gestures,
 * kind 'effect'. Its colour is its swatch; an effect whose track no longer
 * applies is shown UNLINKED (it draws nothing until the object is tracked
 * again).
 */
function buildEffectClip(effect, duration, isSelected) {
  const el = document.createElement('div');
  el.className = `timeline-text-clip is-effect type-${effect.type}`;
  if (isSelected) el.classList.add('selected');
  if (!effect.enabled) el.classList.add('disabled');
  const linked = objectEffects.isEffectLinked(effect);
  if (!linked) el.classList.add('is-unlinked');
  el.style.left = `${timeToPercent(effect.start, duration)}%`;
  el.style.width = `${Math.max(1, timeToPercent(effect.end, duration) - timeToPercent(effect.start, duration))}%`;
  el.style.setProperty('--shape-swatch', effect.appearance.color || '#9CA3AF');
  el.dataset.clipId = effect.id;
  el.tabIndex = 0;
  el.title = `${objectEffects.describeObjectEffect(effect)} · ${effect.start.toFixed(2)}s → ${effect.end.toFixed(2)}s${linked ? '' : ' — its object is no longer tracked'} — drag to move, drag an edge to retime, Delete to remove`;
  const swatch = document.createElement('span');
  swatch.className = 'timeline-shape-clip-swatch kind-rounded';
  el.appendChild(swatch);
  const label = document.createElement('span');
  label.className = 'timeline-text-clip-label';
  label.textContent = objectEffects.describeObjectEffect(effect);
  el.appendChild(label);
  attachClipPointerHandlers(el, effect, 'effect', 'move');
  ['start', 'end'].forEach((edge) => {
    const handle = document.createElement('div');
    handle.className = `timeline-text-clip-handle ${edge}`;
    handle.title = edge === 'start' ? 'Change when it starts' : 'Change when it ends';
    attachClipPointerHandlers(handle, effect, 'effect', edge === 'start' ? 'trim-start' : 'trim-end');
    el.appendChild(handle);
  });
  return el;
}

let lastEffectSignature = null;
function refreshEffectLane(duration) {
  const effects = appState.objectEffects || [];
  const selectedId = appState.selectedObjectEffectId;
  const linked = effects.map((e) => objectEffects.isEffectLinked(e));
  const signature = JSON.stringify({ effects, selectedId, duration, linked });
  if (signature === lastEffectSignature || dragClip) return;
  lastEffectSignature = signature;
  clearClips(els.effectsTrack);
  els.effectsRow.hidden = effects.length === 0;
  if (!(duration > 0) || !effects.length) return;
  const clips = effects.map((effect) => {
    const clip = buildEffectClip(effect, duration, effect.id === selectedId);
    els.effectsTrack.appendChild(clip);
    return clip;
  });
  sizeLaneForRows(els.effectsTrack, stackClips(els.effectsTrack, clips));
}

/** The "+ Shape" menu: one row per kind; picking one adds it at the playhead. */
function closeShapeMenu() {
  document.getElementById('timeline-shape-menu')?.remove();
}
function toggleShapeMenu(anchor) {
  if (document.getElementById('timeline-shape-menu')) { closeShapeMenu(); return; }
  const menu = document.createElement('div');
  menu.id = 'timeline-shape-menu';
  // The shape library (V2.8.6) is long: two columns, scrolling, kept on screen.
  menu.className = 'timeline-convert-menu timeline-shape-menu-grid';
  SHAPE_KINDS.forEach((kind) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'timeline-convert-menu-item';
    item.dataset.shapeKind = kind;
    item.textContent = SHAPE_LABELS[kind];
    item.addEventListener('click', (e) => {
      e.stopPropagation();
      closeShapeMenu();
      shapeLayers.addShapeLayer(kind);
    });
    menu.appendChild(item);
  });
  document.body.appendChild(menu);
  const r = anchor.getBoundingClientRect();
  menu.style.position = 'fixed';
  menu.style.left = `${Math.round(Math.min(r.left, window.innerWidth - menu.offsetWidth - 8))}px`;
  // Opens on whichever side of its button has more room (the timeline is at
  // the bottom of the screen), as tall as that room allows, scrolling inside.
  const below = window.innerHeight - r.bottom - 12;
  const above = r.top - 12;
  if (below >= menu.offsetHeight || below >= above) {
    menu.style.top = `${Math.round(r.bottom + 4)}px`;
    menu.style.maxHeight = `${Math.max(120, below)}px`;
  } else {
    const height = Math.min(menu.offsetHeight, above);
    menu.style.top = `${Math.round(r.top - 4 - height)}px`;
    menu.style.maxHeight = `${Math.max(120, above)}px`;
  }
  setTimeout(() => document.addEventListener('pointerdown', function away(ev) {
    if (!menu.contains(ev.target)) { closeShapeMenu(); document.removeEventListener('pointerdown', away, true); }
  }, true), 0);
}

let lastImageSignature = null;
function refreshImageLane(duration) {
  const layers = appState.imageLayers || [];
  const selectedId = appState.selectedImageLayerId;
  // The thumbnails' readiness is part of it, so a picture finishing loading
  // after a reload shows up on its clip.
  const thumbs = layers.map((l) => !!imageLayers.getImagePictureUrl(l.assetId));
  const signature = JSON.stringify({ layers, selectedId, duration, thumbs });
  if (signature === lastImageSignature || dragClip) return;
  lastImageSignature = signature;
  clearClips(els.imagesTrack);
  els.imagesRow.hidden = layers.length === 0;
  if (!(duration > 0) || !layers.length) return;
  const clips = layers.map((layer) => {
    const clip = buildImageClip(layer, duration, layer.id === selectedId);
    els.imagesTrack.appendChild(clip);
    return clip;
  });
  sizeLaneForRows(els.imagesTrack, stackClips(els.imagesTrack, clips));
}

/**
 * One clip for one of the TRANSCRIPT's captions (shared/captionEvent.js) —
 * what is actually on screen at that moment, the way every other editor
 * shows it.
 *
 * Built as a `.timeline-text-clip` like a manual caption rather than as its
 * own thing: the two are the same object to the user (a caption, on the
 * captions lane, that can be dragged and trimmed), and sharing the element
 * means sharing every gesture, selection and stacking path already built for
 * it. Only the drag FAMILY differs ('caption' vs 'text'), which is what routes
 * the edit to the right module.
 */
function buildCaptionEventClip(event, duration, isSelected) {
  const el = document.createElement('div');
  el.className = 'timeline-text-clip is-caption is-transcript';
  if (isSelected) el.classList.add('selected');
  // A HIDDEN caption keeps its place on the lane — dimmed, and still there to
  // switch back on — but shows nothing on the video (resolveCaptionPhrases
  // skips it).
  if (event.enabled === false) el.classList.add('is-hidden-caption');

  el.style.left = `${timeToPercent(event.start, duration)}%`;
  el.style.width = `${Math.max(1, timeToPercent(event.end, duration) - timeToPercent(event.start, duration))}%`;
  el.dataset.clipId = event.id;
  el.tabIndex = 0;

  const words = appState.words || [];
  const text = event.wordIndices.map((i) => (words[i]?.word ?? '').trim()).filter(Boolean).join(' ');
  el.title = `${text || '(caption)'} · ${event.start.toFixed(2)}s → ${event.end.toFixed(2)}s`
    + (event.enabled === false ? ' — HIDDEN: not shown on the video' : '')
    + ' — drag to retime, drag an edge to change how long it shows, S to split at the playhead, Backspace to delete';

  const label = document.createElement('span');
  label.className = 'timeline-text-clip-label';
  label.textContent = text || 'Caption';
  el.appendChild(label);

  // "Turn this caption into…" — cinematic text or a text overlay, taking the
  // caption's own span, words, timing and edits (see textElements.js's
  // convertCaptionToTextElement). On the capsule, for the same reason Replace
  // is on a sound clip: this is where you are looking when you decide a line
  // deserves more than a caption. pointerdown is stopped so pressing it can't
  // start a drag of the capsule underneath.
  const convertBtn = document.createElement('button');
  convertBtn.type = 'button';
  convertBtn.className = 'timeline-caption-convert';
  convertBtn.dataset.convertCaption = event.id;
  convertBtn.title = 'Caption options — turn into text or a graphic, hide or delete';
  convertBtn.setAttribute('aria-label', 'Caption options: turn into a scene, a text overlay or a graphic, hide, or delete');
  convertBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/></svg>';
  convertBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
  convertBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    captionEvents.selectCaptionEvent(event.id);
    openCaptionConvertMenu(convertBtn, event.id);
  });
  el.appendChild(convertBtn);

  attachClipPointerHandlers(el, event, 'caption', 'move');

  ['start', 'end'].forEach((edge) => {
    const handle = document.createElement('div');
    handle.className = `timeline-text-clip-handle ${edge}`;
    handle.title = edge === 'start' ? 'Change when it appears' : 'Change when it disappears';
    attachClipPointerHandlers(handle, event, 'caption', edge === 'start' ? 'trim-start' : 'trim-end');
    el.appendChild(handle);
  });

  return el;
}

/**
 * The capsule's two-item menu: "Cinematic text" / "Text overlay". A small
 * popover on <body> — fixed-positioned, like the old sound picker was, so the
 * timeline's own scroll container can't clip it. Closes on a choice, an
 * outside press, Escape, or any scroll.
 */
let convertMenu = null;
function closeCaptionConvertMenu() {
  if (!convertMenu) return;
  convertMenu.cleanup();
  convertMenu.el.remove();
  convertMenu = null;
}
function openCaptionConvertMenu(anchor, captionEventId) {
  closeCaptionConvertMenu();
  const el = document.createElement('div');
  el.className = 'timeline-convert-menu';
  el.id = 'timeline-convert-menu';
  el.setAttribute('role', 'menu');
  const heading = document.createElement('div');
  heading.className = 'timeline-convert-menu-heading';
  heading.textContent = 'Turn caption into';
  el.appendChild(heading);
  [
    // V2.9.48: the caption (V2.9.74: or the captions selected with it), dressed (src/js/components/wordCards.js).
    { kind: 'card', label: 'Word card', hint: 'This caption, full screen' },
    { kind: 'interlude', label: 'Scene', hint: 'Full-frame card, audio keeps playing' },
    { kind: 'overlay', label: 'Text overlay', hint: 'Free text over the video' },
    // V2.9.30: its words on a ready-made graphic, picked from the gallery.
    { kind: 'graphic', label: 'Graphic', hint: 'Its words on a ready-made graphic' }
  ].forEach((item) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'timeline-convert-menu-item';
    btn.dataset.convertTo = item.kind;
    btn.setAttribute('role', 'menuitem');
    btn.innerHTML = '<span class="timeline-convert-menu-label"></span><span class="timeline-convert-menu-hint"></span>';
    btn.querySelector('.timeline-convert-menu-label').textContent = item.label;
    btn.querySelector('.timeline-convert-menu-hint').textContent = item.hint;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      closeCaptionConvertMenu();
      if (item.kind === 'card') { makeWordCard({ captionEventId }); return; }
      if (item.kind === 'graphic') {
        const caption = captionEvents.getCaptionEvent(captionEventId);
        const words = appState.words || [];
        const text = (caption?.wordIndices || []).map((i) => (words[i]?.word ?? '').trim()).filter(Boolean).join(' ');
        graphicLayers.pickGraphicFor({ captionEventId, text });
        return;
      }
      textElements.convertCaptionToTextElement(captionEventId, item.kind);
    });
    el.appendChild(btn);
  });

  // THIS CAPTION: hide it (it keeps its place and timing, and comes back with
  // one click) or delete it (one Undo restores it). Either way no other
  // caption moves.
  const event = captionEvents.getCaptionEvent(captionEventId);
  const hidden = event?.enabled === false;
  const section = document.createElement('div');
  section.className = 'timeline-convert-menu-heading';
  section.textContent = 'This caption';
  el.appendChild(section);
  [
    {
      id: 'toggle-hidden',
      label: hidden ? 'Show caption' : 'Hide caption',
      hint: hidden ? 'Put it back on the video' : 'Keep it on the timeline, but not on the video',
      run: () => captionEvents.updateCaptionEvent(captionEventId, { enabled: hidden })
    },
    {
      id: 'delete',
      label: 'Delete caption',
      hint: 'Or press Backspace — Undo brings it back',
      run: () => captionEvents.removeCaptionEvent(captionEventId)
    }
  ].forEach((item) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'timeline-convert-menu-item';
    btn.dataset.captionAction = item.id;
    btn.setAttribute('role', 'menuitem');
    btn.innerHTML = '<span class="timeline-convert-menu-label"></span><span class="timeline-convert-menu-hint"></span>';
    btn.querySelector('.timeline-convert-menu-label').textContent = item.label;
    btn.querySelector('.timeline-convert-menu-hint').textContent = item.hint;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      closeCaptionConvertMenu();
      item.run();
    });
    el.appendChild(btn);
  });
  document.body.appendChild(el);

  // Below the button, kept on screen.
  const r = anchor.getBoundingClientRect();
  const w = el.offsetWidth, h = el.offsetHeight;
  const left = Math.min(window.innerWidth - w - 8, Math.max(8, r.left));
  const top = r.bottom + 6 + h > window.innerHeight ? Math.max(8, r.top - h - 6) : r.bottom + 6;
  el.style.left = left + 'px';
  el.style.top = top + 'px';

  const onDown = (e) => { if (!el.contains(e.target)) closeCaptionConvertMenu(); };
  const onKey = (e) => { if (e.key === 'Escape') closeCaptionConvertMenu(); };
  const onScroll = () => closeCaptionConvertMenu();
  document.addEventListener('pointerdown', onDown, true);
  document.addEventListener('keydown', onKey);
  window.addEventListener('scroll', onScroll, true);
  convertMenu = {
    el,
    cleanup: () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
    }
  };
}

function refreshTextLane(duration) {
  // A project whose transcript arrived BEFORE caption events existed has
  // phrases but no events, so its captions would never appear on the lane.
  // Seeding here rather than only on upload/regenerate is what makes them
  // show up for a session that is already open. Idempotent and self-
  // disabling: it only ever fills an EMPTY list.
  captionEvents.ensureCaptionEventsSeeded();

  const elements = appState.textElements || [];
  const selectedId = appState.selectedTextElementId;
  const events = appState.captionEvents || [];
  const selectedCaptionId = appState.selectedCaptionEventId;
  const signature = JSON.stringify({ elements, selectedId, events, selectedCaptionId, duration, edits: appState.videoEdits || null });
  // Same two invariants refreshAudioLanes documents: never rebuild mid-drag
  // (a DOM swap under the pointer kills the gesture), and never
  // replaceChildren (the in-strip "+" is a child of the track).
  if (signature === lastTextSignature || dragClip) return;
  lastTextSignature = signature;

  clearClips(els.textTrack);
  clearClips(els.captionsTrack);
  clearClips(els.interludeTrack);
  if (!(duration > 0)) return;

  // Split by kind, not by type: both lanes hold the same records and build
  // the same clip element (see buildTextClip), so every drag/trim/select/
  // delete path stays shared — only which strip a clip is appended to
  // depends on its kind.
  const captionClips = [];
  const overlayClips = [];
  const interludeClips = [];

  // The TRANSCRIPT's own captions share the Captions lane with manually
  // placed ones — to the user they are the same thing (a caption, on the
  // captions lane) and they stack against each other through the same
  // packer, so an overlap between the two is as reachable as any other.
  events.forEach((stored) => {
    // Drawn where its speech is on the timeline (V2.5.0); cut away entirely, not drawn.
    const event = captionOnTimeline(stored);
    if (!event) return;
    const clip = buildCaptionEventClip(event, duration, event.id === selectedCaptionId);
    captionClips.push(clip);
    els.captionsTrack.appendChild(clip);
  });

  elements.forEach((element) => {
    const clip = buildTextClip(element, duration, element.id === selectedId);
    if (element.kind === 'caption') {
      captionClips.push(clip);
      els.captionsTrack.appendChild(clip);
    } else if (element.kind === 'interlude') {
      interludeClips.push(clip);
      els.interludeTrack.appendChild(clip);
    } else {
      overlayClips.push(clip);
      els.textTrack.appendChild(clip);
    }
  });
  // Stacked AFTER appending — the packer measures the real laid-out boxes.
  sizeLaneForRows(els.textTrack, stackClips(els.textTrack, overlayClips));
  sizeLaneForRows(els.captionsTrack, stackClips(els.captionsTrack, captionClips));
  // On the strip: every scene the strip's height (they cover the picture, so they do not stack in rows).
  els.interludeTrack.classList.toggle('is-empty', interludeClips.length === 0);
  // The lane only costs vertical space once there is something on it.
  els.interludeRow.hidden = true;
  els.textTrack.classList.toggle('is-empty', overlayClips.length === 0);
  els.captionsTrack.classList.toggle('is-empty', captionClips.length === 0);
}

// --- THE VIDEO'S SOUND (V2.9.25) ---------------------------------------------------

let videoSoundSignature = '';

/** One clip per part of the video's sound: silenced parts striped; the selected one outlined. */
function refreshVideoSoundLane(duration) {
  const track = els?.videoSoundTrack;
  if (!track) return;
  const parts = duration > 0 && getVideo() ? videoSound.getVideoSoundClips() : [];
  const selected = appState.selectedVideoSoundId;
  const signature = JSON.stringify([parts.map((p) => [p.id, p.start, p.end, p.muted, p.volume, p.fadeIn, p.fadeOut, (p.keyframes || []).length]), selected, duration]);
  if (signature === videoSoundSignature) return;
  videoSoundSignature = signature;
  track.querySelectorAll('.timeline-video-sound-clip').forEach((el) => el.remove());
  parts.forEach((part) => {
    const el = document.createElement('div');
    el.className = 'timeline-audio-clip timeline-video-sound-clip';
    el.dataset.clipId = part.id;
    el.classList.toggle('selected', part.id === selected);
    el.classList.toggle('is-muted', part.muted);
    el.style.left = `${timeToPercent(part.start, duration)}%`;
    el.style.width = `${Math.max(0, timeToPercent(part.end, duration) - timeToPercent(part.start, duration))}%`;
    // ITS WAVEFORM: one trace per stretch of the voice inside this part,
    // each drawn from where that stretch is in the file — so the shape follows
    // every cut, pause removed and speed change, as the sound itself does.
    paintVideoSoundWaveform(el, part);
    const label = document.createElement('span');
    label.className = 'timeline-audio-clip-label';
    label.textContent = part.muted ? 'Silenced' : (Math.abs(part.volume - 1) > 1e-3 ? `Video sound · ${Math.round(part.volume * 100)}%` : 'Video sound');
    el.appendChild(label);
    el.title = part.muted
      ? 'This part of your video is silenced — Delete brings its sound back. Shift+Delete cuts this stretch out, picture and voice.'
      : 'Your video\'s own sound — S splits it at the playhead, Delete silences this part (nothing moves), Shift+Delete cuts this stretch out, picture and voice. Its level, fades and volume keyframes are in the Audio panel.';
    const pick = (clientX) => {
      videoSound.selectVideoSound(part.id);
      const rect = track.getBoundingClientRect();
      const t = ((clientX - rect.left) / Math.max(1, rect.width)) * duration;
      if (Number.isFinite(t)) seekTimeline(Math.max(part.start, Math.min(part.end - 1e-3, t)));
    };
    // A finger picks it on a TAP (V2.9.75): a swipe that starts here scrolls
    // the timeline and leaves the playhead and the selection alone.
    let tap = null;
    el.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      if (e.pointerType === 'touch') { tap = { x: e.clientX, y: e.clientY }; return; }
      pick(e.clientX);
    });
    el.addEventListener('pointermove', (e) => { if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > TAP_SLOP_PX) tap = null; });
    el.addEventListener('pointerup', (e) => { if (tap) pick(e.clientX); tap = null; });
    el.addEventListener('pointercancel', () => { tap = null; });
    track.appendChild(el);
  });
}

/** The voice's waveform inside one part of the Video sound lane (see refreshVideoSoundLane). */
function paintVideoSoundWaveform(el, part) {
  const video = getVideo();
  const url = video?.currentSrc || video?.src;
  const fileLength = getSourceDuration();
  const span = part.end - part.start;
  if (!url || !(fileLength > 0) || !(span > 0)) return;
  const stretches = getSegments()
    .filter((seg) => !seg.blank && seg.timelineEnd > part.start && seg.timelineStart < part.end)
    .map((seg) => {
      const a = Math.max(part.start, seg.timelineStart);
      const b = Math.min(part.end, seg.timelineEnd);
      const toSource = (t) => seg.sourceIn + (t - seg.timelineStart) * seg.speed;
      return { left: (a - part.start) / span, width: (b - a) / span, from: toSource(a) / fileLength, to: toSource(b) / fileLength };
    });
  const canvases = stretches.map((s) => {
    const canvas = document.createElement('canvas');
    canvas.className = 'timeline-audio-clip-wave timeline-video-sound-wave';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.left = `${s.left * 100}%`;
    canvas.style.width = `${s.width * 100}%`;
    el.appendChild(canvas);
    return { canvas, s };
  });
  getWaveformPeaks(url).then((peaks) => {
    if (!peaks) return;
    const draw = () => canvases.forEach(({ canvas, s }) => {
      if (canvas.isConnected) drawWaveform(canvas, peaks, { startFraction: s.from, endFraction: Math.max(s.from + 1e-6, s.to) });
    });
    draw();
    // Redrawn when the lane is resized (zoom); the part is rebuilt when its data changes.
    const observer = new ResizeObserver(draw);
    observer.observe(el);
  });
}

function refreshAudioLanes(duration) {
  const soundEvents = appState.soundEvents || [];
  const audioTracks = appState.audioTracks || [];
  const selectedId = appState.selectedAudioClipId;
  // Which sounds are silent changes with the lists too (V2.9.7).
  const covered = silencedSoundIds(soundEvents, soundingListSpans(appState.lists));
  const signature = JSON.stringify({ soundEvents, audioTracks, selectedId, duration, covered: [...covered] });
  if (signature === lastAudioSignature || dragClip) return;
  lastAudioSignature = signature;

  // Only the CLIPS are cleared, never the whole track: the in-strip "+" button
  // is a child of the track too (that is the point of it being in the strip),
  // and replaceChildren() would delete it on the first rebuild — leaving a
  // lane with no way to add anything to it.
  clearClips(els.sfxTrack);
  clearClips(els.audioTrack);
  if (!(duration > 0)) return;

  const sfxClips = [];
  const audioClips = [];
  soundEvents.forEach((event) => {
    const clip = buildSoundClip(event, duration, event.id === selectedId, covered.has(event.id));
    sfxClips.push(clip);
    els.sfxTrack.appendChild(clip);
  });
  audioTracks.forEach((track) => {
    const clip = buildAudioClip(track, duration, track.id === selectedId);
    audioClips.push(clip);
    els.audioTrack.appendChild(clip);
  });

  // The in-strip "+" sits at the strip's left edge, which is exactly where a
  // clip starting at 0:00 also sits (a music bed almost always does). Rather
  // than let it cover that clip's own label permanently, an occupied lane
  // reveals its "+" on hover instead; an EMPTY lane keeps it plainly visible,
  // which is the case where discoverability actually matters.
  // Stacked AFTER appending — the packer measures the real laid-out boxes.
  sizeLaneForRows(els.sfxTrack, stackClips(els.sfxTrack, sfxClips));
  sizeLaneForRows(els.audioTrack, stackClips(els.audioTrack, audioClips));
  els.sfxTrack.classList.toggle('is-empty', soundEvents.length === 0);
  els.audioTrack.classList.toggle('is-empty', audioTracks.length === 0);
}

// --- "+ Sound" -------------------------------------------------------------
//
// The list itself lives in a side panel now (src/components/SoundLibraryPanel.jsx)
// rather than in a popover this module builds and positions.
//
// It was a popover anchored to the button, appended to <body> and
// fixed-positioned because the lane gutter sits inside .timeline-scroll
// inside a short panel — a popover opening from there was clipped by that
// scroll container AND painted under the preview above it. That was fine for
// eleven sounds. At thirty-eight it has to group and scroll, which a panel
// does naturally and a popover pinned to a button does not.
//
// So this module no longer owns any picker DOM; it just reports the press.
// Whether a panel is open, and where it renders, is React's business.

function closeSoundPicker() {
  activeOptions?.onSoundLibraryClose?.();
}

function openSoundPicker() {
  activeOptions?.onSoundLibraryToggle?.();
}

function refreshRangesForTarget(kind) {
  const family = RANGE_BY_FAMILY[familyFor(kind)];
  LANES.forEach((lane) => {
    const { inputs } = laneEls[lane.key];
    lane.properties.forEach(({ property }) => {
      const range = family[property];
      const input = inputs[property];
      input.min = String(range.min);
      input.max = String(range.max);
      input.step = String(range.step);
      input.title = `${property} (${range.unit})`;
    });
  });
}

let lastTargetKind = undefined;
let lastPaused = undefined;

// --- Video filmstrip -------------------------------------------------------
// Regenerated ONLY when the underlying video changes or the ideal tile count
// moves materially (a resize). Caption state — position, scale, opacity,
// rotation, style, Rolling Stack, keyframes — is deliberately not an input
// here: thumbnails depend on the VIDEO, so none of those cause a rebuild.
let filmstripSrc = null;
let filmstripToken = 0;
// What the strip currently shows: the video, the grid interval, and which
// slots are mounted. Compared once per tick so a pan that changes nothing
// costs a string compare.
let filmstripSignature = '';
// slotIndex -> tile element, so panning reuses the elements already mounted
// instead of rebuilding the row (which would flash and drop loaded frames).
const filmstripTiles = new Map();

function currentVideoSrc() {
  const video = getVideo();
  // currentSrc is the resolved URL the element actually decoded; it is empty
  // until a source is attached, which is the "no video yet" case.
  return video?.currentSrc || video?.src || null;
}

function clearFilmstrip() {
  if (els?.filmstripTrack) els.filmstripTrack.replaceChildren();
  filmstripTiles.clear();
  filmstripSignature = '';
  filmstripSrc = null;
}

/**
 * Fills the mounted tiles of the current window, reusing any frame already
 * cached and extracting only the rest. Tiles are mounted by syncFilmstrip
 * before this runs, so the row never shifts layout as frames arrive.
 */
async function paintFilmstripWindow(src, slots, tileWidthPx, token) {
  const track = els.filmstripTrack;
  track.classList.add('is-loading');
  // Slot index by sample time, so a frame arriving (cached or fresh) can find
  // the tile it belongs to without the extractor knowing about the DOM.
  const byTime = new Map(slots.map((slot) => [Math.round(slot.t * 1000), slot.index]));

  try {
    await getFilmstripWindow(src, {
      slots,
      tileWidthPx,
      shouldAbort: () => token !== filmstripToken,
      onTile: (t, url) => {
        if (token !== filmstripToken) return;
        const tile = filmstripTiles.get(byTime.get(Math.round(t * 1000)));
        if (!tile) return;
        tile.style.backgroundImage = `url("${url}")`;
        tile.classList.add('is-loaded');
      }
    });
  } catch (err) {
    // A video that cannot be sampled at all (unsupported codec, decode error)
    // leaves the placeholders in place rather than breaking the timeline.
    console.warn('[Filmstrip] Thumbnail extraction failed:', err?.message || err);
  } finally {
    if (token === filmstripToken) track.classList.remove('is-loading');
  }
}

/**
 * A transcript caption as the timeline shows it (V2.5.0): its start and end
 * are moments of SPEECH, in the original's time, so they are drawn where the
 * edit list puts that speech — from its first kept moment to its last. A
 * caption whose speech was cut away entirely is not drawn (null): restore
 * the footage and it is back, unchanged.
 */
function captionOnTimeline(event) {
  if (!event) return null;
  if (isUncut()) return event;
  const pieces = sourceSpanToTimeline(getSegments(), event.start, event.end);
  if (!pieces.length) return null;
  return { ...event, start: pieces[0].start, end: pieces[pieces.length - 1].end };
}

// --- Pauses found by silence detection (SilencePanel.jsx) --------------------------
//
// While the Pauses panel is open, each pause it lists is marked on the video
// strip where it plays: shaded when ticked for removal, outlined when not.
let silenceSignature = '';
function syncSilenceMarks(duration) {
  const layer = els?.piecesLayer;
  if (!layer) return;
  const overlay = useSilenceStore.getState().overlay || [];
  const signature = JSON.stringify([overlay, duration, appState.videoEdits || null]);
  if (signature === silenceSignature) return;
  silenceSignature = signature;
  layer.querySelectorAll('.timeline-silence-mark').forEach((el) => el.remove());
  if (!(duration > 0)) return;
  const segments = getSegments();
  overlay.forEach((pause) => {
    sourceSpanToTimeline(segments, pause.start, pause.end).forEach((piece) => {
      const mark = document.createElement('div');
      mark.className = `timeline-silence-mark${pause.ticked ? ' is-ticked' : ''}`;
      mark.style.left = `${timeToPercent(piece.start, duration)}%`;
      mark.style.width = `${Math.max(0.15, timeToPercent(piece.end, duration) - timeToPercent(piece.start, duration))}%`;
      layer.appendChild(mark);
    });
  });
}

// --- The video's pieces -----------------------------------------------------------
//
// One box per piece of the edit list, over the filmstrip: where each piece
// starts and ends, which is selected, which was deleted (left as a gap).
// Boxes are kept by piece id and moved in place, never rebuilt mid-trim — a
// rebuild would destroy the very handle being dragged.
const pieceBoxes = new Map();
let piecesSignature = '';
let pieceDrag = null;

function syncVideoPieces(duration) {
  const layer = els?.piecesLayer;
  if (!layer) return;
  const segments = duration > 0 && getVideo() ? getPictureSegments() : [];
  const selected = appState.selectedVideoSegmentId;
  const signature = JSON.stringify([segments.map((x) => [x.id, x.timelineStart, x.timelineEnd, x.blank]), selected, duration]);
  if (signature === piecesSignature) return;
  piecesSignature = signature;
  // Pieces only show their edges once there is more than the untouched video —
  // or when the video is selected, so what Delete and S will act on is visible.
  layer.classList.toggle('is-edited', !isUncut() || !isPictureLinked());
  const wanted = new Set(segments.map((x) => x.id));
  pieceBoxes.forEach((box, id) => {
    if (!wanted.has(id) && pieceDrag?.id !== id) { box.remove(); pieceBoxes.delete(id); }
  });
  segments.forEach((seg, index) => {
    let box = pieceBoxes.get(seg.id);
    if (!box) {
      box = buildVideoPieceBox(seg.id);
      pieceBoxes.set(seg.id, box);
      layer.appendChild(box);
    }
    box.style.left = `${timeToPercent(seg.timelineStart, duration)}%`;
    box.style.width = `${Math.max(0, timeToPercent(seg.timelineEnd, duration) - timeToPercent(seg.timelineStart, duration))}%`;
    box.classList.toggle('selected', seg.id === selected);
    box.classList.toggle('is-blank', !!seg.blank);
    box.dataset.index = String(index);
    box.title = seg.blank
      ? 'A gap in the picture — your voice plays on through it. Select it to fill it with a scene; Delete brings the footage back, Shift+Delete closes the gap (its voice goes too)'
      : 'Part of the video — drag an edge to trim, select it and drag it to move the picture (your voice stays put), S to split at the playhead, Delete to take the picture out (your voice plays on), Shift+Delete to remove it, voice and all';
    // A gap in the picture (V2.9.24): fill it with a scene, exactly its length.
    let fill = box.querySelector('.timeline-video-piece-fill');
    if (seg.blank && !fill) {
      fill = document.createElement('button');
      fill.type = 'button';
      fill.className = 'timeline-video-piece-fill';
      fill.innerHTML = `${iconSvg('plus', { size: 12 })}<span>Scene</span>`;
      fill.setAttribute('aria-label', 'Fill this gap with a scene');
      fill.addEventListener('pointerdown', (e) => e.stopPropagation());
      fill.addEventListener('click', (e) => {
        e.stopPropagation();
        const gap = getPictureSegments().find((x) => x.id === seg.id);
        if (gap) textElements.addInterlude({ start: gap.timelineStart, end: gap.timelineEnd });
      });
      box.appendChild(fill);
    } else if (!seg.blank && fill) {
      fill.remove();
    }
  });
}

// --- The joins between the video's pieces (V2.9.36) ---------------------------
//
// A small button on every cut, where one piece meets the next — as in CapCut:
// it opens Transitions on that cut. Filled when the cut has a transition or
// effect. Kept by the id of the piece that starts there (the key a cut's own
// choice is stored under, shared/cutEffects.js).
const joinButtons = new Map();
let joinsSignature = '';
/** The narrowest piece that keeps its buttons: one hit area (32px, half at each end) and room to click between. */
const JOIN_ROOM_PX = 48;

function syncCutJoins(duration) {
  const layer = els?.piecesLayer;
  if (!layer) return;
  const cuts = duration > 0 && getVideo() && !pieceDrag ? listCuts() : [];
  const chosen = useCutSelectionStore.getState().segmentId;
  // A SELECTED piece's edges are for trimming (V2.9.47): the button lies right
  // over both handles, and pressing one opened Transitions instead. So the
  // buttons at its two ends step aside until it is deselected.
  const picked = appState.selectedVideoSegmentId;
  const pieces = cuts.length ? getPictureSegments() : [];
  // And a piece too SHORT on screen for its buttons to leave any of it to
  // click (an "um" cut out, about to be deleted) could not be selected at all:
  // there a button is a small mark the pointer passes through, until zoomed in.
  const pxPerSecond = cuts.length ? layer.clientWidth / duration : 0;
  const short = (x) => (x.timelineEnd - x.timelineStart) * pxPerSecond < JOIN_ROOM_PX;
  const marks = cuts.map((c) => {
    const i = pieces.findIndex((x) => x.id === c.segmentId);
    const sides = [pieces[i - 1], pieces[i]];
    return { ...c, type: getCutEffectBefore(c.segmentId).type, aside: sides.some((x) => x.id === picked), tight: sides.some(short) };
  });
  const signature = JSON.stringify([marks, chosen, duration]);
  if (signature === joinsSignature) return;
  joinsSignature = signature;
  const wanted = new Set(marks.map((c) => c.segmentId));
  joinButtons.forEach((btn, id) => { if (!wanted.has(id)) { btn.remove(); joinButtons.delete(id); } });
  marks.forEach((cut) => {
    let btn = joinButtons.get(cut.segmentId);
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'timeline-cut-join';
      btn.dataset.cutJoin = cut.segmentId;
      btn.innerHTML = iconSvg('blend', { size: 12, strokeWidth: 2.4 });
      // Its own click: the strip under it must not scrub or select a piece.
      btn.addEventListener('pointerdown', (e) => e.stopPropagation());
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const at = listCuts().find((c) => c.segmentId === btn.dataset.cutJoin)?.at;
        if (Number.isFinite(at)) seekTimeline(at);
        openCutTransition(btn.dataset.cutJoin);
      });
      joinButtons.set(cut.segmentId, btn);
      layer.appendChild(btn);
    }
    btn.style.left = `${timeToPercent(cut.at, duration)}%`;
    btn.classList.toggle('has-effect', cut.type !== 'none');
    btn.classList.toggle('selected', cut.segmentId === chosen);
    btn.classList.toggle('is-aside', cut.aside);
    btn.classList.toggle('is-tight', cut.tight);
    const label = `Transition at cut ${cut.index}${cut.type !== 'none' ? '' : ' (none yet)'}`;
    btn.setAttribute('aria-label', label);
    btn.title = `${label}: click to choose how the video moves from one part to the next`;
  });
}
// Picking a cut in Transitions (or its arrows) marks its join at once.
useCutSelectionStore.subscribe(() => { joinsSignature = ''; });

function buildVideoPieceBox(id) {
  const box = document.createElement('div');
  box.className = 'timeline-video-piece';
  box.dataset.segmentId = id;
  ['start', 'end'].forEach((edge) => {
    const handle = document.createElement('div');
    handle.className = `timeline-video-piece-handle ${edge}`;
    handle.setAttribute('aria-label', edge === 'start' ? 'Trim the start of this part of the video' : 'Trim the end of this part of the video');
    handle.addEventListener('pointerdown', (e) => beginPieceTrim(e, id, edge === 'start' ? 'in' : 'out', handle));
    box.appendChild(handle);
  });
  return box;
}

/**
 * TRIMMING a piece's edge, the way CapCut and Resolve do it: the edge you hold
 * follows the pointer, and the preview shows the frame at it, so you see
 * exactly what you are cutting.
 *  - The LEFT edge: while dragging, only the piece's box moves — its left edge
 *    under the pointer, the footage being cut away (or brought back) shaded.
 *    Nothing else moves until the drag ends; then the trim is applied and the
 *    gap closes (the main track is magnetic). Applying it live made the edge
 *    stand still while everything slid away under the pointer.
 *  - The RIGHT edge: the piece's end is under the pointer and what follows
 *    rides along live — each move applied to the project as it was when the
 *    drag began, so the ripple never accumulates.
 * Either way the gesture is ONE history entry, and playback pauses for it.
 */
function beginPieceTrim(e, id, edge, handle) {
  const seg = getPictureSegments().find((x) => x.id === id);
  if (!seg) return;
  e.preventDefault();
  e.stopPropagation();
  handle.setPointerCapture(e.pointerId);
  videoEditing.selectVideoSegment(id);
  const video = getVideo();
  if (video && !video.paused) video.pause();
  const duration = getTimelineDuration();
  const rect = els.filmstripTrack.getBoundingClientRect();
  const sourceLength = getSourceDuration();
  // Where on the handle it was grabbed: the edge keeps that distance from the
  // pointer, so it does not hop the half-handle onto the pointer on the first move.
  const edgeX = rect.left + ((edge === 'in' ? seg.timelineStart : seg.timelineEnd) / duration) * rect.width;
  const grabDx = e.clientX - edgeX;
  // The source moment at the edge's new place, kept inside what this edge can reach.
  const sourceAt = (clientX) => {
    const t = Math.max(0, Math.min(duration, ((clientX - grabDx - rect.left) / rect.width) * duration));
    const raw = seg.sourceIn + (t - seg.timelineStart) * seg.speed;
    return edge === 'in'
      ? Math.max(0, Math.min(seg.sourceOut - MIN_SEGMENT_SECONDS, raw))
      : Math.max(seg.sourceIn + MIN_SEGMENT_SECONDS, Math.min(sourceLength, raw));
  };
  const before = edge === 'out' ? videoEditing.snapshotForTrim() : null;
  pieceDrag = { id, edge, seg, before, moved: false, frozenDuration: duration, target: edge === 'in' ? seg.sourceIn : seg.sourceOut };
  const box = pieceBoxes.get(id);
  box?.classList.add('is-trimming');
  // The shaded stretch: what is being cut away (or brought back).
  const ghost = document.createElement('div');
  ghost.className = 'timeline-video-trim-ghost';
  els.piecesLayer.appendChild(ghost);
  const placeGhost = (from, to, restoring) => {
    const a = Math.min(from, to);
    const b = Math.max(from, to);
    ghost.style.left = `${timeToPercent(a, duration)}%`;
    ghost.style.width = `${Math.max(0, timeToPercent(b, duration) - timeToPercent(a, duration))}%`;
    ghost.classList.toggle('is-restoring', restoring);
    ghost.hidden = b - a < 1e-6;
  };
  // The frame at the edge, in the preview (one seek per painted frame at most).
  let framePending = false;
  const showFrame = (sourceTime) => {
    pieceDrag.frameAt = sourceTime;
    if (framePending || !video) return;
    framePending = true;
    requestAnimationFrame(() => {
      framePending = false;
      if (pieceDrag && Number.isFinite(pieceDrag.frameAt)) video.currentTime = pieceDrag.frameAt;
    });
  };

  const move = (ev) => {
    if (!pieceDrag) return;
    pieceDrag.moved = true;
    const target = sourceAt(ev.clientX);
    pieceDrag.target = target;
    if (edge === 'in') {
      // Where the new start would be if the piece stayed put — under the pointer.
      const at = seg.timelineStart + (target - seg.sourceIn) / seg.speed;
      if (box) {
        box.style.left = `${timeToPercent(at, duration)}%`;
        box.style.width = `${Math.max(0, timeToPercent(seg.timelineEnd, duration) - timeToPercent(at, duration))}%`;
      }
      placeGhost(seg.timelineStart, at, at < seg.timelineStart);
      showFrame(target);
    } else {
      videoEditing.restoreSnapshot(before);
      videoEditing.trimVideoSegment(id, 'out', target, { recordHistory: false });
      // (No shading here: what follows has moved up into that space, live.)
      showFrame(Math.max(seg.sourceIn, target - 1 / 30));
    }
  };
  const end = () => {
    handle.removeEventListener('pointermove', move);
    handle.removeEventListener('pointerup', end);
    handle.removeEventListener('pointercancel', end);
    ghost.remove();
    box?.classList.remove('is-trimming');
    const drag = pieceDrag;
    pieceDrag = null;
    piecesSignature = ''; // the boxes are placed from the project again
    if (!drag?.moved) return;
    if (edge === 'out') videoEditing.restoreSnapshot(before);
    videoEditing.trimVideoSegment(id, edge, drag.target);
    // The playhead lands on the edge just trimmed: the cut's first frame, or the piece's last.
    const after = getPictureSegments().find((x) => x.id === id);
    if (after) seekTimeline(edge === 'in' ? after.timelineStart : Math.max(after.timelineStart, after.timelineEnd - 1 / 30));
  };
  handle.addEventListener('pointermove', move);
  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);
}

/**
 * Called from the existing tick loop. Cheap on every frame: it measures, builds
 * a signature, and does real work only when the visible window actually moved.
 *
 * The strip is VIRTUALIZED. Tiles sit on a fixed time grid at their natural
 * width however long the clip is or how far it is zoomed, and only the slots
 * inside the visible window (plus a margin) are mounted and extracted — so the
 * cost is bounded by how many tiles fit on screen rather than by the clip.
 *
 * The previous version sampled a fixed number of frames across the WHOLE clip
 * and stretched them to fill the row, which is why a zoomed timeline showed
 * enormous, soft frames: the count was capped at 40, so at 2.3x each portrait
 * frame was drawn about three times its natural width.
 */
function syncFilmstrip(duration) {
  const track = els?.filmstripTrack;
  if (!track) return;
  const src = currentVideoSrc();

  if (!src || !(duration > 0)) {
    if (filmstripSrc !== null) clearFilmstrip();
    return;
  }

  const trackWidth = track.clientWidth;
  if (!(trackWidth > 0)) return; // not laid out yet (hidden/zero-width)

  const video = getVideo();
  const aspect = (video?.videoWidth || 0) / (video?.videoHeight || 1);
  const tileWidth = filmstripTileWidth(aspect);

  // The track is the whole clip, so this is the zoom expressed as a rate —
  // the same relationship every other part of the timeline uses, rather than
  // a second pixels-per-second notion.
  const pixelsPerSecond = trackWidth / duration;
  const step = chooseSecondsPerTile(tileWidth, pixelsPerSecond);

  // The visible window, measured from the track's own box against the scroll
  // viewport. Deriving it this way needs no knowledge of the gutter's width
  // or of the current scroll offset.
  const trackRect = track.getBoundingClientRect();
  const scrollRect = els.scroll.getBoundingClientRect();
  const visibleLeftPx = Math.max(0, scrollRect.left - trackRect.left);
  const visibleRightPx = Math.min(trackWidth, visibleLeftPx + scrollRect.width);
  const marginPx = scrollRect.width * 0.5;
  const windowStart = Math.max(0, (visibleLeftPx - marginPx) / pixelsPerSecond);
  const windowEnd = Math.min(duration, (visibleRightPx + marginPx) / pixelsPerSecond);

  const slots = tileTimesForWindow(windowStart, windowEnd, step, duration);
  if (!slots.length) return;

  // The edit list is part of what a tile shows (V2.5.0): after a cut, the
  // frame at a timeline moment is the original's frame the cut puts there.
  const signature = `${src}|${step}|${slots[0].index}|${slots[slots.length - 1].index}|${Math.round(trackWidth)}|${JSON.stringify(appState.videoEdits || null)}|${JSON.stringify(appState.pictureEdits || null)}`;
  if (signature === filmstripSignature) return;

  // A new video clears the strip. A new edit list does not: each tile keeps
  // its picture until its new frame arrives (mostly from the frame cache), so
  // a cut or a trim never blanks and reloads the whole strip.
  if (src !== filmstripSrc) {
    clearFilmstrip();
    filmstripSrc = src;
  }
  filmstripSignature = signature;

  const token = ++filmstripToken;
  const wanted = new Set(slots.map((slot) => slot.index));

  // Drop tiles that have panned out of the window, keeping the rest mounted —
  // rebuilding the row instead would flash and throw away loaded frames.
  filmstripTiles.forEach((el, index) => {
    if (!wanted.has(index)) {
      el.remove();
      filmstripTiles.delete(index);
    }
  });

  slots.forEach((slot) => {
    let tile = filmstripTiles.get(slot.index);
    if (!tile) {
      tile = document.createElement('div');
      tile.className = 'timeline-filmstrip-tile';
      track.appendChild(tile);
      filmstripTiles.set(slot.index, tile);
    }
    // Positioned by TIME as a percentage, never in px: the row is a time axis,
    // so a tile must re-flow with zoom rather than carry baked-in coordinates.
    const span = slot.span ?? step;
    tile.style.left = `${(slot.slotStart / duration) * 100}%`;
    tile.style.width = `${(Math.min(span, duration - slot.slotStart) / duration) * 100}%`;
  });

  // The width a tile is actually DISPLAYED at — frames are rasterized to
  // exactly this (x devicePixelRatio) so the browser never upscales them.
  // Sampled at the ORIGINAL's moment (a tile's own place stays its timeline time).
  const sourceSlots = isUncut() && isPictureLinked() ? slots : slots.map((slot) => ({ ...slot, t: pictureSourceAt(slot.t) }));
  paintFilmstripWindow(src, sourceSlots, step * pixelsPerSecond, token);
}

function tick() {
  const video = getVideo();
  // While a piece of the video is being trimmed, the timeline keeps the
  // length it had when the drag began (V2.5.0): rescaling to every new length
  // slid everything — the very edge being dragged — out from under the
  // cursor. It settles to the new length when the drag ends.
  const real = video ? getTimelineDuration() : 0;
  const duration = pieceDrag ? Math.max(real, pieceDrag.frozenDuration) : real;
  const currentTime = video ? getTimelineTime() : 0;

  applyDefaultZoomOnce(duration);
  refreshRulerTicks(duration);
  refreshBeatMarkers(duration);
  refreshRhythmControls();
  refreshPlayhead(currentTime, duration);
  // Same cadence as the ruler/playhead, and equally cheap: this only rebuilds
  // when the video or the ideal tile count actually changed.
  syncFilmstrip(duration);
  syncVideoPieces(duration);
  syncCutJoins(duration);
  syncSilenceMarks(duration);
  // Audio clips are independent of the keyframe TARGET (a sound effect exists
  // whether or not a caption happens to be selected), so this refreshes on
  // every tick rather than inside the `hasTarget` branch below — and, like
  // the filmstrip, it only does real work when the data actually changed.
  refreshAudioLanes(duration);
  refreshVideoSoundLane(duration);
  // Outside the hasTarget branch below, like the audio lanes: a text overlay
  // exists independently of whatever keyframe target happens to be selected.
  refreshTextLane(duration);
  refreshImageLane(duration);
  refreshShapeLane(duration);
  refreshGraphicLane(duration);
  refreshMotionLane(duration);
  markClipStates();
  refreshListLane(duration);
  refreshEffectLane(duration);
  if (els.timeReadout) els.timeReadout.textContent = formatTime(currentTime);
  if (els.durationReadout) {
    const total = duration > 0 ? `/ ${formatTime(duration)}` : '';
    if (els.durationReadout.textContent !== total) els.durationReadout.textContent = total;
  }

  const paused = video?.paused ?? true;
  if (paused !== lastPaused) {
    lastPaused = paused;
    const poly = els.playBtn?.querySelector('#timeline-play-icon-poly');
    if (poly) {
      poly.setAttribute(
        'points',
        paused ? '5,3 19,12 5,21' : '5,3 9,3 9,21 5,21 15,3 19,3 19,21 15,21'
      );
    }
  }

  const { canUndo, canRedo } = getHistoryState();
  if (els.splitBtn) els.splitBtn.disabled = !canSplitSelected(getTimelineTime());
  if (els.undoBtn) els.undoBtn.disabled = !canUndo;
  if (els.redoBtn) els.redoBtn.disabled = !canRedo;

  // Desktop Advanced side panel vs. mobile/tablet's inline toggle — see
  // relocatePrecisionFields()'s own doc comment. Re-evaluated every tick
  // (cheap: relocatePrecisionFields no-ops unless the target actually
  // changed) so this also self-corrects if the viewport crosses the
  // desktop breakpoint while the panel happens to be open.
  const isDesktop = activeOptions?.isDesktopGetter?.() ?? false;
  const advancedContainer = isDesktop ? activeOptions?.getAdvancedContainer?.() : null;
  const advancedOpen = isDesktop ? (activeOptions?.isAdvancedOpenGetter?.() ?? false) : false;
  relocatePrecisionFields(advancedOpen ? advancedContainer : null);
  if (els.advancedBtn) {
    // Desktop-only now: the precision fields no longer have an inline home in
    // the timeline (their rows aren't mounted — see buildDom), so the
    // mobile/tablet inline toggle would have nothing to show. The side panel
    // is where they live.
    els.advancedBtn.hidden = !isDesktop;
    els.advancedBtn.classList.toggle('active', isDesktop ? advancedOpen : advancedExpanded);
  }

  // Play/Undo/Redo sit in a separate bar directly above the timeline on
  // mobile/tablet instead of inside this header (too many controls to fit
  // in one row at that width) — see relocatePlaybackRow()'s own doc
  // comment. Desktop keeps them inline in the header, unchanged.
  const playbackContainer = isDesktop ? null : (activeOptions?.getPlaybackRowContainer?.() ?? null);
  relocatePlaybackRow(playbackContainer);

  const target = keyframeEngine.getActiveTarget();
  const targetKind = target?.kind ?? null;
  // A selected keyframe belongs to ONE object: selecting another — even of
  // the same kind (a second card, another caption) — lets it go, so Delete
  // can never remove a keyframe from something no longer selected.
  const host = keyframeEngine.getActiveTargetHost();
  const hostKey = host ? `${host.kind}|${host.id ?? ''}|${host.phrase?.start ?? ''}|${(host.wordIndexes || []).join(',')}` : '';
  if (hostKey !== lastTargetHostKey) {
    lastTargetHostKey = hostKey;
    setSelectedKeyframe(null);
  }
  if (targetKind !== lastTargetKind) {
    lastTargetKind = targetKind;
    setSelectedKeyframe(null);
    if (targetKind) refreshRangesForTarget(targetKind);
  }

  if (els.videoChip) els.videoChip.classList.toggle('active', keyframeEngine.isVideoTargetSelected());
  const severalCount = multiRefs().length;
  const targetText = severalCount ? `${severalCount} objects selected` : target ? target.label : 'Select a caption/word or the Video chip to begin';
  if (els.targetLabel) els.targetLabel.textContent = targetText;
  if (els.targetTooltip) els.targetTooltip.textContent = targetText;

  const hasTarget = !!target || severalCount > 0;
  if (els.addBtn) {
    els.addBtn.disabled = !hasTarget;
    // Several selected: ◆ always adds (a keyframe on each).
    const onKeyframe = !severalCount && hasTarget && keyframeEngine.hasKeyframeAtPlayhead();
    els.addBtn.classList.toggle('active', onKeyframe);
    // The arrows that retime it, only while the playhead is on one (V2.9.19).
    [els.keyframeEarlierBtn, els.keyframeLaterBtn].forEach((b) => { if (b && b.hidden === onKeyframe) b.hidden = !onKeyframe; });
    // ...and its curve (V2.9.41).
    showKeyframeCurve(onKeyframe);
    markDiamondAtPlayhead(onKeyframe);
    // Says what the press will do.
    const state = onKeyframe ? 'remove' : 'add';
    if (els.addBtn.dataset.state !== state) {
      els.addBtn.dataset.state = state;
      // The glyph alone on a phone (the word is hidden there: style.css's .timeline-btn-label).
      els.addBtn.innerHTML = onKeyframe
        ? `${iconSvg('keyframe-remove', { size: 14 })}<span class="timeline-btn-label">Remove keyframe</span>`
        : `${iconSvg('keyframe-add', { size: 14 })}<span class="timeline-btn-label">Keyframe</span>`;
      els.addBtn.title = onKeyframe ? 'Remove the keyframe at the playhead' : 'Add a keyframe at the playhead';
      els.addBtn.setAttribute('aria-label', onKeyframe ? 'Remove the keyframe' : 'Add a keyframe');
    }
  }
  LANES.forEach((lane) => {
    const { inputs } = laneEls[lane.key];
    lane.properties.forEach(({ property }) => { inputs[property].disabled = !hasTarget; });
  });

  // Even with nothing selected: every keyframed clip still shows that it
  // has keyframes (passively) — see refreshLanes.
  if (duration > 0) {
    phase('timeline', () => refreshLanes(duration));
  } else {
    [els.keyframeTrack, ...els.scroll.querySelectorAll('.timeline-kf-layer')].forEach((layer) => {
      clearMarkers(layer);
      layer.dataset.sig = '';
    });
  }

  rafId = requestAnimationFrame(tick);
}

/**
 * A header row that scrolls sideways on a phone, wrapped with an arrow at each
 * end that has more beyond it — it says so, moves there when tapped, and hides
 * once that end is reached (V2.9.11, as CapCut does). Where everything fits
 * (a computer) neither arrow shows.
 */
function withScrollHints(row, extraClass = '') {
  const wrap = document.createElement('div');
  wrap.className = `timeline-controls-wrap ${extraClass}`.trim();
  const makeHint = (side) => {
    const hint = document.createElement('button');
    hint.type = 'button';
    hint.className = `timeline-scroll-hint is-${side}`;
    hint.hidden = true;
    hint.setAttribute('aria-label', side === 'left' ? 'More controls to the left' : 'More controls to the right');
    hint.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${side === 'left' ? 'm15 18-6-6 6-6' : 'm9 18 6-6-6-6'}" /></svg>`;
    hint.addEventListener('click', () => row.scrollBy({ left: (side === 'left' ? -1 : 1) * row.clientWidth * 0.7, behavior: 'smooth' }));
    return hint;
  };
  const hintLeft = makeHint('left');
  const hintRight = makeHint('right');
  const sync = () => {
    const max = row.scrollWidth - row.clientWidth;
    hintLeft.hidden = !(max > 2 && row.scrollLeft > 2);
    hintRight.hidden = !(max > 2 && row.scrollLeft < max - 2);
  };
  row.addEventListener('scroll', sync, { passive: true });
  new ResizeObserver(sync).observe(row);
  wrap.append(hintLeft, row, hintRight);
  requestAnimationFrame(sync);
  return wrap;
}

export function initTimelinePanel(container, options = {}) {
  if (!container) return () => {};
  activeOptions = options;
  els = buildDom(container, options);
  advancedExpanded = false;
  lastPrecisionTarget = undefined;
  lastPlaybackTarget = undefined;
  // buildDom() just replaced every clip element, so the cached signature would
  // otherwise match and the (now empty) lanes would never be repopulated.
  lastAudioSignature = null;
  lastTextSignature = null;
  lastImageSignature = null;
  lastShapeSignature = null;
  lastGraphicSignature = null;
  lastEffectSignature = null;
  dragClip = null;
  timelineZoom = 1;
  defaultZoom = 1;
  defaultZoomAppliedFor = null;
  autoFollow = true;
  ownScrollLeft = els.scroll.scrollLeft;
  applyAdvancedState();
  applyTimelineZoom(1);

  // The row width is derived from the panel's own width, so it has to be
  // recomputed whenever that changes — a window resize, or the bottom sheet
  // being dragged to a new height.
  const onResize = () => refreshTimelineZoom();
  window.addEventListener('resize', onResize);
  coarsePointer?.addEventListener?.('change', onResize);
  const panelObserver = typeof ResizeObserver === 'function'
    ? new ResizeObserver(() => refreshTimelineZoom())
    : null;
  panelObserver?.observe(els.scroll);

  // Ctrl/Cmd + wheel zooms around the pointer, the way every timeline does.
  // Without the modifier the wheel keeps its normal scrolling behaviour.
  // Manual horizontal scrolling during playback hands control back to the
  // user: chasing the playhead while they are trying to inspect another part
  // of the timeline is the failure mode this guards against. Pressing play
  // again, scrubbing or seeking re-arms it (see below).
  const onScroll = () => {
    if (isOwnScroll()) return;
    const video = getVideo();
    // Centred: the person slid the timeline, so the video goes to the moment
    // now under the playhead — swiping is scrubbing (playback pauses, as it
    // does in every phone editor).
    if (centredPlayhead()) {
      fingerScrubUntil = performance.now() + 250;
      if (video && !video.paused && !video.ended) video.pause();
      const t = timeAtMiddle();
      if (t != null) seekTimeline(t);
      return;
    }
    if (video && !video.paused && !video.ended) autoFollow = false;
  };
  els.scroll.addEventListener('scroll', onScroll, { passive: true });

  // Playback and seeking both mean "show me where I am now".
  const video = getVideo();
  const onPlay = () => resumeFollow();
  const onSeeked = () => { if (!isCrossingCut()) resumeFollow(); };
  video?.addEventListener('play', onPlay);
  video?.addEventListener('seeked', onSeeked);

  const onWheel = (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    applyTimelineZoom(timelineZoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12), e.clientX);
  };
  els.scroll.addEventListener('wheel', onWheel, { passive: false });

  // A FINGER SWIPING SIDEWAYS (V2.9.9). On a touch screen the browser only
  // scrolls the timeline up and down (touch-action: pan-y, style.css); a
  // sideways swipe is scrolled here, with a glide after letting go. Two
  // things the phone's own scrolling got wrong: the lane names (sticky on the
  // left) lagged a frame behind and visibly slid with the swipe, and a
  // sideways swipe that drifted a little also scrolled up or down. Here the
  // names are placed in the same frame as the lanes, and a swipe is one
  // direction only. A swipe that starts on the names never scrolls sideways,
  // and nothing with its own finger gesture (ruler, filmstrip, trim handles,
  // card marks, a picked-up clip) is taken over.
  let pan = null;
  let glide = 0;
  const ownsGesture = (target) => {
    if (target.closest('.timeline-lane-gutter, .timeline-ruler-gutter, .timeline-filmstrip-gutter, .timeline-playhead')) return true;
    for (let n = target; n && n !== els.scroll; n = n.parentElement) {
      if (getComputedStyle(n).touchAction === 'none') return true;
    }
    return false;
  };
  const clipLifted = () => !!(dragClip && dragClip.timer && !dragClip.pending);
  els.scroll.addEventListener('pointerdown', (e) => {
    cancelAnimationFrame(glide);
    pan = null;
    if (e.pointerType !== 'touch' || ownsGesture(e.target)) return;
    pan = { id: e.pointerId, x: e.clientX, y: e.clientY, active: false, left: 0, samples: [] };
  }, true);
  els.scroll.addEventListener('pointermove', (e) => {
    if (!pan || e.pointerId !== pan.id) return;
    if (clipLifted() || draggingListMark || pieceMove || piecePress?.lifted) { pan = null; return; }
    if (!pan.active) {
      const dx = e.clientX - pan.x;
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(e.clientY - pan.y)) return;
      pan.active = true;
      pan.x = e.clientX;
      pan.left = els.scroll.scrollLeft;
    }
    els.scroll.scrollLeft = pan.left - (e.clientX - pan.x);
    pan.samples.push({ t: e.timeStamp, x: e.clientX });
    while (pan.samples.length > 2 && e.timeStamp - pan.samples[0].t > 100) pan.samples.shift();
  }, true);
  const endPan = (e) => {
    if (!pan || e.pointerId !== pan.id) return;
    const p = pan;
    pan = null;
    if (!p.active || e.type === 'pointercancel' || p.samples.length < 2) return;
    const first = p.samples[0]; const last = p.samples[p.samples.length - 1];
    let v = (last.x - first.x) / Math.max(1, last.t - first.t); // px per ms
    let prev = performance.now();
    const step = (now) => {
      const dt = now - prev; prev = now;
      els.scroll.scrollLeft -= v * dt;
      v *= Math.pow(0.95, dt / 16);
      if (Math.abs(v) > 0.02) glide = requestAnimationFrame(step);
    };
    if (Math.abs(v) > 0.1) glide = requestAnimationFrame(step);
  };
  els.scroll.addEventListener('pointerup', endPan, true);
  els.scroll.addEventListener('pointercancel', endPan, true);

  // Shift/Ctrl-click a clip (V2.9.8): it joins the selection of several (or
  // leaves it) — the same selection as Shift-click on the video, so Group,
  // Lock, ◆ and Delete act on all of them. Caught before the clip's own press.
  const onModifierPress = (e) => {
    if (!(e.shiftKey || e.ctrlKey || e.metaKey) || e.button !== 0) return;
    const ref = refFromClip(e.target);
    if (!ref) return;
    e.preventDefault();
    e.stopPropagation();
    toggleRefInSelection(ref, { includeLocked: true });
  };
  els.scroll.addEventListener('pointerdown', onModifierPress, true);
  // The click that follows must not select the clip alone.
  els.scroll.addEventListener('click', (e) => { if ((e.shiftKey || e.ctrlKey || e.metaKey) && refFromClip(e.target)) e.stopPropagation(); }, true);

  const scrub = (clientX) => {
    const video = getVideo();
    const duration = video ? getTimelineDuration() : 0;
    if (!video || duration <= 0) return;
    const rect = els.ruler.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
    seekTimeline(xToTime(x, rect.width, duration));
  };

  let scrubbing = false;
  // A FINGER on the ruler (V2.9.75) is like a finger anywhere on the timeline:
  // a swipe scrolls it, a tap puts the playhead there. Scrubbing is the
  // playhead's head. (It used to scrub, so the timeline only scrolled from
  // the lanes further down.) A mouse still scrubs on press.
  let rulerTap = null;
  els.ruler.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') { rulerTap = { x: e.clientX, y: e.clientY }; return; }
    scrubbing = true;
    els.ruler.setPointerCapture(e.pointerId);
    scrub(e.clientX);
  });
  els.ruler.addEventListener('pointermove', (e) => {
    if (rulerTap && Math.hypot(e.clientX - rulerTap.x, e.clientY - rulerTap.y) > TAP_SLOP_PX) rulerTap = null;
    if (scrubbing) scrub(e.clientX);
  });
  els.ruler.addEventListener('pointerup', (e) => {
    if (rulerTap) scrub(e.clientX);
    rulerTap = null;
    scrubbing = false;
  });
  els.ruler.addEventListener('pointercancel', () => { rulerTap = null; scrubbing = false; });

  // THE PLAYHEAD ITSELF (V2.9.15): on a touch screen it is dragged by its
  // head, a 44px grip on the ruler (V2.9.75: it used to be its whole line,
  // which caught swipes across the lanes and moved the playhead instead of
  // scrolling). A finger swiping anywhere else scrolls; a tap puts the
  // playhead there.
  const playheadEl = document.getElementById('timeline-playhead');
  let playheadDrag = null;
  if (playheadEl) {
    playheadEl.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch') return;
      e.stopPropagation();
      e.preventDefault();
      playheadDrag = e.pointerId;
      playheadEl.setPointerCapture(e.pointerId);
      getVideo()?.pause();
    });
    playheadEl.addEventListener('pointermove', (e) => { if (playheadDrag === e.pointerId) scrub(e.clientX); });
    const endPlayheadDrag = (e) => { if (playheadDrag === e.pointerId) playheadDrag = null; };
    playheadEl.addEventListener('pointerup', endPlayheadDrag);
    playheadEl.addEventListener('pointercancel', endPlayheadDrag);
  }

  // The filmstrip is a second view of the SAME axis, so it scrubs through the
  // same helper against its own track rect — it never becomes the source of
  // truth, it just writes #preview-video.currentTime like the ruler does.
  const scrubFilmstrip = (clientX) => {
    const video = getVideo();
    const duration = video ? getTimelineDuration() : 0;
    if (!video || duration <= 0) return;
    const rect = els.filmstripTrack.getBoundingClientRect();
    if (!rect.width) return;
    const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
    seekTimeline(xToTime(x, rect.width, duration));
  };
  let filmstripScrubbing = false;
  let filmstripDownX = null;
  // REORDERING (V2.5.0): press on the SELECTED piece and drag it along the
  // strip to move it (CapCut's select-then-drag; anywhere else the strip
  // still scrubs). Until the pointer has moved past the drag threshold it is
  // a click. `pieceMove` while dragging: the piece follows the pointer, a
  // marker shows where it will land, and the move is one edit on release.
  let pendingMove = null;
  let pieceMove = null;
  const pieceUnder = (clientX) => {
    const rect = els.filmstripTrack.getBoundingClientRect();
    const duration = getVideo() ? getTimelineDuration() : 0;
    if (!rect.width || !(duration > 0)) return null;
    const t = xToTime(Math.max(0, Math.min(rect.width, clientX - rect.left)), rect.width, duration);
    return getPictureSegments().find((x) => t >= x.timelineStart && t < x.timelineEnd) || getPictureSegments().at(-1) || null;
  };
  const beginPieceMove = (seg, clientX) => {
    const rect = els.filmstripTrack.getBoundingClientRect();
    const duration = getTimelineDuration();
    const others = getPictureSegments().filter((x) => x.id !== seg.id);
    const marker = document.createElement('div');
    marker.className = 'timeline-video-drop-marker';
    els.piecesLayer.appendChild(marker);
    const box = pieceBoxes.get(seg.id);
    box?.classList.add('is-moving');
    const video = getVideo();
    if (video && !video.paused) video.pause();
    pieceMove = { seg, startX: clientX, rect, duration, others, marker, box, to: getPictureSegments().findIndex((x) => x.id === seg.id) };
  };
  const dragPieceMove = (clientX) => {
    const m = pieceMove;
    const dx = clientX - m.startX;
    if (m.box) m.box.style.transform = `translateX(${dx}px)`;
    // The piece's middle, where the pointer has carried it: it goes in after
    // every other piece whose middle it has passed. The marker sits on that
    // gap as the strip draws it now.
    const middle = (m.seg.timelineStart + m.seg.timelineEnd) / 2 + (dx / m.rect.width) * m.duration;
    const to = m.others.filter((x) => (x.timelineStart + x.timelineEnd) / 2 < middle).length;
    m.to = to;
    const at = to === 0 ? m.others[0].timelineStart : m.others[to - 1].timelineEnd;
    m.marker.style.left = `${timeToPercent(at, m.duration)}%`;
  };
  const endPieceMove = () => {
    const m = pieceMove;
    pieceMove = null;
    m.marker.remove();
    if (m.box) { m.box.style.transform = ''; m.box.classList.remove('is-moving'); }
    piecesSignature = '';
    videoEditing.moveVideoSegment(m.seg.id, m.to);
  };
  // A FINGER on the video strip (V2.9.75), as on every lane: a swipe scrolls
  // the timeline, a tap puts the playhead there and picks that piece, and a
  // press-and-hold on the selected piece picks it up to move it — the same
  // long press that moves a clip. (A finger used to scrub, so the strip, the
  // biggest thing on the timeline, never scrolled it.)
  let piecePress = null;
  const endPiecePress = () => { if (piecePress) clearTimeout(piecePress.timer); piecePress = null; };
  els.filmstripTrack.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') {
      endPiecePress();
      const seg = pieceUnder(e.clientX);
      const press = { id: e.pointerId, x: e.clientX, y: e.clientY, lifted: false, timer: 0 };
      if (seg && seg.id === appState.selectedVideoSegmentId && getPictureSegments().length > 1) {
        press.timer = setTimeout(() => {
          if (piecePress !== press) return;
          press.lifted = true;
          try { els.filmstripTrack.setPointerCapture(press.id); } catch { /* the finger already left */ }
          try { navigator.vibrate?.(12); } catch { /* no vibration here */ }
          beginPieceMove(seg, press.x);
        }, LONG_PRESS_MS);
      }
      piecePress = press;
      return;
    }
    filmstripDownX = e.clientX;
    els.filmstripTrack.setPointerCapture(e.pointerId);
    // Touching the video strip selects the video as the keyframe/properties
    // target — the strip IS the video clip, so clicking it should select it
    // the same way clicking a caption on the canvas selects that caption.
    // The "Video" chip in the header still works and stays in sync (both
    // route through the same keyframeEngine selection), it is just no longer
    // the only way in.
    keyframeEngine.selectVideoTarget();
    // Clicking the video row is also a different selection intent from having
    // an audio clip selected, so the audio selection is cleared — otherwise
    // the Delete key would still be aimed at a clip the user has moved on from.
    audioTimeline.selectClip(null);
    const seg = pieceUnder(e.clientX);
    if (seg && seg.id === appState.selectedVideoSegmentId && getPictureSegments().length > 1) {
      pendingMove = seg; // a drag moves it; a click still puts the playhead here (on release)
      return;
    }
    filmstripScrubbing = true;
    scrubFilmstrip(e.clientX);
  });
  // Once a piece is picked up, the finger must not also scroll the timeline.
  els.filmstripTrack.addEventListener('touchmove', (e) => { if (pieceMove) e.preventDefault(); }, { passive: false });
  els.filmstripTrack.addEventListener('pointermove', (e) => {
    if (pieceMove) { dragPieceMove(e.clientX); return; }
    if (piecePress) {
      // Moved before the long press: a scroll. Let the timeline have it.
      if (!piecePress.lifted && Math.hypot(e.clientX - piecePress.x, e.clientY - piecePress.y) > LONG_PRESS_SLOP_PX) endPiecePress();
      return;
    }
    if (pendingMove && filmstripDownX != null && Math.abs(e.clientX - filmstripDownX) >= CLIP_DRAG_THRESHOLD_PX) {
      beginPieceMove(pendingMove, filmstripDownX);
      pendingMove = null;
      dragPieceMove(e.clientX);
      return;
    }
    if (filmstripScrubbing) scrubFilmstrip(e.clientX);
  });
  els.filmstripTrack.addEventListener('pointercancel', () => {
    endPiecePress();
    if (pieceMove) {
      const m = pieceMove;
      pieceMove = null;
      m.marker.remove();
      if (m.box) { m.box.style.transform = ''; m.box.classList.remove('is-moving'); }
    }
    pendingMove = null;
    filmstripScrubbing = false;
    filmstripDownX = null;
  });
  els.filmstripTrack.addEventListener('pointerup', (e) => {
    if (piecePress) {
      const press = piecePress;
      endPiecePress();
      if (pieceMove) { endPieceMove(); return; }
      if (press.lifted) return;
      // A tap: the video is what Keyframe and the panel act on, the playhead goes there, and that piece is picked.
      keyframeEngine.selectVideoTarget();
      audioTimeline.selectClip(null);
      scrubFilmstrip(e.clientX);
      const seg = pieceUnder(e.clientX);
      if (seg) videoEditing.selectVideoSegment(seg.id);
      return;
    }
    filmstripScrubbing = false;
    if (pieceMove) { endPieceMove(); filmstripDownX = null; return; }
    if (pendingMove) { pendingMove = null; scrubFilmstrip(e.clientX); }
    // A CLICK (not a scrub) on the strip selects the piece of video under it
    // (V2.5.0) — what Delete, Shift+Delete, S and Speed then act on.
    if (filmstripDownX != null && Math.abs(e.clientX - filmstripDownX) < CLIP_DRAG_THRESHOLD_PX) {
      const seg = pieceUnder(e.clientX);
      if (seg) videoEditing.selectVideoSegment(seg.id);
    }
    filmstripDownX = null;
  });

  // Empty space on ANY lane scrubs too, like the ruler and the video strip:
  // press anywhere along the timeline to put the playhead there, drag to
  // scrub. Every lane track shares the ruler's axis, so the track pressed is
  // its own reference. Clips, diamonds and buttons are not empty space —
  // they keep their own gestures.
  let laneScrubTrack = null;
  const scrubLane = (clientX) => {
    const video = getVideo();
    const duration = video ? getTimelineDuration() : 0;
    if (!video || duration <= 0 || !laneScrubTrack) return;
    const rect = laneScrubTrack.getBoundingClientRect();
    if (!rect.width) return;
    const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
    seekTimeline(xToTime(x, rect.width, duration));
  };
  els.scroll.addEventListener('pointerdown', (e) => {
    // Clicking empty lane space (not a marker/clip) clears BOTH selections —
    // the "selected keyframe" and the selected audio clip — so the Delete key
    // has no stale target left over from an earlier selection.
    const onEmptyTrack = e.target.classList?.contains('timeline-lane-track');
    if (e.target === els.scroll || onEmptyTrack) {
      setSelectedKeyframe(null);
      audioTimeline.selectClip(null);
      useListSelectionStore.getState().clear();
    }
    // A FINGER on empty lane space (V2.9.1) is a SCROLL of the timeline; a tap
    // puts the playhead there (on letting go, below). Scrubbing on the press
    // made the playhead jump and then fight the scroll the same finger made.
    if (onEmptyTrack && e.pointerType === 'touch') {
      laneTap = { track: e.target, x: e.clientX, y: e.clientY };
      return;
    }
    if (onEmptyTrack && e.button === 0) {
      laneScrubTrack = e.target;
      laneScrubTrack.setPointerCapture(e.pointerId);
      scrubLane(e.clientX);
    }
  });
  let laneTap = null;
  els.scroll.addEventListener('pointermove', (e) => {
    if (laneTap && Math.hypot(e.clientX - laneTap.x, e.clientY - laneTap.y) > 8) laneTap = null; // a swipe: the timeline scrolls
    if (laneScrubTrack) scrubLane(e.clientX);
  });
  els.scroll.addEventListener('pointerup', (e) => {
    if (!laneTap) return;
    laneScrubTrack = laneTap.track;
    laneTap = null;
    scrubLane(e.clientX);
  });
  const endLaneScrub = () => { laneScrubTrack = null; laneTap = null; };
  els.scroll.addEventListener('pointerup', endLaneScrub);
  els.scroll.addEventListener('pointercancel', endLaneScrub);

  // "+" on the Lists lane (V2.9.5): a new list of three cards at the playhead, selected.
  els.addListsLaneBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const list = listCards.addListAtPlayhead(3);
    if (list) selectListOnTimeline(list.id, []);
  });

  // "+ Sound" opens the sound picker (audition, then place at the playhead);
  // "+ Audio" goes straight to the OS file picker, since choosing a file IS
  // the choice — there is nothing to preview first.
  // "+ Text" creates an overlay at the playhead and selects it, so the Text
  // panel is already pointed at what was just created — the next action is
  // always "type the words".
  els.addTextBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    textElements.addTextElement({ kind: 'overlay', text: 'New text' });
  });

  // "+ Caption" creates a manual caption at the playhead. Same call, same
  // record, different kind — which is what decides its lane, its label and
  // whether it inherits the caption's anchored position (see
  // textElements.js's addTextElement).
  // The Cinematic lane's own "+" — the same action as the header button.
  els.addInterludeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    textElements.addInterlude();
  });

  els.addShapesLaneBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleShapeMenu(els.addShapesLaneBtn);
  });

  // The Graphics lane's + (V2.9.29): the Graphics panel, whose gallery plays each piece.
  els.addGraphicsLaneBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    window.dispatchEvent(new CustomEvent('bhynd:open-graphics'));
  });

  // The Motion lane's + (V2.10): the Motion panel's gallery.
  els.addMotionLaneBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    window.dispatchEvent(new CustomEvent('bhynd:open-motion'));
  });

  els.addImagesLaneBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    imageLayers.promptForImageFile();
  });

  els.addCaptionBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    textElements.addTextElement({ kind: 'caption', text: 'New caption' });
  });

  els.addSoundBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    openSoundPicker();
  });
  els.addAudioBtn.addEventListener('click', () => {
    promptForAudioFile(
      undefined,
      (err) => { console.error('[Timeline] Audio import failed:', err.message); }
    );
  });

  // The video strip's "+" reuses App.jsx's own hidden file input rather than
  // opening a second one of its own, so uploading from here goes through the
  // exact same transcription/processing pipeline as the upload dropzone —
  // one upload path, not two that can drift.
  els.addVideoBtn.addEventListener('click', () => {
    document.getElementById('video-file-input')?.click();
  });

  // Same dismiss-on-outside-tap behavior as every other transient surface in
  // the app (see the target-info popover below).
  const dismissSoundPickerOnOutsideClick = (e) => {
    // `contains`, not identity: the button's own child SVG is what a click
    // actually lands on, so an identity check would dismiss the picker on
    // pointerdown and let the following click immediately reopen it — making
    // the button impossible to toggle closed.
    // (The sound library panel handles its own outside-press dismissal —
    // see SoundLibraryPanel.jsx.)
  };
  document.addEventListener('pointerdown', dismissSoundPickerOnOutsideClick);

  // Dismiss the mobile/tablet target-info popover (see buildDom's
  // targetInfo/targetInfoBtn) on any tap outside it, matching every other
  // dismissible surface in the app — without this it only closed via a
  // second tap on its own icon.
  const targetInfoEl = container.querySelector('.timeline-target-info');
  const dismissTargetInfoOnOutsideClick = (e) => {
    if (targetInfoEl && !targetInfoEl.contains(e.target)) targetInfoEl.classList.remove('open');
  };
  document.addEventListener('pointerdown', dismissTargetInfoOnOutsideClick);

  if (rafId) cancelAnimationFrame(rafId);
  tick();

  return () => {
    if (rafId) cancelAnimationFrame(rafId);
    document.removeEventListener('pointerdown', dismissTargetInfoOnOutsideClick);
    document.removeEventListener('pointerdown', dismissSoundPickerOnOutsideClick);
    // The zoom/follow listeners outlive a re-init otherwise: initTimelinePanel
    // rebuilds the DOM, so a stale observer would go on measuring a detached
    // element and a stale video listener would call into a dead panel.
    window.removeEventListener('resize', onResize);
    coarsePointer?.removeEventListener?.('change', onResize);
    panelObserver?.disconnect();
    els.scroll.removeEventListener('wheel', onWheel);
    els.scroll.removeEventListener('scroll', onScroll);
    video?.removeEventListener('play', onPlay);
    video?.removeEventListener('seeked', onSeeked);
    closeSoundPicker();
  };
}
