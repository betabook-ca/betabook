import { expect, openStory, test } from "./story";

test("Account settings starts with the account identity without a separate title row", async ({
  page,
}, info) => {
  await openStory(page, info, "components-account-settings-page--member");
  const heading = page.getByRole("heading", { level: 1, name: "Account settings", exact: true });
  const headingBox = await heading.boundingBox();
  const container = await heading.locator("..").boundingBox();
  const identity = await page
    .getByText("Alex Rivera", { exact: true })
    .locator("xpath=ancestor::header")
    .boundingBox();
  if (!headingBox || !container || !identity) throw new Error("Missing account layout");
  expect(headingBox.width).toBeLessThanOrEqual(1);
  expect(headingBox.height).toBeLessThanOrEqual(1);
  expect(identity.y).toBe(container.y);
  expect(identity.height).toBe(48);
});

test(
  "notification switches center under their channel headings",
  { tag: "@layout" },
  async ({ page }, info) => {
    await openStory(page, info, "components-account-settings-page--member");
    const grid = page.locator("#notifications");
    const centerX = async (name: string) => {
      const header = await grid.getByRole("columnheader", { name, exact: true }).boundingBox();
      if (!header) throw new Error(`Missing ${name} column`);
      return header.x + header.width / 2;
    };
    const columns = {
      Email: ["Email me about friend requests"],
      Push: [
        "Enable push notifications on this device",
        "Push me about friend requests",
        "Push me when friends send",
      ],
    };
    for (const [heading, switches] of Object.entries(columns)) {
      const expected = await centerX(heading);
      for (const name of switches) {
        const control = await grid
          .getByRole("switch", { name, exact: true })
          .locator("xpath=ancestor::label[1]")
          .boundingBox();
        if (!control) throw new Error(`Missing ${name}`);
        expect(Math.abs(control.x + control.width / 2 - expected)).toBeLessThanOrEqual(1);
      }
    }
  },
);

test(
  "the space between the device label and switch activates push",
  { tag: "@layout" },
  async ({ page }, info) => {
    await openStory(page, info, "components-account-settings-page--member");
    const control = page.getByRole("switch", { name: "Enable push notifications on this device" });
    const row = page.locator('label[for="device-push-switch"]').locator("..");
    await row.click({ position: { x: 235, y: 20 } });
    await expect(control).toBeChecked();
  },
);
