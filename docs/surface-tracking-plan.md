# Surface tracking: plan (roadmap item 7, section D)

Written 25/12/2026. Awaiting approval before any code.

## The goal

The example from the roadmap: words lying on a road, staying stuck to the road as the camera moves, with a car driving over them. The same thing covers a logo on a wall, a picture on a phone or laptop screen, a price tag on a shop sign, or a caption that rides along with a car.

## What BHYND has today

| Piece | Where | What it does |
|---|---|---|
| Object tracking | shared/objects/tracking.js | Follows a detected object as a **box** (position and size) over time, with lost and found-again handling. |
| Manual objects | shared/objects/templateMatch.js | Follows anything the user draws a box around, by its own pixels (NCC). |
| Occlusion | shared/objects/occlusion.js | A layer passes **behind** a segmented person or car. |
| 3D on every layer | shared/transform3d.js | Tilt, depth and perspective, drawn as one homography, the same in preview and export. |

What is missing:

1. **A layer cannot follow anything.** Tracks only drive object effects (outline, glow, flash) and occlusion. A text, picture, shape or graphic has no "follow this object".
2. **Nothing tracks a flat surface.** A box says where an object is, not how a road or a wall turns and leans as the camera moves. That needs the surface's four corners over time.

## The plan: three releases

### V2.9.69: Stick to an object

- On any text, picture, shape or graphic: **Stick to**, then pick a tracked object (detected or drawn by hand).
- The layer then moves and grows or shrinks with the object. It keeps where it was placed relative to the object at the moment it was stuck, and its own animation still plays on top.
- Choices: follow position only, or position and size.
- It uses the tracks that already exist. Nothing new is tracked, and the export reads the same track.
- This is the cheap, useful half: text riding along with a car, a label on a person.

### V2.9.70: Surface tracking (corner pin)

- **Track a surface:** pause on a frame, drag four corners onto something flat (a road patch, a wall, a screen, a sign), then press Track.
- The tracker follows points inside those corners from frame to frame and works out how the flat surface moved: a homography, the same kind of maths the 3D layers already draw with. It runs forward and backward from that frame, like object tracking, with the same "lost" and "cut" rules.
- **Pin to surface:** any layer (text, picture, shape, graphic, or a video clip for screen replacement) is drawn into those four corners on every frame. It leans with the road and shrinks into the distance on its own, with no hand-set tilt.
- The corners over time are saved with the project. The export only reads them, so the tracker is never needed at export time.
- You can fix a bad frame by dragging a corner, which adds a correction (the same idea as a keyframe).

### V2.9.71: The car drives over the words

- Combine a pinned layer with the existing **behind the car** occlusion: the words sit on the road and the segmented car passes over them.
- This should mostly work already once V2.9.70 exists. This release is for testing it on real footage, fixing what breaks, and adding a one-step "Put it on the road, behind the car" flow if the steps are too many.

## A decision for you: how the surface tracker is built

**Option A (recommended): OpenCV.js.** This is the standard, production-grade library for exactly this job (pyramidal optical flow plus robust homography). It is about 8 MB, loaded only when someone presses Track (in a background worker), so the app does not get slower for anyone who does not use it. The export does not need it, because it reads the saved corners. Cost: one new library and a larger download on first use. Gain: proven robustness on blur, light changes and fast camera moves.

**Option B: write it ourselves**, in plain JavaScript like the existing NCC tracker (feature points, patch matching, RANSAC homography, about 400 lines plus tests). It adds nothing to the download and fits how the other trackers are written, but it will be less robust on hard footage and is more work to get right.

## What is not in this plan

- Real depth (knowing how far away everything is). Occlusion stays "this object is in front", as today.
- Tracking surfaces that bend (a flag, a shirt): flat surfaces only.
