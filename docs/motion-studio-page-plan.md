# Motion Studio on its own page — plan for approval

**Status:** approved 11/12/2026 ("own web address, and keep the open card") and BUILT in V2.9.33 (unreleased): src/components/motionStudio/, src/js/motionStudioRoute.js, src/store/motionStudioStore.js, tests/e2e/motion-studio-page.spec.js. Originally asked for on 11/12/2026: "since it affects a lot of stuff, it should be on its own page."

## Why

Motion Studio now has parts, keyframes, paths, code and AI, all inside a sidebar about 300 px wide. The keyframe strips are tiny, the code box is narrow, and the stage is shared with the whole editor. After Effects, Rive and Jitter all give motion its own workspace.

## What it would be

A full-screen **Motion Studio** page that edits one motion clip:

```
+--------------------------------------------------------------------------+
| < Back to editor     Motion Studio: "Code motion"        Undo Redo  Play |
+---------------+------------------------------------------+---------------+
| Parts         |                                          | Selected part |
| (tree, add,   |        Stage: the video frame at the     | (settings,    |
|  kebab menu)  |        playhead, the motion on top,      |  code on its  |
|               |        handles, path drawing             |  settings)    |
|               |                                          |               |
| Ask AI        |                                          |               |
| Code          |                                          |               |
+---------------+------------------------------------------+---------------+
| Timeline of the motion: one row per part, one strip per animated setting |
| (diamonds you drag, curves), its own playhead and zoom                   |
+--------------------------------------------------------------------------+
```

- **Ways in:**
  - a "Motion Studio" entry in the header;
  - the Studio button;
  - double-clicking a motion clip on the timeline.
- **Ways out:** "Back to editor" (or Esc) returns to the same place and the same playhead.
- **One project:** it is the same motion clip and the same Undo history, saved and exported as now. Nothing changes for the export.
- **What moves out of the sidebar:**
  - the gallery stays in the sidebar, for adding a motion quickly;
  - everything else moves to the page.
- **What the page builds on:**
  - the components that exist now (Parts, part settings, Keyframes, Code, Ask AI);
  - the on-video handles from `motionOverlay.js`.
  - The page lays these out. It is not a rewrite.
- **What is new:**
  - the larger per-part timeline (a "dope sheet") with zoom;
  - its own transport (play, loop the motion, step one frame).
- **Phone:** the page stacks into one column (stage, then tabs for Parts, Settings, Timeline, Code and AI).

## Cost and order

1. **The page shell.** The way in and out, the layout, and the existing cards moved in. About one stage of work.
2. **The motion timeline.** A wide keyframe editor with zoom and box-select. About one stage.
3. **Polish.** Phone layout, keyboard shortcuts, light and dark checks.

## Questions to settle before building

- Should the sidebar keep a small "Open in Motion Studio" card for a selected motion, or only the gallery?
- Should the page be routed (its own address, so Back in the browser returns to the editor), or be a full-screen mode inside the editor? A route is better for Back and links; a mode is simpler.
