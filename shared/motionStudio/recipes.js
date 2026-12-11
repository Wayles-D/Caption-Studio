/**
 * READY-MADE SCENES (Motion Studio, V2.10) — starting points built from the
 * same nodes anyone can build by hand (or write in code): every part stays
 * editable. Each returns a plain scene (./scene.js).
 *
 *   fullStopToBall  a line of text; its full stop grows into a ball, drops
 *                   and rolls away across the screen
 *   shapeReveal     a shape appears, the video fills it, and it grows until
 *                   it covers the whole screen, the video playing throughout
 */
import { keys } from './props.js';
import { pathLength } from './scene.js';

/**
 * @param {object} o
 * @param {number} o.width, o.height   the composition size (scene pixels)
 * @param {string} o.text              the line, ending with "." (one is added if not)
 * @param {object} o.glyphs            ./glyphs.js source with the font ready
 */
export function fullStopToBall({ width = 1080, height = 1920, text = 'That is the whole idea.', font = 'Poppins', size: wanted = 96, weight = 800,
  color = '#FFFFFF', ballColor = '#FF4D6D', stripeColor = '#7A1030', glyphs, start = 0 } = {}) {
  const line = String(text).trim().replace(/[.!?…]+$/, '');
  // The line fits the screen with a margin, as a designer would set it.
  const full = glyphs?.advance(`${line}.`, font, wanted, weight);
  const size = full && full > width * 0.86 ? Math.floor((wanted * width * 0.86) / full) : wanted;
  const dot = glyphs?.glyph('.', font, size, weight);
  const lineWidth = glyphs?.advance(line, font, size, weight) ?? line.length * size * 0.55;
  const dotAdvance = glyphs?.advance('.', font, size, weight) ?? size * 0.3;
  const left = -(lineWidth + dotAdvance) / 2;
  // Where the full stop sits, in the caption group's space (origin: the middle of the baseline).
  const dotX = left + lineWidth + (dot?.cx ?? dotAdvance / 2);
  const dotY = dot?.cy ?? -size * 0.08;
  const ball = Math.round(size * 1.6);
  // In the caption's space (origin: the middle of its baseline). The ball
  // hops up out of the line, over it, lands on a floor at the left and rolls
  // the whole width of the screen and away.
  const floor = height * 0.25;
  const landX = -width * 0.36;
  const hop = `M${dotX},${dotY} C${dotX},${dotY - height * 0.2} ${landX},${-height * 0.22} ${landX},${floor}`;
  const roadEnd = width * 0.5 + ball;
  const route = `${hop} L${roadEnd},${floor}`;
  const hopShare = pathLength(hop) / Math.max(1, pathLength(route));
  const T = (s) => start + s;

  return {
    width,
    height,
    nodes: [
      {
        id: 'caption', name: 'Caption', kind: 'group',
        transform: { x: width / 2, y: height * 0.45 }
      },
      {
        id: 'words', name: 'Words', kind: 'text', parent: 'caption',
        transform: { x: left, opacity: keys([[T(0), 0], [T(0.35), 1, 'cubic-out'], [T(2.4), 1], [T(3), 0.35, 'cubic-in-out']]), y: keys([[T(0), 30], [T(0.45), 0, 'back-out']]) },
        text: { content: line, font, size, weight, color, align: 'left' }
      },
      {
        // The road the ball takes (a helper: never drawn). Edit it to send the ball anywhere.
        id: 'route', name: 'Ball route', kind: 'shape', parent: 'caption', visible: false,
        shape: { type: 'svg', d: route },
        stroke: { color: '#FFFFFF', width: 4 }
      },
      {
        // The rig rides the route and squashes on landing (straight down, however the ball has turned).
        id: 'rig', name: 'Ball rig', kind: 'group', parent: 'caption',
        transform: {
          opacity: keys([[T(0), 0], [T(0.35), 1, 'cubic-out']]),
          scaleY: keys([[T(2.05), 1], [T(2.15), 0.78, 'cubic-out'], [T(2.5), 1, 'spring(0.5)']]),
          scaleX: keys([[T(2.05), 1], [T(2.15), 1.16, 'cubic-out'], [T(2.5), 1, 'spring(0.5)']]),
          anchorY: keys([[T(2.05), 0], [T(2.15), ball * 0.11, 'cubic-out'], [T(2.5), 0, 'spring(0.5)']])
        },
        // Up and over (slowing at the top, falling faster), then a steady roll away.
        follow: { target: 'route', progress: keys([[T(1.0), 0], [T(2.1), hopShare, 'sine-in-out'], [T(4.6), 1, 'sine-in']]) }
      },
      {
        id: 'ball', name: 'Full stop → ball', kind: 'shape', parent: 'rig',
        // It starts as the font's own full stop, then grows round as it rises.
        shape: keys([
          [T(0), { type: 'glyph', char: '.', font, size }],
          [T(1.0), { type: 'glyph', char: '.', font, size }],
          [T(1.6), { type: 'ellipse', w: ball, h: ball }, 'back-out']
        ]),
        fill: { color: keys([[T(1.0), color], [T(1.6), ballColor, 'cubic-in-out']]) },
        // Turns by the distance its rig travels ÷ its radius: a real roll.
        roll: { radius: ball / 2 }
      },
      {
        // A stripe on the ball, so you can see it roll (it turns with the ball, its parent).
        id: 'stripe', name: 'Stripe', kind: 'shape', parent: 'ball', in: T(1.45),
        shape: { type: 'rect', w: ball * 0.86, h: ball * 0.16, r: ball * 0.08 },
        transform: { opacity: keys([[T(1.45), 0], [T(1.7), 1]]) },
        fill: { color: stripeColor }
      }
    ]
  };
}

/**
 * @param {object} o
 * @param {'ellipse'|'rect'|'star'|'polygon'} o.shape   the shape it starts as
 */
export function shapeReveal({ width = 1080, height = 1920, shape = 'ellipse', color = '#FFFFFF', backdrop = '#0A0A0F', start = 0 } = {}) {
  const small = Math.round(Math.min(width, height) * 0.28);
  const T = (s) => start + s;
  const first = shape === 'rect' ? { type: 'rect', w: small, h: small, r: small * 0.18 }
    : shape === 'star' ? { type: 'star', points: 5, w: small, h: small, inner: 0.5 }
      : shape === 'polygon' ? { type: 'polygon', sides: 6, w: small, h: small }
        : { type: 'ellipse', w: small, h: small };
  const tiny = { ...first, w: 2, h: 2, ...(first.r ? { r: 0.4 } : {}) };
  return {
    width,
    height,
    nodes: [
      {
        // The screen the window opens in: the video plays beneath the whole
        // layer, so without it the reveal would show the video all around
        // itself. null for none — the window then opens over the video.
        id: 'backdrop', name: 'Backdrop', kind: 'shape', ...(backdrop ? {} : { visible: false }),
        transform: { x: width / 2, y: height / 2, opacity: keys([[T(0), 0], [T(0.2), 1, 'cubic-out']]) },
        shape: { type: 'rect', w: width + 4, h: height + 4 },
        fill: { color: backdrop || '#000000' }
      },
      {
        id: 'window', name: 'Window', kind: 'shape',
        transform: { x: width / 2, y: height / 2, rotation: keys([[T(0), -25], [T(0.7), 0, 'back-out'], [T(2.1), 0], [T(2.6), 6, 'cubic-in-out'], [T(3.3), 0, 'cubic-in-out']]) },
        shape: keys([
          [T(0), tiny],
          [T(0.7), first, 'spring(0.45)'],
          [T(1.9), first],
          // Morph to a rounded frame, then open out to the whole screen.
          [T(2.5), { type: 'rect', w: small * 1.25, h: small * 1.6, r: small * 0.2 }, 'cubic-in-out'],
          [T(3.4), { type: 'rect', w: width + 4, h: height + 4, r: 0 }, 'expo-in-out']
        ]),
        fill: { color },
        stroke: { color, width: keys([[T(0), 10], [T(2.6), 10], [T(3.2), 0, 'cubic-in']]) }
      },
      {
        // The video, full frame and standing still, seen only through the
        // window (a track matte: clipped by it without moving with it).
        id: 'video', name: 'Video', kind: 'media', matte: 'window',
        transform: { x: width / 2, y: height / 2, opacity: keys([[T(0.8), 0], [T(1.3), 1, 'cubic-out']]) },
        media: { source: 'video', w: width, h: height, fit: 'cover' }
      }
    ]
  };
}
