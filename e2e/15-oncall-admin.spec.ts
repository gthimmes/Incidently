import { test, expect } from "@playwright/test";

const PASSWORD = process.env.SEED_PASSWORD || "incidently-demo";

// Build on-call coverage from nothing through the UI — schedule, escalation
// policy, service — then prove that declaring on that service pages the
// person the configuration says it should, and that they can acknowledge.
test.describe.serial("on-call configuration end to end", () => {
  let incidentUrl = "";

  test("create a schedule with a rotation", async ({ page }) => {
    await page.goto("/oncall");
    await page.getByRole("button", { name: "+ New schedule" }).click();
    await page.getByLabel("Name").fill("E2E Rotation");
    await page.getByLabel("Add person to rotation").selectOption({ label: "Dev Patel" });
    await page.getByLabel("Add person to rotation").selectOption({ label: "Priya Sharma" });
    await page.getByRole("button", { name: "Create schedule" }).click();

    const card = page.locator("div.card", { hasText: "E2E Rotation" }).first();
    await expect(card.getByText("On call now")).toBeVisible();
    await expect(card.getByText("Dev Patel").first()).toBeVisible();
  });

  test("create an escalation policy that pages the schedule", async ({ page }) => {
    await page.goto("/oncall");
    await page.getByRole("button", { name: "+ New policy" }).click();
    await page.getByLabel("Name").fill("E2E Policy");
    // a level with nobody to page is rejected
    await page.getByRole("button", { name: "Create policy" }).click();
    await expect(page.getByText(/level 1 needs at least one person or schedule/)).toBeVisible();

    await page.getByLabel("Add target to level 1").selectOption({ label: "On call: E2E Rotation" });
    await page.getByRole("button", { name: "Create policy" }).click();
    const card = page.locator("div.card", { hasText: "E2E Policy" }).first();
    await expect(card.getByText("LEVEL 1")).toBeVisible();
    await expect(card.getByText("Covers: no services")).toBeVisible();
  });

  test("create a service covered by that policy", async ({ page }) => {
    await page.goto("/services");
    await page.getByRole("button", { name: "+ New service" }).click();
    await page.getByLabel("Name").fill("E2E Service");
    await page.getByLabel("Escalation policy").selectOption({ label: "E2E Policy" });
    await page.getByRole("button", { name: "Create service" }).click();

    const card = page.locator("div.card", { hasText: "E2E Service" }).first();
    await expect(card.getByRole("link", { name: "E2E Policy" })).toBeVisible();
    await expect(card.getByText("e2e-service")).toBeVisible();
  });

  test("declaring on the new service pages the person on call", async ({ page }) => {
    await page.goto("/incidents/declare");
    await page.getByPlaceholder(/Elevated error rates/).fill("E2E: configured paging");
    await page.getByRole("button", { name: /SEV3/ }).click();
    await page.locator("select").first().selectOption({ label: "E2E Service (Tier 2)" });
    await page.getByRole("button", { name: "Declare incident" }).click();
    await page.waitForURL(/\/incidents\/(?!declare)/);
    incidentUrl = page.url();
    await expect(page.getByText("Paged level 1: Dev Patel (SMS · email)")).toBeVisible();
  });

  test("page a specific person from the incident room", async ({ page }) => {
    await page.goto(incidentUrl);
    await page.getByLabel("Page someone").selectOption({ label: "James Okafor" });
    await expect(page.getByText("Glenn Thimmes paged James Okafor directly")).toBeVisible();
    // paging the same person again is refused with a reason
    await page.getByLabel("Page someone").selectOption({ label: "James Okafor" });
    await expect(page.getByText(/already has an unacknowledged page/)).toBeVisible();
  });

  test("the paged person sees a banner on any screen and acknowledges", async ({ browser }) => {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await page.goto("/login");
    await page.getByLabel("Email").fill("dev@aiwyn.ai");
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();

    const banner = page.getByTestId("paging-banner");
    await expect(banner.getByText("You are being paged")).toBeVisible();
    await expect(banner.getByText("E2E: configured paging")).toBeVisible();
    await banner.getByRole("button", { name: "Acknowledge" }).click();
    await expect(banner).toHaveCount(0);

    await page.goto(incidentUrl);
    await expect(page.getByText("Dev Patel acknowledged the page", { exact: true })).toBeVisible();
    await context.close();
  });

  test("edit details, mark internal, resolve and reopen", async ({ page }) => {
    await page.goto(incidentUrl);
    await page.getByRole("button", { name: "Edit details" }).click();
    await page.getByLabel("Title").fill("E2E: configured paging (renamed)");
    await page.getByLabel("Visibility").selectOption("internal");
    await page.getByRole("button", { name: "Save details" }).click();
    await expect(page.getByRole("heading", { name: "E2E: configured paging (renamed)" })).toBeVisible();
    await expect(page.getByText("Internal", { exact: true })).toBeVisible();

    // internal incidents never reach the public status page
    await page.goto("/status");
    await expect(page.getByText("E2E: configured paging (renamed)")).toHaveCount(0);

    await page.goto(incidentUrl);
    await page.getByRole("button", { name: /✓ Resolve/ }).click();
    await expect(page.getByText("Resolved — nice work.")).toBeVisible();
    await page.getByRole("button", { name: "Reopen" }).click();
    await expect(page.getByText(/Incident reopened: Resolved → Investigating/)).toBeVisible();
    await page.getByRole("button", { name: /✓ Resolve/ }).click();
    await expect(page.getByText("Resolved — nice work.")).toBeVisible();
  });

  test("in-use configuration cannot be deleted, and says why", async ({ page }) => {
    await page.goto("/oncall");
    const policyCard = page.locator("div.card", { hasText: "E2E Policy" }).filter({ hasText: "LEVEL 1" }).first();
    await policyCard.getByRole("button", { name: "Edit policy" }).click();
    await policyCard.getByRole("button", { name: "Delete policy" }).click();
    await expect(policyCard.getByText(/still covers: E2E Service/)).toBeVisible();
  });

  test("settings shows readiness and the audit trail of these changes", async ({ page }) => {
    await page.goto("/settings");
    const readiness = page.getByTestId("readiness");
    await expect(readiness.getByText("SMS and voice paging (Twilio)")).toBeVisible();
    await expect(readiness.getByText(/only simulated\. Nobody's phone will ring/)).toBeVisible();
    await expect(readiness.getByText("Someone is on call for every schedule")).toBeVisible();

    const audit = page.getByTestId("audit-log");
    await expect(audit.getByText("schedule.created")).toBeVisible();
    await expect(audit.getByText("policy.created")).toBeVisible();
    await expect(audit.getByText("service.created")).toBeVisible();
  });
});
