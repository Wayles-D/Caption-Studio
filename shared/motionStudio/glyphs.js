/**
 * LETTERS AS SHAPES (Motion Studio, V2.10) — a character's real outline from
 * the same font file the captions use (shared/fontRegistry.js), via
 * opentype.js, so a caption's full stop can BECOME a shape: grow, morph into
 * a ball, roll away. The browser and the export read the same file, so the
 * outline is identical in both.
 *
 * createGlyphSource(loadFont) → { glyph(char, font, size), advance(text, font, size), ready(font) }
 *   loadFont(file) returns the font file's bytes (ArrayBuffer), sync or async:
 *   the export reads backend/fonts/<file>; the browser fetches /fonts/<file>.
 *   glyph() is synchronous (drawing is), so call ready(font) first; until
 *   the font is in, glyph() returns null and the scene draws a stand-in.
 */
// Named exports in the bundler, one default object in some Node builds: the namespace reads both.
import * as opentypeModule from 'opentype.js';
import { resolveFontFace } from '../fontRegistry.js';

const opentype = opentypeModule?.parse ? opentypeModule : opentypeModule?.default || opentypeModule;

/** For a font with every weight in one file: draw it at this one, not its default (often Thin). */
const atWeight = (font, weight) => {
  const axis = font.tables?.fvar?.axes?.find((a) => a.tag === 'wght');
  return axis ? { variation: { wght: Math.max(axis.minValue, Math.min(axis.maxValue, Number(weight) || 400)) } } : {};
};
/**
 * The glyph of one letter. Some fonts (Outfit, Inter, Rubik) carry joining rules opentype.js
 * cannot read and throws on; a letter on its own needs none of them, so it is looked up directly.
 */
const glyphOf = (font, char) => font.charToGlyph(String(char));
function outline(font, char, x, y, size, weight) {
  try { return font.getPath(String(char), x, y, size, atWeight(font, weight)); } catch { return glyphOf(font, char).getPath(x, y, size, atWeight(font, weight), font); }
}

export function createGlyphSource(loadFont) {
  const fonts = new Map(); // file → parsed font | Promise
  const glyphs = new Map();

  const fileOf = (font, weight) => resolveFontFace(font || 'Poppins', Number(weight) >= 600 ? 'bold' : 'regular').file;

  function parsed(font, weight) {
    const f = fonts.get(fileOf(font, weight));
    return f && typeof f.then !== 'function' ? f : null;
  }

  /** Loads a font's file (once); resolves when its glyphs can be read. */
  function ready(font, weight) {
    const file = fileOf(font, weight);
    if (fonts.has(file)) return Promise.resolve(fonts.get(file));
    const loading = Promise.resolve(loadFont(file)).then((bytes) => {
      const f = opentype.parse(bytes);
      fonts.set(file, f);
      return f;
    }).catch(() => { fonts.delete(file); return null; });
    fonts.set(file, loading);
    return loading;
  }

  /** Loads a font synchronously, when loadFont returns bytes directly (the export). */
  function readySync(font, weight) {
    const file = fileOf(font, weight);
    if (!fonts.has(file) || typeof fonts.get(file).then === 'function') {
      const bytes = loadFont(file);
      if (bytes && typeof bytes.then !== 'function') fonts.set(file, opentype.parse(bytes));
    }
    return parsed(font, weight);
  }

  /**
   * A character's outline, centred on its own middle: { d, w, h, cx, cy }
   * where (cx, cy) is that middle measured from the text origin (left end of
   * its baseline) — so it can be placed exactly where it sits in a word.
   */
  function glyph(char, font, size, weight = 700) {
    const key = `${char}|${font}|${size}|${weight}`;
    if (glyphs.has(key)) return glyphs.get(key);
    const f = parsed(font, weight);
    if (!f || !char) return null;
    const p = outline(f, char, 0, 0, size, weight);
    const bb = p.getBoundingBox();
    const cx = (bb.x1 + bb.x2) / 2; const cy = (bb.y1 + bb.y2) / 2;
    const centred = outline(f, char, -cx, -cy, size, weight);
    const out = { d: centred.toPathData(3), w: bb.x2 - bb.x1, h: bb.y2 - bb.y1, cx, cy };
    if (glyphs.size > 500) glyphs.clear();
    glyphs.set(key, out);
    return out;
  }

  /** The width of `text` set in this font and size (its advance), or null until the font is in. */
  function advance(text, font, size, weight = 700) {
    const f = parsed(font, weight);
    if (!f) return null;
    try { return f.getAdvanceWidth(String(text), size, atWeight(f, weight)); } catch { /* as in glyphOf */ }
    return [...String(text)].reduce((x, ch) => x + (glyphOf(f, ch).advanceWidth || 0) * (size / f.unitsPerEm), 0);
  }

  return { glyph, advance, ready, readySync };
}
