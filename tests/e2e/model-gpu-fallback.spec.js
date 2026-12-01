// A PHONE WHOSE GPU OPENS THE MODEL BUT CANNOT RUN IT (V2.9.14) — an iPhone
// reported "Failed to create a WebGPU compute pipeline" and segmentation
// failed outright. Now the worker drops to the CPU and retries, the result
// arrives, and the device is remembered so the next session starts on the CPU.
// Acted out with a development-only switch: the test browser has no GPU.
import { test, expect } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openTool } from './helpers/dock.js';
import { serveVideo } from './serveVideo.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const SEGMENT = path.join(here, '..', 'fixtures', 'objects', 'segment.mp4');

test('segmentation survives a GPU that fails at run time: it finishes on the CPU, and the device is remembered', async ({ page }) => {
  test.setTimeout(600000);
  await page.setViewportSize({ width: 1400, height: 900 });
  await serveVideo(page, SEGMENT);
  await page.goto('/?splash=0');
  await page.evaluate(() => { localStorage.removeItem('bhynd-models-gpu-off'); return new Promise((r) => { const q = indexedDB.deleteDatabase('bhynd'); q.onsuccess = q.onerror = q.onblocked = () => r(); }); });
  await page.reload();
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.videoWidth > 0);
  await page.evaluate(() => { window.__simulateModelGpuFailure = true; window.__segmentation.setSegmentationConfig({ step: 1.0 }); });
  await page.evaluate(() => new Promise((r) => { const v = document.getElementById('preview-video'); v.pause(); v.addEventListener('seeked', () => requestAnimationFrame(() => r()), { once: true }); v.currentTime = 0.5; }));
  await openTool(page, 'Objects');
  await page.waitForFunction(() => window.__objects.getDetectionsAt(0.5)?.detections.some((d) => d.class === 'person'), null, { timeout: 60000 });
  await page.evaluate(() => window.__objects.selectObject(window.__objects.getDetectionsAt(0.5).detections.find((d) => d.class === 'person')));
  await page.locator('#objects-track-start').click();
  await page.waitForFunction(() => !window.__tracking.isTracking() && window.__tracking.getSelectedTrack(), null, { timeout: 120000 });

  await page.locator('#objects-segment-start').click();
  await page.waitForFunction(() => !window.__segmentation.isSegmenting(), null, { timeout: 500000 });
  const seg = await page.evaluate(() => window.__segmentation.getSelectedSegmentation());
  expect(seg?.status).not.toBe('failed');
  await expect(page.locator('#objects-segment-status')).not.toContainText('failed');
  // On the CPU now, and this device remembered for next time.
  expect(await page.evaluate(() => window.__appState.segmentationStatus?.backend)).toBe('cpu');
  expect(await page.evaluate(() => localStorage.getItem('bhynd-models-gpu-off'))).toBe('1');
});
