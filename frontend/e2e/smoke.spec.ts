import { expect, test } from "@playwright/test";

test("landing page shows the live 3D venue hero, venues and the honesty statement", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/See the view\s*from your seat\./);
  // The hero renders the Standard room (WebGL canvas). SwiftShader can take a while to compile shaders.
  await expect(page.locator(".sv-hero-webgl canvas")).toBeVisible({ timeout: 60_000 });
  await expect(page.locator(".sv-hero-tag")).toContainText("Standard", { timeout: 30_000 });
  await expect(page.locator(".sv-hero-tag")).toContainText("284 seats");
  await expect(page.locator(".sv-venue-row").filter({hasText:"Aurora Arena"})).toContainText("8,340 seats");

  const venueRows = page.locator(".sv-venue-row");
  await expect(venueRows.first()).toBeVisible({ timeout: 20_000 });
  // Five seeded venues, plus any venue created through the builder (for example by the organizer E2E test)
  expect(await venueRows.count()).toBeGreaterThanOrEqual(5);
  await expect(page.locator(".sv-venues-strip")).toContainText("Aurora Arena");
  await expect(page.locator(".sv-venues-strip")).toContainText("Meridian Oval");
  await expect(page.locator(".sv-honesty")).toContainText("What this preview is — and what it is not.");
  await expect(page.locator(".sv-honesty")).toContainText("A camera placed at the selected seat's stored coordinates");
  await expect(page.locator(".sv-honesty")).toContainText("A connection to a live ticket provider");
});

test("events catalogue filters by category and opens an event page", async ({ page }) => {
  await page.goto("/events");
  await expect(page.getByRole("heading", { name: "Events on sale" })).toBeVisible();
  const rows = page.locator(".sv-event-row");
  await expect(rows.first()).toBeVisible({ timeout: 20_000 });
  const total = await rows.count();
  expect(total).toBeGreaterThanOrEqual(5);
  await expect(page.locator(".sv-event-list")).toContainText("Aurora Afterglow — World Tour");

  await page.locator(".sv-filter-chips").getByRole("button", { name: "Cinema" }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Night Train to Oslo");
  await expect(rows.first()).toContainText("Lumen Cinema");

  await page.getByRole("button", { name: "All" }).click();
  await page.getByPlaceholder("Search events or performers").fill("Vela Nova");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Aurora Afterglow");

  await rows.first().click();
  await expect(page).toHaveURL(/\/events\/aurora-afterglow-world-tour$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Aurora Afterglow");
  await expect(page.locator(".sv-price-list")).toContainText("Front floor & bowl sides");
  await expect(page.getByRole("link", { name: "Open the 3D seat map" })).toBeVisible();
});

test("unknown routes show a helpful not-found state", async ({ page }) => {
  await page.goto("/this-page-does-not-exist");
  await expect(page.getByText("This page does not exist")).toBeVisible();
  await page.getByRole("link", { name: "Browse events" }).click();
  await expect(page).toHaveURL(/\/events$/);
});
