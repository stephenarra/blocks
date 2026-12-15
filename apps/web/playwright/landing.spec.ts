import { test, expect } from "@playwright/test";

test("studio link and sign in", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(/Blocks/);
  await page.getByRole("link", { name: "Block Studio" }).click();

  await expect(page).toHaveURL(/.*accounts.google.com/);

  await page.goto("/");
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page).toHaveURL(/.*accounts.google.com/);
});

test.describe("auth", () => {
  test.use({ storageState: "playwright/.auth/user.json" });

  test("is logged in", async ({ page }) => {
    await page.goto("/");

    await expect(page.getByTestId("user-dropdown")).toBeVisible();
  });

  test("can crud a model", async ({ page }) => {
    const name = `Model ${Date.now()}`;
    await page.goto("/");

    await page.getByRole("link", { name: "Studio", exact: true }).click();
    await page.getByRole("button", { name: "New model" }).click();

    await expect(page).toHaveURL(/m\/.*/);

    const dialog = page.getByRole("dialog");
    await page.getByTestId("model-name").click();
    await dialog.getByPlaceholder("Name").fill(name);
    await dialog.getByRole("button", { name: "Save" }).click();

    await expect(page.getByTestId("model-name")).toHaveText(name);
    await page.getByTestId("back").click();
    await page.getByRole("link", { name }).click();

    await page.getByTestId("model-name").click();
    await dialog.getByRole("button", { name: "Delete" }).click();

    await expect(page).toHaveURL("/dashboard");

    await expect(page.getByRole("link", { name })).toHaveCount(0);
  });
});
