import type { Locator } from "@playwright/test";

import { expect, openStory, test } from "./story";

async function box(locator: Locator) {
  const bounds = await locator.boundingBox();
  if (!bounds) throw new Error("Missing catalog row bounds");
  return bounds;
}

const middle = (bounds: { y: number; height: number }) => bounds.y + bounds.height / 2;

// Area pages and Find climbs share this row. It reads like a journal row: the
// grade and stars end the name's line, the ascent count ends the line below.
test("a catalog climb row keeps its grade, stars and ascents at the right edge on two lines @layout", async ({
  page,
}, info) => {
  await openStory(page, info, "components-climbs-public-names--names-only");
  // The climb list's own rows only, should a row ever nest a list of its own.
  const rows = page.getByRole("main").getByRole("list").first().locator(":scope > li");
  const row = rows.filter({ hasText: "Cedar Arete" });
  const rowBox = await box(row);
  const title = await box(row.getByRole("link", { name: "Cedar Arete", exact: true }));
  const grade = await box(row.getByText("V4", { exact: true }));
  const rating = await box(row.getByText("4.2", { exact: true }));
  const chip = await box(row.getByText("Boulder", { exact: true }));
  const area = await box(row.getByRole("link", { name: "Cedar Grove", exact: true }));
  const ascents = await box(row.getByText("37 ascents", { exact: true }));

  // Line one: the name, then the grade and stars at the far edge.
  expect(Math.abs(middle(grade) - middle(title))).toBeLessThanOrEqual(3);
  expect(Math.abs(middle(rating) - middle(title))).toBeLessThanOrEqual(3);
  expect(grade.x).toBeGreaterThan(title.x + title.width);
  expect(rating.x).toBeGreaterThan(grade.x + grade.width);
  // The star icon ends the line, a few pixels past the number.
  expect(rowBox.x + rowBox.width - (rating.x + rating.width)).toBeLessThanOrEqual(28);

  // Line two: the discipline and area, then the ascent count at the far edge.
  expect(chip.y).toBeGreaterThan(title.y + title.height / 2);
  expect(Math.abs(middle(area) - middle(chip))).toBeLessThanOrEqual(3);
  expect(Math.abs(middle(ascents) - middle(chip))).toBeLessThanOrEqual(3);
  // One right edge for the stars above and the count below.
  expect(Math.abs(ascents.x + ascents.width - rating.x - rating.width)).toBeLessThanOrEqual(2);
  // The chip's edge starts the line under the name; its label sits inside its padding.
  expect(chip.x - title.x).toBeGreaterThanOrEqual(0);
  expect(chip.x - title.x).toBeLessThanOrEqual(6);

  // Two lines, not three: nothing sits below the ascent line.
  expect(rowBox.y + rowBox.height - (chip.y + chip.height)).toBeLessThanOrEqual(16);

  // A name that wraps keeps the grade on its first line and the counts aligned.
  const long = rows.filter({ hasText: "Long Traverse" });
  const longBox = await box(long);
  const longTitle = await box(long.getByRole("link", { name: /^Long Traverse/ }));
  const longGrade = await box(long.getByText("V2", { exact: true }));
  const longAscents = await box(long.getByText("0 ascents", { exact: true }));
  expect(longGrade.y).toBeLessThan(longTitle.y + 12);
  expect(longAscents.x + longAscents.width).toBeCloseTo(ascents.x + ascents.width, 0);
  expect(longAscents.y).toBeGreaterThan(longTitle.y + longTitle.height - 4);
  expect(longBox.y + longBox.height).toBeGreaterThan(longAscents.y);
});

// The title link's overlay covers the row, so its chips must sit above it or
// the Broken chip's "Broken since" tooltip never shows.
test("a catalog row's Broken chip sits above the row's link @layout", async ({ page }, info) => {
  await openStory(page, info, "components-climbs-public-names--broken-climb");
  const chip = page.locator("[title^='Broken since']");
  const chipBox = await box(chip);
  const hit = await page.evaluate(
    ({ x, y }) => document.elementFromPoint(x, y)?.closest("[title^='Broken since']") != null,
    { x: chipBox.x + chipBox.width / 2, y: chipBox.y + chipBox.height / 2 },
  );
  expect(hit).toBe(true);
});

// A row with no leading control (a signed-out area list) is still one
// target: its side padding opens the climb, like the rest of the row.
test("a catalog row's padding opens the climb @layout", async ({ page }, info) => {
  await openStory(page, info, "components-climbs-public-names--names-only");
  const row = await box(page.locator("main li article").first());
  const link = await page.evaluate(
    ({ x, y }) => document.elementFromPoint(x, y)?.closest("a")?.getAttribute("href") ?? null,
    { x: row.x + 4, y: row.y + row.height / 2 },
  );
  expect(link).toBe("/climbs/-1/cedar-arete");
});

// Like the area and climber rows beside it in Find climbs, a climb row
// highlights on hover and stays inside its list.
test("a catalog row highlights on hover without painting past the list @layout", async ({
  page,
}, info) => {
  await openStory(page, info, "components-climbs-public-names--names-only");
  const row = page.locator("main li article").first();
  // No press layer reaching past the row's own edges.
  const bleed = await row.evaluate((el) => {
    const after = getComputedStyle(el, "::after");
    return after.position === "absolute" ? after.left : "none";
  });
  expect(["none", "0px", "auto"]).toContain(bleed);
  // Hover styles apply only where the device can hover.
  if (info.project.use.hasTouch) return;
  const resting = await row.evaluate((el) => getComputedStyle(el).backgroundColor);
  await row.hover();
  await expect
    .poll(() => row.evaluate((el) => getComputedStyle(el).backgroundColor))
    .not.toBe(resting);
});
