import { expect, type Page, test } from "@playwright/test";

const ARENA_EXPLORE = "/events/aurora-afterglow-world-tour/explore";

/** Open the arena explore page and wait until the 3D seat inventory is ready. */
async function openArena(page: Page) {
  await page.goto(ARENA_EXPLORE);
  await expect(page.getByTestId("selection-tray")).toBeVisible({ timeout: 90_000 });
  await expect(page.locator(".sv-canvas canvas")).toBeVisible();
}

/** Open the seat index (if it is closed) and click the n-th available seat chip. */
async function pickSeat(page: Page, n: number) {
  const index = page.getByTestId("seat-index");
  if (!(await index.isVisible())) {
    await page.getByRole("button", { name: /^(seat index|hide seat index)$/i }).click();
  }
  await expect(index).toBeVisible();
  const available = index.locator(".sv-seatchip--available");
  await expect(available.nth(n)).toBeVisible();
  const code = await available.nth(n).getAttribute("data-seat-code");
  await available.nth(n).click();
  await expect(page.getByTestId("viewfinder")).toBeHidden();
  await page.locator(".sv-chip-preview").last().click();
  return code ?? "";
}

async function returnToVenue(page: Page) {
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("viewfinder")).toBeHidden();
}

test("inspecting a selected seat moves the camera to its seat view and shows the viewfinder", async ({ page }) => {
  await openArena(page);
  const code = await pickSeat(page, 0);
  expect(code).toMatch(/^[A-Za-z0-9]+-R\d+-S\d+$/);

  const viewfinder = page.getByTestId("viewfinder");
  await expect(viewfinder).toBeVisible();
  await expect(viewfinder).toContainText("Your view from");
  await expect(viewfinder).toContainText("In your selection");
  await expect(viewfinder).toContainText("Geometry-based preview: camera at 1.15 m seated eye height");
  await expect(viewfinder).toContainText("To stage centre");
  await expect(viewfinder).toContainText("Sightline");
  // The 3D canvas stays mounted while the camera is at the seat
  await expect(page.locator(".sv-canvas canvas")).toBeVisible();
  await expect(page.locator(".sv-lookhint")).toBeVisible();

  // Escape returns to the venue overview and keeps the selection
  await page.keyboard.press("Escape");
  await expect(viewfinder).toBeHidden();
  const tray = page.getByTestId("selection-tray");
  await expect(tray).toContainText("1 seat");
  await expect(tray).toContainText("Hold seat");
  // The seat index stays open and highlights the selected seat
  await expect(page.getByTestId("seat-index")).toBeVisible();
  await expect(page.locator(`[data-seat-code="${code}"]`)).toHaveClass(/sv-seatchip--selected/);
});

test("hold two seats, sign in through the dialog, confirm the booking and see it in booking history", async ({ page }) => {
  test.setTimeout(420_000);
  await openArena(page);

  await pickSeat(page, 0);
  await expect(page.getByTestId("viewfinder")).toBeVisible();
  await returnToVenue(page);

  await pickSeat(page, 1);
  await expect(page.getByTestId("viewfinder")).toBeVisible();
  await returnToVenue(page);

  const tray = page.getByTestId("selection-tray");
  await expect(tray).toContainText("2 seats");
  await expect(tray.locator(".sv-seat-chip")).toHaveCount(2);
  await tray.getByRole("button", { name: /hold 2 seats/i }).press("Enter");

  // Signed out: the dialog asks for credentials, then continues the hold automatically
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Sign in to hold seats");
  if (process.env.SEATVERSE_E2E_URL) {
    await dialog.locator('input[type="email"]').fill("demo@seatverse.dev");
    await dialog.locator('input[type="password"]').fill("demo1234");
  } else {
    await dialog.getByRole("button", { name: /use the demo attendee/i }).press("Enter");
  }
  await dialog.locator('button[type="submit"]').press("Enter");

  await page.waitForURL(/\/checkout$/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "Review your seats" })).toBeVisible({ timeout: 60_000 });
  await expect(page.locator(".sv-order-list li")).toHaveCount(2);
  await expect(page.locator(".sv-checkout-side")).toContainText("demo payment provider");
  await expect(page.locator(".sv-timer")).toContainText(/0[0-8]:\d\d/);

  await page.getByRole("button", { name: /confirm booking/i }).click();
  await page.waitForURL(/\/bookings\/SV-[A-Z0-9]{8}$/, { timeout: 30_000 });
  const reference = await page.getByTestId("booking-reference").textContent();
  expect(reference).toMatch(/^SV-[A-Z0-9]{8}$/);
  await expect(page.getByText("Booking confirmed")).toBeVisible();
  await expect(page.locator(".sv-confirmation-panel .sv-order-list li")).toHaveCount(2);

  await page.getByRole("link", { name: "All bookings" }).click();
  await expect(page).toHaveURL(/\/bookings$/);
  await expect(page.locator(".sv-booking-row").first()).toContainText(reference ?? "");
  await expect(page.locator(".sv-booking-row").first()).toContainText("Aurora Afterglow");
});

test("compare two seats side by side with their geometry views", async ({ page }) => {
  test.setTimeout(300_000);
  await openArena(page);

  await pickSeat(page, 0);
  await page.getByTestId("viewfinder").getByRole("button", { name: "Add to compare" }).press("Enter");
  await expect(page.getByTestId("viewfinder").getByRole("button", { name: "In compare" })).toBeVisible();
  await returnToVenue(page);

  await pickSeat(page, 1);
  await page.getByTestId("viewfinder").getByRole("button", { name: "Add to compare" }).press("Enter");
  await returnToVenue(page);

  const tray = page.getByTestId("selection-tray");
  await tray.getByRole("button", { name: /compare \(2\)/i }).press("Enter");
  await page.waitForURL(/\/compare$/);

  await expect(page.getByRole("heading", { name: "Compare seats" })).toBeVisible({ timeout: 60_000 });
  const cards = page.locator(".sv-compare-card");
  await expect(cards).toHaveCount(2);
  // Each card renders the seat's own geometry view in a small canvas
  await expect(page.locator(".sv-compare-view canvas")).toHaveCount(2, { timeout: 60_000 });
  const grid = page.locator(".sv-compare-grid");
  await expect(grid).toContainText("Price");
  await expect(grid).toContainText("Lowest price");
  await expect(grid).toContainText("Sightline estimate");
  await expect(grid).toContainText("Modelled obstructions");
  await expect(grid).toContainText("None detected");

  // Removing a seat from the comparison updates the table
  await cards.first().getByRole("button", { name: /remove from comparison/i }).click();
  await expect(page.locator(".sv-compare-card")).toHaveCount(1);

  await page.getByRole("link", { name: "Open 3D seat map" }).click();
  await expect(page).toHaveURL(/\/explore$/);
});
