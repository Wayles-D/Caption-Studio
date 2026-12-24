/**
 * READY-MADE SCENES (Motion Studio, V2.10) — starting points built from the
 * same nodes anyone can build by hand (or write in code): every part stays
 * editable. Each returns a plain scene (./scene.js).
 *
 *   fullStopToBall  a line of text; its full stop grows into a ball, drops
 *                   and rolls away across the screen
 *   shapeReveal     a shape appears, the video fills it, and it grows until
 *                   it covers the whole screen, the video playing throughout
 *   appWindowClicks a mouse pointer clicks item after item in an app window
 */
import { keys } from './props.js';
import { absolutePath } from './paths.js';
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

// A filled arrow pointer, its tip at (0, 0), 40 units tall.
const POINTER_D = 'M0,0 L0,34 L9,26.5 L15,40 L21.5,37.2 L15.6,24.2 L27,24 Z';
const luminance = (hex) => {
  const n = parseInt(String(hex).slice(1), 16);
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
};
const mix = (a, b, k) => {
  const pa = parseInt(a.slice(1), 16); const pb = parseInt(b.slice(1), 16);
  const ch = (s) => Math.round(((pa >> s) & 255) * (1 - k) + ((pb >> s) & 255) * k);
  return `#${[16, 8, 0].map((s) => ch(s).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
};

/**
 * A pointer clicks in an app window (V2.9.66): a window pops in, and a mouse
 * pointer moves to each item in turn and clicks it; the clicked item lights
 * up in the accent colour with a tick and a ripple. Every piece is a part:
 * the window, its title bar and three dots, each item, its label and tick,
 * the pointer and each ripple, so all of it can be changed after.
 *
 * @param {string[]} o.items  the items' labels, top to bottom (1 to 5)
 */
export function appWindowClicks({ width = 1080, height = 1920, title = 'Styles', items = ['Bold', 'Glow', 'Pop', 'Neon'],
  accent = '#7C5CFF', windowColor = '#1C1F26', start = 0 } = {}) {
  const T = (s) => start + s;
  const list = (items.length ? items : ['Bold']).slice(0, 5);
  const n = list.length;
  const W = Math.round(Math.min(width * 0.8, height * 1.1));
  const H = Math.round(W * 0.74);
  const radius = Math.round(W * 0.035);
  const bar = Math.round(H * 0.13);
  const pad = Math.round(W * 0.045);
  const ink = luminance(windowColor) > 0.55 ? '#111318' : '#FFFFFF';
  const rowColour = mix(windowColor, ink, 0.08);
  const barColour = mix(windowColor, ink, 0.05);
  const rowW = W - pad * 2;
  const rowH = Math.round(Math.min(H * 0.16, (H - bar - pad * (n + 1)) / n));
  const gap = n > 1 ? Math.min(pad, (H - bar - pad * 2 - rowH * n) / (n - 1)) : 0;
  const rowY = (i) => -H / 2 + bar + pad + rowH / 2 + i * (rowH + gap);
  const step = Math.min(0.8, 3 / n);
  const clickAt = (i) => 1.2 + i * step;
  const k = (W * 0.085) / 40;
  const nodes = [
    {
      id: 'window', name: 'Window', kind: 'group',
      transform: { x: width / 2, y: height / 2, scale: keys([[T(0), 0.88], [T(0.45), 1, 'back-out']]), opacity: keys([[T(0), 0], [T(0.3), 1, 'cubic-out']]) }
    },
    {
      id: 'window-body', name: 'Window body', kind: 'shape', parent: 'window',
      transform: { x: 0, y: 0 },
      shape: { type: 'rect', w: W, h: H, r: radius },
      fill: { color: windowColor },
      effects: { shadowOpacity: 0.45, shadowBlur: Math.round(W * 0.07), shadowY: Math.round(W * 0.028), shadowColor: '#000000' }
    },
    {
      id: 'title-bar', name: 'Title bar', kind: 'shape', parent: 'window',
      transform: { x: 0, y: -H / 2 + bar / 2 },
      shape: { type: 'rect', w: W, h: bar, r: radius },
      fill: { color: barColour }
    },
    {
      // Squares off the title bar's lower corners.
      id: 'title-bar-base', name: 'Title bar base', kind: 'shape', parent: 'window',
      transform: { x: 0, y: -H / 2 + bar * 0.75 },
      shape: { type: 'rect', w: W, h: Math.ceil(bar / 2), r: 0 },
      fill: { color: barColour }
    },
    ...['#FF5F57', '#FEBC2E', '#28C840'].map((color, i) => ({
      id: `dot-${i + 1}`, name: `Dot ${i + 1}`, kind: 'shape', parent: 'window',
      transform: { x: -W / 2 + bar * 0.5 + i * bar * 0.42, y: -H / 2 + bar / 2 },
      shape: { type: 'ellipse', w: Math.round(bar * 0.26), h: Math.round(bar * 0.26) },
      fill: { color }
    })),
    {
      id: 'title', name: 'Title', kind: 'text', parent: 'window',
      transform: { x: 0, y: -H / 2 + bar / 2 + bar * 0.13, opacity: 0.75 },
      text: { content: title, font: 'Poppins', size: Math.round(bar * 0.36), weight: 600, color: ink, align: 'center' }
    }
  ];
  list.forEach((label, i) => {
    const c = clickAt(i);
    const next = i < n - 1 ? clickAt(i + 1) : null;
    const on = [[T(0), rowColour], [T(c), rowColour], [T(c + 0.15), accent, 'cubic-out']];
    if (next != null) on.push([T(next), accent], [T(next + 0.15), rowColour, 'cubic-out']);
    const tick = [[T(0), 0], [T(c), 0], [T(c + 0.15), 1, 'cubic-out']];
    if (next != null) tick.push([T(next), 1], [T(next + 0.15), 0, 'cubic-out']);
    nodes.push(
      {
        id: `item-${i + 1}`, name: `Item ${i + 1}`, kind: 'shape', parent: 'window',
        transform: { x: 0, y: rowY(i) },
        shape: { type: 'rect', w: rowW, h: rowH, r: Math.round(rowH * 0.22) },
        fill: { color: keys(on) }
      },
      {
        id: `item-${i + 1}-label`, name: `Item ${i + 1} label`, kind: 'text', parent: 'window',
        transform: { x: -rowW / 2 + pad * 0.8, y: rowY(i) + rowH * 0.14 },
        text: { content: label, font: 'Poppins', size: Math.round(rowH * 0.36), weight: 700, color: ink, align: 'left' }
      },
      {
        id: `item-${i + 1}-tick`, name: `Item ${i + 1} tick`, kind: 'shape', parent: 'window',
        transform: { x: rowW / 2 - pad * 0.8 - rowH * 0.22, y: rowY(i), opacity: keys(tick) },
        shape: { type: 'icon', name: 'Check', size: Math.round(rowH * 0.5) },
        stroke: { color: '#FFFFFF', width: Math.max(2, Math.round(rowH * 0.05)), trimStart: 0, trimEnd: 1, trimOffset: 0 }
      }
    );
  });
  // Where the pointer's tip clicks each item, and the ripples there.
  const tip = (i) => [-rowW / 2 + rowW * 0.34, rowY(i) + rowH * 0.05];
  list.forEach((_, i) => {
    const c = clickAt(i); const [x, y] = tip(i);
    nodes.push({
      id: `ripple-${i + 1}`, name: `Ripple ${i + 1}`, kind: 'shape', parent: 'window',
      transform: { x, y, scale: keys([[T(c), 0.2], [T(c + 0.45), 1.4, 'cubic-out']]), opacity: keys([[T(0), 0], [T(c - 0.02), 0], [T(c), 0.9, 'linear'], [T(c + 0.45), 0, 'cubic-out']]) },
      shape: { type: 'ellipse', w: Math.round(rowH * 0.9), h: Math.round(rowH * 0.9) },
      // White, so it shows on the item it lights up.
      stroke: { color: '#FFFFFF', width: Math.max(3, Math.round(rowH * 0.06)), trimStart: 0, trimEnd: 1, trimOffset: 0 }
    });
  });
  const startAt = [W * 0.42, H * 0.62];
  const xs = [[T(0), startAt[0]]]; const ys = [[T(0), startAt[1]]]; const press = [[T(0), 1]];
  list.forEach((_, i) => {
    const c = clickAt(i); const [x, y] = tip(i);
    const leave = i === 0 ? 0.5 : clickAt(i - 1) + 0.25;
    xs.push([T(leave), xs[xs.length - 1][1]], [T(c - 0.05), x, 'cubic-in-out']);
    ys.push([T(leave), ys[ys.length - 1][1]], [T(c - 0.05), y, 'cubic-in-out']);
    press.push([T(c - 0.02), 1], [T(c + 0.07), 0.82, 'cubic-out'], [T(c + 0.2), 1, 'cubic-out']);
  });
  nodes.push({
    id: 'pointer', name: 'Pointer', kind: 'shape', parent: 'window',
    transform: { x: keys(xs), y: keys(ys), scale: keys(press) },
    shape: { type: 'svg', d: absolutePath(POINTER_D, k, 0, 0) },
    fill: { color: '#111318' },
    stroke: { color: '#FFFFFF', width: Math.max(2, Math.round(k * 2.2)), trimStart: 0, trimEnd: 1, trimOffset: 0 },
    effects: { shadowOpacity: 0.35, shadowBlur: Math.round(k * 6), shadowY: Math.round(k * 2), shadowColor: '#000000' }
  });
  return { width, height, nodes };
}
