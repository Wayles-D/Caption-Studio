/**
 * A keyword icon (shared/motion/keywordIcons.js) as an inline SVG, for the
 * panels — the same shapes the caption renderer strokes onto the video.
 */
import { keywordIconPaths } from '../../shared/motion/keywordIcons.js';

export function KeywordIconGlyph({ name, size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {keywordIconPaths(name).map((d, i) => <path key={i} d={d} />)}
    </svg>
  );
}
