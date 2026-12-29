import { mkdirSync } from "node:fs";
import { resolve } from "node:path";

import { expect, test } from "@playwright/test";

const artifacts = resolve(process.cwd(), "artifacts");

test("tour the enclosed cinema hall perspectives, inspect two seat views, and compare them", async ({ page }) => {
  test.setTimeout(360_000);
  mkdirSync(artifacts, { recursive: true });
  await page.goto("/events/night-train-to-oslo/explore");
  await expect(page.getByTestId("selection-tray")).toBeVisible({ timeout: 90_000 });
  await expect(page.getByRole("combobox", { name: "Auditorium lighting" })).toBeVisible();
  await page.getByRole("combobox", { name: "Auditorium lighting" }).selectOption("inspection");
  await page.waitForTimeout(1200);
  await page.screenshot({ path: resolve(artifacts, "cinema-auditorium.png") });

  await page.getByRole("button", { name: "Front", exact: true }).click();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: resolve(artifacts, "cinema-front-view.png") });
  await page.getByRole("button", { name: "Overview", exact: true }).click();
  await page.waitForTimeout(1200);

  const indexButton = page.getByRole("button", { name: "Seat index" });
  await indexButton.click();
  const available = page.locator(".sv-seatchip--available");
  await expect(available.first()).toBeVisible();
  await available.first().click();
  await expect(page.getByTestId("viewfinder")).toBeHidden();
  await page.locator(".sv-chip-preview").last().click();
  let viewfinder = page.getByTestId("viewfinder");
  await expect(viewfinder).toBeVisible();
  await page.screenshot({ path: resolve(artifacts, "cinema-seat-a.png") });
  await viewfinder.getByRole("button", { name: "Add to compare" }).click();
  await page.getByRole("button", { name: "Back to venue" }).click();

  await expect(available.first()).toBeVisible();
  await available.first().click();
  await expect(page.getByTestId("viewfinder")).toBeHidden();
  await page.locator(".sv-chip-preview").last().click();
  viewfinder = page.getByTestId("viewfinder");
  await expect(viewfinder).toBeVisible();
  await page.screenshot({ path: resolve(artifacts, "cinema-seat-b.png") });
  await viewfinder.getByRole("button", { name: "Add to compare" }).click();
  await page.getByRole("button", { name: "Back to venue" }).click();

  await page.getByTestId("selection-tray").getByRole("button", { name: /compare \(2\)/i }).click();
  await expect(page.getByRole("heading", { name: "Compare seats" })).toBeVisible({ timeout: 60_000 });
  await expect(page.locator(".sv-compare-view canvas")).toHaveCount(2, { timeout: 60_000 });
  await page.screenshot({ path: resolve(artifacts, "cinema-seat-comparison.png"), fullPage: true });

});

test("inspect authored models in the development-only studio", async ({ page }) => {
  mkdirSync(artifacts, { recursive: true });
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto((process.env.SEATVERSE_STUDIO_URL || "") + "/__internal/seat-model-inspection");
  await expect(page.getByTestId("seat-model-inspection")).toBeVisible();
  await expect(page.locator(".sv-seatlab-canvas canvas")).toBeVisible();
  await page.waitForTimeout(500);
  for (const label of ["Premium", "Luxury recliner", "VIP leather recliner", "Theatre", "Concert", "Accessible"]) {
    const modelButton = page.getByRole("button", { name: label, exact: true });
    await modelButton.click();
    await expect(modelButton).toHaveAttribute("aria-pressed", "true");
  }
  await page.getByRole("button", { name: "Standard", exact: true }).click();
  for (const [slug, label] of [["front", "Front"], ["side", "Side"], ["rear", "Rear"], ["three-quarter", "Three-quarter"], ["close-up", "Close-up"]] as const) {
    await page.getByRole("button", { name: label, exact: true }).click();
    await page.waitForTimeout(150);
    await page.screenshot({ path: resolve(artifacts, `seat-model-standard-${slug}.png`) });
  }
  await page.getByRole("button", { name: "VIP leather recliner", exact: true }).click();
  await page.screenshot({ path: resolve(artifacts, "seat-model-vip-close-up.png") });
});
