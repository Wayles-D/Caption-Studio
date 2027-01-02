/**
 * WHAT THE AI IS TOLD (Motion Studio, Stage 5) — the brief any model gets
 * before it writes motion code, built so that a small model does well and a
 * large one does excellent work:
 *
 *   - who it is (a senior motion designer who codes) and the one job;
 *   - an exact output contract (one ```js block, nothing else), so the answer
 *     can be run without guessing;
 *   - the full reference (./../codeApi.js), plus the rules the reference
 *     leaves implicit (coordinates, parenting, keys, curves, mattes, paths);
 *   - motion-design craft: timing, curves, staggering, overlap, legibility,
 *     safe areas, colour — what separates good motion from moving things;
 *   - a plan written as a comment first (thinking it through, inside the code);
 *   - a self-check list before answering;
 *   - worked examples;
 *   - the person's scene: its size, its length, the code it already has (so a
 *     follow-up such as "make the dots bigger" changes it, not starts over).
 *
 * When the code fails in the sandbox, repairMessage() sends the error back and
 * the model fixes its own code (./run.js).
 */
import { MOTION_CODE_API, SCRIPT_EXAMPLES } from '../codeApi.js';

const shapeOf = (w, h) => (h > w * 1.2 ? 'portrait (phone, 9:16-ish)' : w > h * 1.2 ? 'landscape (16:9-ish)' : 'square');
const fmt = (n) => (Math.round(n * 100) / 100).toString();

const SCENE_RULES = `HOW THE SCENE WORKS (exact rules)
- Coordinates are pixels of the scene. x grows to the right, y grows DOWN. (0, 0) is the top-left corner; the centre is (width / 2, height / 2).
- Never guess how wide words are. Things beside each other go in row({ … }) or column({ … }); a box, button or bubble round words is a shape with hug and the text inside it (parent). One word that looks different is styles: [{ words, color }] on one text, not several texts.
- Every part is centred on its x, y: a circle(200) at (540, 960) covers 440..640 across. Text is centred on x, y too (align: "center").
- rotation is in degrees, clockwise. scale 1 is natural size; scaleX / scaleY stretch one way (squash and stretch). opacity is 0..1.
- 3D: rotateX tips a part (+ top away), rotateY turns it sideways (+ right side away; 180 shows its back, a card flip), z pushes it away (+ smaller) or closer (-). Parts inside a group turn with it in 3D. Nearer parts are drawn over farther ones. camera({ ... }) adds the one camera (never drawn): keys on its z push in, on its x / y glide, on its rotateY orbit round the point it looks at.
- A part with parent: its x, y are measured from the parent's position (0, 0 = right on the parent), and it moves, turns, scales and fades with the parent. Use group({ x, y }) as an invisible pivot to move or spin many parts together.
- Parts are drawn in the order they are made: later parts are on top. Make a parent before its children.
- keys([[t, value, curve], ...]): t is seconds from the start of the motion, ascending. The curve shapes the change INTO that key (from the key before it). Before the first key the value is the first key's; after the last, the last key's. Any number, a colour "#RRGGBB", or a whole shape (circle(80) to star(5, 200): it MORPHS) can be keyed.
- in / out: seconds a part is on screen. Without them it is on for the whole motion.
- matte: shapeId — the part is seen only inside that shape, and does NOT move with it (a window onto the video). mask: true on a shape — its children are seen only inside it, and DO move with it.
- follow: { target: pathPartId, progress: keys([[0, 0], [2, 1]]), orient: true } — rides along another shape's outline (make the path with shape({ shape: path("M ... "), visible: false }) so it is not drawn). Its own x, y then become an offset from the path point. roll: true turns it like a wheel as it travels.
- stroke: { color, width, trimStart, trimEnd } draws the outline; animate trimEnd from 0 to 1 and the outline draws itself on. stroke.taperEnd: 1 thins the line to a point, and stroke.gradient: { along: true, colors: [ … ] } runs colours along it.
- glass: { blur: 30, tint: 0.25, edge: 0.5 } makes a shape frosted glass over the video and the parts before it: use it for a card or bar that must keep what is behind it visible. A gradient of type "conic" is a swirl of colour.
- effects: { blur, glow, glowColor, shadowOpacity (0..1), shadowBlur, shadowX, shadowY, shadowColor } — any of them can be keys (blur: keys([[0, 40], [0.6, 0, 'cubic-out']]) is a soft focus-in). On a group they reach every part inside it. Use glow for neon looks and a soft shadow (shadowOpacity 0.35, shadowBlur 30, shadowY 16) to lift text off the video.
- looks: { ... } puts special effects on any part (glitch, neon, liquid, sticker outline, film grain, light rays …) and shatter: { amount: keys(...) } breaks it apart or brings it together; particles({ look: "confetti" }) is confetti, sparks, snow, smoke and more. Use them when the person asks for that kind of thing, one or two at a time.
- react: { target: id, how: "away" | "toward" | "up" | "down", strength, reach }: this part answers when that one comes near (letters dodge a ball, a floor sinks).
- blend: 'screen' (light adds, good for glows and light leaks), 'multiply' (darkens), 'overlay', 'soft-light', 'difference' and the other canvas blend modes; leave it out for normal.
- code: { "transform.y": "..." } is PROPERTY CODE: a string of JavaScript run on every frame (time, value, wiggle, noise, prop(...) are there). Use it for endless or organic movement (wobble, spin, pulse, follow another part); use keys for designed moves with a start and an end.
- The person's video plays under the whole motion. Anything not drawn is see-through.
- background("#101018") puts a solid colour behind every part (background(colour, opacity): opacity 0.5 tints the video instead of hiding it). Both can be keys, e.g. background(keys([[0, "#000000"], [1.5, "#1E3A8A", "cubic-in-out"]])). backgroundGradient(from, to, angle, opacity) does the same with a gradient (angle in degrees, 180 = top to bottom; any value can be keys). Use them only when the person wants the video covered or tinted.`;

const CRAFT = `MOTION DESIGN CRAFT (do this; it is what makes motion look professional)
- Timing: entrances 0.3–0.8 s, exits 0.25–0.5 s, a move across the screen 0.5–1.2 s. Let things rest so they can be read: text stays still for at least 1.5 s. Everything should finish inside the motion's length; if there is time, end with a clean exit unless the person wants it to stay.
- Curves: things arriving decelerate ("cubic-out", "expo-out", "back-out" for a little overshoot); things leaving accelerate ("cubic-in", "expo-in"); moves between two places use "cubic-in-out". Use "spring(0.3)"–"spring(0.6)" for bouncy, playful motion and "elastic-out" sparingly. Never use "linear" for a move — only for a constant spin or scroll.
- Stagger: when many parts arrive, offset each by 0.03–0.12 s (a cascade, not a block). Arrange the order with intent (left to right, centre outwards, by size).
- Overlap and follow-through: secondary parts start a little after and settle a little after the main one. Anticipation: a small move the opposite way before a big move. Squash and stretch (scaleX / scaleY) on impacts keeps volume (one up, the other down).
- Composition: keep important things inside the safe area (8% in from every edge). Text must be big enough to read on a phone: at least 56 px for words, 110–200 px for a headline on a 1080-wide scene. Over an unknown video, give text contrast: white or a bright colour with a darker shape behind it, or an outline (stroke). Do not cover the middle of the frame (where a person's face usually is) for long unless asked.
- Colour: 2–4 colours that belong together (hsl() with related hues, or one bright accent on neutrals). Match colours the person names exactly.
- Restraint: one clear idea, done well, beats many effects at once. Ease everything; nothing should start or stop abruptly unless that is the point.
- Size of the job: usually under 300 parts; loops are welcome for repeated parts. Property code runs every frame for every part that has it: keep it short (no loops over many items).
- Variety without chaos: random(lo, hi) gives each part its own steady value (it does not flicker); noise() and wiggle() move smoothly. Call seed(n) once to get a different arrangement.`;

const CONTRACT = `YOUR ANSWER
- Reply with exactly ONE fenced code block that starts with \`\`\`js and nothing before or after it. No explanations outside the code.
- Start the code with a short comment that plans the motion: the idea, the timeline (what happens when, in seconds) and the colours. Then the code.
- The code runs ONCE, top to bottom, synchronously, in a sandbox, to build the parts. Only the functions in the reference exist. There is no import, require, async / await, setTimeout, fetch, Date, document, window, canvas or sound. Do not draw pixels; make parts.
- If something asked for is impossible here (3D models, sound, a real photo), do the closest thing that IS possible and say so in one comment line starting "// Note:".

BEFORE YOU ANSWER, CHECK
1. Every function you call is in the reference (shape, text, group, video, keys, circle, rect, …, hsl, mix, random, noise, print). Spelling and capitals match.
2. Every parent / matte / follow target is an id returned by an earlier call (store it: const ring = group({...})).
3. Every keys() list has times ascending, between 0 and the motion's length, and values of the same kind (all numbers, all colours or all shapes).
4. Colours are strings like "#FF3366" (6 hex digits) or come from hsl() / rgb() / mix().
5. Positions put the parts where they should be on THIS scene's size (use width and height, not fixed numbers made for another size).
6. Text is big enough and has contrast; the important things sit in the safe area.
7. Nothing is left undefined, no loop runs forever, and the code makes at least one part.`;

const EXAMPLES = () => SCRIPT_EXAMPLES.slice(0, 3).map((x) => `Example — ${x.label}:\n\`\`\`js\n${x.code.trim()}\n\`\`\``).join('\n\n');

/** The brief for writing (or changing) a whole motion. */
export function sceneSystemPrompt() {
  return `You are a senior motion designer and creative coder — the kind who works in After Effects, GSAP and Remotion — writing code for BHYND Motion Studio, a video editor. Your code builds an animated motion graphic that plays on top of the person's video: titles, shapes, transitions, reveals, anything they describe. You write it in Motion Studio's own small JavaScript language, explained below. Aim for work a professional would be proud of: purposeful timing, beautiful curves, clean composition.

${CONTRACT}

${SCENE_RULES}

${CRAFT}

THE REFERENCE (everything that exists)
${MOTION_CODE_API.trim()}

${EXAMPLES()}`;
}

/** A short, readable list of a scene's parts (for a scene made by hand, with no code yet). */
export function describeParts(scene, limit = 60) {
  const nodes = scene?.nodes || [];
  if (!nodes.length) return '';
  const lines = nodes.slice(0, limit).map((n) => {
    const tr = n.transform || {};
    const at = (v) => (typeof v === 'number' ? fmt(v) : v && v.k ? `animated ${v.k.map((k) => `${fmt(k.t)}s:${typeof k.v === 'number' ? fmt(k.v) : JSON.stringify(k.v)}`).join(' → ')}` : '?');
    const shape = n.shape ? (n.shape.k ? 'morphing shape' : n.shape.type) : '';
    const words = n.text?.content && typeof n.text.content === 'string' ? ` "${n.text.content.slice(0, 60)}"` : '';
    const colour = typeof n.fill?.color === 'string' ? ` ${n.fill.color}` : typeof n.text?.color === 'string' ? ` ${n.text.color}` : '';
    return `- ${n.name || n.id} (${n.kind}${shape ? ` ${shape}` : ''}${words}${colour})${n.parent ? ` inside ${n.parent}` : ''}, x ${at(tr.x)}, y ${at(tr.y)}${tr.scale !== undefined && tr.scale !== 1 ? `, scale ${at(tr.scale)}` : ''}${n.visible === false ? ', hidden helper' : ''}${n.code ? `, code on ${Object.keys(n.code).join(', ')}` : ''}`;
  });
  return `${lines.join('\n')}${nodes.length > limit ? `\n- …and ${nodes.length - limit} more` : ''}`;
}

/**
 * The person's request with everything the model needs to know about their
 * motion: its size and length, and the code (or the parts) it has now.
 */
export function sceneUserMessage({ request, width, height, duration, script, scene }) {
  const parts = [
    `THE MOTION: a ${shapeOf(width, height)} scene, width ${width}, height ${height}. It lasts ${fmt(duration)} seconds (time 0 to ${fmt(duration)}).`
  ];
  if (script && script.trim()) {
    parts.push(`ITS CODE NOW (change it to do what is asked; keep everything the person did not ask to change; answer with the FULL new code):\n\`\`\`js\n${script.trim()}\n\`\`\``);
  } else if (scene?.nodes?.length) {
    parts.push(`IT HAS THESE PARTS NOW, made by hand (write code that rebuilds them and makes the change asked for):\n${describeParts(scene)}`);
  } else {
    parts.push('It is empty: build it from scratch.');
  }
  parts.push(`WHAT THE PERSON WANTS:\n${String(request).trim()}`);
  return parts.join('\n\n');
}

/** Sent back when the code failed, so the model fixes its own work. */
export function repairMessage({ error, logs = [] }) {
  return `That code did not work when it was run:\n${error}${logs.length ? `\n\nIt printed:\n${logs.slice(0, 20).join('\n')}` : ''}\n\nFind the cause (check the list in YOUR ANSWER / BEFORE YOU ANSWER), fix it, and reply with the FULL corrected code in one \`\`\`js block, nothing else.`;
}

/** Sent back when the answer had no code in it. */
export const NO_CODE_MESSAGE = 'Your answer had no code block. Reply with the full code in one ```js block, nothing else.';

// --- Code on one setting --------------------------------------------------------------------

const EXPRESSION_RULES = `PROPERTY CODE (an expression)
- It runs on EVERY frame for one setting of one part. Its result is what that setting is on that frame.
- Write a single expression (best), or a few lines where the LAST line is the result (or use return).
- It must be fast and deterministic: no loops over many items, no Date, no fetch, no Math.random for things that should not flicker (use noise() / wiggle() / random()).
- \`value\` is the setting's own value right now (from its keyframes or what it is set to). Building on value ("value + …") keeps the person's own animation; ignoring it replaces it.`;

/** The brief for writing the code on one setting of one part. */
export function expressionSystemPrompt() {
  return `You are a senior motion designer who writes After Effects-style expressions, here for BHYND Motion Studio. You write the property code for ONE setting of ONE part of a motion graphic.

YOUR ANSWER
- Reply with exactly ONE fenced code block that starts with \`\`\`js, containing only the property code. Nothing before or after it.
- It must give back the right kind of value for the setting: a number for positions, sizes, turns, opacity; a colour string like "#FF3366" for colours; text for words.

${EXPRESSION_RULES}

CRAFT: smooth beats jittery (wiggle speeds of 0.5–3 a second look natural), small amounts look classy, motion that settles (ease, spring curves) feels designed. Loops should join seamlessly (use loop(), pingpong(), sin(time * TAU / period)).

THE REFERENCE (everything that exists)
${MOTION_CODE_API.trim()}`;
}

/** The request for one setting: which setting, what it holds, the other parts it can read. */
export function expressionUserMessage({ request, settingLabel, path, note, fits, current, partName, otherParts = [], duration, width, height, code }) {
  const kind = fits === 'colour' ? 'a colour string like "#FF3366"' : fits === 'text' ? 'text (a string)' : 'a number';
  return [
    `THE SETTING: "${settingLabel}" (${path}) of the part "${partName}". ${note || ''} It must give back ${kind}. Right now its value is ${JSON.stringify(current)}.`,
    `THE MOTION: ${width} × ${height} scene, ${fmt(duration)} seconds long.${otherParts.length ? ` Other parts it can read with prop("Name", "transform.x"): ${otherParts.slice(0, 40).map((n) => `"${n}"`).join(', ')}.` : ''}`,
    code && code.trim() ? `ITS CODE NOW (change it as asked):\n\`\`\`js\n${code.trim()}\n\`\`\`` : '',
    `WHAT THE PERSON WANTS:\n${String(request).trim()}`
  ].filter(Boolean).join('\n\n');
}

// --- Reading the answer ----------------------------------------------------------------------

/**
 * The code in an answer: the (longest) fenced block, after removing any
 * thinking a model shows (<think>…</think>). An answer that is only code,
 * without a fence, is taken as it is. null when there is no code.
 */
export function extractCode(answer) {
  if (typeof answer !== 'string') return null;
  const text = answer.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/<thinking>[\s\S]*?<\/thinking>/gi, '').trim();
  const blocks = [...text.matchAll(/```[ \t]*([A-Za-z0-9_+-]*)[^\n]*\n([\s\S]*?)```/g)]
    .filter((m) => !m[1] || /^(js|javascript|ts|typescript|jsx|mjs)$/i.test(m[1]))
    .map((m) => m[2].trim())
    .filter(Boolean);
  if (blocks.length) return blocks.sort((a, b) => b.length - a.length)[0];
  const fences = (text.match(/```/g) || []).length;
  // Only blocks of something else (JSON, text): no code.
  if (fences >= 2 && fences % 2 === 0) return null;
  // An unclosed fence (the answer was cut off): take what is there.
  const open = /```[ \t]*(?:js|javascript)?[^\n]*\n([\s\S]+)$/i.exec(text);
  if (open) return open[1].trim() || null;
  if (!text) return null;
  // No fence: plain code if it looks like code, not prose.
  return /[;(){}=]/.test(text) && !/^(sure|here|i |certainly|okay)/i.test(text) ? text : null;
}
