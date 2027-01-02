# BHYND — Caption Studio

A browser-based video caption and motion-graphics editor. You drop in a short
video, get a transcript, and then style, animate, cut and layer it — captions,
text cards, shapes, images, sound effects, tracked objects — and export a
finished file.

It is built around one rule: **the preview and the export are the same
renderer**. Everything in `shared/` is used verbatim by both the browser canvas
and the server-side exporter, so what you see on screen is what lands in the
file. Most of the architecture below exists to keep that promise.

---

## Running it

Requires Node 20+ and ffmpeg (bundled via `ffmpeg-static`).

```bash
npm install
npm install --prefix backend
npm run dev:all          # frontend on :5173, backend on :3001
```

`npm run dev` alone serves the UI, but caption fonts are served by the backend —
without it, text falls back to system faces.

```bash
npm run build            # production bundle into dist/
npm test                 # backend engine tests, then the Playwright e2e suite
```

---

## Layout

```
shared/        the rendering engine — used by BOTH preview and export
src/           the browser app (vanilla engine modules + React inspector panels)
backend/       Express server: transcription, font serving, ffmpeg export
tests/e2e/     Playwright specs that drive the real UI and read canvas pixels
```

### `shared/` — the part that must never diverge

| Module | What it owns |
|---|---|
| `captionGraphics.js` | Draws a caption frame. The single funnel both renderers call. |
| `captionTransform.js` | Per-caption and per-word overrides, resolved at a given instant. |
| `textElement.js` | Independent text: overlays and cinematic cards. |
| `keyframes.js` | Keyframe evaluation — interpolated for transforms, **stepped** for style. |
| `visualLayers.js` | The one layer stack: captions, text, images, shapes, objects. |
| `shapeLayer.js`, `annotationStrokes.js` | Shapes, and hand-drawn circles/underlines/arrows that draw themselves on. |
| `audioTimeline.js`, `soundRegistry.js`, `syllables.js` | Music, SFX, and per-syllable sound placement. |
| `objects/` | Object tracking, segmentation masks, subject isolation, occlusion. |
| `fontRegistry.js` | Font families and their real internal names, the picker's groups, and what replaced the fonts taken out. |

### `src/` — the app

`src/js/components/` holds the engine-facing modules (preview, timeline, canvas
transforms, audio, segmentation). `src/components/` holds the React inspector
panels. State lives in small stores under `src/store/`, surfaced to the engine
modules through `src/js/state.js`.

### `backend/` — export

`server.js` takes the project state and renders it through
`utils/graphicsFrameGenerator.js` — the same `shared/` code the preview uses —
then composites with ffmpeg (`utils/graphicsCompositor.js`,
`utils/audioMixFilter.js`). `backend/test_*.js` are engine-level harnesses that
render and measure real frames.

Long drawings are shared out to helper processes (`utils/drawHelpers.js`), as
many as the machine's processors and free memory allow: about one per core and
450 MB each for a 1080p export, none on a one-core or small server, where the
export draws as it always did. `BHYND_DRAW_HELPERS` sets the number by hand
(0 turns them off).

Caption tracks are shared out too, and a letter or word that comes in softly
blurs only the box it can reach (`shared/blurClip.js`), not the whole frame:
the same picture, much sooner. Speech is read from an evened-out copy of the
sound (`evenOut` in `services/whisperService.js`), so quiet words are heard as
well as loud ones; the recording itself is not changed.
`test_faster_captions.js` covers all three.

**Real accounts** (V2.9.140). Kept by Supabase Auth, and off until the site is built
with `VITE_SUPABASE_URL` and `VITE_SUPABASE_KEY` (the public key); until then accounts
are simulated per device as before (`src/js/auth.js` chooses). Email and password with
a confirming email, Google when it is switched on there, reset links that work on any
device. Projects still live on the device; those made under a simulated account go to
the first real one signed in there. With `SUPABASE_URL` and `SUPABASE_KEY` on the server
too, making anything there needs an account (`backend/utils/requireAccount.js`).
`test_accounts.js` and `tests/e2e/accounts-real.spec.js` cover both, against a stand-in.

**Tilted cards and screens** (V2.9.151, in Motion Studio): what lies on a tilted card now keeps the order it is listed in (before, anything low on the card could vanish behind it), a mask or matte that is turned in 3D crops what is in it (a phone's screen, a browser window), and a part turned right round on a tilted plane no longer has stepped edges. Tests in `backend/test_motion_3d.js`.

**Parts that deal with each other** (V2.9.150, in Motion Studio): pick two parts and say what happens. One can jump onto the other, into it, or to the end of its words to be their full stop; one can feel the other come near, so letters get out of a ball's way, a floor sinks under it, a photo leans toward it, and all of it springs back with no keyframes. A part that has moved can be dragged again and goes on from where it is, leaving a line behind it if you like. Anything can burst into many little ones of itself, hang, and come back as one, or grow until it fills the screen and is the next background. Rules in `shared/motionStudio/react.js` and `edit.js` (`jumpTo`, `floodWith`, `leaveLine`); tests in `backend/test_parts_together.js` and `tests/e2e/motion-together.spec.js`.

**Words already said** (V2.9.148, `shared/motionStudio/spoken.js`, `src/components/motionStudio/MotionSpoken.jsx`).
With a video or a voiceover in the project, Motion Studio lists what is said: press a word, or drag across a
few, and they are on the picture, each landing as it is heard. A voiceover with no words yet is listened to
with one press (`src/js/components/hearVoice.js`, `POST /api/upload/transcribe` with `audio`), and captions
are made from it when nobody talks in the video itself. A part moved by hand now keeps the hand's own speed
(`rideOf` in `edit.js`) and plays back at once. `test_spoken_words.js` and `tests/e2e/motion-spoken.spec.js`
cover it. Needs the same version in the browser and on the server.

**Move a word with your finger** (V2.9.147, `shared/wordPath.js`, `src/js/components/wordMove.js`). Pick a
caption word on the video, press one button and drag it: it makes that journey at that speed as it is
said, and plays back straight away. Redo, slower, faster, behind, remove; no settings. It passes behind the
person where the drag crossed them and comes out again; a word is then drawn on a layer of its own under
them (`captions-behind`, `shared/visualLayers.js`), by the same painter in the preview and the export. On a
phone the buttons stand in the timeline's tool row or the open sheet, never on the video. `test_word_path.js`
and `tests/e2e/word-move.spec.js` cover it. Needs the same version in the browser and on the server.

**Like a gimbal** (V2.9.146, `shared/motionStudio/gimbalScene.js`). The fifth way the flying camera
flies, and the one photos picked on Home get. The pictures lie on a floor in a ring; the camera looks
straight down on them, comes low as each one stands up, goes round it without stopping, rises, and ends
straight above them lying side by side. The floor is the scene's own flat plane: a `floor` group slides and
turns while `middle` tips it, so every part stays flat and editable. Backs, soft shadows and small marks on
the floor make the movement readable. Needs the same version in the browser and on the server.

**What the editor says** (V2.9.145, `src/components/Notices.jsx`, `src/store/noticeStore.js`). One
message at a time comes down over the header, never over the video, and stays as long as it takes to
read; a press closes it. The smoother copy of an import is a small ring with its real percentage
(`share` from `/api/upload/proxy/:baseName`), in the header on a computer and under Guides on a phone.
Only when the browser has no picture to show yet does the same ring stand in the video's place.

**Photos that fly** (V2.9.144, `src/js/components/flyPhotos.js`). On Home, "Flying camera" asks
for photos and the flight is made: no video needed, no settings. Each photo stands in front of
its own colour (`shared/motionStudio/mainColour.js`), which melts into the next one's as the
camera travels, and what is in a photo can stand out of it. The photos open beside the video,
ready to be dragged into another order. The three small photos on the Home tile are public
domain (CC0), from the PD12M collection.

**My sounds** (V2.9.143, `src/js/components/mySounds.js`). Sound effects kept on the
device for every project, under Media's SFX: the ones made with your own ElevenLabs
account by themselves, any other with its star. A project file brings its made sounds
to another computer. They are private: ElevenLabs does not allow its sounds to be
handed out as a library, so none is ever part of the sounds the app comes with.

**The next video, in plain sight** (V2.9.142). A white "+" stays at the right of the
video strip however far it is scrolled. A video picked in Media is asked about first:
*After your video* (the next part, with a transition between them) or *Over your
video* (a cutaway, which is what Import always did without saying so). The joining
sheet has a *Shape* (like the first, 9:16, 4:5, 1:1, 16:9) and whether videos of another
shape fill it or are shown whole. A project made of several opens with all of the
timeline in view. `joinVideos.js` (both sides), `timelineFit.js`, `JoinSheet.jsx`.

**The everyday things** (V2.9.139). *Several videos in one*: choose them together,
or add one later (`backend/utils/joinVideos.js`, `POST /api/upload/join`); the first
sets the shape, at most 1080p, each stays a piece of its own, and a project with
captions gets them for the new part only (`/transcribe` with `from`). *Your voice*:
the mic records while the video plays silent (`src/js/components/recordVoice.js`).
*Music under talk* (`shared/ducking.js`, one switch in Audio): the preview's gain and
the export's volume read the same line, worked out from the words and the voices on
the Audio lane. New projects start with it on; older ones keep the levels they had.
*Words your way* (`shared/spelling.js`): correct a word once, then everywhere and in
later videos; the names also go to the listener beforehand. *Language spoken*
(`shared/captionLanguages.js`). *Subtitle files* (`shared/subtitles.js`): SRT, VTT and
plain text, following the cuts. *Cover picture* (`POST /api/upload/cover`): one frame of
the background render, so it is the export's own. `test_join_videos.js`,
`test_essentials.js` and `tests/e2e/essentials.spec.js` cover them.

**Cleaning up the talking** (V2.9.137, the Pauses tool). Long pauses and things
said twice are found from the captions' words by plain rules, no model
(`shared/repeats.js`, `shared/cleanUp.js`): the last try is kept, and lists or
emphasis are left alone. Each cut is placed where the picture before and after
is most alike (`backend/utils/joinFrames.js`, `POST /api/upload/joins/:baseName`),
then the last picture is bent onto the next for a quarter of a second
(`shared/smoothJoin.js`, the Smooth transition), so it looks like one take. A
cut that would still be seen is said to be, and small ones are left unticked.
`test_clean_up.js` and `tests/e2e/silence.spec.js` cover it.

---

## What it can do

**Captions** — transcript-timed captions with presets, per-word styling,
keyword highlighting, rolling-stack and word-by-word modes, caption profiles,
and per-word transforms, animations and keyframes.

**Text** — independent overlays and cinematic cards with the full caption
styling model, their own timing, transforms and entrance animations. Fonts,
weight, case and colour can be **keyframed**: because there is no half-way
between two fonts, style keyframes hold and then change outright.

**Objects** — YOLO detection plus manual box-drawing for anything it misses,
NCC template tracking, MobileSAM pixel-level masks, object-aware effects that
follow the subject's exact shape, background replacement, and **dynamic
occlusion** so text and shapes can pass behind a moving person.

**Audio** — a music track and a sound-effects lane, trimmable and splittable
with waveforms, plus syllable-timed SFX driven from the transcript.

**Timeline** — layered tracks with live drag feedback, trim handles, split at
the playhead, zoom, and keyboard shortcuts.

---

## Testing

Two layers, and the second is the one that counts.

`npm run test:backend` renders frames through the shared engine and measures
them — fast, but it only proves the engine is right.

`npm run test:e2e` drives the actual application: real clicks on the real
canvas, real panels, then reads `#captions-canvas` pixels back. Features have
shipped looking perfect at the engine level and been completely broken in the
browser — an unloaded webfont falls back silently, a picker reverts its own
value on close. Those bugs only exist in the layer the engine tests skip.

When asserting pixels, compare against **ground truth** rather than "something
changed": render the same instant three ways — the feature, the inherited
baseline, and a statically configured equivalent — and require the feature to
match the static one exactly. A threshold like "the ink count moved by 3%"
passes just as happily when the result is wrong.

Dev-only hooks (`window.__appState`, `__updateState`, `__debug*`) let specs
inject deterministic transcripts and ask the app where a word actually is on
screen.

---

## Conventions

- Anything that affects what is drawn belongs in `shared/`, never in one renderer.
- A new visual feature is not done until it exports correctly, not just previews.
- Only fonts and sounds we may give out go in the app: open licence (its text in `backend/fonts/licences/`) or our own. `backend/test_licences.js` checks every file.
- Milestones are tagged `vX.Y.Z`.
