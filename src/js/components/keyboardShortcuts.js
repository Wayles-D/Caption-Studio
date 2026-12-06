/**
 * KEYBOARD SHORTCUTS — the editor's keys, in one place:
 *
 *   Ctrl/⌘+Z            undo
 *   Ctrl/⌘+Shift+Z, Ctrl+Y   redo
 *   Space               play / pause
 *   ← / →               one frame back / forward (Shift: one second)
 *   Home / End          the start / the end
 *   S                   split the selected clip at the playhead
 *   Ctrl/⌘+D            duplicate what is selected (objectClipboard.js)
 *   Ctrl/⌘+C / V        copy what is selected / a copy at the playhead
 *   Ctrl/⌘+Alt+C / V    copy edits / paste edits
 *   Esc                 deselect
 *   ?                   this list
 *
 * Delete / Backspace (delete the selection) stays where it is — the
 * timeline's own handler (timelinePanel.js), which knows the selection
 * precedence (a keyframe before its clip, and so on).
 *
 * A key typed INTO something — a text field, a select, an editable caption —
 * is that field's, never a shortcut (the same rule the Delete handler
 * learned the hard way: Backspace in an overlay's text deleted the overlay).
 * Every action is the one its button already performs, so a shortcut can
 * never do something its button doesn't.
 */
import { appState, updateState, undo, redo } from '../state.js';
import { duplicateSelection, copyEdits, openPasteEdits, canPasteEdits, copyObjects, pasteObjects, useEditClipboard } from './objectClipboard.js';
import { splitSelectedAtPlayhead } from './splitClip.js';
import { getTimelineTime, seekTimeline, getTimelineDuration } from '../timelineClock.js';
import { canNudgeSelection, nudgeBy, nudgeEnd } from './canvasTransform.js';
import { keyframeTimeAtPlayhead, nudgeKeyframeAtPlayhead, KEYFRAME_NUDGE_STEP } from './keyframeEngine.js';
import { captureDocument, commitAsOneUndo } from '../state.js';

/** One frame at the rate the editor steps by (the preview has no reliable frame rate to read). */
const FRAME = 1 / 30;

export const SHORTCUTS = [
  ['Ctrl+Z', 'Undo'],
  ['Ctrl+Shift+Z  ·  Ctrl+Y', 'Redo'],
  ['Space', 'Play / pause'],
  ['Left  ·  Right', 'Step the playhead one frame — to put a keyframe on the next moment'],
  ['Shift+Left  ·  Right', 'Step the playhead one second'],
  ['Alt+Left  ·  Right', 'Move the keyframe under the playhead a frame earlier / later (Shift: 10 frames)'],
  ['Up  ·  Down', 'Move what is selected on the video up or down 1 px (Shift: 10 px)'],
  ['Home  ·  End', 'Go to the start / end'],
  ['S', 'Split the selected clip at the playhead (nothing selected: the video)'],
  ['Ctrl+D', 'Duplicate what is selected — the copy is stacked under it, ready to drag (a caption: as a free text)'],
  ['Ctrl+C  ·  Ctrl+V', 'Copy what is selected; put a copy of it at the playhead'],
  ['Ctrl+Alt+C  ·  Ctrl+Alt+V', 'Copy the edits made to what is selected; paste them onto something else'],
  ['Delete  ·  Backspace', 'Delete the selection (a part of the video: its picture goes, your voice plays on through the gap; again: bring it back)'],
  ['Shift+Delete', 'Delete the selected part of the video, voice and all — the rest moves up'],
  // Several at once (V2.9.8).
  ['Shift+click  ·  Ctrl+click', 'Add to the selection, or take out (on the video or the timeline)'],
  ['Drag on empty video', 'Select everything the box touches'],
  ['Press and hold (phone)', 'Add to the selection, or take out'],
  ['Ctrl+G', 'Group the selection (a click on one then selects them all)'],
  ['Ctrl+Shift+G', 'Ungroup'],
  ['Double-click a grouped item', 'Select just that one'],
  ['Ctrl+Shift+L', 'Lock or unlock the selection'],
  ['Drag a side handle', 'Stretch a text or caption wider or narrower'],
  ['Esc', 'Deselect'],
  ['?', 'Show these shortcuts']
];

function isTyping(target) {
  const el = target instanceof Element ? target : document.activeElement;
  if (!el) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
}

// Inputs that take no typed text — a slider, a checkbox — have no Undo of
// their own: Ctrl+Z there is the editor's. (It used to be swallowed, so a
// slider just dragged could not be undone until the focus moved elsewhere.)
const UNTYPED_INPUTS = new Set(['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color']);
function keepsUndo(target) {
  const el = target instanceof Element ? target : document.activeElement;
  return !!el && el.tagName === 'INPUT' && UNTYPED_INPUTS.has(el.type);
}

function video() {
  const v = document.getElementById('preview-video');
  return v && v.duration > 0 ? v : null;
}

function seekBy(seconds) {
  const v = video();
  if (!v) return;
  v.pause();
  seekTimeline(Math.min(getTimelineDuration(), Math.max(0, getTimelineTime() + seconds)));
}

function seekTo(time) {
  const v = video();
  if (!v) return;
  v.pause();
  seekTimeline(Math.min(getTimelineDuration(), Math.max(0, time)));
}

function togglePlay() {
  const v = video();
  if (!v) return;
  if (v.paused) v.play().catch(() => {});
  else v.pause();
}

// Ctrl+C / Ctrl+V stay the browser's while text is selected on the page.
const pageTextSelected = () => !!window.getSelection?.()?.toString();

function deselect() {
  const ids = ['selectedImageLayerId', 'selectedShapeLayerId', 'selectedGraphicLayerId', 'selectedTextElementId', 'selectedAudioClipId', 'selectedObjectEffectId', 'selectedCaptionEventId', 'selectedVideoSegmentId', 'selectedVideoSoundId'];
  const patch = Object.fromEntries(ids.filter((k) => appState[k]).map((k) => [k, null]));
  if (Object.keys(patch).length) updateState(patch, { recordHistory: false });
}

// --- The list ----------------------------------------------------------------------

let dialog = null;

export function isShortcutsOpen() {
  return !!dialog && !dialog.hidden;
}

export function toggleShortcutsDialog(open = !isShortcutsOpen()) {
  if (!dialog) {
    dialog = document.createElement('div');
    dialog.id = 'shortcuts-dialog';
    dialog.className = 'shortcuts-dialog';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-label', 'Keyboard shortcuts');
    const card = document.createElement('div');
    card.className = 'shortcuts-card';
    const title = document.createElement('div');
    title.className = 'shortcuts-title';
    title.textContent = 'Keyboard shortcuts';
    card.appendChild(title);
    SHORTCUTS.forEach(([keys, what]) => {
      const row = document.createElement('div');
      row.className = 'shortcuts-row';
      const k = document.createElement('kbd');
      k.textContent = keys;
      const w = document.createElement('span');
      w.textContent = what;
      row.append(w, k);
      card.appendChild(row);
    });
    const note = document.createElement('div');
    note.className = 'shortcuts-note';
    note.textContent = 'On a Mac, ⌘ works wherever Ctrl is shown. Keys typed into a text field stay in the field.';
    card.appendChild(note);
    dialog.appendChild(card);
    // A press outside the card closes it.
    dialog.addEventListener('pointerdown', (e) => { if (e.target === dialog) toggleShortcutsDialog(false); });
    document.body.appendChild(dialog);
  }
  dialog.hidden = !open;
}

// --- The keys ----------------------------------------------------------------------

/** What a keydown does — or null when it is not a shortcut here. Exported for tests. */
export function shortcutFor(e) {
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (mod && !e.altKey) {
    if (key === 'z' && !e.shiftKey) return 'undo';
    if ((key === 'z' && e.shiftKey) || (key === 'y' && !e.shiftKey)) return 'redo';
    if (key === 'd' && !e.shiftKey) return 'duplicate';
    if (key === 'c' && !e.shiftKey) return 'copy';
    if (key === 'v' && !e.shiftKey) return 'paste';
    return null;
  }
  // Ctrl+Alt+C / V: copy what was done to it, put it on something else (V2.9.25).
  if (mod && e.altKey && !e.shiftKey && (e.code === 'KeyC' || key === 'c')) return 'copy-edits';
  if (mod && e.altKey && !e.shiftKey && (e.code === 'KeyV' || key === 'v')) return 'paste-edits';
  // Alt + left/right: the keyframe under the playhead, a frame at a time (V2.9.19).
  if (e.altKey && !mod && key === 'ArrowLeft') return 'keyframe-earlier';
  if (e.altKey && !mod && key === 'ArrowRight') return 'keyframe-later';
  if (e.altKey || mod) return null;
  if (key === ' ' || e.code === 'Space') return 'play';
  if (key === 'ArrowLeft') return e.shiftKey ? 'back-second' : 'back-frame';
  if (key === 'ArrowRight') return e.shiftKey ? 'forward-second' : 'forward-frame';
  if (key === 'Home') return 'start';
  if (key === 'End') return 'end';
  if (key === 'Escape') return 'escape';
  if (key === 's') return 'split';
  if (key === '?') return 'help';
  return null;
}

let started = false;

// Up and Down move what is selected on the video (V2.9.11). Left and Right
// are the PLAYHEAD's, always (V2.9.24): a frame at a time (Shift: a second)
// to the next moment for a keyframe, whatever is selected. A key held
// down — however long — is one Undo.
const NUDGE_KEYS = { ArrowUp: [0, -1], ArrowDown: [0, 1] };
const heldArrows = new Set();
function nudgeKey(e) {
  const dir = NUDGE_KEYS[e.key];
  if (!dir || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target) || isShortcutsOpen()) return false;
  if (!heldArrows.size && !canNudgeSelection()) return false;
  e.preventDefault();
  heldArrows.add(e.key);
  const step = e.shiftKey ? 10 : 1;
  nudgeBy(dir[0] * step, dir[1] * step);
  return true;
}
// A held Alt + arrow retimes the keyframe in one Undo.
let keyframeHeld = null;
function moveKeyframeKey(e, direction) {
  if (keyframeTimeAtPlayhead() == null) return;
  e.preventDefault();
  if (!keyframeHeld) keyframeHeld = captureDocument();
  nudgeKeyframeAtPlayhead(direction * KEYFRAME_NUDGE_STEP * (e.shiftKey ? 10 : 1));
}
function releaseKeyframeKey(e) {
  if (!keyframeHeld || !['ArrowLeft', 'ArrowRight', 'Alt'].includes(e.key)) return;
  commitAsOneUndo(keyframeHeld);
  keyframeHeld = null;
}

function releaseArrow(e) {
  if (!heldArrows.delete(e.key) || heldArrows.size) return;
  nudgeEnd();
}

export function initKeyboardShortcuts() {
  if (started) return;
  started = true;
  document.addEventListener('keyup', releaseArrow);
  document.addEventListener('keyup', releaseKeyframeKey);
  window.addEventListener('blur', () => { if (heldArrows.size) { heldArrows.clear(); nudgeEnd(); } });
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented) return;
    if (nudgeKey(e)) return;
    const action = shortcutFor(e);
    if (!action) return;
    if (isTyping(e.target) && !((action === 'undo' || action === 'redo') && keepsUndo(e.target))) return;
    // The list is open: Esc or ? closes it, and nothing else happens behind it.
    if (isShortcutsOpen()) {
      if (action === 'escape' || action === 'help') { e.preventDefault(); toggleShortcutsDialog(false); }
      return;
    }
    switch (action) {
      case 'undo': e.preventDefault(); undo(); break;
      case 'redo': e.preventDefault(); redo(); break;
      // Space must not also "click" whatever button has focus, or scroll the page.
      case 'play': e.preventDefault(); togglePlay(); break;
      case 'back-frame': e.preventDefault(); seekBy(-FRAME); break;
      case 'forward-frame': e.preventDefault(); seekBy(FRAME); break;
      case 'back-second': e.preventDefault(); seekBy(-1); break;
      case 'forward-second': e.preventDefault(); seekBy(1); break;
      case 'keyframe-earlier': moveKeyframeKey(e, -1); break;
      case 'keyframe-later': moveKeyframeKey(e, 1); break;
      case 'start': e.preventDefault(); seekTo(0); break;
      case 'end': e.preventDefault(); seekTo(video()?.duration ?? 0); break;
      // Ctrl+D is also the browser's "bookmark this page": taken only when there is something to duplicate.
      case 'duplicate': if (duplicateSelection()) e.preventDefault(); break;
      // Copy and paste stay the browser's for selected page text, and when there is nothing of ours to copy or paste.
      case 'copy': if (!pageTextSelected() && copyObjects()) e.preventDefault(); break;
      case 'paste': if (useEditClipboard.getState().object && pasteObjects()) e.preventDefault(); break;
      case 'copy-edits': if (copyEdits()) e.preventDefault(); break;
      case 'paste-edits': if (canPasteEdits()) { e.preventDefault(); openPasteEdits(); } break;
      // Esc stays everyone's too (menus and dialogs close on it): this only adds deselecting.
      case 'escape': deselect(); break;
      // Only taken when there is something to cut, so 's' stays free otherwise.
      case 'split': if (splitSelectedAtPlayhead(getTimelineTime())) e.preventDefault(); break;
      case 'help': e.preventDefault(); toggleShortcutsDialog(true); break;
      default: break;
    }
  });
}
