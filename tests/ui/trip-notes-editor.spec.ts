import { expect, openStory, test } from "./story";

test("formats selected trip notes directly within the editor", async ({ page }, info) => {
  await openStory(page, info, "components-trips-trip-notes--reading");
  await expect(page.locator("u").filter({ hasText: "Bring more tape" })).toBeVisible();
  // Exercise the supported browsers that can parse URLs only with the constructor.
  await page.evaluate(() => Reflect.deleteProperty(URL, "canParse"));
  await page.getByRole("button", { name: "Edit trip notes" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit trip notes" });
  const notes = dialog.getByRole("textbox", { name: "Trip notes" });
  const lastLine = notes.getByRole("link", { name: "Topo and approach notes" });

  await expect(notes.getByRole("heading", { name: "Highlights" })).toBeVisible();
  await expect(notes.locator("u").filter({ hasText: "Bring more tape" })).toBeVisible();
  await expect(dialog.getByRole("group", { name: "Formatting" })).toBeInViewport();

  const bold = dialog.getByRole("button", { name: "Bold" });
  const link = dialog.getByRole("button", { name: "Link", exact: true });
  if (info.project.use.hasTouch) {
    await expect(bold.getByText("Bold", { exact: true })).toBeHidden();
    expect((await bold.boundingBox())?.y).toEqual((await link.boundingBox())?.y);
  } else {
    await expect(bold.getByText("Bold", { exact: true })).toBeVisible();
  }

  await lastLine.click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.insertText("Conditions");
  await page.keyboard.press("Shift+Home");
  await dialog.getByRole("button", { name: "Bold" }).click();
  await expect(notes.locator("strong").filter({ hasText: "Conditions" })).toBeVisible();

  await dialog.getByRole("button", { name: "Underline" }).click();
  await expect(notes.locator("u").filter({ hasText: "Conditions" })).toBeVisible();

  await dialog.getByRole("button", { name: "Link", exact: true }).click();
  await dialog
    .getByRole("textbox", { name: "Link address" })
    .fill("https://example.com/conditions");
  await dialog.getByRole("button", { name: "Apply link" }).click();
  await expect(notes.getByRole("link", { name: "Conditions", exact: true })).toHaveAttribute(
    "href",
    "https://example.com/conditions",
  );

  await dialog.getByRole("button", { name: "Checklist" }).click();
  const checkbox = notes.getByRole("checkbox", { name: /Conditions/ });
  await checkbox.check();
  await expect(checkbox).toBeChecked();
});

test("keeps formatting visible in a keyboard-height mobile viewport", async ({ page }, info) => {
  test.skip(!info.project.use.hasTouch, "The mobile keyboard resizes the touch drawer.");
  await openStory(page, info, "components-trips-trip-notes--reading");
  await page.getByRole("button", { name: "Edit trip notes" }).click();
  const notes = page.getByRole("textbox", { name: "Trip notes" });
  await notes.focus();
  await page.setViewportSize({ width: 375, height: 320 });
  await notes.press("Control+End");
  await notes.press("Enter");
  await page.keyboard.insertText("End of the trip");
  await page.locator(".drawer__body").evaluate((body) => {
    body.scrollTop = body.scrollHeight;
  });
  const toolbar = page.getByRole("group", { name: "Formatting" });
  const title = page.getByRole("dialog").getByRole("heading", { name: "Trip notes", exact: true });
  await expect(title).toBeVisible();
  const save = page.getByRole("button", { name: "Save notes" });
  expect(await save.evaluate((el) => el.getBoundingClientRect().x)).toBeGreaterThan(
    await title.evaluate((el) => el.getBoundingClientRect().x),
  );
  expect(await toolbar.evaluate((el) => el.getBoundingClientRect().y)).toBeGreaterThan(
    await notes.evaluate((el) => el.getBoundingClientRect().y),
  );
  await expect(toolbar).toBeInViewport({ ratio: 1 });
  await expect(toolbar.getByRole("button", { name: "Bold" })).toBeVisible();
});
