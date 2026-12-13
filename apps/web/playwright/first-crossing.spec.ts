import { expect, test } from "@playwright/test";

const path = "/village/stories/first-crossing";

test("an interrupted crossing can be undone, moved and replayed", async ({
  page,
}) => {
  const failures: string[] = [];
  page.on("pageerror", (err) => failures.push(err.message));
  await page.setViewportSize({ width: 1100, height: 690 });
  await page.goto(path);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const narration = page.locator("footer [aria-live]");
  await expect(button("Build bridge")).toBeVisible();
  await page.mouse.move(420, 380);
  await page.mouse.down();
  await page.mouse.move(677, 380, { steps: 8 });
  await page.mouse.up();
  await expect(narration).toContainText("coming to meet");
  await button("Pause").click();
  await button("Undo").click();
  await expect(narration).toContainText("waiting");
  await button("Redo").click();
  await button("Resume").click();
  await page.mouse.click(550, 305);
  await button("Undo").click();
  // A fresh landing was a single edit, so the first bridge still exists.
  await expect(button("Story view")).toBeVisible();
  await button("Story view").click();
  await button("Dusk").click();
  await expect(narration).toContainText("lowers her lantern", {
    timeout: 8000,
  });
  await button("Remove").click();
  await expect(narration).toContainText("waiting");
  await expect(button("Build bridge")).toBeVisible();
  expect(failures).toEqual([]);
});

test.describe("touch and reduced motion", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    reducedMotion: "reduce",
  });
  test("a tap connects the banks and enables the story view", async ({
    page,
  }) => {
    await page.goto(path);
    await expect(page.getByText("Build bridge")).toBeVisible();
    await page.touchscreen.tap(194, 436);
    await page.getByRole("button", { name: "Story view" }).tap();
    await page.getByRole("button", { name: "Mute", exact: true }).tap();
    await expect(page.getByRole("button", { name: "Unmute" })).toBeVisible();
    await expect(
      page.getByText("The parcel has arrived", { exact: false })
    ).toBeVisible({ timeout: 21000 });
    await page.getByRole("button", { name: "Replay crossing" }).tap();
    await expect(page.locator("footer [aria-live]")).toContainText(
      "coming to meet"
    );
  });
});
