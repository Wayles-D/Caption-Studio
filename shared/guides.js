/**
 * COMPOSITION GUIDES AND SNAPPING (V2.9.42) — editor-only help for placing
 * things on the video: centre lines, the rule of thirds, the safe area, a
 * grid, and snapping a dragged object to them. Nothing here is ever drawn
 * into the export (the guides are an overlay in the editor,
 * src/components/CompositionGuides.jsx). Pure maths, in percent of the frame.
 */

/**
 * THE SAFE AREA: where nothing important should go. A tall (portrait) video
 * is mostly watched in TikTok / Reels / Shorts, whose name, caption and
 * buttons cover the bottom and the right edge; a wide one keeps the usual 5%
 * margin of a TV or player. Fractions of the frame from each edge.
 */
export function safeAreaFor(aspect) {
  if (Number.isFinite(aspect) && aspect < 0.8) return { top: 0.1, bottom: 0.2, left: 0.05, right: 0.14, kind: 'social' };
  return { top: 0.05, bottom: 0.05, left: 0.05, right: 0.05, kind: 'margin' };
}

/** The grid's lines: every 10% of the frame (percent). */
export const GRID_STEP = 10;

/**
 * The lines a moving object can snap to, in percent: { x: [...], y: [...] }.
 * The centre and the frame's edges always; the thirds and the safe area's
 * edges while those guides are shown.
 */
export function snapLines({ thirds = false, safe = false, aspect = 9 / 16 } = {}) {
  const x = [0, 50, 100];
  const y = [0, 50, 100];
  if (thirds) { x.push(100 / 3, 200 / 3); y.push(100 / 3, 200 / 3); }
  if (safe) {
    const s = safeAreaFor(aspect);
    x.push(s.left * 100, 100 - s.right * 100);
    y.push(s.top * 100, 100 - s.bottom * 100);
  }
  return { x, y };
}

/** One axis: the shift (or 0) that lands the nearest of the box's three points on a line within `threshold`. */
function snapAxis(lo, hi, lines, threshold) {
  const points = [lo, (lo + hi) / 2, hi];
  let best = null;
  points.forEach((p) => {
    lines.forEach((line) => {
      const d = line - p;
      if (Math.abs(d) <= threshold && (best == null || Math.abs(d) < Math.abs(best.shift))) best = { shift: d, line };
    });
  });
  return best;
}

/**
 * SNAPS A MOVE. `box` is the object's box where the move puts it, in percent
 * of the frame ({ left, top, right, bottom }); `threshold` is how close
 * counts, per axis ({ x, y } percent — the same few screen pixels on both).
 * Returns the extra shift to apply ({ dx, dy }) and the lines it landed on,
 * for the editor to draw ({ x: [..], y: [..] }).
 */
export function snapBox(box, lines, threshold) {
  const sx = snapAxis(box.left, box.right, lines.x || [], threshold.x);
  const sy = snapAxis(box.top, box.bottom, lines.y || [], threshold.y);
  return {
    dx: sx ? sx.shift : 0,
    dy: sy ? sy.shift : 0,
    guides: { x: sx ? [sx.line] : [], y: sy ? [sy.line] : [] }
  };
}
