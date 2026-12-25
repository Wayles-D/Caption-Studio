/**
 * WHICH FONT A MOTION TEXT PART IS DRAWN IN (V2.9.72) — the one place the
 * preview and the export turn a text part's `font` / `weight` / `italic` into
 * the exact bundled face, through the shared Font Registry, so the two can
 * never draw it differently.
 *
 * Two ways a part names its font:
 *   - chosen in the Text card: `font` is the registry's display name
 *     ("PP Editorial New") and `italic` is true or false. The face follows from
 *     them: italic, else bold for a weight of 600 and up, else regular (each
 *     falling back to the font's regular face when it has no such face).
 *   - older scenes, AI and code (no `italic`): `font` is used as written, the
 *     family name a face registers ("Druk Bold Trial", "Anton"), as before.
 */
import { FONT_REGISTRY, findFontByDisplayName, resolveFontFace } from '../fontRegistry.js';

/** The registry face a family name belongs to (the first that registers it), or null. */
function faceByFamily(family) {
  const clean = String(family || '').trim().toLowerCase();
  if (!clean) return null;
  for (const entry of Object.values(FONT_REGISTRY)) {
    for (const [face, f] of Object.entries(entry.faces || {})) {
      if (f.familyName.toLowerCase() === clean) return { displayName: entry.displayName, face, familyName: f.familyName, italic: !!f.italic };
    }
  }
  return null;
}

/** The face key a chosen font is drawn with. */
export function motionFaceKey(text) {
  if (text?.italic) return 'italic';
  return (Number(text?.weight) || 700) >= 600 ? 'bold' : 'regular';
}

/**
 * How a text part is drawn: { family, italic, displayName, face } — `family` is
 * what canvas `font` names; `displayName` + `face` are what the editor loads
 * (null displayName for a family the registry does not know).
 */
export function motionTextFont(text) {
  const font = text?.font || 'Poppins';
  if (text && typeof text.italic === 'boolean' && findFontByDisplayName(font)) {
    const face = motionFaceKey(text);
    const r = resolveFontFace(font, face);
    return { family: r.familyName, italic: r.italic, displayName: r.displayName, face: r.usedFallback ? 'regular' : face };
  }
  const known = faceByFamily(font);
  return { family: font, italic: false, displayName: known?.displayName || null, face: known?.face || 'regular' };
}

/** The canvas `font` string for a text part at `size` px. */
export function motionCanvasFont(text, size) {
  const f = motionTextFont(text);
  return `${f.italic ? 'italic ' : ''}${text?.weight || 700} ${size}px "${f.family}", "Poppins", sans-serif`;
}

/** Whether a chosen font has an italic face (the Text card offers "Italic" only then). */
export function fontHasItalic(displayName) {
  const entry = findFontByDisplayName(displayName);
  return !!entry && Object.values(entry.faces || {}).some((f) => f.italic);
}
