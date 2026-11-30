import { expect, test, type Page } from "@playwright/test";

/** End-to-end tests of the A1 scenarios S1, S3, S4 and S5 through the web UI. */

async function login(page: Page, username: string) {
  await page.goto("/");
  await page.getByLabel("User name").fill(username);
  await page.getByLabel("Password").fill("careflow");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("button", { name: "Log out" })).toBeVisible();
}

test("S1: patient books a follow-up consultation and sees it in the list", async ({ page }) => {
  await login(page, "anna.keller");
  await expect(page.getByRole("heading", { name: "My appointments" })).toBeVisible();
  const before = await page.locator(".list-item").count();
  await page.locator(".slot").first().click();
  await page.getByRole("button", { name: "Confirm booking" }).click();
  await expect(page.getByText("Appointment booked")).toBeVisible();
  await expect(page.locator(".list-item")).toHaveCount(before + 1);
});

test("S3: nurse sees a critical alarm on the ward dashboard and acknowledges it", async ({ page, request }) => {
  const t0 = Date.now() - 40_000;
  for (const t of [t0, t0 + 35_000]) {
    const res = await request.post("/api/device-data", {
      headers: { "x-device-key": "e2e-key" },
      data: { serialNo: "MON-1001", timestamp: new Date(t).toISOString(), readings: [{ vitalSign: "spo2", value: 84 }] },
    });
    expect(res.status()).toBe(202);
  }
  await login(page, "sarah.rossi");
  await expect(page.getByRole("heading", { name: "Ward monitoring" })).toBeVisible();
  await expect(page.getByText("1 open alarm")).toBeVisible();
  const card = page.getByRole("article", { name: /Bed 12, Peter Graf/ });
  await expect(card.getByText(/HIGH · SpO₂ 84/)).toBeVisible();
  await card.getByRole("button", { name: "Acknowledge" }).click();
  await expect(page.getByText("No open alarms.")).toBeVisible();
});

test("S5: nurse of another department needs break-the-glass; restricted section stays hidden", async ({ page }) => {
  await login(page, "lea.fischer");
  await page.goto("/#/patient/p-anna");
  await expect(page.getByRole("heading", { name: "Emergency access (break-the-glass)" })).toBeVisible();
  await page.getByLabel("Reason").selectOption({ index: 1 });
  await page.getByLabel("Details (required)").fill("Found unresponsive in waiting area");
  await page.getByRole("button", { name: "Open record in emergency" }).click();
  await expect(page.getByRole("heading", { name: "Anna Keller" })).toBeVisible();
  await expect(page.getByText("Emergency access – logged")).toBeVisible();
  await expect(page.getByText(/restricted these sections: psychiatry/)).toBeVisible();

  await page.getByRole("button", { name: "Log out" }).click();
  await login(page, "thomas.frei");
  await expect(page.getByText(/1\s+emergency accesses/)).toBeVisible();
  await page.getByRole("button", { name: "Verify hash chain" }).click();
  await expect(page.getByText(/Chain valid/)).toBeVisible();
});

test("S4: transfer from the emergency department to cardiology", async ({ browser }) => {
  const ed = await browser.newPage();
  await login(ed, "nina.huber");
  await ed.goto("/#/patient/p-maria");
  await ed.getByText("Request transfer to another department").click();
  await ed.getByLabel("Transfer to").selectOption({ label: "Cardiology" });
  await ed.getByLabel("Reason").fill("NSTEMI confirmed, cardiology care");
  await ed.getByRole("button", { name: "Request transfer" }).click();
  await expect(ed.getByRole("heading", { name: "Patient transfers" })).toBeVisible();

  const cardio = await browser.newPage();
  await login(cardio, "sarah.rossi");
  await cardio.goto("/#/transfers");
  await cardio.getByRole("button", { name: "Review and accept" }).click();
  await expect(cardio.getByText("Suspected NSTEMI")).toBeVisible();
  await cardio.getByRole("button", { name: "Accept and reserve bed" }).click();
  await expect(cardio.getByText("Transfer accepted. Bed reserved.")).toBeVisible();

  await ed.reload();
  await ed.getByRole("button", { name: "Patient leaves ward" }).click();
  await expect(ed.getByText(/Unpaired: MON-1002/)).toBeVisible();

  await cardio.reload();
  await cardio.getByRole("button", { name: "Confirm arrival" }).click();
  await expect(cardio.getByText("Arrival confirmed")).toBeVisible();
});
