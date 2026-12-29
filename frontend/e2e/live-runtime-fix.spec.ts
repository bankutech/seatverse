import { createHmac } from "node:crypto";
import { expect, test } from "@playwright/test";

const BASE_URL = process.env.SEATVERSE_E2E_URL || "http://127.0.0.1:18018";

test.describe("Live runtime fix verification (isolated built app)", () => {
  test("readiness, empty checkout copy, homepage labels, auth persistence, 3D formats, and sandbox payment intent", async ({ page }) => {
    test.setTimeout(360_000);
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    const ready = await page.request.get(`${BASE_URL}/api/ready`);
    expect(ready.status()).toBe(200);
    const readyBody = await ready.json();
    expect(readyBody.ready).toBe(true);
    expect(readyBody.database).toBe("ok");

    await page.goto(`${BASE_URL}/checkout`);
    await expect(page.getByText("Nothing is on hold")).toBeVisible();
    expect(page.url()).toContain("/checkout");

    await page.goto(`${BASE_URL}/login?next=/checkout`);
    await expect(page.getByText(/stay on hold for a few minutes/i)).toHaveCount(0);

    await page.goto(`${BASE_URL}/`);
    await expect(page.getByRole("button", { name: /Front: Row/i })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/^\d+\s*\/\s*\d+$/)).toHaveCount(0);

    await page.goto(`${BASE_URL}/login?next=/manage`);
    await page.getByLabel("Email").fill("organizer@seatverse.dev");
    await page.getByLabel("Password").fill("organizer1234");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/manage$/);
    await expect(page.getByRole("heading", { name: /Manage/i })).toBeVisible({ timeout: 10_000 });

    await page.reload();
    await expect(page.getByRole("heading", { name: /Manage/i })).toBeVisible({ timeout: 10_000 });
    await page.goto(`${BASE_URL}/manage/desk`);
    await expect(page.getByRole("heading", { name: "Box office" })).toBeVisible({ timeout: 10_000 });
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page.getByRole("link", { name: /Sign in/i })).toBeVisible({ timeout: 10_000 });

    await page.goto(`${BASE_URL}/login?next=/events`);
    await page.getByLabel("Email").fill("demo@seatverse.dev");
    await page.getByLabel("Password").fill("demo1234");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`^${BASE_URL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/events$`));

    await page.goto(`${BASE_URL}/manage/desk`);
    await expect(page).toHaveURL(new RegExp(`^${BASE_URL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/manage$`));

    await page.goto(`${BASE_URL}/events/aurora-afterglow-world-tour/explore`);
    await expect(page.locator("canvas").first()).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("3D preview unavailable")).not.toBeVisible();

    await page.goto(`${BASE_URL}/practice`);
    const formatSelect = page.getByLabel("Auditorium format");
    await expect(formatSelect).toBeVisible({ timeout: 15_000 });
    const rooms = {imax:"Large format", dolby:"Premium surround", "4dx":"Motion", screenx:"Panoramic", recliner:"Luxury", standard:"Standard"};
    for (const [fmt,title] of [...Object.entries(rooms), ...Object.entries(rooms)]) {
      const start = Date.now();
      await formatSelect.selectOption(fmt);
      await expect(page.locator("h1")).toHaveText(title);
      await expect(page.locator("canvas[data-seat-source=blender-glb][data-rendered=true]")).toBeVisible({ timeout: 45000 });
      console.log(fmt,Date.now()-start, "ms", await page.locator("canvas").count(), "canvas");
      await expect(page.getByText("3D preview unavailable")).not.toBeVisible();
    }

    await page.locator("canvas").first().evaluate(canvas => {
      (canvas as HTMLCanvasElement).getContext("webgl2")!.getExtension("WEBGL_lose_context")!.loseContext();
    });
    await expect(page.getByText("3D connection interrupted")).toBeVisible();
    await page.getByRole("button",{name:"Retry 3D preview"}).click();
    await expect(page.locator("canvas[data-seat-source=blender-glb]")).toBeVisible({timeout:45000});
    await page.goto(`${BASE_URL}/events/night-train-to-oslo/explore`);
    await expect(page.locator("canvas").first()).toBeVisible({ timeout: 60_000 });
    await page.getByRole("button", { name: "Seat index" }).click();
    const index = page.getByTestId("seat-index");
    const availableButtons = index.locator(".sv-seatchip--available");
    await expect(availableButtons.first()).toBeVisible({ timeout: 15_000 });
    await availableButtons.first().click();
    await availableButtons.first().click();
    await page.getByRole("button", { name: /Hold 2 seats/i }).click();
    await expect(page).toHaveURL(/\/checkout$/, { timeout: 15_000 });
    await page.getByRole("button", { name: /Create pending payment intent/i }).click();
    await expect(page.getByTestId("payment-intent-status")).toContainText("pending", { timeout: 10_000 });

    const secret = process.env.PAYMENT_WEBHOOK_SECRET;
    if (secret && /^http:\/\/127[.]0[.]0[.]1:/.test(BASE_URL)) {
      const ref = await page.getByTestId("payment-intent-status").locator("code").innerText();
      await page.reload();
      await expect(page.getByTestId("payment-intent-status")).toContainText(ref);
      const endpoint = BASE_URL+"/api/payments/intents/"+ref;
      const pi = await (await page.request.get(endpoint)).json();
      const data = JSON.stringify({event_type:"payment.succeeded",event_id:"qa-"+ref,intent_ref:ref,
        provider_intent_id:pi.provider_intent_id,amount_cents:pi.amount_cents,currency:pi.currency});
      const notify = () => page.request.post(BASE_URL+"/api/payments/webhooks/demo",{data,headers:{
        "Content-Type":"application/json","X-SeatVerse-Signature":createHmac("sha256",secret).update(data).digest("hex")}});
      expect(await (await notify()).json()).toMatchObject({status:"succeeded",duplicate:false});
      expect(await (await notify()).json()).toMatchObject({duplicate:true});
      await expect(page).toHaveURL(/\/bookings$/);
      await page.locator(".sv-booking-row").first().click();
      await expect(page.getByText("Booking confirmed")).toBeVisible();
      await page.screenshot({path:"artifacts/qa-ticket.png"});
      await page.getByRole("button",{name:"Cancel booking"}).click();
      await page.getByRole("button",{name:"Yes, give up these seats"}).click();
      await expect(page.getByText(/Booking cancelled[.] Not valid/)).toBeVisible();
      expect(await (await page.request.get(endpoint)).json()).toMatchObject({status:"refunded"});
    }
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(`${BASE_URL}/`);
    await expect(page.getByRole("heading", { name: /See the view/i })).toBeVisible();

    expect(consoleErrors.filter((e) => !e.includes("favicon"))).toEqual([]);
  });
});
