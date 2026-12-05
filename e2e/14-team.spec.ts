import { test, expect } from "@playwright/test";

// Admin adds a teammate, the teammate uses the one-time link to set a
// password and lands in the app; the admin then manages the account.
test.describe.serial("team", () => {
  let inviteUrl = "";

  test("lists the team with roles and who is on call", async ({ page }) => {
    await page.goto("/team");
    await expect(page.getByRole("heading", { name: "Team" })).toBeVisible();
    await expect(page.getByText("glenn.thimmes@aiwyn.ai")).toBeVisible();
    await expect(page.getByText(/on call · Platform/).first()).toBeVisible();
    await expect(page.getByText("no phone — email pages only")).toBeVisible(); // the observer
  });

  test("add a person and get a one-time invite link", async ({ page }) => {
    await page.goto("/team");
    await page.getByRole("button", { name: "+ Add person" }).click();
    await page.getByLabel("Name").fill("Eve Tester");
    await page.getByLabel("Email").fill("eve.tester@aiwyn.ai");
    await page.getByLabel(/Mobile/).fill("+13035550142");
    await page.getByRole("button", { name: "Add", exact: true }).click();

    const link = page.getByTestId("invite-link").locator("input");
    await expect(link).toBeVisible();
    inviteUrl = await link.inputValue();
    expect(inviteUrl).toMatch(/\/set-password\/.+/);
    await expect(page.getByText("eve.tester@aiwyn.ai")).toBeVisible();
    await expect(page.getByText("invite pending")).toBeVisible();
  });

  test("the invited person sets a password and is signed in", async ({ browser }) => {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await page.goto(inviteUrl);
    await expect(page.getByRole("heading", { name: "Welcome, Eve" })).toBeVisible();
    await page.getByLabel("New password").fill("eve's long password");
    await page.getByLabel("Repeat it").fill("eve's long password");
    await page.getByRole("button", { name: "Set password and sign in" }).click();
    await expect(page.getByTestId("current-user")).toHaveText("Eve Tester");

    // the link cannot be used twice
    await page.goto(inviteUrl);
    await expect(page.getByRole("heading", { name: "This link is no longer valid" })).toBeVisible();
    await context.close();
  });

  test("change a role and deactivate the account", async ({ page }) => {
    await page.goto("/team");
    await expect(page.getByText("invite pending")).toHaveCount(0);
    await page.getByLabel("Role for Eve Tester").selectOption("observer");
    await expect(page.getByLabel("Role for Eve Tester")).toHaveValue("observer");

    const row = page.locator("div.card > div", { hasText: "eve.tester@aiwyn.ai" });
    await row.getByRole("button", { name: "Deactivate" }).click();
    await expect(row.getByText("deactivated")).toBeVisible();
    await expect(row.getByRole("button", { name: "Reactivate" })).toBeVisible();
  });

  test("profile: update contact details", async ({ page }) => {
    await page.goto("/profile");
    await expect(page.getByRole("heading", { name: "Your profile" })).toBeVisible();
    await page.getByLabel("Mobile number").fill("+1 (555) 555-0100");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Saved")).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Mobile number")).toHaveValue("+15555550100");
  });
});
