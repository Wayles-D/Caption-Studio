/**
 * WHAT MOTION CODE CAN USE (Motion Studio, Stage 4) — one reference, in plain
 * words, for three readers: the panel's "Code help", docs/motion-code-api.md,
 * and (Stage 5) the brief an AI is given before it writes motion code. Keep
 * it in step with ./code.js: everything listed here exists there, and
 * backend/test_motion_code.js runs every example.
 */

export const MOTION_CODE_API = `MOTION CODE — what you can write

Code runs in a safe sandbox. It cannot reach the internet, files, the page or the clock, and the same code always gives the same result, in the preview and in the exported video. Code that runs too long (a loop that never ends) is stopped.

PROPERTY CODE (an expression on one setting of one part)
Runs on every frame. Its last line is the answer that gets drawn.
  value       the setting's own value at this moment (from its keyframes, or what it is set to)
  time        seconds since this motion began
  duration    how long this motion lasts, in seconds
  width, height   the size of the scene (1080 wide)
  index       this part's place in the list of parts (0, 1, 2 …)
  part        this part's name
  prop(name, setting, at?)   another part's setting, e.g. prop("Ball", "transform.x"), or how big it is now: prop("Title", "size.w"), "size.h"; "at" is a time (default: now)

  Settings: transform.x  transform.y  transform.scale  transform.scaleX  transform.scaleY  transform.rotation (degrees)
            transform.rotateX  transform.rotateY (3D tilts, degrees)  transform.z (depth, + away)  camera.perspective (0–100)
            transform.opacity (0–1)  transform.skewX  fill.color  stroke.color  stroke.width
            stroke.trimStart  stroke.trimEnd (0–1)  text.content  text.size  text.color  text.tracking (letter spacing, share of the size: 0.1 = 10%)
            text.lineHeight (times the size, 1.2 default; lines come from a line break in the words)  follow.progress (0–1)  shape
            text.bend (degrees of curve)  onPath.start (0–1)  onPath.offset  hug.padX  hug.padY  flow.gap
            stroke.taperStart  stroke.taperEnd  glass.blur  glass.tint  glass.edge
            effects.blur  effects.glow  effects.shadowOpacity (0–1)  effects.shadowBlur  effects.shadowX  effects.shadowY
            effects.shadowColor  effects.glowColor
            looks.glitch  looks.liquid  looks.ripple  looks.neon  looks.rays  looks.grain  looks.lines  looks.dissolve  looks.white  looks.flutter (0–1)
            looks.split  looks.pixels  looks.dots  looks.outline (pixels)  shatter.amount (0 whole – 1 gone)
  A number setting must get a number; a colour setting a colour like "#FF3366"; text gets text.

SCENE CODE (builds the parts, run once when you press Run)
  shape({ ... })   text({ ... })   group({ ... })   video({ ... })   camera({ ... })   particles({ ... })   solid({ ... })   each returns the part's id
  Settings you can give any part:
    name, parent (an id from earlier), in, out (seconds it is on screen)
    x, y, scale, scaleX, scaleY, rotation, opacity, anchorX, anchorY, skewX
    rotateX (+ tips the top away), rotateY (+ swings the right side away), z (depth: + away, smaller; - closer)
    color (a shape's fill, or a text's colour)
    fill: { color } or, for a gradient inside a shape,
           fill: { gradient: { type: "linear", angle: 90, colors: ["#1E3CFF", "#FFC7A1", "#FF4A1C"] } } (2 to 6 colours;
           angle 0 left to right, 90 top to bottom) or type: "radial" (from the middle out; cx, cy 0 to 1 move the middle,
           radius 0.5 reaches the edge), or type: "conic" (a swirl round cx, cy; angle turns it, turns: 1 to 8 repeats its
           colours; keys on the whole gradient make it spin). fade: true melts it to nothing at its end: a circle filled so is a soft light.
    stroke: { color, width, trimStart, trimEnd, trimOffset, taperStart, taperEnd }   taper: 0 to 1 of the line thins to a point at
             that end. gradient: { along: true, colors: [ … ] } in place of color runs the colours along the line;
             without along it lies across the shape like a fill's
    glass: { blur: 28, tint: 0.25, edge: 0.5 }   a shape that softens what is behind it, the video too: tint is how much of its
             fill lies over that, edge the light on its rim (all can be keys)
    mask: true (its shape cuts out its children)   matte: id (seen only inside that part)
    effects: { blur, glow, glowColor, shadowOpacity, shadowBlur, shadowX, shadowY, shadowColor }   (all can be keys)
    looks: { duotone, glitch, liquid, ripple, neon, rays, grain, lines, dissolve, white, flutter (0 to 1), split, pixels, dots, outline (pixels),
             duoDark, duoLight (the two colours of duotone), neonColor, outlineColor, dissolveColor, rippleSize }   special effects, any together, strengths can be keys
    shatter: { amount: keys([[2, 0], [3.2, 1, "cubic-in"]]), style: "shards" | "squares" | "dust", pieces, power, gravity, spin }
             amount 0 is whole, 1 is flown apart and gone; run it 1 to 0 and the pieces come together. Works on groups too.
    blend: "multiply" | "screen" | "overlay" | "soft-light" | "difference" | … (how it mixes with what is under it)
    textAnim: { in: { style: "rise", by: "letter" | "word", order: "start" | "middle" | "random", start, each, gap }, out: { … } }
             text only, letters or words one after another; styles: fade rise drop slide pop spin blur type
             in also takes color (what each piece arrives in, before its own colour) and grow: true (the line is only as long
             as what has arrived, so it stays centred while words come)
    styles: [{ words: "free", color: "#FF3366" }]   text only, words that look different. Each can have color or gradient,
             font, weight, italic, size (times the text's), nth (only the 2nd "free"), marker: { color, kind: "highlight" | "underline",
             start, each } (a marker pen; with start it is drawn then, without it comes with its words)
    moves: [{ words: "long", kind: "stretch", start: 1, each: 0.8 }]   text only, what one word does: stretch (times: 8, letter: 1),
             slice (color, stay: true), turn (to: "new", color), wave, float, shake, beat, colours; words "*" is all of them;
             said: true starts it when a voice says the word
    bend: 90   text only, bends the line into an arc, in degrees (minus hangs down; can be keys)
    gradient: { type: "linear", angle: 0, colors: [ … ] }   text only, across all its words
    onPath: { target: id, start: 0.5, offset: -20 }   text only, written along a shape's outline: start is where its middle
             (align: "center") or its left end (align: "left") sits, 0 to 1, keys make it travel; offset + lifts it above the line; give it x: 0, y: 0
    hug: { padX: 40, padY: 24, minW, minH }   a rect or ellipse as big as the parts inside it (or hug: { target: id } as another part)
    repeat: { count, layout: "line" | "circle" | "grid", x, y, radius, rotate, scale, fade, delay }   copies   motionBlur: true
    follow: { target: id, progress, orient: true }   roll: true
    code: { "transform.y": "value + sin(time * 4) * 40" }   property code, as above
  row({ x, y, gap: 24, align: "center", cross: "middle" })   column({ … })   a group that places its parts by their real size;
             align "start" | "center" | "end" is the end that stays put, cross how they line up the other way ("start" "middle" "end").
             A part's x, y move it from its place (leave them 0). A part with in: 2 makes room for itself when it comes.
             Use these for anything beside text: never guess how wide words are.
  Shapes:  circle(size)  ellipse(w, h)  rect(w, h, corner)  star(points, size, inner)
           polygon(sides, size)  line(x1, y1, x2, y2)  path("M0,0 L100,0 …")  letter("A", size, font)
           icon("Heart", size)  an icon from the library (Lucide names: "Rocket", "MousePointer2", "Clock" …), drawn as an
           outline: give it stroke: { color, width } (width about size / 12), not a fill.
  Text:    text({ text: "Hello", size: 96, weight: 700, font: "Poppins", align: "center", color: "#FFFFFF" })
  Video:   video({ x: width / 2, y: height / 2, w: width, h: height }) shows the video, playing.
  Particles: particles({ look: "confetti", x, y, start: 0.5 }) throws out many small pieces. Looks: confetti, sparks, fireworks,
           snow, rain, smoke, embers, dust, stars, hearts, bubbles, trail. Change any of: colors (up to 6), shape ("paper" "dot" "soft"
           "streak" "star" "heart" "bubble" "square"), mode ("burst" all at once, or "stream"), count (how many, or how many a second),
           every (a burst again every n seconds), until, already (in full flow from the start), life, size, sizeEnd (times), speed,
           angle (-90 up), spread, gravity, drag, wander, spin, areaW, areaH (where they start), twinkle, leave (they stay behind as it moves).
           These are plain values, not keys. Do not build confetti from many shapes: use this.
  Real 3D: solid({ text: "HELLO", size: 220 }) words with thickness, light and shadow; solid({ shape: "donut" }) a solid shape: ball,
           box, donut, coin, cone, gem, pill, star, heart, ring; solid({ type: "phone" }) or "laptop" with a picture on its screen, and
           solid({ type: "picture" }) a logo cut out and given thickness (choose the picture in its settings afterwards).
           Settings: size (pixels), look ("glossy" "matte" "metal" "glass" "glow"), color (front), side (side colour), depth (thickness, % of the
           size), edge (rounding 0–12), turn, tilt, roll (degrees), light (where the light is, degrees), open (laptop, degrees), font, weight, tracking (%).
           enter: "spin" "door" "grow" "tumble" "thick", or letter by letter "stand" "flip" "pop"; enterTime (seconds, from the part's in);
           stay: "still" "spin" "swing" "float" "tumble"; pace (seconds a round); sway (degrees); leave (as enter), leaveTime.
           size, turn, tilt, roll, open, light, depth and the colours can be keys: solid({ text: "GO", turn: keys([[0, -180], [1, 0, "cubic-out"]]) }).
           Do not build thickness from many copies of a text: use this.
  Camera:  camera({ x, y, z, rotateX, rotateY, rotation, perspective }) — one per motion, never drawn: it looks at
           (x, y); z pushes it in (+ closer); rotateX / rotateY / rotation tilt, turn and roll it round that point;
           perspective 0 (flat) to 100 (wide lens). Any of them can be keys: a camera that glides or pushes in.
           To see it only inside a shape: video({ ..., matte: shapeId }) — the shape cuts it out, and the video stays still while the shape moves.
           (A shape with mask: true cuts out its children instead, and they move with it.)
  Background: background("#101018") puts a colour behind every part; background("#000000", 0.5) at half opacity.
           Both can be keys: background(keys([[0, "#000000"], [2, "#1E3A8A"]])). Without it the video shows behind.
           backgroundGradient("#0F172A", "#7C3AED", 135) a gradient from one colour to another; the angle in
           degrees (180 = top to bottom, 90 = left to right); every value can be keys; a 4th value is the opacity.
  Animate any setting with keys:   y: keys([[0, 1200], [0.6, 960, "back-out"]])   — [time, value, curve]
  Positions: x 0 is the left edge, y 0 the top; the middle is (width / 2, height / 2).
  print(…) writes a line under the code, to check values.

HELPERS (both kinds of code)
  sin cos tan atan2 sqrt abs min max floor ceil round pow exp log sign hypot PI TAU
  clamp(v, lo, hi)   lerp(a, b, p)   radians(deg)   degrees(rad)
  linear(t, t0, t1, v0, v1)   a straight change from v0 to v1 while t goes t0 → t1
  ease(t, t0, t1, v0, v1, curve)   the same with a curve: "cubic-in-out", "back-out", "elastic-out", "spring(0.4)", "steps(4)", "cubic-bezier(0.2, 0.8, 0.2, 1)"
  wiggle(speed, amount)   value plus a smooth random wander (speed: times a second)
  noise(x) noise(x, y)    smooth random −1…1
  random(lo, hi)          a random number that stays the same every frame (random() is 0–1; add a third value to get a different one)
  Math.random()           changes every frame, but the same frame always gets the same number
  seed(n)                 a different set of random numbers
  loud()                  how loud the voice is now, 0 (silent) to 1 (its loudest); loud(time - 0.2) a moment ago.
                          Without a voice: the music, else the video's own sound
  loop(period)            time going 0 → period, over and over;  pingpong(period) goes there and back
  hsl(hue, sat, light)  rgb(r, g, b)  mix(colourA, colourB, p)   colours
`;

/** Ready-made property code, for the "Examples" list beside a setting. */
export const EXPRESSION_EXAMPLES = [
  { id: 'wiggle', label: 'Wander about', code: 'wiggle(2, 30)', fits: 'number' },
  { id: 'bob', label: 'Bob up and down', code: 'value + sin(time * 4) * 40', fits: 'number' },
  { id: 'spin', label: 'Keep turning', code: 'value + time * 90', fits: 'number' },
  { id: 'loud', label: 'Move with the voice', code: 'value * (1 + loud() * 0.5)', fits: 'number' },
  { id: 'pulse', label: 'Pulse', code: 'value * (1 + sin(time * 6) * 0.08)', fits: 'number' },
  { id: 'blink', label: 'Blink', code: 'floor(time * 2) % 2 ? 0 : value', fits: 'number' },
  { id: 'follow', label: 'Follow another part, late', code: 'prop("Circle", "transform.x", time - 0.2)', fits: 'number' },
  { id: 'rainbow', label: 'Cycle colours', code: 'hsl(time * 90, 80, 60)', fits: 'colour' },
  { id: 'fade-colour', label: 'Fade to a colour', code: 'ease(time, 0, duration, value, "#FF3366")', fits: 'colour' },
  { id: 'count', label: 'Count up', code: 'String(round(ease(time, 0, 2, 0, 100, "cubic-out")))', fits: 'text' }
];

/** Ready-made scene code, for the "Write it in code" start. */
export const SCRIPT_EXAMPLES = [
  {
    id: 'orbit',
    label: 'Orbiting dots',
    code: `// Twelve dots in a ring that grows in, turns and wanders.
const count = 12;
const ring = group({ name: 'Ring', x: width / 2, y: height / 2,
  scale: keys([[0, 0], [0.8, 1, 'back-out']]),
  code: { 'transform.rotation': 'time * 40' } });

for (let i = 0; i < count; i++) {
  const angle = (i / count) * TAU;
  shape({
    name: 'Dot ' + (i + 1),
    parent: ring,
    shape: circle(56),
    color: hsl(i * (360 / count), 85, 62),
    x: cos(angle) * 320,
    y: sin(angle) * 320,
    code: { 'transform.scale': 'value + wiggle(1.5, 0.25)' }
  });
}
`
  },
  {
    id: 'title',
    label: 'Letters drop in',
    code: `// Each letter drops in a little after the one before.
const word = 'MOTION';
const size = 150;
const gap = size * 0.72;
const left = width / 2 - ((word.length - 1) * gap) / 2;

for (let i = 0; i < word.length; i++) {
  const start = i * 0.08;
  text({
    name: 'Letter ' + word[i],
    text: word[i],
    size: size,
    weight: 800,
    color: '#FFFFFF',
    x: left + i * gap,
    y: keys([[start, height / 2 - 500], [start + 0.6, height / 2, 'back-out']]),
    opacity: keys([[start, 0], [start + 0.25, 1]])
  });
}
`
  },
  {
    id: 'window',
    label: 'A window onto the video',
    code: `// A circle opens, the video plays inside it, then it fills the screen.
const hole = shape({
  name: 'Window',
  shape: circle(520),
  color: '#FFFFFF',
  x: width / 2,
  y: height / 2,
  scale: keys([[0, 0], [0.7, 1, 'back-out'], [2.2, 1], [3, 5, 'cubic-in-out']])
});
video({ name: 'Video', matte: hole, x: width / 2, y: height / 2, w: width, h: height });
`
  },
  {
    id: 'chat',
    label: 'Chat that fits its words',
    code: `// Each bubble is as big as its message, and pushes the others along as it comes.
const chat = column({ name: 'Chat', x: width / 2, y: height / 2, gap: 26 });
const lines = ['Can you make this?', 'Yes', 'When do you need it by?'];

lines.forEach((line, i) => {
  const start = 0.2 + i * 0.7;
  const mine = i % 2 === 1;
  const bubble = shape({ parent: chat, name: 'Bubble ' + (i + 1), shape: rect(10, 10, 40), color: mine ? '#0F172A' : '#FFFFFF',
    hug: { padX: 44, padY: 26 }, in: start,
    scale: keys([[start, 0.6], [start + 0.4, 1, 'back-out']]), opacity: keys([[start, 0], [start + 0.2, 1]]) });
  text({ parent: bubble, text: line, size: 60, weight: 500, color: mine ? '#FFFFFF' : '#0F172A' });
});
`
  },
  {
    id: 'styled',
    label: 'Words with a marker',
    code: `// One line that grows from the middle, with words that look different.
text({
  name: 'Line', x: width / 2, y: height / 2 - 160, size: 92,
  text: 'Made by hand,\\nin one evening',
  styles: [
    { words: 'by hand', marker: { color: '#FF5A36' } },
    { words: 'one evening', gradient: { type: 'linear', angle: 0, colors: ['#22D3EE', '#A3E635'] } }
  ],
  textAnim: { in: { by: 'word', style: 'blur', start: 0.2, gap: 0.2, each: 0.4, grow: true } }
});
const road = shape({ name: 'Road', x: width / 2, y: height / 2 + 260, stroke: { color: '#111827', width: 110 },
  shape: path('M-620,60 C-300,-260 -160,-200 0,0 C160,200 340,260 620,-60') });
text({ name: 'On the road', x: 0, y: 0, size: 54, align: 'left', text: 'words can take the long way round',
  onPath: { target: road, start: keys([[0.6, -0.8], [3, 0.12, 'cubic-out']]), offset: -18 } });
`
  }
];
