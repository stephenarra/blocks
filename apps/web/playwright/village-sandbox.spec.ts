import { expect, test } from "@playwright/test";

async function clearVillageStorage(page: import("@playwright/test").Page) {
  await page.addInitScript(() => {
    try {
      const keys: string[] = [];
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i);
        if (key?.startsWith("blocks.village")) keys.push(key);
      }
      for (const key of keys) window.localStorage.removeItem(key);
    } catch {
      // localStorage can be unavailable in opaque origins.
    }
  });
}

async function openVillageMenu(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "Village menu", exact: true }).click();
}

test.describe("Village sandbox at phone size", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  test.beforeEach(async ({ page }) => {
    await clearVillageStorage(page);
  });

  test("opens the Little City HUD with menu, drawers, stats and touch restore", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.goto("/village", { waitUntil: "domcontentloaded" });

    const canvas = page.getByLabel("Village building sandbox");
    await expect(canvas).toBeVisible({ timeout: 20_000 });

    const speed = page.getByRole("group", { name: "Village sim speed" });
    await expect(speed).toBeVisible();
    for (const name of ["Pause", "1×", "2×", "4×"]) {
      const button = speed.getByRole("button", { name, exact: true });
      await expect(button).toBeVisible();
      const box = await button.boundingBox();
      expect(box).not.toBeNull();
      if (box) {
        expect(box.width).toBeGreaterThanOrEqual(36);
        expect(box.height).toBeGreaterThanOrEqual(36);
      }
    }

    const toolbar = page.getByRole("toolbar", { name: "Village tools" });
    await expect(toolbar).toBeVisible();
    await expect(
      toolbar.getByRole("button", { name: "Look", exact: true })
    ).toHaveCount(0);

    const drawers = page.getByRole("group", { name: "Drawers" });
    for (const category of ["Build", "Ground", "Nature", "Tools"]) {
      const button = drawers.getByRole("button", {
        name: category,
        exact: true,
      });
      await expect(button).toBeVisible();
      const box = await button.boundingBox();
      expect(box).not.toBeNull();
      if (box) {
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(34);
      }
    }
    await expect(
      toolbar.getByRole("button", { name: "Cottage", exact: true })
    ).toBeVisible();

    await drawers.getByRole("button", { name: "Ground", exact: true }).click();
    for (const name of ["Road", "Wall", "Crossing"]) {
      await expect(
        toolbar.getByRole("button", { name, exact: true })
      ).toBeVisible();
    }
    const crossing = toolbar.getByRole("button", {
      name: "Crossing",
      exact: true,
    });
    await crossing.click();
    await expect(crossing).toHaveAttribute("aria-pressed", "true");
    await crossing.click();
    await expect(crossing).toHaveAttribute("aria-pressed", "false");

    await drawers.getByRole("button", { name: "Build", exact: true }).click();
    for (const name of ["Cottage", "Garden", "Store", "Workshop"]) {
      await expect(
        toolbar.getByRole("button", { name, exact: true })
      ).toBeVisible();
    }
    const cottage = toolbar.getByRole("button", {
      name: "Cottage",
      exact: true,
    });
    await cottage.click();
    await expect(cottage).toHaveAttribute("aria-pressed", "true");

    await drawers.getByRole("button", { name: "Nature", exact: true }).click();
    for (const name of ["Meadow", "Hill", "Water"]) {
      await expect(
        toolbar.getByRole("button", { name, exact: true })
      ).toBeVisible();
    }

    await drawers.getByRole("button", { name: "Tools", exact: true }).click();
    await expect(
      toolbar.getByRole("button", { name: "Clear", exact: true })
    ).toBeVisible();

    const statsCard = page.getByRole("button").filter({ hasText: "Cliffside Harbor" });
    await expect(statsCard).toBeVisible();
    await statsCard.click();
    const ledger = page.getByRole("dialog", { name: "Town stats" });
    await expect(ledger).toBeVisible();
    await expect(ledger).toContainText("Seed");
    await expect(ledger).toContainText("42");
    await expect(ledger).toContainText("Layout");
    await expect(ledger).toContainText("Cliffside Harbor");
    await expect(ledger).toContainText("Ecosystem");
    await ledger.getByRole("button", { name: "Close" }).click();
    await expect(ledger).toHaveCount(0);

    await openVillageMenu(page);
    await expect(
      page.getByRole("button", { name: "New game", exact: true })
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Focus camera: Overview" })
    ).toBeVisible();
    await openVillageMenu(page);
    await page.getByRole("button", { name: "Hide HUD", exact: true }).click();
    await expect(toolbar).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Show HUD", exact: true })
    ).toHaveCount(0);
    await page.touchscreen.tap(195, 422);
    const showHud = page.getByRole("button", {
      name: "Show HUD",
      exact: true,
    });
    await expect(showHud).toBeVisible();
    await showHud.click();
    await expect(toolbar).toBeVisible();

    await page.keyboard.press("h");
    await expect(toolbar).toHaveCount(0);
    await page.keyboard.press("h");
    await expect(toolbar).toBeVisible();
  });

  test("keeps ?hud=0 captures clean until real user input", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.goto("/village?hud=0", { waitUntil: "domcontentloaded" });
    await expect(page.getByLabel("Village building sandbox")).toBeVisible({
      timeout: 20_000,
    });
    await expect(
      page.getByRole("toolbar", { name: "Village tools" })
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Show HUD", exact: true })
    ).toHaveCount(0);

    await page.touchscreen.tap(195, 422);
    const showHud = page.getByRole("button", {
      name: "Show HUD",
      exact: true,
    });
    await expect(showHud).toBeVisible();
    await showHud.click();
    await expect(
      page.getByRole("toolbar", { name: "Village tools" })
    ).toBeVisible();
  });
});

test.describe("Village sandbox at narrow phone size", () => {
  for (const viewport of [
    { width: 375, height: 667 },
    { width: 360, height: 667 },
  ]) {
    test.describe(`at ${viewport.width}x${viewport.height}`, () => {
      test.use({
        viewport,
        hasTouch: true,
        isMobile: true,
      });

      test.beforeEach(async ({ page }) => {
        await clearVillageStorage(page);
      });

      test("keeps drawer tabs and the tool tray inside the viewport", async ({
        page,
      }) => {
        test.setTimeout(120_000);
        await page.goto("/village", { waitUntil: "domcontentloaded" });
        await expect(page.getByLabel("Village building sandbox")).toBeVisible({
          timeout: 20_000,
        });

        const toolbar = page.getByRole("toolbar", { name: "Village tools" });
        await expect(toolbar).toBeVisible();
        const drawers = page.getByRole("group", { name: "Drawers" });
        await expect(drawers).toBeVisible();
        const history = page.getByRole("toolbar", { name: "Village history" });
        await expect(history).toBeVisible();

        for (const name of ["Build", "Ground", "Nature", "Tools"]) {
          const button = drawers.getByRole("button", {
            name,
            exact: true,
          });
          await expect(button).toBeVisible();
        }

        const undo = history.getByRole("button", {
          name: "Undo",
          exact: true,
        });
        const redo = history.getByRole("button", {
          name: "Redo",
          exact: true,
        });
        await expect(undo).toBeVisible();
        await expect(redo).toBeVisible();

        for (const locator of [drawers, toolbar]) {
          const box = await locator.boundingBox();
          expect(box).not.toBeNull();
          if (box) {
            expect(box.x).toBeGreaterThanOrEqual(0);
            expect(box.y).toBeGreaterThanOrEqual(0);
            expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 0.5);
            expect(box.y + box.height).toBeLessThanOrEqual(
              viewport.height + 0.5
            );
          }
        }
        const horizontalOverflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth
        );
        expect(horizontalOverflow).toBeLessThanOrEqual(0);
      });
    });
  }
});

test.describe("Village sandbox at desktop size", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test.beforeEach(async ({ page }) => {
    await clearVillageStorage(page);
  });

  test("opens town stats from the header and exposes the build palette", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.goto("/village", { waitUntil: "domcontentloaded" });
    await expect(page.getByLabel("Village building sandbox")).toBeVisible({
      timeout: 20_000,
    });

    const toolbar = page.getByRole("toolbar", { name: "Village tools" });
    await expect(toolbar).toBeVisible();
    await expect(
      toolbar.getByRole("button", { name: "Cottage", exact: true })
    ).toBeVisible();
    await expect(
      toolbar.getByRole("button", { name: "Workshop", exact: true })
    ).toBeVisible();

    const statsCard = page
      .getByRole("button")
      .filter({ hasText: "Cliffside Harbor" });
    await statsCard.click();
    const ledger = page.getByRole("dialog", { name: "Town stats" });
    await expect(ledger).toBeVisible();
    await expect(ledger).toContainText("Seed");
    await expect(ledger).toContainText("42");

    const drawers = page.getByRole("group", { name: "Drawers" });
    await drawers.getByRole("button", { name: "Nature", exact: true }).click();
    await expect(
      toolbar.getByRole("button", { name: "Meadow", exact: true })
    ).toBeVisible();

    await openVillageMenu(page);
    await expect(
      page.getByRole("button", { name: "Hide HUD", exact: true })
    ).toBeVisible();
  });
});