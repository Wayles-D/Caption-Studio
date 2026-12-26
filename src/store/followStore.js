/**
 * The "put this behind someone" job, as the UI sees it — so its progress
 * shows wherever the layer's panel is open, even when the job was started by
 * something other than a click there (a clip stretched on the timeline
 * extends the follow on its own; see tamSegmentation.js).
 *
 *   picking — { layerId, why } while waiting for the person to be clicked (or a
 *             box drawn) on the video; `why` it had to be asked, if the app
 *             looked first: 'none' or 'several' (shared/objects/follow.js);
 *   job     — { layerId, kind: 'find'|'follow'|'extend', label, done, total,
 *             secondsLeft } while frames are being processed;
 *   problem — { layerId, message } — plain words when it went wrong;
 *   speed   — { ownerId, frames, seconds, chip } — how long the last job took
 *             (V2.9.81), shown under the control that ran it.
 *
 * Session state only: none of it is part of the project.
 */
import { create } from 'zustand';

export const useFollowStore = create((set) => ({
  picking: null,
  job: null,
  problem: null,
  speed: null,
  setSpeed: (speed) => set({ speed }),
  setPicking: (picking) => set({ picking }),
  setJob: (job) => set({ job }),
  setProblem: (problem) => set({ problem })
}));
