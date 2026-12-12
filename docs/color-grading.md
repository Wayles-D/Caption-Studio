# Colour grading (V2.9.33)

## For the person editing

Open **Scene → Colour**.

- **Looks:** each tile shows your own frame in that look. Pick one, then use **Strength** to dial it down.
- **Auto fix:** balances the white, exposure, blacks and whites from the frame on screen.
- **Compare:** hold it to see the video as shot.
- **Reset:** goes back to as shot. Undo brings the grade back.
- **Basic:** Light (exposure, contrast, highlights, shadows, whites, blacks) and Colour (temperature, tint, saturation, vibrance). Double-click a value to reset it.
- **Wheels:** Shadows (lift), Midtones (gamma) and Highlights (gain).
  - Drag a dot toward a colour to tint that part of the picture. Shift gives fine control; double-click centres the dot.
  - The Brightness slider under each wheel brightens or darkens that part.
- **Curves:** Brightness, Red, Green and Blue. Click the line to add a point, drag it to move it, double-click it to remove it. The frame's levels are drawn behind the curve.
- **Colours:** change eight colour ranges on their own (hue, saturation, brightness).
- **LUT:** import `.cube` files: one or many at a time, by button or by dropping them on the panel.
  - Each LUT is kept on this device for every project.
  - Strength sets how much of the LUT shows.
  - **Use it before the grade** is for camera LUTs that convert log or flat footage; leave it off for creative looks.
- **Keep and share:**
  - **Save as my look** keeps the whole grade, including its LUT, on this device.
  - **Download .cube** exports the grade for Premiere, Resolve, Final Cut or CapCut.

One grade covers the whole video, including every cut of it.

## How it works

| Piece | File |
| --- | --- |
| Grade model, maths, looks, `.cube` read/write, Auto | `shared/grade.js` |
| Preview (WebGL 2, `sampler3D`) | `src/js/components/gradeRenderer.js` |
| Writes (Undo-aware) | `src/js/components/gradeEdit.js` |
| Panel | `src/components/colorGrade/` |
| Device library (IndexedDB `library\|lut\|*`, `library\|look\|*`) | `src/store/gradeLibraryStore.js`, `src/js/projectPersistence.js` |
| Export (FFmpeg `lut3d`, before Adjust) | `backend/utils/videoGradeFilter.js`, `backend/utils/graphicsCompositor.js` |
| Painted copies (speaker background) | `backend/utils/sceneFrames.js` |

The grade is stored at `videoTransform.grade`, which carries it through Undo, saving, export and the render-cache key.

Every grade setting is one pure function, `prepareGrade`, and the grade is baked into one 33-point table, `bakeGradeLut`. The preview, the export and the CPU painters all look colours up in that same table, so the preview matches the export.

The pipeline runs in this order:

1. LUT, if "before the grade" is on.
2. White balance and exposure, in linear light.
3. Tone, applied to brightness only.
4. Wheels.
5. Curves (monotone cubic).
6. The eight colour ranges.
7. Saturation and vibrance.
8. LUT.
9. Strength.

## Tests

- `node backend/test_grade_export.js` (73 checks): real exports through the encoder, matched to the shared formula within 7/255, plus `.cube` round trips and Auto.
- `npx playwright test tests/e2e/color-grade.spec.js`: drives the panel in the real app (pixels on screen, Undo, LUT import, library after a reload, saving a look).
