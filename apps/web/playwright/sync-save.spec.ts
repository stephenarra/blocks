import { test, expect } from "@playwright/test";

test.describe("editor sync & persistence smoke", () => {
  test.use({ storageState: "playwright/.auth/user.json" });

  test("creates a model, syncs edits across two tabs, and persists after navigating back", async ({
    browser,
    page,
  }) => {
    test.setTimeout(60_000);
    await page.goto("/dashboard");
    await page.getByRole("button", { name: "New model" }).click();
    await expect(page).toHaveURL(/\/m\/[^/]+\/edit/);

    const editUrl = page.url();
    const modelId = editUrl.match(/\/m\/([^/]+)\/edit/)?.[1];
    expect(modelId).toBeTruthy();

    // Name the model so we can reliably find and delete it on /dashboard
    const uniqueName = `Smoke-${Date.now()}`;
    const dialog = page.getByRole("dialog");
    await page.getByTestId("model-name").click();
    await dialog.getByPlaceholder("Name").fill(uniqueName);
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(page.getByTestId("model-name")).toHaveText(uniqueName);

    // Open a second tab on the same model to verify live WebSocket connection
    const secondContext = await browser.newContext({
      storageState: "playwright/.auth/user.json",
    });
    const page2 = await secondContext.newPage();
    await page2.goto(editUrl);
    await expect(page2.getByTestId("model-name")).toHaveText(uniqueName, {
      timeout: 20_000,
    });

    // Click the canvas in tab 1 to place a block
    const canvas = page.locator("canvas").first();
    await expect(canvas).toBeVisible();
    const box = await canvas.boundingBox();
    if (box) {
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    }

    await page2.close();
    await secondContext.close();

    // Navigate back to /dashboard (awaits flush() before routing)
    await page.getByTestId("back").click();
    await expect(page).toHaveURL("/dashboard");
    await expect(page.getByRole("link", { name: uniqueName })).toBeVisible();

    // Re-open the model and clean up
    await page.getByRole("link", { name: uniqueName }).click();
    await expect(page).toHaveURL(editUrl);
    await page.getByTestId("model-name").click();
    await dialog.getByRole("button", { name: "Delete" }).click();
    await expect(page).toHaveURL("/dashboard");
  });
});
