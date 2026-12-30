/**
 * EASING — the one place a timing curve lives, for every part of the motion
 * system: an entrance's progress (./motion.js), the interpolation between two
 * keyframes (../keyframes.js), a stagger's spread (./stagger.js), a sound's
 * volume ramp (../audioKeyframes.js). Everything comes through applyEasing.
 *
 * Motion engine V2 (V2.9.31): the curve set motion designers use today.
 *
 *   NAMED        linear, ease-in / -out / -in-out (the originals), and the
 *                standard families (Robert Penner's, as in After Effects
 *                presets, GSAP and easings.net): sine, quad, cubic, quart,
 *                quint, expo, circ, back, elastic, bounce — each -in, -out,
 *                -in-out — plus springs: spring, spring-gentle,
 *                spring-bouncy, spring-wobbly
 *   CUSTOM       'cubic-bezier(x1, y1, x2, y2)' — CSS's own syntax and
 *                solver (a curve drawn by its two handles)
 *                'spring(bounce)' — a real damped spring (the analytic
 *                solution, so it is exact at any frame), set the way Apple's
 *                SwiftUI and Framer Motion set it: by how bouncy it is,
 *                0 (no overshoot) to 0.9 (very wobbly); it settles within
 *                the motion's own duration
 *                'steps(n)' — n jumps (a stop-motion, ticking look)
 *
 * A curve is always stored as a STRING, so a stored motion or keyframe stays
 * plain, serializable data, and older projects (which only ever stored the
 * original names) read exactly as before. Strings are parsed once and cached.
 */

const clamp01 = (t) => Math.max(0, Math.min(1, t));

// --- The standard families ------------------------------------------------------------
const PI = Math.PI;
const C1 = 1.70158;
const C2 = C1 * 1.525;
const C3 = C1 + 1;
const C4 = (2 * PI) / 3;
const C5 = (2 * PI) / 4.5;

function bounceOut(t) {
  const n1 = 7.5625; const d1 = 2.75;
  if (t < 1 / d1) return n1 * t * t;
  if (t < 2 / d1) { t -= 1.5 / d1; return n1 * t * t + 0.75; }
  if (t < 2.5 / d1) { t -= 2.25 / d1; return n1 * t * t + 0.9375; }
  t -= 2.625 / d1;
  return n1 * t * t + 0.984375;
}

/** in, out and in-out of a family from its "in" curve (out and in-out mirror it). */
function family(name, inFn, outFn = (t) => 1 - inFn(1 - t), inOutFn = (t) => (t < 0.5 ? inFn(2 * t) / 2 : 1 - inFn(2 - 2 * t) / 2)) {
  return [[`${name}-in`, inFn], [`${name}-out`, outFn], [`${name}-in-out`, inOutFn]];
}

// --- Springs: the damped harmonic oscillator, solved exactly -----------------------
/**
 * A spring released from 0 towards 1 at rest, over normalized time [0, 1].
 * `bounce` 0 is critically damped (no overshoot); higher bounces overshoot
 * and wobble more. Its stiffness is chosen from its damping so the wobble
 * has died to under 1% by 90% of the motion's time, however bouncy (a
 * bouncier spring wobbles faster rather than running late), and the last
 * hair of error is blended out so it ends exactly at 1.
 */
function springParams(bounce) {
  const b = Math.max(0, Math.min(0.9, Number(bounce) || 0));
  const zeta = 1 - b;
  // Envelope e^(-zeta*omega*t) below 1% (ln 100 ≈ 4.6) at t = 0.9; critically
  // damped, (1 + omega*t)e^(-omega*t) below 1% there needs omega ≈ 7.4.
  const omega = Math.max(7.4, 5.1 / zeta);
  const wd = zeta < 1 ? omega * Math.sqrt(1 - zeta * zeta) : 0;
  const raw = (t) => {
    if (zeta >= 1) return 1 - (1 + omega * t) * Math.exp(-omega * t);
    return 1 - Math.exp(-zeta * omega * t) * (Math.cos(wd * t) + ((zeta * omega) / wd) * Math.sin(wd * t));
  };
  return { zeta, omega, wd, raw, end: raw(1) };
}

export function springCurve(bounce = 0.3) {
  const { raw, end } = springParams(bounce);
  return (t) => (t <= 0 ? 0 : t >= 1 ? 1 : raw(t) + (1 - end) * t ** 4);
}

// The original 'spring' curve (V2.6.0), kept exactly so older projects move as they did.
const legacySpringRaw = (t) => 1 - Math.exp(-6 * t) * Math.cos(11 * t);
const LEGACY_SPRING_END = legacySpringRaw(1);

// --- cubic-bezier, solved the way browsers solve CSS's ---------------------------------
/** CSS cubic-bezier(x1, y1, x2, y2): x is time, y progress; x1 and x2 held to [0, 1]. */
export function cubicBezier(x1, y1, x2, y2) {
  const ax1 = clamp01(x1); const ax2 = clamp01(x2);
  const cx = 3 * ax1; const bx = 3 * (ax2 - ax1) - cx; const ax = 1 - cx - bx;
  const cy = 3 * y1; const by = 3 * (y2 - y1) - cy; const ay = 1 - cy - by;
  const sampleX = (t) => ((ax * t + bx) * t + cx) * t;
  const sampleY = (t) => ((ay * t + by) * t + cy) * t;
  const slopeX = (t) => (3 * ax * t + 2 * bx) * t + cx;
  const solveX = (x) => {
    // Newton's method first (fast), then bisection (always converges).
    let t = x;
    for (let i = 0; i < 8; i++) {
      const err = sampleX(t) - x;
      if (Math.abs(err) < 1e-7) return t;
      const d = slopeX(t);
      if (Math.abs(d) < 1e-6) break;
      t -= err / d;
    }
    let lo = 0; let hi = 1; t = x;
    while (lo < hi) {
      const v = sampleX(t);
      if (Math.abs(v - x) < 1e-7) return t;
      if (x > v) lo = t; else hi = t;
      t = (lo + hi) / 2;
      if (hi - lo < 1e-9) break;
    }
    return t;
  };
  return (x) => (x <= 0 ? 0 : x >= 1 ? 1 : sampleY(solveX(x)));
}

function steps(n, position = 'end') {
  const count = Math.max(1, Math.min(60, Math.round(n) || 1));
  return position === 'start'
    ? (t) => (t >= 1 ? 1 : Math.min(1, Math.ceil(t * count) / count))
    : (t) => (t >= 1 ? 1 : Math.floor(t * count) / count);
}

// --- The named curves, in menu order ------------------------------------------------
const CURVES = new Map([
  ['linear', (t) => t],
  // The originals (V2.6.0): quadratic, exactly as stored projects expect.
  ['ease-in', (t) => t * t],
  ['ease-out', (t) => 1 - (1 - t) * (1 - t)],
  ['ease-in-out', (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2)],
  ...family('sine', (t) => 1 - Math.cos((t * PI) / 2), (t) => Math.sin((t * PI) / 2), (t) => -(Math.cos(PI * t) - 1) / 2),
  ...family('cubic', (t) => t ** 3),
  ...family('quart', (t) => t ** 4),
  ...family('quint', (t) => t ** 5),
  ...family('expo', (t) => (t === 0 ? 0 : 2 ** (10 * t - 10)), (t) => (t === 1 ? 1 : 1 - 2 ** (-10 * t)),
    (t) => (t === 0 ? 0 : t === 1 ? 1 : t < 0.5 ? 2 ** (20 * t - 10) / 2 : (2 - 2 ** (-20 * t + 10)) / 2)),
  ...family('circ', (t) => 1 - Math.sqrt(1 - t * t)),
  ...family('back', (t) => C3 * t ** 3 - C1 * t * t, (t) => 1 + C3 * (t - 1) ** 3 + C1 * (t - 1) ** 2,
    (t) => (t < 0.5 ? ((2 * t) ** 2 * ((C2 + 1) * 2 * t - C2)) / 2 : ((2 * t - 2) ** 2 * ((C2 + 1) * (t * 2 - 2) + C2) + 2) / 2)),
  ...family('elastic',
    (t) => (t === 0 ? 0 : t === 1 ? 1 : -(2 ** (10 * t - 10)) * Math.sin((t * 10 - 10.75) * C4)),
    (t) => (t === 0 ? 0 : t === 1 ? 1 : 2 ** (-10 * t) * Math.sin((t * 10 - 0.75) * C4) + 1),
    (t) => (t === 0 ? 0 : t === 1 ? 1 : t < 0.5
      ? -(2 ** (20 * t - 10) * Math.sin((20 * t - 11.125) * C5)) / 2
      : (2 ** (-20 * t + 10) * Math.sin((20 * t - 11.125) * C5)) / 2 + 1)),
  ...family('bounce', (t) => 1 - bounceOut(1 - t), bounceOut, (t) => (t < 0.5 ? (1 - bounceOut(1 - 2 * t)) / 2 : (1 + bounceOut(2 * t - 1)) / 2)),
  // The original spring (V2.6.0), and real springs by bounciness.
  ['spring', (t) => (t >= 1 ? 1 : legacySpringRaw(t) / LEGACY_SPRING_END)],
  ['spring-gentle', springCurve(0.15)],
  ['spring-bouncy', springCurve(0.45)],
  ['spring-wobbly', springCurve(0.7)]
]);
// 'back-out' was registered in V2.6.0 under that name; family('back') gives it the same formula.

/** The easing names a motion or keyframe may carry, in menu order. */
export const EASING_TYPES = [...CURVES.keys()];

/** What a motion uses when it names none (or an unknown one). */
export const DEFAULT_EASING = 'ease-out';

const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1);
/** A curve's name as a person reads it ("Elastic In Out", "Bouncy spring", "Custom curve"). */
export function easingLabel(spec) {
  if (CURVES.has(spec)) {
    if (spec === 'spring') return 'Classic spring';
    if (spec.startsWith('spring-')) return `${cap(spec.slice(7))} spring`;
    return spec.split('-').map(cap).join(' ');
  }
  const p = parseSpec(spec);
  if (p?.kind === 'bezier') return 'Custom curve';
  if (p?.kind === 'spring') return `Spring, bounce ${Math.round(p.args[0] * 100)}%`;
  if (p?.kind === 'steps') return `${p.args[0]} steps`;
  return 'Linear';
}

/**
 * The picker's groups, in order — what a person chooses between. Every name
 * is still valid everywhere (keyframes, motions, staggers).
 */
export const EASING_GROUPS = [
  { id: 'basic', label: 'Basic', curves: ['linear', 'ease-in', 'ease-out', 'ease-in-out'] },
  { id: 'smooth', label: 'Smooth', curves: ['sine-in', 'sine-out', 'sine-in-out', 'cubic-in', 'cubic-out', 'cubic-in-out', 'quart-in', 'quart-out', 'quart-in-out', 'quint-in', 'quint-out', 'quint-in-out'] },
  { id: 'sharp', label: 'Sharp', curves: ['expo-in', 'expo-out', 'expo-in-out', 'circ-in', 'circ-out', 'circ-in-out'] },
  { id: 'playful', label: 'Playful', curves: ['back-in', 'back-out', 'back-in-out', 'elastic-in', 'elastic-out', 'elastic-in-out', 'bounce-in', 'bounce-out', 'bounce-in-out'] },
  { id: 'spring', label: 'Springs', curves: ['spring-gentle', 'spring-bouncy', 'spring-wobbly', 'spring'] }
];

// --- Parameterised curves ----------------------------------------------------------
const PARSED = new Map();
const SPEC = /^\s*(cubic-bezier|spring|steps)\(\s*([^)]*)\)\s*$/i;

function parseSpec(spec) {
  if (typeof spec !== 'string') return null;
  if (PARSED.has(spec)) return PARSED.get(spec);
  const m = SPEC.exec(spec);
  let out = null;
  if (m) {
    const parts = m[2].split(',').map((s) => s.trim());
    const nums = parts.map(Number);
    const kind = m[1].toLowerCase();
    if (kind === 'cubic-bezier' && nums.length === 4 && nums.every(Number.isFinite) && nums[0] >= 0 && nums[0] <= 1 && nums[2] >= 0 && nums[2] <= 1) {
      out = { kind: 'bezier', args: nums, fn: cubicBezier(...nums) };
    } else if (kind === 'spring' && nums.length === 1 && Number.isFinite(nums[0]) && nums[0] >= 0 && nums[0] <= 0.9) {
      out = { kind: 'spring', args: nums, fn: springCurve(nums[0]) };
    } else if (kind === 'steps' && Number.isInteger(nums[0]) && nums[0] >= 1 && nums[0] <= 60 && (parts.length === 1 || ['start', 'end'].includes(parts[1]))) {
      out = { kind: 'steps', args: [nums[0], parts[1] || 'end'], fn: steps(nums[0], parts[1]) };
    }
  }
  if (PARSED.size > 500) PARSED.clear();
  PARSED.set(spec, out);
  return out;
}

/** A custom curve's string form — 'cubic-bezier(0.25, 0.1, 0.25, 1)', rounded to 3 places. */
export function cubicBezierSpec(x1, y1, x2, y2) {
  const r = (v) => Math.round(v * 1000) / 1000;
  return `cubic-bezier(${r(clamp01(x1))}, ${r(y1)}, ${r(clamp01(x2))}, ${r(y2)})`;
}
export const springSpec = (bounce) => `spring(${Math.round(Math.max(0, Math.min(0.9, bounce)) * 100) / 100})`;

/** A custom curve's handles, or null for any other curve. */
export function bezierHandles(spec) {
  const p = parseSpec(spec);
  return p?.kind === 'bezier' ? p.args.slice() : null;
}
export function springBounce(spec) {
  const p = parseSpec(spec);
  return p?.kind === 'spring' ? p.args[0] : null;
}

/**
 * Named curves and their closest cubic-bezier twins (the standard Penner fits, as on
 * easings.net; Ease In/Out here are the quadratic family), to start a custom curve from.
 */
export const BEZIER_EQUIVALENTS = {
  linear: [0, 0, 1, 1],
  'ease-in': [0.11, 0, 0.5, 0],
  'ease-out': [0.5, 1, 0.89, 1],
  'ease-in-out': [0.45, 0, 0.55, 1],
  'sine-in-out': [0.37, 0, 0.63, 1],
  'cubic-in': [0.32, 0, 0.67, 0],
  'cubic-in-out': [0.65, 0, 0.35, 1],
  'cubic-out': [0.33, 1, 0.68, 1],
  'quint-out': [0.22, 1, 0.36, 1],
  'expo-in': [0.7, 0, 0.84, 0],
  'expo-out': [0.16, 1, 0.3, 1],
  'circ-in-out': [0.85, 0, 0.15, 1],
  'back-in': [0.36, 0, 0.66, -0.56],
  'back-out': [0.34, 1.56, 0.64, 1],
  'back-in-out': [0.68, -0.6, 0.32, 1.6]
};
/** The handles of a curve, or of the custom curve nearest to it; null for one that has none (springs, bounces, steps). */
export const bezierNear = (spec) => bezierHandles(spec) || BEZIER_EQUIVALENTS[spec]?.slice() || null;

/** Adds (or replaces) a named curve. `fn` maps [0, 1] to eased progress, with fn(0) = 0 and fn(1) = 1. */
export function registerEasing(name, fn) {
  if (typeof name !== 'string' || !name || typeof fn !== 'function') throw new Error('registerEasing: a name and a curve function are required');
  CURVES.set(name, fn);
  if (!EASING_TYPES.includes(name)) EASING_TYPES.push(name);
}

/** Whether `spec` is a curve: a name, or a valid cubic-bezier / spring / steps string. */
export function isEasing(spec) {
  return CURVES.has(spec) || !!parseSpec(spec);
}

/** The curve for an easing spec — linear for anything unknown. */
export function resolveEasing(spec) {
  return CURVES.get(spec) || parseSpec(spec)?.fn || CURVES.get('linear');
}

/** Eases progress `t` (clamped to [0, 1]) along the curve. */
export function applyEasing(t, easing) {
  return resolveEasing(easing)(clamp01(t));
}

/** `count + 1` points [t, eased] along a curve — for drawing it (the picker's previews). */
export function sampleEasing(spec, count = 48) {
  const fn = resolveEasing(spec);
  return Array.from({ length: count + 1 }, (_, i) => [i / count, fn(i / count)]);
}

// --- FFmpeg ------------------------------------------------------------------------
const num = (v) => Number(v).toFixed(6);
const LEGACY_SPRING_END_N = 1 - Math.exp(-6) * Math.cos(11);

// Every named curve in ffmpeg's expression language, EXACTLY (the same
// formulas as above), as a function of x — an expression for progress 0..1.
const powIn = (n) => (x) => `pow(${x},${n})`;
const powOut = (n) => (x) => `(1-pow(1-${x},${n}))`;
const powInOut = (n) => (x) => `if(lt(${x},0.5),${2 ** (n - 1)}*pow(${x},${n}),1-pow(-2*${x}+2,${n})/2)`;
const bounceOutE = (y) => `if(lt(${y},${num(1 / 2.75)}),7.5625*pow(${y},2),if(lt(${y},${num(2 / 2.75)}),7.5625*pow(${y}-${num(1.5 / 2.75)},2)+0.75,if(lt(${y},${num(2.5 / 2.75)}),7.5625*pow(${y}-${num(2.25 / 2.75)},2)+0.9375,7.5625*pow(${y}-${num(2.625 / 2.75)},2)+0.984375)))`;
const EXACT_EXPR = {
  linear: (x) => x,
  'ease-in': (x) => `(${x})*(${x})`,
  'ease-out': (x) => `(1-(1-(${x}))*(1-(${x})))`,
  'ease-in-out': (x) => `if(lt(${x},0.5),2*(${x})*(${x}),1-pow(-2*(${x})+2,2)/2)`,
  'back-out': (x) => `(1+2.70158*pow((${x})-1,3)+1.70158*pow((${x})-1,2))`,
  spring: (x) => `if(gte(${x},1),1,(1-exp(-6*(${x}))*cos(11*(${x})))/${num(LEGACY_SPRING_END_N)})`,
  'sine-in': (x) => `(1-cos(${x}*PI/2))`,
  'sine-out': (x) => `sin(${x}*PI/2)`,
  'sine-in-out': (x) => `(-(cos(PI*${x})-1)/2)`,
  'cubic-in': powIn(3), 'cubic-out': powOut(3), 'cubic-in-out': powInOut(3),
  'quart-in': powIn(4), 'quart-out': powOut(4), 'quart-in-out': powInOut(4),
  'quint-in': powIn(5), 'quint-out': powOut(5), 'quint-in-out': powInOut(5),
  'expo-in': (x) => `if(lte(${x},0),0,pow(2,10*${x}-10))`,
  'expo-out': (x) => `if(gte(${x},1),1,1-pow(2,-10*${x}))`,
  'expo-in-out': (x) => `if(lte(${x},0),0,if(gte(${x},1),1,if(lt(${x},0.5),pow(2,20*${x}-10)/2,(2-pow(2,-20*${x}+10))/2)))`,
  'circ-in': (x) => `(1-sqrt(max(0,1-${x}*${x})))`,
  'circ-out': (x) => `sqrt(max(0,1-pow(${x}-1,2)))`,
  'circ-in-out': (x) => `if(lt(${x},0.5),(1-sqrt(max(0,1-pow(2*${x},2))))/2,(1+sqrt(max(0,1-pow(2-2*${x},2))))/2)`,
  'back-in': (x) => `(${num(C3)}*pow(${x},3)-${num(C1)}*pow(${x},2))`,
  'back-in-out': (x) => `if(lt(${x},0.5),pow(2*${x},2)*(${num(C2 + 1)}*2*${x}-${num(C2)})/2,(pow(2*${x}-2,2)*(${num(C2 + 1)}*(2*${x}-2)+${num(C2)})+2)/2)`,
  'elastic-in': (x) => `if(lte(${x},0),0,if(gte(${x},1),1,-pow(2,10*${x}-10)*sin((${x}*10-10.75)*${num(C4)})))`,
  'elastic-out': (x) => `if(lte(${x},0),0,if(gte(${x},1),1,pow(2,-10*${x})*sin((${x}*10-0.75)*${num(C4)})+1))`,
  'elastic-in-out': (x) => `if(lte(${x},0),0,if(gte(${x},1),1,if(lt(${x},0.5),-(pow(2,20*${x}-10)*sin((20*${x}-11.125)*${num(C5)}))/2,(pow(2,-20*${x}+10)*sin((20*${x}-11.125)*${num(C5)}))/2+1)))`,
  'bounce-in': (x) => `(1-${bounceOutE(`(1-${x})`)})`,
  'bounce-out': (x) => bounceOutE(x),
  'bounce-in-out': (x) => `if(lt(${x},0.5),(1-${bounceOutE(`(1-2*${x})`)})/2,(1+${bounceOutE(`(2*${x}-1)`)})/2)`,
  'spring-gentle': (x) => springExpr(x, 0.15),
  'spring-bouncy': (x) => springExpr(x, 0.45),
  'spring-wobbly': (x) => springExpr(x, 0.7)
};

function springExpr(x, bounce) {
  const { zeta, omega, wd, end } = springParams(bounce);
  const raw = zeta >= 1
    ? `(1-(1+${num(omega)}*${x})*exp(-${num(omega)}*${x}))`
    : `(1-exp(-${num(zeta * omega)}*${x})*(cos(${num(wd)}*${x})+${num((zeta * omega) / wd)}*sin(${num(wd)}*${x})))`;
  return `if(lte(${x},0),0,if(gte(${x},1),1,${raw}+${num(1 - end)}*pow(${x},4)))`;
}

/**
 * The curve as an ffmpeg expression of progress `p` (an expression in 0..1)
 * — for the parts of the export FFmpeg animates itself (a sound's volume).
 * Every named curve, spring and steps is exact; a custom cubic-bezier (which
 * has no closed form) is followed through 64 straight pieces, the approach
 * of CSS's own linear() easing — well under a 1% difference.
 */
export function easingFfmpegExpression(p, spec) {
  const x = `(${p})`;
  if (EXACT_EXPR[spec]) return EXACT_EXPR[spec](x);
  const parsed = parseSpec(spec);
  if (!parsed) return p;
  if (parsed.kind === 'spring') return springExpr(x, parsed.args[0]);
  if (parsed.kind === 'steps') {
    const [n, at] = parsed.args;
    return at === 'start' ? `if(gte(${x},1),1,min(1,ceil(${x}*${n})/${n}))` : `if(gte(${x},1),1,floor(${x}*${n})/${n})`;
  }
  const pts = sampleEasing(spec, 64);
  const terms = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i]; const [x1, y1] = pts[i + 1];
    const k = (y1 - y0) / (x1 - x0);
    const inside = i === 0 ? `lt(${x},${num(x1)})` : `gte(${x},${num(x0)})*lt(${x},${num(x1)})`;
    terms.push(`${inside}*(${num(y0)}+(${x}-${num(x0)})*${num(k)})`);
  }
  terms.push(`gte(${x},1)`);
  return `(${terms.join('+')})`;
}
