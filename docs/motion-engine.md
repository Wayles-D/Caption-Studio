# The motion engine (V2, V2.9.31)

One shared engine moves everything in BHYND: captions, single words, letters, free text, pictures, shapes and graphics. The same code runs in the live preview and in the export, so what you see is what renders.

## What was added

| Area | Before | Now |
|---|---|---|
| Ready-made moves | 26 | **60**: 25 entrances, 14 exits, 10 emphases, 11 loops |
| Ways a move can change an object | fade, size, position, turn, 3D tilt, blur | the same, **plus stretch (across / up-down) and skew**, so squash-and-stretch, jelly and whip moves are possible |
| Easing curves | 6 | **35 named curves**, plus a custom curve you drag, springs set by "bounce", and steps |
| Graphics (lower third, tag…) | their own fixed way in/out only | **the full motion gallery**, like pictures and shapes |
| Emphasis on objects | none | a one-off move (Tada, Heartbeat, Rubber Band…) that plays **N seconds after** the object appears |
| Caption motion styles | 14 | **20**: Center Out, Random Pop, Slam, Elastic, Whip, Jelly |
| Caption exits / loops | 5 / 4 | **8 / 8**: Zoom Out, Drop Away, Whip Out; Wiggle, Bob, Breathe, Jiggle |
| Word cascades | one after another, left to right | from the **start, end, centre, edges or a random order**, with the spacing eased (GSAP's stagger model) |
| Sound volume keyframes | 6 curves in the export | **every curve**, exact in FFmpeg |

### New moves

- **Entrances:** Zoom In, Zoom Down, Stretch In, Unfold, Skew In, Spin In, Whip Left, Whip Right, Squash In, Roll In
- **Exits:** Zoom Out, Zoom Past, Spin Out, Slide Out (up / down / left / right), Whip Out, Squeeze Out
- **Emphasis:** Wobble, Jello, Rubber Band, Tada, Heartbeat, Swing, Head Shake, Bounce
- **Loops:** Wiggle (organic, never repeats), Spin, Bob, Breathe, Pendulum, Heartbeat, Jelly

### Easing curves

- **Basic:** Linear, Ease In, Ease Out, Ease In Out. These are the originals; old projects play exactly as before.
- **Smooth:** Sine, Cubic, Quart, Quint (each In / Out / In Out)
- **Sharp:** Expo, Circ
- **Playful:** Back, Elastic, Bounce
- **Springs:** Gentle, Bouncy, Wobbly, Classic, or any bounce from 0 to 90%
- **Custom:** a cubic-bezier curve drawn with two handles. It uses the same maths as CSS, After Effects and Figma.
- **Steps:** n jumps, for a stop-motion look

## Where you see it

- **Picture, Shape and Graphic panels:** the **Motion** card has four groups: Entrance, Emphasis, Exit and While on screen. Every card plays its move on your own object. Each group shows six cards; **Show all** opens the rest. A chosen move gets its own Duration control, an **Easing** button and, for an emphasis, **Plays after**.
- **The Easing button** (the shared `EasingPicker`) opens three tabs:
  - **Presets:** every curve, drawn as a small graph.
  - **Custom:** drag the two handles, or use the arrow keys (Shift for bigger steps). "Start from" seeds the editor with a named curve.
  - **Spring:** one Bounce slider. The spring always settles inside the move's own duration.
- **Captions:**
  - The Motion tool has the new styles, exits and loops.
  - The caption **Entrance → Easing** list has every curve, grouped. Hovering a curve previews it on the video.

Every change is one Undo. Everything is saved with the project and survives a reload.

## How it works

All of it lives in `shared/motion/`. The browser and the export server both import it.

| File | Job |
|---|---|
| `presets.js` | **What** a move does: a function from progress (0 to 1) to a *delta*, meaning how the object differs from rest (opacity, scale, scaleX/Y, offset, rotation, skew, 3D tilt, blur). Adding a move is one `registerMotionPreset()` call. |
| `motion.js` | **When** it runs: an entrance from the object's start, an exit over its last moments, an emphasis after its delay, a loop for its whole span. It combines several moves into one delta. |
| `easing.js` | **How it accelerates.** Every curve, the parsers for `cubic-bezier(…)` / `spring(…)` / `steps(…)`, previews for the picker, and the exact FFmpeg form of each curve. |
| `canvas.js` | **The one transform:** `applyMotionToCanvas()` turns a delta into canvas moves. Captions, text, pictures, shapes and graphics all call it, so a new channel reaches every object at once. |
| `stagger.js` | Cascade timing (`{ each, from, ease }`) for words and letters. |
| `noise.js` | Smooth, *seeded* noise for Wiggle. It is random-looking but identical on every render, so preview and export match. Each object gets its own seed from its id. |
| `textMotion.js` | Caption styles: bundles of the above, timed by when each word is said. |

A move is stored as plain data, for example `{ kind: 'entrance', preset: 'zoom-in', duration: 0.4, easing: 'spring(0.4)', intensity: 1 }`. Curves are strings, so projects stay plain JSON and older projects load unchanged.

**Why it matches the export:** the export server draws each frame with the same `shared/` functions the preview uses. It samples densely wherever `motionActiveSpans()` says something is moving. Sound volume is the one place FFmpeg computes motion itself, so every curve also has an exact FFmpeg formula (`easingFfmpegExpression`). Free-hand custom curves have no closed formula and use 64 straight pieces, which stay within 1%.

## Practices followed

- **Deterministic, frame-based evaluation** (Remotion's model): any frame can be computed on its own, which is what makes scrubbing and export exact.
- **Springs set by "bounce"** (SwiftUI and Framer Motion), using the exact physics formula, not a step-by-step simulation.
- **Named curve families** as in After Effects, GSAP and easings.net, plus **CSS `cubic-bezier`**, solved the way browsers solve it.
- **Stagger from any origin** (GSAP) and **seeded wiggle** (After Effects `wiggle()`).
- **Animate.css-style emphasis** moves that return exactly to rest.
- Moves are applied **on top of** the object's real values, so editing, Undo and keyframes always see the resting object.

## Tests

- `backend/test_motion_engine.js` checks the maths, about 90,000 assertions:
  - every curve starts at 0 and ends at 1;
  - the original six curves are unchanged;
  - CSS `ease` at the halfway point is 0.802;
  - springs settle by 95% of the duration;
  - every FFmpeg formula matches its curve;
  - stagger orders and noise determinism;
  - every preset returns complete values and rests where its kind should;
  - stretch and skew show up in real pixels;
  - graphics render their motion.
- `backend/test_volume_keyframes.js`: the new curves play correctly in real FFmpeg audio mixes.
- `tests/e2e/motion-engine.spec.js` drives the real editor:
  - the graphic gallery, the emphasis delay and the spin loop;
  - the Easing picker: a named curve, dragging a custom curve, the arrow-key nudge and the spring slider;
  - Undo, and a reload keeping the choice;
  - the caption easing list.
- Updated: `object-motion.spec.js` (Show all), `test_text_motion.js` (the new style count).

## Your motions (V2.9.45)

An object's whole move list can be saved under a name and used on any picture, shape or graphic, in any project on the same device (`src/js/motionPresets.js`, `src/components/MotionPresets.jsx`). Applying one replaces the object's motion in one Undo. Captions and texts use their own motion styles, so they are not covered. Tests: `backend/test_motion_presets.js`, `tests/e2e/motion-presets.spec.js`.

## Not done yet (next steps)

1. **Text along a path / per-letter range selectors** (After Effects text animators). These build on `stagger.js`.

## Moments (V2.9.135)

Animating like a flip book: a moment is how everything looks at one time, and the movement
between two moments is made for you. "Make your own with moments" in the Motion panel, or
"Moments" beside "Timeline" at the bottom of Motion Studio (a tab of its own on a phone).

- `scene.moments = [{ id, at, move, ease?, apart?, said? }]`. Only the times are kept. What a thing
  looks like in a moment is read from ordinary keyframes, two for each setting that differs, so the
  preview, the export and an older server need nothing new to draw it.
- Every edit in the editor goes through `editMotionScene`, which hands it to `keepMoments(before,
  after, t)`: from this moment on, until a later one already says otherwise. No tool knows about moments.
- New here: it comes in here. Deleted here: it leaves here, or is gone if this is where it came in.
- Settings with keys of their own between the moments are left alone, and move along with them.
- Fonts, switches and pictures are the same in every moment.
- Rules: `shared/motionStudio/moments.js`. Acts: `src/js/components/motionMoments.js`. Proof:
  `backend/test_moments.js`, `tests/e2e/motion-moments.spec.js`.

## The flying camera (V2.9.138)

Pictures and words in order, and a camera that travels from one to the next, then shows them all.
A ready-made motion (`flight`) with a setting of a new kind: `stops`, a list the panel can reorder.

- `params.stops = [{ source, ratio, text, word, stay }]`, up to 12. Four ways to fly: `past`,
  `circle`, `trail`, `tower`. Four looks: plain, white prints, old cards, newspaper.
- `flightTimes` says when it arrives and leaves; when it follows the voice, on the word itself.
  The camera is keys at those times, so "Edit its parts" gives a flight that can be changed by hand.
- Each stop fades before it reaches the lens, and when its back is turned.
- `field.when(params)` hides a setting that does nothing just now.
- The renderer now skips a tilted part that is wholly off the frame: the same pixels, up to a third faster.
- Rules: `shared/motionStudio/flightScenes.js`. Panel: `src/components/motionStudio/MotionStops.jsx`.
  Proof: `backend/test_flight.js`, `tests/e2e/motion-flight.spec.js`.
