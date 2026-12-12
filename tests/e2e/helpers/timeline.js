// The timeline's header row scrolls sideways when its buttons do not all fit,
// with an arrow over each end that has more beyond it (timelinePanel.js,
// withScrollHints). A person scrolls the row until the button is in the
// clear, then presses it; tests do the same, so the arrow never takes the press.

/** Clicks a button in the timeline's header row after scrolling it to the middle of the row. */
export async function clickTimelineButton(page, selector) {
  const button = page.locator(selector);
  await button.evaluate((el) => el.scrollIntoView({ block: 'nearest', inline: 'center' }));
  await page.waitForTimeout(150);
  await button.click();
}
