import { expect } from "./story";
import { signInMember, test } from "./worker-app";

test(
  "phone navigation clears the home indicator and reserves space below the footer",
  { tag: ["@app", "@layout"] },
  async ({ page, workerApp }) => {
    await signInMember(page.request, workerApp, "member");
    await page.goto(new URL("/users/member/goals", workerApp.url).href);
    const nav = page.getByRole("navigation", { name: "Primary", exact: true });
    const viewport = page.viewportSize();
    if (!viewport) throw new Error("Expected a configured viewport");
    if (viewport.width >= 768) {
      await expect(nav).toBeHidden();
      return;
    }
    const device = await page.context().newCDPSession(page);
    for (const bottom of [0, 34]) {
      await device.send("Emulation.setSafeAreaInsetsOverride", { insets: { bottom } });
      await expect(nav).toHaveCSS("bottom", `${Math.max(bottom, 8)}px`);
      const bar = await nav.boundingBox();
      if (!bar) throw new Error("Expected the phone navigation");
      expect(bar.height).toBeLessThanOrEqual(62);
      expect(bar.x).toBeGreaterThanOrEqual(16);
      expect(viewport.width - bar.x - bar.width).toBeGreaterThanOrEqual(16);
      for (const link of await nav.getByRole("link").all()) {
        const box = await link.boundingBox();
        if (!box) throw new Error("Expected a navigation target");
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.y + box.height).toBeLessThanOrEqual(viewport.height - bottom);
      }
      const spacer = page.locator("[data-app-tab-bar]").locator("xpath=preceding-sibling::*[1]");
      const space = await spacer.boundingBox();
      if (!space) throw new Error("Expected the navigation spacer");
      expect(space.height).toBeGreaterThanOrEqual(viewport.height - bar.y);
      await page
        .getByRole("link", { name: "Terms of Service", exact: true })
        .scrollIntoViewIfNeeded();
      const terms = await page
        .getByRole("link", { name: "Terms of Service", exact: true })
        .boundingBox();
      if (!terms) throw new Error("Expected the footer link");
      expect(terms.y + terms.height).toBeLessThanOrEqual(bar.y);
    }
    await device.detach();
  },
);

test(
  "an unavailable session check on tab return preserves the unsaved account draft",
  { tag: ["@app", "@behavior"] },
  async ({ page, workerApp }) => {
    await signInMember(page.request, workerApp, "member");
    await page.goto(new URL("/account", workerApp.url).href);
    const field = page.getByRole("textbox", { name: "Display name" });
    await field.fill("Pending edit");
    const original = await field.elementHandle();
    await page.route("**/api/auth/get-session", (route) => route.fulfill({ status: 503 }), {
      times: 1,
    });
    for (const status of [503, 200]) {
      const checked = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/api/auth/get-session" &&
          response.status() === status,
      );
      // Headless tabs do not reliably emit OS-level focus events.
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await (await checked).finished();
      await expect(field).toHaveValue("Pending edit");
      expect(await field.evaluate((node, previous) => node === previous, original)).toBe(true);
    }
    await original?.dispose();
  },
);

test(
  "an expired member session can open the sign-in form and navigate Back",
  { tag: ["@app", "@behavior"] },
  async ({ page, context, workerApp }) => {
    await signInMember(page.request, workerApp, "member");
    await page.goto(new URL("/users/member/lists", workerApp.url).href);
    const settings = page.locator('main a[href="/account#privacy"]');
    await expect(settings).toBeVisible();
    await context.clearCookies();
    const expired = page.waitForResponse(
      (r) => new URL(r.url()).pathname === "/api/pages/account" && r.status() === 401,
    );
    await settings.click();
    await expired;
    const signIn = page.getByRole("main").getByRole("link", { name: "Sign in", exact: true });
    await signIn.click();
    await expect(page.getByRole("main").locator("input[type=password]")).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(new URL("/account#privacy", workerApp.url).href);
    await expect(signIn).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Display name" })).toHaveCount(0);
  },
);

test(
  "a settings fragment scrolls when the account loader supplies its target",
  { tag: ["@app", "@layout"] },
  async ({ page, workerApp }) => {
    await signInMember(page.request, workerApp, "member");
    await page.goto(new URL("/users/member/lists", workerApp.url).href);
    let release!: () => void;
    const ready = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/api/pages/account", async (route) => {
      await ready;
      await route.continue();
    });
    try {
      const request = page.waitForRequest(
        (r) => new URL(r.url()).pathname === "/api/pages/account",
      );
      await page.locator('main a[href="/account#privacy"]').click();
      await request;
      await expect(page.locator("#privacy")).toHaveCount(0);
      release();
      const target = page.locator("#privacy");
      await expect(target).toBeVisible();
      await expect
        .poll(() => target.evaluate((e) => Math.round(e.getBoundingClientRect().top)))
        .toBeLessThan(50);
    } finally {
      release();
    }
  },
);

test(
  "a native public area page continues after its starting window in the SPA",
  { tag: ["@app", "@behavior"] },
  async ({ page, workerApp: { url, db } }) => {
    await db.prepare("INSERT INTO areas(id,name) VALUES(1,'Test area')").run();
    await db.batch(
      ["A", "B", "C", "D"].map((name) =>
        db
          .prepare("INSERT INTO climbs(area_id,name,type,grade) VALUES(1,?,'boulder',5)")
          .bind(name),
      ),
    );
    for (const window of ["offset=1", "page=2"]) {
      const href = new URL("/areas/1/test-area?sort=name_asc&limit=1&" + window, url).href;
      await page.goto(href);
      await expect(page.locator("#public-entry")).toHaveCount(0);
      const rows = page.locator('main a[href^="/climbs/"]');
      await expect(rows).toHaveCount(1);
      await expect(rows.first()).toHaveAttribute("href", "/climbs/2/b");
      await page.getByRole("button", { name: "Load more" }).click();
      await expect(rows).toHaveCount(2);
      await expect(rows.last()).toHaveAttribute("href", "/climbs/3/c");
    }
  },
);

for (const example of [
  {
    name: "Logbook",
    start: "/users/member",
    tabs: "Logbook sections",
    sections: ["Sends", "Trips", "Journal"],
  },
  {
    name: "Progress",
    start: "/users/member/goals",
    tabs: "Progress sections",
    sections: ["Projects", "Lists", "Analytics", "Goals"],
  },
  { name: "Community", start: "/feed", tabs: "Community sections", sections: ["Friends", "Feed"] },
  {
    name: "Climber summary",
    start: "/users/peer",
    tabs: "Profile sections",
    sections: ["Sends", "Analytics"],
  },
])
  test(
    `${example.name} keeps its heading and tabs while switching sections`,
    { tag: ["@app", "@behavior"] },
    async ({ page, workerApp }) => {
      await signInMember(page.request, workerApp, "member");
      if (example.name === "Climber summary")
        await workerApp.db
          .prepare(
            "INSERT INTO user(id,name,email) VALUES ('peer','Peer Climber','peer@example.test')",
          )
          .run();
      await page.goto(new URL(example.start, workerApp.url).href);
      const heading = page.getByRole("main").getByRole("heading", { level: 1 }).first();
      const tabs = page.getByRole("navigation", { name: example.tabs });
      await expect(tabs).toBeVisible();
      await expect(heading).toBeVisible();
      const originalHeading = await heading.elementHandle();
      const originalTabs = await tabs.elementHandle();
      if (!originalHeading || !originalTabs) throw new Error(`Missing ${example.name} navigation`);
      for (const section of example.sections) {
        const path =
          example.name === "Community"
            ? `/api/pages/${section.toLowerCase()}`
            : `/api/pages/users/${example.name === "Climber summary" ? "peer" : "member"}/${section.toLowerCase()}`;
        let resume!: () => void;
        const hold = new Promise<void>((resolve) => {
          resume = resolve;
        });
        await page.route(
          "**" + path + "*",
          async (route) => {
            await hold;
            await route.continue();
          },
          { times: 1 },
        );
        const loading = page.waitForRequest((r) => new URL(r.url()).pathname === path);
        const loaded = page.waitForResponse((r) => new URL(r.url()).pathname === path && r.ok());
        await tabs.getByRole("link", { name: section, exact: true }).click();
        await loading;
        try {
          expect(await originalHeading.evaluate((el) => el.isConnected)).toBe(true);
          await expect(heading).toBeVisible();
          await expect(tabs.getByRole("link", { name: section, exact: true })).toHaveAttribute(
            "aria-current",
            "page",
          );
        } finally {
          resume();
          await loaded;
        }
        expect(await tabs.evaluate((el, old) => el === old, originalTabs)).toBe(true);
        expect(await heading.evaluate((el, old) => el === old, originalHeading)).toBe(true);
      }
      await Promise.all([originalHeading.dispose(), originalTabs.dispose()]);
    },
  );

test(
  "a visitor's retained profile heading clears when the next tab loses access",
  { tag: ["@app", "@behavior"] },
  async ({ page, workerApp }) => {
    await signInMember(page.request, workerApp, "member");
    await workerApp.db
      .prepare("INSERT INTO user(id,name,email) VALUES ('peer','Peer Climber','peer@example.test')")
      .run();
    await page.goto(new URL("/users/peer", workerApp.url).href);
    const heading = page.getByRole("heading", { name: "Peer Climber", exact: true });
    await expect(heading).toBeVisible();
    await workerApp.db.prepare("UPDATE user SET is_private=1 WHERE id='peer'").run();
    const denied = page.waitForResponse(
      (r) => new URL(r.url()).pathname === "/api/pages/users/peer/sends" && r.status() === 404,
    );
    await page
      .getByRole("navigation", { name: "Profile sections" })
      .getByRole("link", { name: "Sends", exact: true })
      .click();
    await denied;
    await expect(page.getByRole("heading", { name: "Climber not found" })).toBeVisible();
    await expect(heading).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: "Profile sections" })).toHaveCount(0);
  },
);
