/**
 * The export's letter source for motion scenes (shared/motionStudio/glyphs.js):
 * the same font files the preview fetches from /fonts, read straight from
 * backend/fonts, so a letter's outline is identical in the file.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createGlyphSource } from '../../shared/motionStudio/glyphs.js';
import { MOTION_RECIPES, recipeFonts, solidFonts } from '../../shared/motionLayer.js';

const fontsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fonts');

export const exportGlyphs = createGlyphSource((file) => {
  const bytes = fs.readFileSync(path.join(fontsDir, file));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
});

/** Loads the letters these motion layers are built from (synchronously: drawing is). */
export function loadMotionGlyphs(layers) {
  (layers || []).forEach((layer) => {
    solidFonts(layer?.scene).forEach((f) => { try { exportGlyphs.readySync(f.font, f.weight); } catch (err) { console.warn(`[MotionGlyphs] ${f.font}: ${err.message}`); } });
    const def = MOTION_RECIPES[layer?.recipe];
    if (def?.usesGlyphs) {
      recipeFonts(def).forEach((f) => {
        try { exportGlyphs.readySync(f.font, f.weight); } catch (err) { console.warn(`[MotionGlyphs] ${f.font}: ${err.message}`); }
      });
    }
  });
}
