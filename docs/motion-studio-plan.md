# Motion Studio: the plan (V2.10)

**Goal, in the owner's words:** "If I can imagine it, I should be able to achieve it." After Effects-level motion for text, shapes, icons, pictures and video, inside BHYND. It must work three ways:
- through the UI, for people who don't code;
- through code, like After Effects expressions;
- through an AI the user connects, which writes that code for them.

**Acceptance tests (built first, kept forever):**
1. **The full stop.** The last "." of a caption grows into a ball, which then rolls across the screen. The ball turns as it travels, as a real ball would.
2. **The reveal.** A small shape appears, fills with the video (still playing), then grows until it covers the whole screen.

## Research summary (11/12/2026)

| Tool | What we take | Why not embed it |
|---|---|---|
| GSAP | timeline model, morph, motion path, stagger | Its licence forbids use in no-code visual animation builders that compete with Webflow, which BHYND is, and Webflow can revoke it at any time. |
| Remotion | every pixel is a pure function of the frame; `interpolate`, `spring` | Paid per render for video-editor products, and it renders with React DOM on the server, which doesn't fit our canvas + FFmpeg pipeline. |
| Motion Canvas (MIT) | a scene graph of nodes; properties that link to each other | Its renderer is tied to the browser. |
| After Effects / Lottie | parenting and nulls, masks and mattes, trim paths, precomps, expressions (`time`, `wiggle`, `loopOut`, `valueAtTime`, linking) | We copy the data model, not the software. |
| Rive | sandboxed scripting chosen so AI can write it | Its scripting language is Luau; ours will be JS in a sandbox. |

**Decision: our own deterministic engine**, built on four small, permissively licensed libraries:

| Job | Library | Licence |
|---|---|---|
| Morph any shape into any shape | `flubber` | MIT |
| Point and angle at a distance along a path (follow, roll, trim) | `svg-path-properties` | ISC |
| Letters as vector outlines (so a "." becomes a shape) | `opentype.js` | MIT |
| Run user and AI code safely, identically in browser and server | `quickjs-emscripten` | MIT |

## Architecture

A new kind of object, the **Motion layer**: a whole animated scene inside one timeline clip. It is drawn by one pure function, `drawMotionScene(ctx, scene, time, sources)`, in `shared/motionStudio/`. The preview and the export call the same function, as every object does today.

```
scene
 └─ nodes (a tree: children move, turn and scale with their parent)
     kinds: group (null) · shape (any path, as data) · text · glyph (one letter's outline)
            image · video (the main video or a clip, playing) · icon
     each node: transform (x, y, scale, rotation, anchor, opacity, skew)
                path (shape: any SVG path, or a named shape, MORPHABLE into another)
                fill (colour · gradient · picture · VIDEO) and stroke (with TRIM start/end)
                mask (this node clips its children: a shape with a video inside)
                follow (ride along another node's path, auto-turn, or ROLL)
```

**Every property** is one of:
- a fixed value;
- keyframes (any easing from `shared/motion/easing.js`, including custom bezier and springs);
- later, an **expression**: code run in the sandbox, with `time`, `value`, `wiggle()`, `loopOut()`, `valueAtTime()` and links to other nodes.

`evaluateScene(scene, t)` resolves all of them into a flat draw list. That makes the result frame-exact, which is what makes preview equal export.

**Video inside shapes:**
- **Preview:** the live `<video>` element is a drawable source.
- **Export:** real frames are pulled with FFmpeg for the layer's span, reusing the route `backend/utils/sceneFrames.js` already uses for scenes.

## Stages

| Stage | What ships | Proof |
|---|---|---|
| **1. Engine core** | node tree, properties and keyframes, shape paths as data, morph, follow-path and roll, trim, masks, fills incl. picture and video, glyph outlines; Node tests render the two acceptance scenes frame by frame | pixel tests in `backend/test_motion_studio.js` |
| **2. In the app** | Motion layer on the timeline (add, move, trim, undo, save); drawn in the preview; exported with video frames; the two examples as one-click starting points ("Full stop → rolling ball", "Shape reveal") | e2e on the real editor plus a real export |
| **3. Building by hand** | a node list (outliner) and on-video handles; per-property keyframes with a curve (graph) editor; morph target picker; draw a motion path on the video | e2e |
| **4. Code** | per-property expressions and a scene script in a sandbox (QuickJS, same engine in browser and export); a typed API reference that doubles as the AI's instructions | determinism tests, timeouts, no network or clock |
| **5. AI** | "Describe the motion": the user's own AI (any OpenAI-compatible endpoint and key) writes the script; it is checked, previewed and fixed in a loop | e2e with a stub model |
| **6. Into everything** | "Animate this" on any caption word, letter, shape, picture or graphic turns it into Motion layer nodes, keeping its look; repeaters and clones; text range selectors; motion blur | e2e |

Every stage keeps the rules: one code path for preview and export, plain JSON in the project, one Undo per edit, light and dark mode, Lucide icons, readable labels.

## Progress

**Stage 1 — done (11/12/2026).** `shared/motionStudio/` (paths, props, scene, render, glyphs, recipes). `backend/test_motion_studio.js`: 29 checks, including both acceptance scenes rendered frame by frame.

**Stage 2 — done (11/12/2026).**

- Model: `shared/motionLayer.js`. A layer is `{ id, kind: 'motion', name, start, end, enabled, recipe, params, scene }`. A recipe layer is rebuilt at the canvas's own shape when drawn (cached per record), so changing its text or a colour is just a change to `params`. A layer may instead carry its own `scene` (Stages 3–5). The scene's clock is the layer's: trimming cuts the motion, it never stretches it.
- Recipes: **Full stop to rolling ball** (text, text colour, ball colour, stripe colour) and **Shape reveal** (starting shape: circle, square, star, hexagon; shape colour; backdrop colour). The reveal now opens on a dark backdrop, because the video plays beneath the whole layer.
- Saved and undoable: `motionLayers` in the shape layer store's document keys. Stacked: `type: 'motion'` in `shared/visualLayers.js` (on top by default; restack in Layers as `MOT`). Rippled with video edits.
- Preview: `preview.js` `paintMotionLayer`. Its `video` is the playing `<video>` element; letters come from `/fonts` through one glyph source (`src/js/components/motionLayers.js` `motionGlyphs`). While the font loads it draws nothing and redraws when it lands.
- Timeline: a **Motion** lane (move, trim, select, Delete, beat snap), a **Studio** button in the timeline toolbar and the lane's `+`.
- Panel: sidebar **Studio** (title "Motion Studio"; the Captions tool keeps the name "Motion"). Its gallery cards play each scene; the editor has Start / End / Duration, the recipe's settings (text with friendly inline errors, colours, shape choice), Delete and the layer order controls.
- Export: `graphicsFrameGenerator.js` draws `type: 'motion'` with `drawMotionLayer`, samples it densely over `motionLayerMotionSpans` (every keyframed span, and the whole time it shows the video), letters from `backend/utils/motionGlyphs.js`, and the video's real frames pulled by `sceneFrames.js` (a motion layer that shows the video is pulled like a speaker scene).
- Proof: `backend/test_motion_export.js` (20 checks on real FFmpeg renders: the ball appears, rolls between frames and leaves; the reveal opens dark, the source video's own frames fill the shape, then the frame, still playing). `tests/e2e/motion-layer.spec.js` (2 tests on the real editor).

**Stage 3 — done (11/12/2026).**

- Editing model: `shared/motionStudio/edit.js` (pure; scene in, new scene out). Properties are addressed by path ('transform.x', 'fill.color', 'shape', 'shape.w'…). Like After Effects: a value with keyframes writes a keyframe at the playhead when changed; the diamond starts animating, adds or removes a key. Keys move, get a curve INTO them (any easing spec), and are deleted (the last one leaves the value fixed). Structure: add (circle, square, star, hexagon, line, text, the video, group), duplicate a part with everything inside it, bring forward / send back, put inside another part (it stays where it is on screen), delete (anything seen through it is seen whole again). A drawn stroke becomes a smooth path (simplified, Catmull-Rom curves) that the part rides for two seconds from the playhead; the path is a hidden helper part (`drawnFor`), replaced when redrawn, removed on Stop following.
- Morphing: press the Shape diamond, move the playhead, pick another shape (circle, square, star, hexagon, line, letter): it morphs into it.
- A ready-made motion opens into its parts (**Edit its parts**); a **Start from scratch** card makes an empty one.
- Panel (`src/components/MotionParts.jsx`): Parts (tree, front-most first; row actions in the new shared kebab `src/components/RowActions.jsx`), the picked part (position and size, shape, fill, outline and how much of it is drawn, words, video fit, Inside / Seen through / clip-to-shape, path and roll), and Keyframes (a strip per property: click to go, drag to retime, arrow keys nudge, Delete removes, the shared Easing picker for the curve into a key). Typed values check themselves inline with plain messages.
- On the video (`src/js/components/motionOverlay.js`): the picked part's box; drag moves, corners scale, the round handle turns (Shift snaps 15°); its path is shown; Draw a path turns the frame into a drawing surface (Esc stops). Each gesture is one Undo.
- Proof: `backend/test_motion_studio_edit.js` (42 checks), `tests/e2e/motion-parts.spec.js` (2 tests), plus the Stage 2 specs and neighbours (26/26).

**Stage 4 — done (11/12/2026).**

- Sandbox: `shared/motionStudio/code.js` on QuickJS compiled to WebAssembly (`quickjs-emscripten-core` + `@jitl/quickjs-singlefile-mjs-release-sync`, both MIT, 0.32.0). Loaded on first use (a 685 KB chunk in the build, precached for offline use). No clock (Date removed), no network, files or page, seeded Math.random, a memory cap (32 MB for property code, 96 MB for scene code), a stack cap, a time limit (50 ms per property per frame, 2 s per scene run). Code that times out stays off until it is changed, so the preview never freezes. The same code gives the same numbers in the preview and the export.
- Property code (expressions): `node.code = { 'transform.y': 'value + sin(time * 4) * 40' }`, kept apart from the keyframes, so the diamonds and keys are untouched and the code gets them as `value`. Helpers: wiggle, noise, random (stays put), ease with any curve, linear, lerp, clamp, loop, pingpong, hsl / rgb / mix, `prop(name, setting, at)` to read another part (a loop of parts reading each other is stopped and named). Answers are checked: a number setting must get a number, a colour a "#RRGGBB" colour. Problems are in plain words with the person's own line number.
- Scene code: `layer.script` builds the parts once, on Run (`shape`, `text`, `group`, `video`, `keys`, `circle`, `rect`, `star`, `letter`, `path`…, `print`). Its result is saved as an ordinary scene, so the export never runs it, and every part can still be edited by hand. Running again after a hand edit asks first (shared ConfirmDialog); one Undo either way.
- Reference: `shared/motionStudio/codeApi.js` (`MOTION_CODE_API`, examples), shown in the panel under "What code can use", written out in `docs/motion-code-api.md`; it is also the AI brief for Stage 5.
- Panel (`src/components/MotionCode.jsx`): a "Write it in code" gallery card; the Code card (examples, code box with Tab indent / Esc-then-Tab to leave, Ctrl+Enter runs, status, printed lines, Undo my changes, Stop using code); the part's Code card (add code to a setting, examples per kind of setting, checked before saving and live once a problem shows, Remove); a braces mark beside each setting that has code. What is being typed is a draft kept on the device (`src/store/motionCodeStore.js`, zustand persist, 30 days) until it runs or is discarded.
- Export: `graphicsFrameGenerator.js` loads the sandbox before drawing a motion that uses code; parts with code are sampled densely for as long as they are on.
- Proof: `backend/test_motion_code.js` (90 checks, including a real FFmpeg export where a part moved by code lands within half a pixel of where its code puts it), `tests/e2e/motion-code.spec.js` (2 tests), and the Stage 1–3 suites and specs (26/26 e2e).

**Stage 5 — done (11/12/2026).**

- Any AI, the person's own key. Three adapters reach nearly every service (`shared/motionStudio/ai/providers.js`): OpenAI-style (OpenAI, OpenRouter, Groq, Mistral, DeepSeek, xAI, Together, Fireworks, Ollama and LM Studio on the person's computer, or any other OpenAI-style address), Anthropic and Google Gemini. "Load models" lists what the key can use.
- The key: kept in memory only (never saved, gone after a refresh), sent straight from the browser. Services that refuse web pages are reached through `POST /api/ai/relay` (`backend/controllers/aiRelayController.js`), which builds the same request from the same shared code, only to public https addresses (private networks refused after resolving the name, no redirects), with size, time and rate limits, and never stores or logs the key.
- The brief (`shared/motionStudio/ai/prompt.js`): a senior motion designer's role, an exact answer format, the scene's exact rules, motion-design craft (timing, curves, stagger, overlap, legibility, safe area, colour), the full reference, a plan written as a comment first, a self-check list, worked examples, and the person's scene (size, length, its code or its hand-made parts), so follow-ups change what is there.
- The loop (`shared/motionStudio/ai/run.js`): the code is tried in the sandbox; a failure is sent back with the exact error and the AI fixes its own code (up to 3 tries); only working code reaches the motion, in one Undo.
- Panel (`src/components/MotionAi.jsx`): a "Describe it to AI" gallery card, the Ask AI card (service settings checked before anything is sent, ideas to start from, progress with seconds, Stop, "Change it" for follow-ups), and "Ask AI to write it" on each setting's code. Descriptions are drafts kept on the device; the service and model are remembered, the key is not.
- Proof: `backend/test_motion_ai.js` (67 checks with fake services: formats, reading answers, the brief, the fix-it loop, the relay and its refusals, end to end), `tests/e2e/motion-ai.spec.js` (2 tests: validation, the key's eye and that it is never stored, a broken answer fixed, built on the video, follow-up, Undo, the relay fallback, AI code on one setting). Not tried with a real key yet.

**Gradient fills and full scenes (V2.9.84).** A closed shape is filled with a colour, a gradient, the video or a picture. The gradient (`shared/motionStudio/gradient.js`) has looks to start from, 2 to 6 colours, straight or round, a direction or a middle and reach, and an optional fade to nothing (a soft light); its diamond keyframes it whole. The gallery's "Full scenes" (`shared/motionStudio/fullScenes.js`) are twelve whole-screen moments from the launch film with their words, colours and pictures left open; they lay themselves out for wide, tall and square frames and open as ordinary parts. Proof: `backend/test_full_scenes.js`, `tests/e2e/motion-full-scenes.spec.js`.

**Particles, special effects and breaking apart (V2.9.85).** Particles are a part of their own (`shared/motionStudio/particles.js`): twelve looks from confetti to a sparkle trail, each piece's place worked out from its number and the time alone, so there is no simulation and any frame can be drawn by itself. Any part or group can wear special effects (`looks.js`: glitch, colour split, liquid, ripple, pixels, print dots, sticker edge, neon, light rays, film grain, TV lines, burn away), as many as wanted, each strength with its diamond; and be broken into shards, squares or dust that fly off or come together (`shatter.js`). Both work on the part drawn on its own (`render.js` drawStyled) and laid back through whatever it sits inside; a playing preview works effects out on fewer pixels, a paused one and the export on all of them. One-click versions are under "Animate it", in the gallery's "Particles and effects" (`effectScenes.js`), and in motion code (`particles()`, `looks`, `shatter`). Proof: `backend/test_particles_effects.js`, `tests/e2e/motion-effects.spec.js`.

**Describe it (V2.9.86).** A box at the top of the gallery: say what you want to see and it is built on the video; say what to change and it changes. No key: `backend/services/describeService.js` asks BHYND's own Groq account (the captions' key and model unless given its own), with a daily number for each address and for the whole app, because that account's allowance is small and captions need it. The AI writes a short plan, not code (`shared/motionStudio/ai/plan.js`): words, shapes, icons, pictures, particles and how each comes and goes, or a ready-made scene with its settings. The app checks the plan, lays it out for the frame, keeps words readable and builds it with the panel's own editing functions, so every part can be changed by hand. The plan is kept on the motion (`layer.plan`). Writing code with the person's own AI and key stays, for more freedom. The limits count by address because accounts are still simulated in the browser; they are kept in memory, so a restart starts the day again. Proof: `backend/test_describe.js`, `tests/e2e/motion-describe.spec.js` (both with a stand-in AI).

**Story scenes (V2.9.87).** Six moments that story edits are made of (`shared/motionStudio/storyScenes.js`, why these: `docs/reference-edits.md`): a date and a photo on a desk, a newspaper headline being highlighted, a step into a picture, floating words, a word on torn paper, the video on an old TV. All ordinary parts; the paper, light, wood and dust are drawn, not pictures, and seeded, so the export matches. A ready-made motion can now be set in several fonts (`fonts`, loaded together). Proof: `backend/test_story_scenes.js`, `tests/e2e/motion-story-scenes.spec.js`.

Not yet (by design, later stages): copy / paste, split and grouping of a motion clip; clicking it on the video (it covers the whole frame, so it is picked on its lane or in Layers); the video's colour adjustments are not applied to the video inside a scene (the preview draws the raw frame, and so does the export, so they match).
