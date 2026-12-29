import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";

test("built cinema: authored seats, preview, comparison, hold and confirmation", async ({ page }) => {
  test.setTimeout(360_000);
  const artifacts = resolve(process.cwd(), "artifacts", "dot-release");
  mkdirSync(artifacts, { recursive: true });
  const errors: string[] = [];
  const consoleErrors: string[] = [];
  const missingModels: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", msg => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("response", response => {
    if (response.url().includes("/models/") && response.status() >= 400) missingModels.push(response.url());
  });

  await page.goto("/events/night-train-to-oslo");
  await expect(page.getByText(/Fictional event.*Demonstration only/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Auditorium previews" })).toBeVisible();
  await expect(page.getByText(/not a separately bookable showtime/)).toBeVisible();
  await page.getByRole("link", {name: /10:30 AM/}).click();

  const tray = page.getByTestId("selection-tray");
  await expect(tray).toBeVisible({ timeout: 90_000 });
  await expect(page.locator("canvas[data-seat-source='blender-glb']").first()).toBeVisible({ timeout: 90_000 });
  await expect(page.locator("canvas[data-projection-ready='true']").first()).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: resolve(artifacts, "cinema-overview.png") });
  const index = page.getByTestId("seat-index");
  if (!(await index.isVisible())) await page.getByRole("button", { name: /^(seat index|hide seat index)$/i }).click();
  const available = index.locator(".sv-seatchip--available");
  for (let selected = 0; selected < 2; selected++) {
    await expect(available.first()).toBeVisible();
    await available.first().click();
    await page.locator(".sv-chip-preview").last().click();
    const view = page.getByTestId("viewfinder");
    await expect(view).toBeVisible();
    await view.getByRole("button", { name: "Add to compare" }).click();
    await page.screenshot({ path: resolve(artifacts, "seat-view-" + (selected + 1) + ".png") });
    await page.keyboard.press("Escape");
    await expect(view).toBeHidden();
  }
  await tray.getByRole("button", { name: /compare \(2\)/i }).click();
  await expect(page.getByRole("heading", { name: "Compare seats" })).toBeVisible({ timeout: 60_000 });
  await expect(page.locator(".sv-compare-view canvas")).toHaveCount(2, { timeout: 60_000 });
  await expect(page.locator(".sv-compare-view canvas[data-projection-ready='true']")).toHaveCount(2, { timeout: 30_000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: resolve(artifacts, "seat-comparison.png"), fullPage: true });

  await page.goBack();
  await expect(tray).toContainText("2 seats", { timeout: 60_000 });
  await tray.getByRole("button", { name: /hold 2 seats/i }).click();
  const login = page.getByRole("dialog");
  await expect(login).toBeVisible();
  await login.locator('input[type="email"]').fill("demo@seatverse.dev");
  await login.locator('input[type="password"]').fill("demo1234");
  await login.locator('button[type="submit"]').click();
  await page.waitForURL(/\/checkout$/, { timeout: 60_000 });
  await expect(page.getByRole("heading", { name: "Review your seats" })).toBeVisible();
  await expect(page.locator(".sv-order-list li")).toHaveCount(2);
  await expect(page.locator(".sv-checkout-side")).toContainText("demo payment provider");
  await page.screenshot({ path: resolve(artifacts, "checkout.png"), fullPage: true });
  await page.getByRole("button", { name: /confirm booking/i }).click();
  await page.waitForURL(/\/bookings\/SV-[A-Z2-9]{8}$/, { timeout: 60_000 });
  await expect(page.getByText("Booking confirmed")).toBeVisible();
  await page.screenshot({ path: resolve(artifacts, "confirmation.png"), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /See the view from your seat/i })).toBeVisible();
  await expect(page.locator("canvas[data-seat-source='blender-glb']").first()).toBeVisible({ timeout: 90_000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
  await page.screenshot({ path: resolve(artifacts, "mobile-home.png") });
  expect(missingModels).toEqual([]);
  expect(consoleErrors).toEqual([]);
  expect(errors).toEqual([]);
});

