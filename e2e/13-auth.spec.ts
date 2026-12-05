import { test, expect, type Page } from "@playwright/test";

const PASSWORD = process.env.SEED_PASSWORD || "incidently-demo";

async function signIn(page: Page, email: string, password = PASSWORD) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

// These start signed out, unlike the rest of the suite.
test.describe("sign-in", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("signed-out visitors are sent to the login page and back after signing in", async ({ page }) => {
    await page.goto("/oncall");
    await expect(page).toHaveURL(/\/login\?next=%2Foncall/);
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();

    await signIn(page, "maya@aiwyn.ai");
    await expect(page).toHaveURL(/\/oncall$/);
    await expect(page.getByTestId("current-user")).toHaveText("Maya Rodriguez");
  });

  test("a wrong password shows an error and does not sign in", async ({ page }) => {
    await page.goto("/login");
    await signIn(page, "maya@aiwyn.ai", "definitely-wrong");
    await expect(page.getByText("Incorrect email or password")).toBeVisible();
    await page.goto("/");
    await expect(page).toHaveURL(/\/login/);
  });

  test("signing out ends the session", async ({ page }) => {
    await page.goto("/login");
    await signIn(page, "maya@aiwyn.ai");
    await expect(page.getByTestId("current-user")).toBeVisible();
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.goto("/incidents");
    await expect(page).toHaveURL(/\/login/);
  });

  test("the public status page needs no sign-in and shows no app chrome", async ({ page }) => {
    await page.goto("/status");
    await expect(page.getByRole("heading", { name: /System Status$/ })).toBeVisible();
    await expect(page.getByRole("link", { name: "Declare Incident" })).toHaveCount(0);
    await expect(page.getByText("Back to Incidently")).toHaveCount(0);
  });

  test("observers get a read-only app", async ({ page }) => {
    await page.goto("/login");
    await signIn(page, "olivia@aiwyn.ai");
    await expect(page.getByText(/You have read-only access/)).toBeVisible();
    await expect(page.getByRole("link", { name: "Declare Incident" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Settings" })).toHaveCount(0);

    // admin pages bounce back to the dashboard
    await page.goto("/settings");
    await expect(page).toHaveURL(/\/\?denied=1$/);

    // an open incident shows no controls that would change it
    await page.goto("/incidents");
    await page.getByRole("link", { name: /INC-1006/ }).first().click();
    await expect(page.getByRole("button", { name: /Resolve/ })).toHaveCount(0);
    await expect(page.getByPlaceholder(/Add a note to the timeline/)).toHaveCount(0);
  });
});
