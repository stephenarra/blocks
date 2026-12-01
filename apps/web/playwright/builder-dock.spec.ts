import { expect, test } from "@playwright/test";

for (const width of [320, 390, 640]) {
  test.describe(`Builder dock at ${width}px`, () => {
    test.use({ viewport: { width, height: 740 } });

    test("keeps every tool visible and reachable", async ({ page }) => {
      await page.goto("/sandbox", { waitUntil: "domcontentloaded" });

      const dock = page.getByRole("toolbar", { name: "Builder tools" });
      await dock.getByRole("button", { name: "Rotate shape 90 degrees" }).click();

      const controls = dock.locator("button:visible");
      await expect(controls).toHaveCount(8);
      const boxes = await controls.evaluateAll((buttons) =>
        buttons.map((button) => {
          const { left, right, top, width, height } = button.getBoundingClientRect();
          return { left, right, top, width, height };
        })
      );

      for (const box of boxes) {
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(width);
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
      }

      const rows = new Set(boxes.map((box) => box.top));
      expect(rows.size).toBe(width < 640 ? 2 : 1);
      for (const top of rows) {
        const row = boxes.filter((box) => box.top === top);
        for (let i = 1; i < row.length; i++) {
          expect(row[i].left).toBeGreaterThanOrEqual(row[i - 1].right);
        }
      }

      await dock.getByRole("button", { name: "Parts and symbols" }).click();
      await expect(page.getByText("Parts & Symbols", { exact: true })).toBeVisible();
    });
  });
}
