// MOTION THAT HEARS HOW LOUD IT IS (V2.9.114) in the real editor: the ready
// made voice wave and loud() in a motion's own code follow the sound on the
// timeline, stay with it when it moves, and never add an Undo step. The
// drawing: backend/test_motion_code.js.
import { test, expect } from '@playwright/test';

/** Two seconds of quiet, one loud, two quiet: a mono WAV. */
function wav() {
  const R = 22050; const n = R * 5; const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(R, 24); b.writeUInt32LE(R * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(i >= 2 * R && i < 3 * R ? Math.round(Math.sin(i * 0.12) * 20000) : 0, 44 + i * 2);
  return b;
}
/** The first and last second of the motion at which it hears something. */
const heard = (page, i = 0) => page.evaluate((k) => {
  const s = window.__appState.motionLayers[k]?.sound; if (!s) return null;
  return [s.findIndex((v) => v > 50), s.findLastIndex((v) => v > 50)].map((x) => Math.round((x / 20 - 1) * 10) / 10);
}, i);

test('the voice wave and loud() follow the sound, and stay with it', async ({ page }) => {
  test.setTimeout(60000); page.setDefaultTimeout(8000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/?splash=0');
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 5);
  await page.evaluate(() => { document.getElementById('preview-video').pause(); window.__timelineClock.seekTimeline(0); });
  await page.evaluate((b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    window.__audioTimeline.addAudioTrack({ name: 'Voice', assetId: 'test-voice', url: URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' })), duration: 5 }, { startTime: 0 });
  }, wav().toString('base64'));

  // The ready-made one, from the gallery.
  await page.locator('#timeline-add-motion-btn').click();
  await page.locator('[data-motion-recipe="voiceWave"]').click();
  await expect.poll(() => heard(page)).toEqual([2, 3.1]);
  await expect(page.locator('#motion-settings')).toContainText('Where');

  // The sound moves: so does what it hears; one Undo puts both back.
  await page.evaluate(() => window.__audioTimeline.moveAudioTrack(window.__appState.audioTracks[0].id, 1));
  await expect.poll(() => heard(page)).toEqual([3, 4.1]);
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Control+z');
  await expect.poll(() => heard(page)).toEqual([2, 3.1]);
  expect(await page.evaluate(() => window.__appState.motionLayers.length)).toBe(1);

  // Switched off, it lies still.
  await page.evaluate(() => window.__audioTimeline.setAudioTrackEnabled(window.__appState.audioTracks[0].id, false));
  await expect.poll(async () => JSON.stringify(await heard(page))).not.toBe('[2,3.1]');
  await page.keyboard.press('Control+z');
  await expect.poll(() => heard(page)).toEqual([2, 3.1]);

  // loud() in a motion's own code, and what the export is sent.
  await page.evaluate(() => window.__motionLayers.runMotionScript(window.__appState.motionLayers[0].id, "shape({ shape: circle(200), x: 540, y: 500, color: '#FFFFFF', code: { 'transform.scale': '1 + loud()' } })"));
  await expect.poll(() => heard(page)).toEqual([2, 3.1]);
  expect(await page.evaluate(() => window.__getStyleParams().motionLayers[0].sound.length)).toBeGreaterThan(20);
  // Any part, from its own card: live, one Undo, taken off again, and never over code of your own.
  await page.evaluate(() => window.__motionLayers.removeMotionLayer(window.__appState.motionLayers[0].id));
  await page.locator('#timeline-add-motion-btn').click();
  await page.locator('[data-motion-recipe="blank"]').click();
  await page.locator('#motion-add-part').click();
  await page.locator('[data-add-part="ellipse"]').click();
  await expect(page.locator('#motion-part')).toBeVisible();
  const code = () => page.evaluate(() => window.__appState.motionLayers[0].scene.nodes.at(-1).code?.['transform.rotation'] || '');
  await page.evaluate(() => window.__motionLayers.editMotionScene(window.__appState.motionLayers[0].id, (sc) => ({ ...sc, nodes: sc.nodes.map((n, k, all) => (k === all.length - 1 ? { ...n, code: { 'transform.scale': '1 + time' } } : n)) })));
  await page.locator('#motion-sound-mode-voice').click();
  await expect(page.locator('#motion-sound-source')).toContainText('Listens to: Voice.');
  await page.locator('#motion-sound-what-transform\\.scale').click();
  await page.locator('#motion-sound-go').click();
  await expect(page.locator('#motion-sound-status')).toContainText('its own code');
  await page.locator('#motion-sound-what-transform\\.rotation').click();
  await page.locator('#motion-sound-go').click();
  await expect(page.locator('#motion-sound-status')).toHaveText('Done: it moves with the voice.');
  expect(await code()).toContain('loud()');
  await page.locator('#motion-voice-off-transform-rotation').click();
  expect(await code()).toBe('');
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Control+z');
  await expect.poll(code).toContain('loud()');
  expect(errors).toEqual([]);
});
