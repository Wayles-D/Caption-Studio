/**
 * Center Workspace: phone-frame preview (upload dropzone / processing /
 * video + caption overlay) and the on-canvas caption transform overlay.
 * Playback (play/pause, seek) and export both live outside this component
 * now — seeking happens via the timeline's ruler/playhead
 * (src/js/components/timelinePanel.js), and export is the nav's Export
 * button (see App.jsx's handleDownloadVideo).
 *
 * React port of the corresponding index.html markup for the migration
 * plan's Stage 3a/3b — but, like SidebarInspector.jsx (Stage 2), this
 * component does NOT reimplement preview.js/canvasTransform.js as
 * idiomatic React state/effects. Both modules are an already-correct,
 * delicate pipeline: canvas sizing tied to devicePixelRatio and the
 * phone-frame's live layout, a font-loading race guard
 * (ensureCanvasFontReady), Pointer Events-based drag/resize/rotate with
 * window-scoped listeners, and a hand-verified This-Caption/All-Captions
 * transform scope system (see the earlier canvasTransform bug-fix pass).
 * None of that logic depends on React's component tree — it's pure
 * getElementById lookups against fixed DOM node ids and a
 * subscribe('*', ...) resync, so it works identically whether those nodes
 * were created by static HTML or by this component's render. Rewriting it
 * as controlled React state would risk exactly the pitfalls the migration
 * plan calls out (devicePixelRatio thrashing, stale font-load promises,
 * pointer-capture semantics) for zero behavioral benefit — so
 * initPreviewWorkspace() is still called, unchanged, once after mount
 * (it calls initCanvasTransform() internally, so Stages 3a/3b collapse
 * into one component with no separate wiring needed).
 *
 * What DOES belong in React (Stage 4): the outer upload/processing/video
 * view switching, the processing title text, the video's src, and the
 * upload/demo/drag-drop interactions — none of that touches the
 * caption-rendering pipeline, so App.jsx now owns it as plain state/props
 * instead of main.js reaching in via getElementById + classList.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { initPreviewWorkspace } from '../js/components/preview.js';
import { subscribeGradeActive, isGradeActive } from '../js/components/gradeRenderer.js';
import { BhyndIntro } from './BhyndIntro.jsx';
import { INTRO_MORPH_SECONDS } from '../js/brand/bhyndIntro.js';
import { Icon } from './Icon.jsx';
import { CompositionGuides } from './CompositionGuides.jsx';
import { WordMoveBar } from './WordMoveBar.jsx';

/** The rotate button's icon: a turning arrow, in the button's own ink. */
function RotateIcon() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 12a9 9 0 1 1-2.64-6.36" />
      <path d="M21 3v6h-6" />
    </svg>
  );
}

export function PreviewStage({
  viewState,
  processingTitle,
  videoSrc,
  // While the editing proxy is on its way (src/js/proxyPlayback.js): a plain
  // sentence over the video, so a player that cannot show the original yet
  // reads as "still preparing", never as "broken".
  previewNotice = null,
  onSelectFileClick,
  onUseDemo,
  onFilesDropped
}) {
  const [isDragOver, setIsDragOver] = useState(false);
  const graded = useSyncExternalStore(subscribeGradeActive, isGradeActive);

  useEffect(() => {
    initPreviewWorkspace();
  }, []);

  return (
    <div className="flex flex-col items-center justify-center gap-4 max-h-full" id="preview-container">
      <div className="phone-frame">
        {/* Upload Dropzone View */}
        <div className={`view-state${viewState === 'upload' ? ' active' : ''}`} id="state-upload">
          <div
            className="drop-zone"
            id="drop-zone"
            onDragOver={(e) => { e.preventDefault(); setIsDragOver(true); }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragOver(false);
              if (e.dataTransfer.files.length > 0) onFilesDropped?.([...e.dataTransfer.files]);
            }}
          >
            {/* isDragOver has no corresponding visual treatment — the original
                app never had a `.dragover` CSS rule either (confirmed absent
                from style.css before this Stage 5 pass), so this state is
                tracked but intentionally left with no styling, matching the
                pre-existing (if odd) behavior exactly. */}
            <div className="flex flex-col items-center text-center p-6 gap-3">
              <div className="w-14 h-14 rounded-full bg-[var(--accent-wash-bg)] text-[var(--accent-color)] flex items-center justify-center">
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 16V8M12 8L9 11M12 8L15 11" /><path d="M3 15v3c0 1.1.9 2 2 2h14a2 2 0 002-2v-3" /></svg>
              </div>
              <h3 className="text-lg font-bold">Upload Video</h3>
              <p className="text-xs text-[var(--text-secondary)]">Drag & drop or click to choose file</p>
              <button
                type="button" id="btn-select-file-dropzone" onClick={() => onSelectFileClick?.()}
                className="bg-[var(--accent-gradient)] border-0 text-[var(--text-on-accent)] font-bold px-5 py-2.5 rounded-[var(--radius-sm)]
                  cursor-pointer transition-[transform,background-color] duration-150 hover:bg-[var(--accent-hover)] hover:scale-[1.04]"
              >Select Video</button>
            </div>
          </div>
        </div>

        {/* Processing State View */}
        {/* Transcribing and re-rendering both land here, and both take tens
            of seconds. The slot above the title had been an empty <div> since
            the React migration — whatever spinner it used to hold did not
            survive — so it now holds the bhYnd mark, which idles with a
            breathing glow for exactly as long as the job runs.

            Mounted only while this view is active: the animation is a rAF
            loop, and there is no reason to run one behind the video the rest
            of the time. */}
        <div className={`view-state${viewState === 'processing' ? ' active' : ''}`} id="state-processing">
          <div className="flex flex-col items-center text-center gap-1">
            {viewState === 'processing' && (
              <BhyndIntro
                startAt={INTRO_MORPH_SECONDS}
                className="w-[160px] h-[160px] -my-5 shrink-0"
              />
            )}
            {/* The frame is black in both themes, so its words are always light. */}
            <h3 id="preview-processing-title" className="text-[#F4F4F6]">{processingTitle}</h3>
            <p id="preview-processing-text" className="text-[#A9A9B2]">Getting it ready to edit</p>
          </div>
        </div>

        {/* Video Preview View */}
        <div className={`view-state${viewState === 'video' ? ' active' : ''}${graded ? ' is-graded' : ''}`} id="state-video">
          <video id="preview-video" src={videoSrc} playsInline preload="metadata" loop />
          {/* The stand-in that covers each cut while #preview-video jumps to the
              next piece (src/js/cutPlayback.js). Given a source only once the
              video has a cut; hidden except for those few frames. */}
          <video id="preview-video-standby" playsInline preload="auto" aria-hidden="true" tabIndex={-1} />
          {/* The PICTURE where it is cut on its own (V2.9.24, src/js/pictureLayer.js):
              muted, shown only where it differs from what the voice's player shows. */}
          <video id="preview-video-picture" playsInline muted preload="auto" aria-hidden="true" tabIndex={-1} />
          {/* The video GRADED (V2.9.33, src/js/components/gradeRenderer.js): takes
              the place of whichever player is on screen while a grade is on. */}
          <canvas id="preview-grade-canvas" aria-hidden="true" />
          {previewNotice && (
            <div className="preview-notice" id="preview-notice" role="status" aria-live="polite">
              <span className="preview-notice-spinner" aria-hidden="true" />
              <span>{previewNotice}</span>
            </div>
          )}
          {/* Object-aware effects (shared/objects/effects.js): on the video,
              beneath every layer — where the export composites them. */}
          <canvas className="object-effects-canvas" id="object-effects-canvas" />
          <div className="subtitles-overlay" id="subtitles-overlay">
            <div className="captions-text" id="captions-text" />
          </div>
          {/* Shared Canvas2D graphics-renderer overlay (see shared/captionGraphics.js).
              Live for every caption mode/preset canDrawCaptionFrame() accepts
              (currently everything except Unified Shadow, which still falls
              through to the CSS overlay above); hidden/inert otherwise. */}
          {/* Image layers placed UNDER the captions (shared/imageLayer.js) —
              beneath the captions canvas, as the exporter composites them
              onto the video before the caption track. Images above the
              captions are drawn on the text canvas below, in the shared
              stacking order. */}
          <canvas className="images-under-canvas" id="images-under-canvas" />
          <canvas className="captions-canvas" id="captions-canvas" />
          {/* The captions' other blend layers (V2.9.20): one canvas per blend mode
              their words use, made by preview.js (drawCaptionLayers) — React
              never renders into this, and display:contents keeps each canvas
              placed and stacked as if it were a sibling of the one above. */}
          <div id="captions-blend-layers" className="contents" />
          {/* Manually placed captions + text overlays (see shared/textElement.js).
              Its own compositing layer rather than a second pass over the
              captions canvas: syncVideoSubtitles has several early-return
              branches (demo fallback, Word Mode, Rolling Stack) and threading
              "did anything draw?" through all of them to decide who clears
              would put the existing caption paths at risk for no visual gain.
              Same renderer, same params/cssConfig contract — only the surface
              differs, and only in the preview; the exporter composites both
              into one PNG. Sits directly above the captions layer, which is
              also the z-order the exporter draws in. */}
          <canvas className="text-elements-canvas" id="text-elements-canvas" />
          {/* Composition guides (V2.9.42): editor-only lines over the frame, never exported. */}
          <CompositionGuides />
          {/* Move a caption word by hand (V2.9.147): editor-only, never exported. */}
          <WordMoveBar />
          {/* On-canvas caption transform overlay (editor-only UI — see
              src/js/components/canvasTransform.js). Never rendered into the
              exported video; populated/positioned entirely from JS. */}
          <div className="caption-transform-overlay" id="caption-transform-overlay">
            <div className="caption-transform-hit-area" id="caption-transform-hit-area" />
            {/* Inline editor for a text overlay's words — double-click one on
                the video to type straight into it, rather than going to the
                Overlay panel. Positioned over the element's own measured box
                and shown/hidden entirely from canvasTransform.js. */}
            <textarea
              className="text-element-inline-editor"
              id="text-element-inline-editor"
              spellCheck="false"
              hidden
            />
            {/* The drag box on empty video that picks several objects (V2.9.8). */}
            <div className="canvas-marquee" id="canvas-marquee" hidden />
            <div className="caption-transform-box" id="caption-transform-box" hidden>
              {/* Several objects selected (V2.9.8): what they can do together. */}
              <div className="caption-transform-toolbar multi-select-bar" id="multi-select-bar" role="toolbar" aria-label="Selected objects" hidden>
                <span className="multi-select-count" data-multi="count" />
                <button type="button" className="caption-transform-scope-btn" data-multi="group">Group</button>
                <button type="button" className="caption-transform-scope-btn" data-multi="lock" aria-label="Lock (Ctrl+Shift+L)">Lock</button>
                <button type="button" className="caption-transform-scope-btn" data-multi="keyframe" aria-label="Keyframe every selected object at the playhead"><span className="inline-flex items-center gap-1"><Icon name="keyframe-add" size={13} />Keyframe</span></button>
                <button type="button" className="caption-transform-scope-btn multi-select-delete" data-multi="delete">Delete</button>
              </div>
              <div className="caption-transform-toolbar" id="caption-transform-toolbar">
                {/* In a panel (desktop's side panel, a phone's options sheet)
                    each group is headed, so the two sets of "This / All"
                    buttons say what they apply to (V2.8.8). */}
                <span className="caption-transform-section-label in-panel-only" id="caption-transform-move-label">Moving and resizing applies to</span>
                <button type="button" className="caption-transform-scope-btn" data-scope="this" id="btn-transform-scope-this">This Caption</button>
                <button type="button" className="caption-transform-scope-btn" data-scope="all" id="btn-transform-scope-all">All Captions</button>
                {/* Keyword scope — shown instead of the caption buttons above
                    whenever the current on-canvas selection is specifically a
                    keyword word (see canvasTransform.js's currentSelectionTarget).
                    Hidden by default; toggled via the `hidden` attribute, not a
                    CSS class, to match how every other conditional element in
                    this toolbar already works. */}
                <button type="button" className="caption-transform-scope-btn" data-scope="this" id="btn-transform-scope-this-keyword" hidden>This Keyword</button>
                <button type="button" className="caption-transform-scope-btn" data-scope="all" id="btn-transform-scope-all-keywords" hidden>All Keywords</button>
                <button type="button" className="caption-transform-scope-btn" data-scope="select" id="btn-transform-scope-select-keywords" hidden>Select Keywords</button>
                {/* "Select Keywords" mode's own small affordance, swapped in
                    for the three buttons above while active. */}
                <span className="caption-transform-keyword-multiselect-label" id="caption-transform-keyword-multiselect-label" hidden>0 selected</span>
                <button type="button" className="caption-transform-reset-btn" id="btn-transform-keyword-multiselect-done" hidden>Done</button>
                {/* Manual keyword mark/unmark — shown whenever a specific
                    word is selected (see canvasTransform.js's
                    updateScopeButtons); writes through the same canonical
                    setWordKeyword path the transcript editor's own toggle
                    uses. */}
                <button type="button" className="caption-transform-scope-btn" id="btn-transform-toggle-keyword" hidden>Mark as Keyword</button>
                {/* Explicit word-grouping — "Group Words" starts a
                    multi-word pick (any word, keyword or not); "Group"
                    confirms it into a brand-new group selection. See
                    canvasTransform.js's isSelectingGroup/finishGroupSelection. */}
                <button type="button" className="caption-transform-scope-btn" id="btn-transform-group-start" hidden>Group Words</button>
                <span className="caption-transform-hint in-panel-only" id="caption-transform-group-hint">Group words: tap several words on the video, then Group, to move and animate them as one.</span>
                <span className="caption-transform-keyword-multiselect-label" id="caption-transform-group-multiselect-label" hidden>0 selected</span>
                <button type="button" className="caption-transform-reset-btn" id="btn-transform-group-confirm" hidden>Group</button>
                {/* Visually separates this Animation section from the
                    position/resize/rotate scope buttons above — both use
                    "This Keyword"/"This Caption"/etc. labels but drive two
                    completely independent scope choices (see
                    canvasTransform.js's animationApplyScope). */}
                <span className="caption-transform-section-label" id="caption-transform-animation-label" hidden>Animation</span>
                {/* Animation — connected to the SAME shared animation engine
                    (shared/captionAnimation.js) the sidebar's Animation
                    section uses; duration/easing/intensity still come from
                    those sidebar controls, this only picks the entrance
                    TYPE and, via the scope buttons below, the TARGET the
                    type applies to. Available whenever anything is selected
                    (word, keyword, caption, or group) — not keyword-only.
                    See canvasTransform.js's updateScopeButtons/
                    applyAnimationFields. */}
                <select className="caption-transform-keyword-animation-select" id="select-canvas-animation-type" hidden defaultValue="none">
                  <option value="none">No animation</option>
                  <option value="fade">Fade</option>
                  <option value="pop">Pop</option>
                  <option value="scale">Scale</option>
                  <option value="slide-up">Slide Up</option>
                  <option value="slide-down">Slide Down</option>
                  <option value="slide-left">Slide Left</option>
                  <option value="slide-right">Slide Right</option>
                </select>
                {/* Animation scope — which target(s) receive the animation
                    chosen above, independent of appState.transformApplyScope/
                    keywordApplyScope (move/resize/rotate's own scope
                    choices). Label text and which buttons show depend on
                    the current selection target — see updateScopeButtons.
                    "This Word"/"This Keyword" share one button (label swaps);
                    likewise "All Keywords"/"All Normal Words". */}
                <button type="button" className="caption-transform-scope-btn" id="btn-anim-scope-this" hidden>This Word</button>
                <button type="button" className="caption-transform-scope-btn" id="btn-anim-scope-same-type" hidden>All Normal Words</button>
                <button type="button" className="caption-transform-scope-btn" id="btn-anim-scope-all-words" hidden>All Words</button>
                <button type="button" className="caption-transform-scope-btn" id="btn-anim-scope-this-caption" hidden>This Caption</button>
                <button type="button" className="caption-transform-scope-btn" id="btn-anim-scope-all-captions" hidden>All Captions</button>
                {/* How the targeted words enter: each at its own spoken
                    time, or together as one — independent of WHICH words
                    are targeted (the scope buttons above). See
                    canvasTransform.js's applyAnimationTiming. */}
                <button type="button" className="caption-transform-scope-btn" id="btn-anim-timing-each" hidden>One by One</button>
                <button type="button" className="caption-transform-scope-btn" id="btn-anim-timing-together" hidden>Together</button>
                <button type="button" className="caption-transform-reset-btn" id="btn-transform-reset">Reset</button>
                <span className="caption-transform-rotation-label" id="caption-transform-rotation-label" />
              </div>
              <div className="caption-transform-rotate-line" />
              <div className="caption-transform-handle rotate" id="caption-transform-handle-rotate" title="Drag to rotate (Shift: 15° steps)"><RotateIcon /></div>
              <div className="caption-transform-handle tl" data-handle="tl" />
              <div className="caption-transform-handle tr" data-handle="tr" />
              <div className="caption-transform-handle bl" data-handle="bl" />
              <div className="caption-transform-handle br" data-handle="br" />
              {/* Side handles: stretch a text or caption wider or narrower without making it taller (V2.9.10). */}
              <div className="caption-transform-handle stretch ml" data-stretch="ml" title="Drag to stretch" />
              <div className="caption-transform-handle stretch mr" data-stretch="mr" title="Drag to stretch" />
            </div>
          </div>
          {/* On-canvas VIDEO transform overlay — see src/js/components/
              videoCanvasControls.js. A separate overlay from the caption one
              above (mutually exclusive via the "Video" target chip on the
              timeline — src/js/components/timelinePanel.js), reusing the
              SAME .caption-transform-* classes for a consistent look. Drag
              anywhere to move, corner handles to scale, the rotate handle to
              rotate — direct manipulation writes straight into
              appState.videoTransform, the same canonical state the timeline
              panel's precision numeric inputs use. */}
          <div className="caption-transform-overlay" id="video-transform-overlay">
            <div className="caption-transform-hit-area" id="video-transform-hit-area" />
            {/* Inset slightly (not a flush 0/0/100%/100%) — .phone-frame has
                overflow:hidden, and a flush-edge box's corner/rotate handles
                (each pulled outward by their own negative margin, like the
                caption overlay's handles) would land exactly ON that clipped
                edge and become unclickable (confirmed during testing). The
                video itself still visually fills the whole frame; only this
                selection box's OWN edges are inset so its handles stay
                reachable. */}
            <div
              className="caption-transform-box"
              id="video-transform-box"
              style={{ top: '3%', left: '3%', width: '94%', height: '94%' }}
              hidden
            >
              <div className="caption-transform-toolbar" id="video-transform-toolbar">
                <button type="button" className="caption-transform-reset-btn" id="btn-video-transform-reset">Reset</button>
              </div>
              <div className="caption-transform-rotate-line" />
              <div className="caption-transform-handle rotate" id="video-transform-handle-rotate" title="Drag to rotate (Shift: 15° steps)"><RotateIcon /></div>
              <div className="caption-transform-handle tl" data-handle="tl" />
              <div className="caption-transform-handle tr" data-handle="tr" />
              <div className="caption-transform-handle bl" data-handle="bl" />
              <div className="caption-transform-handle br" data-handle="br" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
