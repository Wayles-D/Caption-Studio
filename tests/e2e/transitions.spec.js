// TRANSITIONS, the CapCut way (V2.9.36): a button on the timeline at every
// cut opens that cut's transition; the Transitions tool sets one for every
// cut; "Apply to every cut" makes the whole video match one cut.
//
// Requires `npm run dev:all` (hits :5173).
import { test, expect } from '@playwright/test';
import { showTool } from './helpers/dock.js';

const APP_URL = 'http://localhost:5173/?splash=0';

async function setup(page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  // Two cuts: at 3 s (B starts) and at 7 s (C starts) on the timeline.
  await page.evaluate(() => {
    window.__updateState({ videoEdits: { segments: [{ id: 'A', sourceIn: 0, sourceOut: 3 }, { id: 'B', sourceIn: 4, sourceOut: 8 }, { id: 'C', sourceIn: 9, sourceOut: 14 }] } }, { recordHistory: false });
  });
  await expect(page.locator('#timeline-video-pieces .timeline-video-piece')).toHaveCount(3);
}

const cutEffects = (page) => page.evaluate(() => window.__appState.cutEffects);

test('a join button sits on every cut and opens that cut in Transitions', async ({ page }) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await setup(page);
  const joins = page.locator('.timeline-cut-join');
  await expect(joins).toHaveCount(2);
  await expect(joins.nth(0)).toHaveAttribute('aria-label', 'Transition at cut 1 (none yet)');
  // Centred on the seam between A and B.
  const seam = await page.evaluate(() => {
    const b = document.querySelector('.timeline-video-piece[data-segment-id="B"]').getBoundingClientRect();
    const j = document.querySelector('[data-cut-join="B"]').getBoundingClientRect();
    return Math.abs((j.left + j.width / 2) - b.left);
  });
  expect(seam).toBeLessThan(2);

  await page.locator('[data-cut-join="C"]').click();
  await expect(page.locator('#transitions-cut-label')).toContainText('Cut 2 of 2');
  const card = page.locator('#cut-effect-this-card');
  await card.locator('[data-cut-effect="this:tr-push-left"]').click();
  let fx = await cutEffects(page);
  expect(fx.bySegment.C.type).toBe('tr-push-left');
  expect(fx.all).toBeFalsy();
  await expect(page.locator('[data-cut-join="C"]')).toHaveClass(/has-effect/);
  await expect(page.locator('[data-cut-join="B"]')).not.toHaveClass(/has-effect/);
  await expect(page.locator('[data-cut-join="C"]')).toHaveClass(/selected/);

  // The arrows move between cuts.
  await page.getByRole('button', { name: 'Previous cut' }).click();
  await expect(page.locator('#transitions-cut-label')).toContainText('Cut 1 of 2');
  await expect(page.locator('[data-cut-join="B"]')).toHaveClass(/selected/);
  expect(errs).toEqual([]);
});

test('one transition for every cut, a different one at a single cut, and Apply to every cut', async ({ page }) => {
  await setup(page);
  // The dock tool: every cut.
  await showTool(page, 'Transitions');
  await expect(page.locator('#transitions-which')).toContainText('every cut (2 now)');
  await page.locator('#cut-effect-every-card [data-cut-effect="every:tr-fade"]').click();
  let fx = await cutEffects(page);
  expect(fx.all.type).toBe('tr-fade');
  await expect(page.locator('.timeline-cut-join.has-effect')).toHaveCount(2);

  // One cut its own: a page peel at cut 1 only.
  await page.locator('[data-cut-join="B"]').click();
  await page.locator('#cut-effect-this-card [data-cut-effect="this:tr-peel"]').click();
  fx = await cutEffects(page);
  expect(fx.all.type).toBe('tr-fade');
  expect(fx.bySegment.B.type).toBe('tr-peel');
  await expect(page.locator('#cut-effect-follow-every')).toBeVisible();

  // Apply to every cut: both cuts peel now, nothing of their own left.
  await page.locator('#cut-effect-apply-every').click();
  fx = await cutEffects(page);
  expect(fx.all.type).toBe('tr-peel');
  expect(Object.keys(fx.bySegment || {})).toEqual([]);
  await expect(page.locator('#cut-effect-follow-every')).toHaveCount(0);

  // One Undo puts the fade-plus-peel back.
  await page.keyboard.press('Control+z');
  fx = await cutEffects(page);
  expect(fx.all.type).toBe('tr-fade');
  expect(fx.bySegment.B.type).toBe('tr-peel');

  // Back to every cut from the panel.
  await page.locator('#transitions-every').click();
  await expect(page.locator('#cut-effect-every-card')).toBeVisible();
});

test('no cuts yet: Transitions says how to make one', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(APP_URL);
  await page.getByText('Try Demo Video').click();
  await page.waitForFunction(() => document.getElementById('preview-video')?.duration > 0);
  await expect(page.locator('.timeline-cut-join')).toHaveCount(0);
  await showTool(page, 'Transitions');
  await expect(page.locator('#transitions-no-cuts')).toContainText('Split your video first');
});

test('the join buttons never stand in the way of trimming a part or selecting a short one', async ({ page }) => {
  await setup(page);
  const joins = page.locator('.timeline-cut-join');
  const under = (sel, edge) => page.evaluate(([sel, edge]) => {
    const r = document.querySelector(sel).getBoundingClientRect();
    const x = edge === 'start' ? r.left + 4 : edge === 'end' ? r.right - 4 : r.left + r.width / 2;
    return document.elementFromPoint(x, r.top + r.height / 2)?.className || '';
  }, [sel, edge]);
  // B selected: both its edges can be taken hold of, and its buttons are gone until it is let go.
  await page.locator('.timeline-video-piece[data-segment-id="B"]').waitFor();
  const strip = await page.locator('#timeline-filmstrip-track').boundingBox();
  const length = await page.evaluate(() => window.__timelineClock.getTimelineDuration());
  await page.mouse.click(strip.x + (5 / length) * strip.width, strip.y + strip.height / 2);
  await expect(page.locator('.timeline-video-piece.selected')).toHaveAttribute('data-segment-id', 'B');
  await expect(joins.locator('visible=true')).toHaveCount(0);
  expect(await under('.timeline-video-piece[data-segment-id="B"]', 'start')).toContain('piece-handle start');
  expect(await under('.timeline-video-piece[data-segment-id="B"]', 'end')).toContain('piece-handle end');
  await page.keyboard.press('Escape');
  await expect(joins.locator('visible=true')).toHaveCount(2);

  // A fifth of a second between two cuts: its middle is the piece's to click.
  await page.evaluate(() => window.__updateState({ videoEdits: { segments: [{ id: 'A', sourceIn: 0, sourceOut: 3 }, { id: 'B', sourceIn: 3, sourceOut: 3.2 }, { id: 'C', sourceIn: 3.2, sourceOut: 14 }] } }, { recordHistory: false }));
  await expect(page.locator('.timeline-cut-join.is-tight')).toHaveCount(2);
  expect(await under('.timeline-video-piece[data-segment-id="B"]', 'middle')).not.toContain('cut-join');
});
