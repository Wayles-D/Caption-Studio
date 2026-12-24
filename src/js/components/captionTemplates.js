/**
 * Applying a CAPTION TEMPLATE (V2.7.1, shared/captionTemplates.js) to the
 * whole project — in ONE update, so one Undo puts everything back:
 *
 *   - its style, layout, motion and mark become the project's settings, so
 *     every caption follows them;
 *   - captions' own motion (auto-motion, "This caption") is cleared, so the
 *     template is what every caption shows — their other edits are kept;
 *   - a template that moves into or out of Build up regroups the captions;
 *   - its gentle sounds (and whoosh) are placed where the motion lands,
 *     replacing earlier motion sounds; the creator's own sounds stay.
 *
 * Everything it sets is an ordinary setting, changed afterwards in the usual
 * tools.
 */
import { appState, updateState } from '../state.js';
import { getCaptionTemplate } from '../../../shared/captionTemplates.js';
import { getEditStyle } from '../../../shared/editStyles.js';
import { normalizeCutEffects } from '../../../shared/cutEffects.js';
import { captionRegroupFor } from './captionEvents.js';
import { withoutOwnMotion, withoutMotionSounds, withMotionSounds } from './autoMotion.js';

/**
 * Applying an EDIT STYLE (V2.9.46, shared/editStyles.js): its caption
 * template, with the style's own settings over it, the camera, and what
 * happens at every cut. A cut the creator dressed on its own keeps its own.
 */
export function applyEditStyle(id) {
  const style = getEditStyle(id);
  const base = style && getCaptionTemplate(style.template);
  if (!base) return false;
  return applyLook({ ...base, settings: { ...base.settings, ...style.settings } }, {
    editStyle: style.id,
    myStyle: null,
    cutEffects: normalizeCutEffects({ all: style.cut, bySegment: normalizeCutEffects(appState.cutEffects)?.bySegment })
  });
}

export function applyCaptionTemplate(id) {
  const template = getCaptionTemplate(id);
  return template ? applyLook(template, { editStyle: null, myStyle: null }) : false;
}

function applyLook(template, extra) {
  const regroup = captionRegroupFor(template.settings.animationMode) || {};
  const sounds = template.sounds || { soundsWithMotion: false };
  const updates = {
    ...template.settings,
    ...sounds,
    ...regroup,
    captionTemplate: template.id,
    ...extra,
    // Regrouped captions come with their transforms reconciled; either way
    // no caption keeps motion of its own.
    captionTransforms: withoutOwnMotion(regroup.captionTransforms || appState.captionTransforms)
  };
  const kept = withoutMotionSounds(appState.soundEvents);
  if (sounds.soundsWithMotion) {
    const phrases = (regroup.phrases || appState.phrases || []).filter((p) => p.captionEventId);
    const motions = phrases.map(() => ({ keywordMark: template.settings.keywordMark || 'none' }));
    updates.soundEvents = withMotionSounds(appState.soundEvents, phrases, motions, sounds.gentleSounds, !!sounds.motionWhoosh);
  } else if (kept.length !== (appState.soundEvents || []).length) {
    updates.soundEvents = kept;
  }
  updateState(updates);
  return true;
}
