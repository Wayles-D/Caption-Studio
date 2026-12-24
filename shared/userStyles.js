/**
 * YOUR OWN STYLES (V2.9.59): the look of a whole edit, saved under a name on
 * this device and put on any project in one click, like BHYND's own edit
 * styles (shared/editStyles.js).
 *
 * A style is made of PARTS, each saved only when the person keeps it ticked:
 *
 *   captions  every caption setting: look, font, colours, layout, motion,
 *             keyword marks and focus (the project-wide ones; a caption's
 *             own edits are not part of a look)
 *   sounds    Sounds with motion (on/off, the gentle set, the whoosh) and
 *             where automatic sounds come from (shared/soundSource.js)
 *   cuts      what happens at every cut, and the camera on what is said
 *   colour    the colour grade (its LUT travels inside it)
 *
 * Everything in a style is an ordinary setting, so applying one changes
 * settings only: the words, their timing, layers and sounds edited by hand
 * stay as they are. Pure: no storage, no DOM.
 *
 *   style = { id, name, created, updated, base: { template }, parts: { captions?, sounds?, cuts?, colour? } }
 */
import { CREATOR_PROFILES } from './captionConfig.js';
import { findFontByDisplayName } from './fontRegistry.js';
import { normalizeCutEffect } from './cutEffects.js';
import { normalizeGrade, isNeutralGrade } from './grade.js';
import { gradeKeysOf } from './gradeTimeline.js';
import { isSoundSource } from './soundSource.js';
import { chosenGentleSounds } from './motion/motionSounds.js';
import { CAMERA_MOVES, CAMERA_STRENGTHS } from './cameraMoves.js';

export const STYLE_NAME_MAX = 40;

/** The parts, in the order they are offered when saving. */
export const STYLE_PARTS = [
  { id: 'captions', label: 'Captions', hint: 'Look, font, colours, layout, motion and keyword marks' },
  { id: 'sounds', label: 'Sounds', hint: 'Sounds with motion and where automatic sounds come from' },
  { id: 'cuts', label: 'Cuts and camera', hint: 'What happens at every cut, and the camera moves' },
  { id: 'colour', label: 'Colour', hint: 'The colour grade' }
];
export const STYLE_PART_IDS = STYLE_PARTS.map((p) => p.id);

/** Caption settings that are not part of a caption look: they belong to another part, or are not a look at all. */
export const NOT_CAPTION_LOOK = new Set([
  'theme', 'soundsWithMotion', 'gentleSounds', 'motionWhoosh', 'cameraMove', 'cameraStrength',
  'captionTemplate', 'editStyle', 'myStyle'
]);
export const SOUND_KEYS = ['soundsWithMotion', 'gentleSounds', 'motionWhoosh', 'soundSource'];

export const cleanStyleName = (name) => String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, STYLE_NAME_MAX).trim();
export const sameStyleName = (a, b) => cleanStyleName(a).toLowerCase() === cleanStyleName(b).toLowerCase();

const plain = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

/**
 * The parts of a style, read from a project's settings `state` (appState).
 * `captionKeys` are the project's caption setting names (editorStore's
 * STYLE_DEFAULTS); `include` the part ids to keep.
 */
export function captureStyleParts(state, captionKeys, include = STYLE_PART_IDS) {
  const parts = {};
  const wanted = new Set(include);
  if (wanted.has('captions')) {
    parts.captions = Object.fromEntries(captionKeys.filter((k) => !NOT_CAPTION_LOOK.has(k) && state[k] !== undefined).map((k) => [k, plain(state[k])]));
  }
  if (wanted.has('sounds')) {
    parts.sounds = Object.fromEntries(SOUND_KEYS.filter((k) => state[k] !== undefined).map((k) => [k, plain(state[k])]));
  }
  if (wanted.has('cuts')) {
    const every = state.cutEffects && typeof state.cutEffects === 'object' ? state.cutEffects.all : null;
    parts.cuts = { cut: every ? plain(every) : null, cameraMove: state.cameraMove ?? 'none', cameraStrength: state.cameraStrength ?? 'medium' };
  }
  if (wanted.has('colour')) {
    // Colour that changes over time (V2.9.60): the style keeps where it starts.
    const keys = gradeKeysOf(state.videoTransform);
    const grade = keys.length ? keys[0].grade : state.videoTransform?.grade;
    parts.colour = grade && !isNeutralGrade(grade) ? plain(grade) : null;
  }
  return parts;
}

/**
 * A stored style made safe to apply, and what had to be left out of it, in
 * plain words (`missing`). `captionKeys` as above: a setting this version of
 * BHYND does not have is dropped. Null when it is not a style at all.
 */
export function readUserStyle(raw, captionKeys) {
  if (!raw || typeof raw !== 'object') return null;
  const name = cleanStyleName(raw.name);
  if (!name || typeof raw.id !== 'string' || !raw.id) return null;
  const src = raw.parts && typeof raw.parts === 'object' ? raw.parts : {};
  const parts = {};
  const missing = [];
  const allowed = new Set(captionKeys.filter((k) => !NOT_CAPTION_LOOK.has(k)));

  if (src.captions && typeof src.captions === 'object') {
    const captions = {};
    Object.entries(src.captions).forEach(([k, v]) => { if (allowed.has(k)) captions[k] = v; });
    // A look or a font this version does not have: the rest of the look still applies.
    if (captions.currentPreset != null && !CREATOR_PROFILES[captions.currentPreset]) {
      missing.push('its caption look');
      delete captions.currentPreset;
    }
    ['fontFamily', 'keywordFont'].forEach((k) => {
      if (captions[k] != null && !findFontByDisplayName(captions[k])) {
        missing.push(`the font ${captions[k]}`);
        delete captions[k];
      }
    });
    if (Object.keys(captions).length) parts.captions = captions;
  }
  if (src.sounds && typeof src.sounds === 'object') {
    const sounds = {};
    if (typeof src.sounds.soundsWithMotion === 'boolean') sounds.soundsWithMotion = src.sounds.soundsWithMotion;
    if (Array.isArray(src.sounds.gentleSounds)) sounds.gentleSounds = chosenGentleSounds(src.sounds.gentleSounds);
    if (typeof src.sounds.motionWhoosh === 'boolean') sounds.motionWhoosh = src.sounds.motionWhoosh;
    if (isSoundSource(src.sounds.soundSource)) sounds.soundSource = src.sounds.soundSource;
    if (Object.keys(sounds).length) parts.sounds = sounds;
  }
  if (src.cuts && typeof src.cuts === 'object') {
    parts.cuts = {
      cut: src.cuts.cut ? normalizeCutEffect(src.cuts.cut) : null,
      cameraMove: CAMERA_MOVES.some((m) => m.id === src.cuts.cameraMove) ? src.cuts.cameraMove : 'none',
      cameraStrength: CAMERA_STRENGTHS.some((s) => s.id === src.cuts.cameraStrength) ? src.cuts.cameraStrength : 'medium'
    };
  }
  if ('colour' in src) parts.colour = src.colour && typeof src.colour === 'object' ? normalizeGrade(src.colour) : null;
  if (!Object.keys(parts).length) return null;
  return {
    style: {
      id: raw.id,
      name,
      created: Number(raw.created) || 0,
      updated: Number(raw.updated) || Number(raw.created) || 0,
      base: { template: typeof raw.base?.template === 'string' ? raw.base.template : null },
      parts
    },
    missing
  };
}

/** What a style holds, in a few words, for its card: "Captions, Sounds, Colour". */
export function describeStyleParts(style) {
  return STYLE_PARTS.filter((p) => style?.parts && p.id in style.parts).map((p) => p.label).join(', ');
}

/**
 * The style as a template its card can play (TemplatesPanel's TemplateThumb
 * reads { id, settings }): its caption settings, with the camera when it has one.
 */
export function styleAsLook(style) {
  return {
    id: style.id,
    label: style.name,
    description: describeStyleParts(style),
    settings: { ...(style.parts.captions || {}), ...(style.parts.cuts ? { cameraMove: style.parts.cuts.cameraMove, cameraStrength: style.parts.cuts.cameraStrength } : {}) }
  };
}
