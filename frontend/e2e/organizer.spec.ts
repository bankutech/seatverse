import { expect, test } from "@playwright/test";

const tinyVenueConfig = {
  schema_version: "1.0",
  type: "hall",
  units: "meters",
  dimensions: { width: 20, depth: 16, height: 8 },
  stage: { label: "Stage", shape: "rect", center: [0, 0, -6], width: 10, depth: 4, height: 0.8 },
  screens: [],
  levels: [
    {
      id: "floor",
      name: "Floor",
      elevation: 0,
      sections: [
        {
          code: "A",
          name: "Main Floor",
          tier: "standard",
          layout: { kind: "straight", origin: [0, 0], angle: 0 },
          rows: 3,
          seats_per_row: 8,
        },
      ],
    },
  ],
  obstructions: [],
  enclosure: { shape: "rect", half_width: 12, half_depth: 11, wall_height: 8, roof: true, roof_height: 9, shell_color: "#162026" },
};

test("organizer builds a venue from JSON, previews it, and composes a draft event on it", async ({ page }) => {
  const stamp = Date.now().toString(36);
  const venueName = `E2E Pocket Hall ${stamp}`;
  const eventTitle = `E2E Draft Session ${stamp}`;

  // Sign in with the seeded organizer account
  await page.goto("/login?next=/manage");
  if (process.env.SEATVERSE_E2E_URL) {
    await page.getByLabel("Email").fill("organizer@seatverse.dev");
    await page.getByLabel("Password").fill("organizer1234");
    await page.getByRole("button", {name:"Sign in",exact:true}).click();
  } else {
    await page.getByRole("button", { name: "Sign in as organizer" }).click();
  }
  await page.waitForURL(/\/manage$/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "Manage", exact: true })).toBeVisible();
  await expect(page.locator(".sv-manage")).toContainText("Aurora Afterglow — World Tour");
  await expect(page.locator(".sv-manage")).toContainText("Aurora Arena");

  // Venue builder: replace the source configuration with a tiny hall and preview it
  await page.getByRole("link", { name: "New venue" }).click();
  await page.waitForURL(/\/manage\/venues\/new$/);
  const configArea = page.locator("textarea.sv-code");
  await expect(configArea).toHaveValue(/schema_version/, { timeout: 20_000 });
  await configArea.fill(JSON.stringify(tinyVenueConfig, null, 2));

  await page.getByRole("button", { name: "Refresh 3D preview" }).click();
  const stats = page.locator(".sv-preview-stats");
  await expect(stats).toBeVisible({ timeout: 30_000 });
  await expect(stats).toContainText("24");
  await expect(page.locator(".sv-preview-stage canvas")).toBeVisible();

  await page.getByLabel("Venue name").fill(venueName);
  await page.getByLabel("City").fill("Testville");
  await page.getByLabel("Country").fill("Testland");
  await page.getByRole("button", { name: "Create venue" }).click();

  await page.waitForURL(/\/manage$/, { timeout: 30_000 });
  await expect(page.locator(".sv-flash")).toContainText(`Venue “${venueName}” created with 24 seats.`);
  await expect(page.locator(".sv-manage")).toContainText(venueName);

  // Invalid JSON in the builder is rejected with a clear message (no silent failure)
  await page.getByRole("link", { name: "New venue" }).click();
  await expect(page.locator("textarea.sv-code")).toHaveValue(/schema_version/, { timeout: 20_000 });
  await page.locator("textarea.sv-code").fill("{ not json");
  await page.getByRole("button", { name: "Refresh 3D preview" }).click();
  await expect(page.getByRole("alert")).toContainText("not valid JSON");

  // Event composer: pick the new venue, check the layout, then create a draft event
  await page.goto("/manage/events/new");
  const venueSelect = page.getByLabel("Venue");
  await expect(venueSelect.locator("option", { hasText: venueName })).toHaveCount(1, { timeout: 20_000 });
  const venueValue = await venueSelect.locator("option", { hasText: venueName }).getAttribute("value");
  await venueSelect.selectOption(venueValue ?? "");
  await page.getByLabel("Title").fill(eventTitle);

  // Remove the unused premium tier so the draft uses a single tier
  await page.getByRole("button", { name: /remove tier premium/i }).click();
  await page.getByRole("button", { name: "Check layout and inventory" }).click();
  const check = page.locator(".sv-check-result");
  await expect(check).toBeVisible({ timeout: 20_000 });
  await expect(check).toContainText("24 seats");
  await expect(check).toContainText("standard");
  await expect(check).toContainText("Every section tier has a price tier.");

  await page.getByRole("button", { name: "Create event" }).click();
  await page.waitForURL(/\/manage$/, { timeout: 30_000 });
  await expect(page.locator(".sv-flash")).toContainText(`Event “${eventTitle}” created with 24 seats as a draft.`);

  const manageRow = page.locator(".sv-manage-row", { hasText: eventTitle });
  await expect(manageRow).toContainText("Draft");
  await expect(manageRow).toContainText("24 available");

  // Publish it, verify the status flips, then unpublish to leave the public catalogue clean
  await manageRow.getByRole("button", { name: "Publish" }).click();
  await expect(page.locator(".sv-flash")).toContainText(`“${eventTitle}” is now published.`);
  await expect(page.locator(".sv-manage-row", { hasText: eventTitle })).toContainText("Published");
  await page.locator(".sv-manage-row", { hasText: eventTitle }).getByRole("button", { name: "Unpublish" }).click();
  await expect(page.locator(".sv-manage-row", { hasText: eventTitle })).toContainText("Draft");
});

test("attendee accounts cannot open organizer tools", async ({ page }) => {
  await page.goto("/login?next=/manage");
  if (process.env.SEATVERSE_E2E_URL) {
    await page.getByLabel("Email").fill("demo@seatverse.dev");
    await page.getByLabel("Password").fill("demo1234");
    await page.getByRole("button", {name:"Sign in",exact:true}).click();
  } else {
    await page.getByRole("button", { name: "Sign in as attendee" }).click();
  }
  await page.waitForURL(/\/manage$/, { timeout: 30_000 });
  await expect(page.getByText("Organizer access required")).toBeVisible();
  await page.goto("/manage/venues/new");
  await expect(page.getByText("Organizer access required")).toBeVisible();
});
