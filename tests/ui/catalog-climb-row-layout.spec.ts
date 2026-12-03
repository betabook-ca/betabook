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
  const rows = page.getByRole("listitem");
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
