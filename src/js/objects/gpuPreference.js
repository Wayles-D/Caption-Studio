/**
 * WHETHER THIS DEVICE'S GPU CAN RUN THE MODELS (V2.9.14). Some browsers offer
 * WebGPU and open a model on it, then fail the first time it runs ("Failed to
 * create a WebGPU compute pipeline" on an iPhone). The workers then fall back
 * to the CPU by themselves; remembering it here means the next session goes
 * straight to the CPU instead of failing once more first. Per device (local
 * storage), and never fatal when storage is blocked.
 */
const KEY = 'bhynd-models-gpu-off';

export function isModelGpuOff() {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}

export function rememberModelGpuOff() {
  try { localStorage.setItem(KEY, '1'); } catch { /* private mode: retried next time */ }
}
