# Motion code reference

Generated from `shared/motionStudio/codeApi.js` (the same text the Motion Studio panel shows under "What code can use", and the brief an AI gets in Stage 5). Change it there, then regenerate this file.

```text
MOTION CODE — what you can write

Code runs in a safe sandbox. It cannot reach the internet, files, the page or the clock, and the same code always gives the same result, in the preview and in the exported video. Code that runs too long (a loop that never ends) is stopped.

PROPERTY CODE (an expression on one setting of one part)
Runs on every frame. Its last line is the answer that gets drawn.
  value       the setting's own value at this moment (from its keyframes, or what it is set to)
  time        seconds since this motion began
  duration    how long this motion lasts, in seconds
  width, height   the size of the scene (1080 wide)
  index       this part's place in the list of parts (0, 1, 2 …)
  part        this part's name
  prop(name, setting, at?)   another part's setting, e.g. prop("Ball", "transform.x"); "at" is a time (default: now)

  Settings: transform.x  transform.y  transform.scale  transform.scaleX  transform.scaleY  transform.rotation (degrees)
            transform.opacity (0–1)  transform.skewX  fill.color  stroke.color  stroke.width
            stroke.trimStart  stroke.trimEnd (0–1)  text.content  text.size  text.color  follow.progress (0–1)  shape
            effects.blur  effects.glow  effects.shadowOpacity (0–1)  effects.shadowBlur  effects.shadowX  effects.shadowY
            effects.shadowColor  effects.glowColor
  A number setting must get a number; a colour setting a colour like "#FF3366"; text gets text.

SCENE CODE (builds the parts, run once when you press Run)
  shape({ ... })   text({ ... })   group({ ... })   video({ ... })   each returns the part's id
  Settings you can give any part:
    name, parent (an id from earlier), in, out (seconds it is on screen)
    x, y, scale, scaleX, scaleY, rotation, opacity, anchorX, anchorY, skewX
    color (a shape's fill, or a text's colour)
    fill: { color }   stroke: { color, width, trimStart, trimEnd, trimOffset }
    mask: true (its shape cuts out its children)   matte: id (seen only inside that part)
    effects: { blur, glow, glowColor, shadowOpacity, shadowBlur, shadowX, shadowY, shadowColor }   (all can be keys)
    blend: "multiply" | "screen" | "overlay" | "soft-light" | "difference" | … (how it mixes with what is under it)
    follow: { target: id, progress, orient: true }   roll: true
    code: { "transform.y": "value + sin(time * 4) * 40" }   property code, as above
  Shapes:  circle(size)  ellipse(w, h)  rect(w, h, corner)  star(points, size, inner)
           polygon(sides, size)  line(x1, y1, x2, y2)  path("M0,0 L100,0 …")  letter("A", size, font)
  Text:    text({ text: "Hello", size: 96, weight: 700, font: "Poppins", align: "center", color: "#FFFFFF" })
  Video:   video({ x: width / 2, y: height / 2, w: width, h: height }) shows the video, playing.
           To see it only inside a shape: video({ ..., matte: shapeId }) — the shape cuts it out, and the video stays still while the shape moves.
  Background: background("#101018") puts a colour behind every part; background("#000000", 0.5) at half opacity.
           Both can be keys: background(keys([[0, "#000000"], [2, "#1E3A8A"]])). Without it the video shows behind.
           backgroundGradient("#0F172A", "#7C3AED", 135) a gradient from one colour to another; the angle in
           degrees (180 = top to bottom, 90 = left to right); every value can be keys; a 4th value is the opacity.
           (A shape with mask: true cuts out its children instead, and they move with it.)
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
  loop(period)            time going 0 → period, over and over;  pingpong(period) goes there and back
  hsl(hue, sat, light)  rgb(r, g, b)  mix(colourA, colourB, p)   colours

```

## Property code examples

| Example | Code | For |
|---|---|---|
| Wander about | `wiggle(2, 30)` | number |
| Bob up and down | `value + sin(time * 4) * 40` | number |
| Keep turning | `value + time * 90` | number |
| Pulse | `value * (1 + sin(time * 6) * 0.08)` | number |
| Blink | `floor(time * 2) % 2 ? 0 : value` | number |
| Follow another part, late | `prop("Circle", "transform.x", time - 0.2)` | number |
| Cycle colours | `hsl(time * 90, 80, 60)` | colour |
| Fade to a colour | `ease(time, 0, duration, value, "#FF3366")` | colour |
| Count up | `String(round(ease(time, 0, 2, 0, 100, "cubic-out")))` | text |

## Scene code examples

### Orbiting dots

```js
// Twelve dots in a ring that grows in, turns and wanders.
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
```

### Letters drop in

```js
// Each letter drops in a little after the one before.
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
```

### A window onto the video

```js
// A circle opens, the video plays inside it, then it fills the screen.
const hole = shape({
  name: 'Window',
  shape: circle(520),
  color: '#FFFFFF',
  x: width / 2,
  y: height / 2,
  scale: keys([[0, 0], [0.7, 1, 'back-out'], [2.2, 1], [3, 5, 'cubic-in-out']])
});
video({ name: 'Video', matte: hole, x: width / 2, y: height / 2, w: width, h: height });
```
