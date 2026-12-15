import { expect, test } from "@playwright/test";

for (const width of [320, 390, 640]) {
  test.describe(`Builder dock at ${width}px`, () => {
    test.use({ viewport: { width, height: 740 } });

    test("keeps every tool visible and reachable", async ({ page }) => {
      await page.goto("/sandbox", { waitUntil: "domcontentloaded" });

      const dock = page.getByRole("toolbar", { name: "Builder tools" });
      await expect(dock).toBeVisible();

      const controls = dock.getByRole("button");
      // Six brush colors, more colors, the piece chip, and more tools.
      await expect(controls).toHaveCount(9);

      const count = await controls.count();
      for (let i = 0; i < count; i++) {
        const button = controls.nth(i);
        await button.scrollIntoViewIfNeeded();
        const box = await button.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.width).toBeGreaterThanOrEqual(44);
        expect(box!.height).toBeGreaterThanOrEqual(44);
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1);
      }

      await dock.getByRole("button", { name: "Piece and proportion" }).click();
      await expect(page.getByText("Piece & proportion", { exact: true })).toBeVisible();
      await page.keyboard.press("Escape");

      await dock.getByRole("button", { name: "More tools" }).click();
      await expect(page.getByRole("heading", { name: "Studio & More" })).toBeVisible();
    });
  });
}
