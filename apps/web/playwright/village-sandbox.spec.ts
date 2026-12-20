import { expect, test } from "@playwright/test";

test.describe("Village sandbox at phone size", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      try {
        window.localStorage.removeItem("blocks.village.v1");
      } catch {
        // localStorage can be unavailable in opaque origins.
      }
    });
  });

  test("opens with reachable tools and working HUD controls", async ({
    page,
  }) => {
    await page.goto("/village", { waitUntil: "domcontentloaded" });

    await expect(
      page.getByLabel("Village building sandbox")
    ).toBeVisible({ timeout: 20_000 });

    const toolbar = page.getByRole("toolbar", { name: "Village tools" });
    await expect(toolbar).toBeVisible();

    for (const name of ["Build", "Land", "Water", "Trees"]) {
      const button = toolbar.getByRole("button", { name });
      await expect(button).toBeVisible();
      const box = await button.boundingBox();
      expect(box).not.toBeNull();
      if (box) {
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
      }
    }

    const land = toolbar.getByRole("button", { name: "Land" });
    await land.click();
    await expect(land).toHaveAttribute("aria-pressed", "true");

    const details = page.getByRole("button", { name: /^Population \d+/ });
    await details.click();
    await expect(
      page.getByRole("region", { name: "Village details" })
    ).toBeVisible();
    await details.click();
    await expect(
      page.getByRole("region", { name: "Village details" })
    ).toHaveCount(0);

    await page.getByRole("button", { name: "New game" }).click();
    const menu = page.getByRole("menu", { name: "New game" });
    await expect(menu).toBeVisible();
    await menu
      .getByRole("menuitem", { name: "New game: Balanced Storybook" })
      .click();
    await expect(menu).toHaveCount(0);

    await page.getByRole("button", { name: "Mute sound" }).click();
    await expect(
      page.getByRole("button", { name: "Unmute sound" })
    ).toBeVisible();

    await page.getByRole("button", { name: "Switch to dusk" }).click();
    await expect(
      page.getByRole("button", { name: "Switch to day" })
    ).toBeVisible();
  });
});
