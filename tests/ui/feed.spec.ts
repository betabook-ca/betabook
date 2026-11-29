import { expect, test, openStory } from "./story";

test(
  "feed fills the page content width and notes use the width below navigation",
  { tag: "@layout" },
  async ({ page }, testInfo) => {
    await openStory(page, testInfo, "components-journal-feed-timeline--activity-feed");
    const cards = page.getByRole("article");
    await expect(cards).toHaveCount(4);
    const first = await cards.first().boundingBox();
    const second = await cards.nth(1).boundingBox();
    if (!first || !second) throw new Error("Missing feed cards");
    expect(first.width).toBe((page.viewportSize()?.width ?? 0) - 32);
    expect(first.x).toBe(16);
    expect(second.x).toBe(first.x);
    expect(second.y).toBeGreaterThanOrEqual(first.y + first.height);
    const note = page.getByText("Painfully close! Fun session watching Jordan send second go.", {
      exact: true,
    });
    const noteBox = await note.boundingBox();
    if (!noteBox) throw new Error("Missing note");
    expect(noteBox.x + noteBox.width).toBeCloseTo(first.x + first.width - 17, 0);
    expect(await note.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  },
);

test(
  "shared climb keeps each person's grade beside their completed outcome",
  { tag: "@layout" },
  async ({ page }, testInfo) => {
    await openStory(page, testInfo, "components-journal-feed-activity-card--shared-climb");
    const climb = page.getByRole("link", { name: "Cedar Arete", exact: true });
    const grade = page.getByText("V5", { exact: true });
    const climbBox = await climb.boundingBox(),
      gradeBox = await grade.boundingBox();
    if (!climbBox || !gradeBox) throw new Error("Missing grade geometry");
    expect(gradeBox.y).toBeGreaterThanOrEqual(climbBox.y + climbBox.height);
    await expect(climb).toHaveCSS("font-size", "16px");
    await expect(page.getByRole("link", { name: "Upper Boulders", exact: true })).toHaveCSS(
      "font-size",
      "12px",
    );
    const author = page.getByRole("link", { name: "Jordan Lee", exact: true });
    const status = page.getByText("Redpoint", { exact: true });
    const statusBounds = await status.boundingBox();
    if (!statusBounds) throw new Error("Missing outcome geometry");
    expect(Math.abs(gradeBox.y - statusBounds.y)).toBeLessThanOrEqual(2);
    if ((page.viewportSize()?.width ?? 0) < 640) {
      const authorBox = await author.boundingBox(),
        statusBox = await status.boundingBox();
      if (!authorBox || !statusBox) throw new Error("Missing mobile outcome");
      expect(statusBox.y).toBeGreaterThanOrEqual(authorBox.y + authorBox.height);
    }
  },
);

test(
  "expanded groups keep the collapse control after the final activity",
  { tag: "@layout" },
  async ({ page }, testInfo) => {
    await openStory(page, testInfo, "components-journal-feed-activity-card--large-group");
    await page
      .getByRole("button", { name: "Show more: 2 sends · 2 sessions · 2 repeats", exact: true })
      .click();
    const lastNote = page.getByText("Notes from climber 8.", { exact: true });
    await expect(lastNote).toBeVisible();
    const lastBox = await lastNote.boundingBox();
    const collapseBox = await page
      .getByRole("button", { name: "Show less activity", exact: true })
      .boundingBox();
    if (!lastBox || !collapseBox) throw new Error("Missing expanded layout");
    expect(collapseBox.y).toBeGreaterThanOrEqual(lastBox.y + lastBox.height);
  },
);

test(
  "notification opens the offscreen send at the top of the Feed",
  { tag: "@layout" },
  async ({ page }, info) => {
    await openStory(page, info, "patterns-community-send-notifications--anchored-feed");
    const card = page
      .getByRole("region", { name: "Nov 27, 2026" })
      .getByRole("article", { name: "Pine Slab", exact: true })
      .filter({ has: page.getByText("Sam", { exact: true }) });
    await expect(card).not.toBeInViewport();
    await page.getByRole("button", { name: "Open Sam’s send notification" }).click();
    await expect
      .poll(async () => Math.abs(await card.evaluate((el) => el.getBoundingClientRect().top)))
      .toBeLessThanOrEqual(1);
    await expect(card.getByRole("heading", { name: "Pine Slab" })).toBeInViewport({ ratio: 1 });
  },
);
