/**
 * A font with every weight in one file is drawn at the weight asked for in an export
 * (V2.9.119): motion text, graphics and lists, as captions already were. The export canvas draws
 * such a font Thin unless told (shared/canvasFont.js), while the preview shows it right.
 */
import assert from 'assert';
import { createCanvas, Path2D } from '@napi-rs/canvas';
import { registerBackendCanvasFonts } from './utils/graphicsFontLoader.js';
import { drawMotionScene } from '../shared/motionStudio/render.js';
import { normalizeScene } from '../shared/motionStudio/scene.js';
import { exportGlyphs } from './utils/motionGlyphs.js';

globalThis.Path2D ??= Path2D;
registerBackendCanvasFonts();
let n = 0; const ok = (v, m) => { assert.ok(v, m); n += 1; };
const ink = (font, weight) => {
  const c = createCanvas(800, 200); const ctx = c.getContext('2d');
  drawMotionScene(ctx, normalizeScene({ width: 800, height: 200, nodes: [{ id: 't', kind: 'text', transform: { x: 400, y: 120 }, text: { content: 'Starts as a dot', font, size: 80, weight, color: '#000000' } }] }), { width: 800, height: 200, time: 0, sources: { canvas: createCanvas } });
  const d = ctx.getImageData(0, 0, 800, 200).data; let a = 0; for (let i = 3; i < d.length; i += 4) a += d[i]; return a / 255;
};
for (const f of ['Outfit', 'Montserrat', 'Inter', 'Lexend', 'Rubik', 'League Spartan']) {
  const light = ink(f, 300); const bold = ink(f, 700);
  ok(light > 500, `${f}: drawn`); ok(bold > light * 1.25, `${f}: bold carries more ink than light (${Math.round(light)}, ${Math.round(bold)})`);
}
// Letters turned into shapes work in every one of the fonts too.
for (const f of ['Outfit', 'Inter', 'Rubik', 'Plus Jakarta Sans', 'Montserrat', 'Poppins']) {
  exportGlyphs.readySync(f, 700);
  ok(exportGlyphs.advance('Dot', f, 100, 700) > 60, `${f}: measured`);
  ok(String(exportGlyphs.glyph('d', f, 100, 700)?.d ?? exportGlyphs.glyph('d', f, 100, 700)).length > 40, `${f}: an outline`);
}
console.log(`✓ Fonts with every weight in one file: ${n} checks passed`);
