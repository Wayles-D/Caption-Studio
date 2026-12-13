# Transitions at a cut: plan (V2.9.35)

> **Status:** approved 12/12/2026 (the user chose "the outgoing shot keeps playing") and BUILT, uncommitted.
> Built as planned, plus two things found while building:
> - a plain split (nothing removed, the next shot IS the footage after the cut) holds the last frame, else the transition would show the same picture on both sides;
> - every transition except a push runs inside the video's own box, clipped to its rounded shape, so a smaller or turned video peels, slides or shatters within its frame (a push moves a whole frame, as it moves the incoming video).
> Fifteen transitions: page peel, crossfade, slide ×4, push ×4, zoom out, blur through, shatter, colour wipe, glitch out.
> Code: shared/cutEffects.js (CUT_TRANSITIONS, outgoingShot, withoutCutPushes), shared/scene.js (speakerSourceTime, paintOutgoingShot, placedBox), src/js/components/cutOutgoing.js, backend/utils/sceneFrames.js, src/components/CutEffectsCard.jsx.
> Tests: backend/test_cut_transitions.js (25), backend/test_interlude_export.js Test 13b (real ffmpeg), tests/e2e/cut-effects.spec.js (page peel).

**Goal (the user's words):** "that peel stuff… when it's rolling, you can transition into another thing." Today a scene can peel, slide or shatter over the video, but where the video itself is cut (the Pauses tool, the Speed tool, a split), the only choices are one-sided effects: zoom punch, flash, blur, glitch. This plan adds real transitions between the two shots on either side of a cut: page peel, crossfade, slide, push, zoom, shards and colour wipe.

## Why it is an architecture change

A real transition shows two shots at once: the one ending and the one starting. Today the editor shows one at a time. #preview-video plays the shot, and the stand-in player (src/js/cutPlayback.js) only covers the instant of the jump. shared/cutEffects.js says it in its header: "A crossfade or a slide between two shots needs both at once and is not here."

## The idea: the outgoing shot becomes a short scene over the incoming one

Nothing about the timeline changes. The cut stays where it is, and the voice stays a straight cut, as now. From the moment of the cut, for the transition's length:

- **underneath:** the incoming shot plays as it does today (#preview-video, the stand-in at the jump);
- **on top:** the outgoing shot is drawn as a made-up scene. It is the same kind of never-stored, never-on-the-timeline scene the flash and blur already use (`cutEffectScenes`), and its background is the talking head itself, at the outgoing shot's own time. The scene's **Going out** transition is the transition picked, so the outgoing shot peels off, slides away, fades out or shatters, and the incoming shot is revealed under it.

This reuses everything already built and tested:

- the 16 scene transitions and their drawing (`drawSceneTransition`, preview = export);
- the speaker background, which draws the video with its own framing, Adjust and grade, in the preview and the export;
- cut scenes sitting under every other layer, so captions, text and graphics stay on top;
- the scene push moving the video with it.

### What the outgoing shot shows during the transition

| Option | What you see | Cost |
|---|---|---|
| **A. It keeps playing** (recommended) | The outgoing shot carries on past its cut point, using the footage that was cut out, as editors use "handles". The picture keeps moving under the peel. | Needs that footage. Where there is none (the end of the file, or the fallback export, which works on an already-cut file), it holds its last frame instead. |
| B. It holds its last frame | A still of the last frame before the cut peels away. | Simpler and cheaper, but the outgoing shot looks frozen. |

With A, a silence removed by the Pauses tool shows a few tenths of a second of the speaker's face during the removed pause, with no sound (the voice is already cut). That is how a desktop editor behaves.

### Where the transition sits in time

It **starts at the cut** and runs into the incoming shot, so captions, keyframes and sound effects keep their exact times. A transition centred on the cut would need the incoming shot to start early, which would move everything after it. Not proposed.

## The pieces

1. **Model, `shared/cutEffects.js`.**
   - Add a `CUT_TRANSITIONS` group beside `CUT_EFFECTS`: page peel, crossfade, slide (4 directions), push (4 directions), zoom, shards and colour wipe. Each is stored the same way (`{ type, duration }` on `cutEffects.all` or `bySegment`), so "every cut" and "this cut", Undo and saving all work unchanged. Length is 0.15–1.5 s.
   - `cutsWithEffects` also gives each cut the outgoing shot's source time (`from`) and how much footage follows it.
   - `cutEffectScenes` makes the outgoing-shot scene: `background: { type: 'speaker', blur: 0, dim: 0, source: { from, hold } }`, with `transition: { in: cut, out: { type, duration } }`.
2. **Scene, `shared/scene.js`.** The speaker background gains an optional `source` (where in the file it plays from, or a held frame), with one helper, `speakerSourceTime(bg, sceneTime)`, that the preview and the export both use.
3. **Preview, a new `src/js/components/cutOutgoing.js`:**
   - one more hidden `<video>` of the source, the outgoing player;
   - about a second before each transition cut, it waits paused on the outgoing shot's frame, decoded, like the stand-in;
   - at the cut it plays for the transition's length, then pauses;
   - while scrubbing, it is seeked to the exact frame and the preview redraws when the frame lands, as scene clips do (`sceneClips.js`);
   - it is only given a source when the project has a transition, so a project without any decodes nothing extra;
   - `getSceneVideoFrame` hands it to the speaker background, in the video's colour (`videoAdjustedCopy`).
4. **Export, `backend/utils/sceneFrames.js`:** a speaker scene with `source` pulls its frames from that source time (or the held frame) instead of the edit list's mapping. It uses the same ffmpeg pull, grade and Adjust as today. The fallback path (already-cut file) always holds.
5. **Interface, `CutEffectsCard.jsx`:**
   - a second group, "Transitions", under the effects, with live cards (the card's stand-in already cuts between two angles, so each card plays the real transition);
   - one choice per cut, an effect or a transition;
   - the Length slider goes up to 1.5 s for transitions;
   - it is available in the Pauses panel (every cut) and the Speed panel (this cut).
6. **Push transitions:** a push moves the video too (`scenePushOffsetAt`). At a cut, the incoming shot must slide in as the outgoing slides out. Its direction for the "going out" case is checked and tested, and fixed in the shared code if needed.

## Tests

- **Backend, real ffmpeg:** a source video whose colour changes every second, cut in the middle, with a page peel at the cut. Halfway through, the laid-down part shows the OUTGOING shot's colour from after its cut point (proving it keeps playing), the lifted corner shows the incoming shot, and once finished only the incoming shot shows. Also crossfade and slide checks, and hold mode at the end of the file.
- **Browser (drive the real app):**
  - pick Page peel for every cut, pause halfway through a transition, and check the canvas pixels for the same split;
  - play through three cuts and confirm no crossing stalls (cutPlayback's own crossing record) and the outgoing player pauses afterwards;
  - Undo removes it in one step;
  - light and dark cards, and a phone width.
- The existing cut-effects, cut-playback and scenes specs must keep passing.

## Risks

- **A third video decoder on phones.** It runs only around transition cuts and has no source at all without transitions. If a phone stutters, it falls back to hold mode there; I'll say so when measured.
- **Frame-exact sync while playing.** The outgoing player starts with the cut, the way the stand-in does (pre-seeked and paused). A few milliseconds of drift during a 0.5 s peel is not visible. Paused frames are exact.
- **The voice is unchanged** (a straight cut with its 10 ms fade). An audio crossfade could come later as an option.

## Effort

About one working session, plus testing. It ships as V2.9.35.

## After this (not in this plan)

Motion applied to the video itself; captions and text as Motion Studio pieces; the graph editor; text animators; motion blur; 3D; motions inside motions. Each gets its own plan when we reach it.
