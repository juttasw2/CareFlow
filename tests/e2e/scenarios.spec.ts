import { expect, test, type Page } from "@playwright/test";

/** Scenarios S1 to S4 of the specification in the real web app, each scene loaded through the demo API; then the presentation mode. */

const PASSWORD = "careflow";

async function signIn(page: Page, username: string) {
  await page.goto("/login");
  await page.getByLabel("User name").fill(username);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

async function scene(page: Page, id: "S1" | "S2" | "S3" | "S4") {
  const res = await page.request.post("/api/demo/load", { data: { scene: id } });
  expect(res.ok()).toBeTruthy();
}

async function advance(page: Page, minutes: number) {
  const res = await page.request.post("/api/demo/advance", { data: { minutes } });
  expect(res.ok()).toBeTruthy();
}

async function signOut(page: Page) {
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
}

test("S1 admission: Léa admits Paul Rochat to bed 7 and his NEWS2 appears", async ({ page }) => {
  await signIn(page, "lea.fontaine");
  await scene(page, "S1");
  await page.goto("/ward");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Bed 7,/ })).toHaveCount(0);

  await page.getByRole("button", { name: "Admit patient" }).click();
  await page.getByRole("button", { name: "Use scenario S1 data" }).click();
  await expect(page.getByLabel("Patient number")).toHaveValue("2041873");
  await page.getByRole("button", { name: "Admit and start monitoring" }).click();

  // The simulator sends MON-07 readings every 5 seconds; the tile shows a score within seconds.
  await expect(page.getByRole("button", { name: /^Bed 7, .*Rochat.*, NEWS2 \d+$/i })).toBeVisible({ timeout: 20_000 });
});

test("S2 alarm and escalation: nobody acknowledges, Dr. Weber is alerted and closes the alarm with a note", async ({ page }) => {
  await signIn(page, "jonas.weber");
  await expect(page).toHaveURL(/\/escalations/);
  await scene(page, "S2");
  await advance(page, 1);
  // Paul deteriorates at 02:40; wait for the simulator's reading to raise the alarm.
  await expect.poll(async () => {
    const alarms = await (await page.request.get("/api/alarms?scope=open")).json();
    return alarms.some((a: { bed: number; state: string }) => a.bed === 7 && a.state === "raised");
  }, { timeout: 20_000 }).toBe(true);

  await advance(page, 10);
  await page.goto("/escalations");
  const card = page.locator(".esc-card").filter({ hasText: /Rochat/i });
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Close with note" }).click();
  await page.getByLabel("What was done? (required)").fill("Furosemide 40 mg IV, oxygen 2 l/min. Breathing easier.");
  await page.getByRole("button", { name: "Close alarm" }).click();
  await expect(page.getByText("Alarm closed, bed 7")).toBeVisible();
  await expect(card).toHaveCount(0);
});

test("S3 handover: Léa adds a remark, Nadia confirms every patient", async ({ page }) => {
  await signIn(page, "lea.fontaine");
  await scene(page, "S3");
  await page.goto("/handover");
  const paul = page.locator(".ho-item").filter({ hasText: /Rochat/i });
  await paul.getByPlaceholder("What should the next nurse know?").fill("Diuretic given at 02:55; check weight and fluid balance.");
  await paul.getByRole("button", { name: "Save remark" }).click();
  await expect(page.getByText("Remark saved, bed 7")).toBeVisible();
  await signOut(page);

  await signIn(page, "nadia.rossier");
  await page.goto("/handover");
  await expect(paul).toContainText("Diuretic given at 02:55");
  const confirm = page.getByRole("button", { name: "Confirm takeover" });
  const n = await confirm.count();
  expect(n).toBeGreaterThan(0);
  for (let i = 0; i < n; i++) {
    await confirm.first().click();
    await expect(confirm).toHaveCount(n - i - 1);
  }
  await expect(page.getByText("Handover completed")).toBeVisible();
});

test("S4 data protection request: Thomas lists and exports who opened Paul's data", async ({ page }) => {
  await signIn(page, "thomas.brunner");
  await scene(page, "S4");
  await page.goto("/admin/access-log");
  const select = page.getByLabel("Patient", { exact: true });
  const option = select.locator("option", { hasText: /Rochat/i });
  await select.selectOption({ value: (await option.getAttribute("value"))! });
  await expect(page.locator("tbody tr").first()).toContainText(/Rochat/i);
  await expect(page.locator("tbody")).toContainText("Léa Fontaine");
  await expect(page.locator("tbody")).toContainText("Jonas Weber");

  await page.getByRole("button", { name: "Check integrity" }).click();
  await expect(page.getByText(/Hash chain intact: \d+ entries/)).toBeVisible();

  const exports = () => page.locator("tbody tr", { hasText: "Access log CSV" }).count();
  const before = await exports();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("careflow-access-log.csv");
  // One click is logged as one export.
  await expect.poll(exports).toBe(before + 1);
});

test("C4-F2 a nurse cannot open administration pages", async ({ page }) => {
  await signIn(page, "lea.fontaine");
  const res = await page.goto("/admin/users");
  expect(res?.status()).toBe(403);
  await expect(page.getByText("Access denied")).toBeVisible();
});

test("Presentation: a live step shows the app in persona frames at a still story moment", async ({ page }) => {
  await page.goto("/present#8"); // S2, 02:51: Paul's alarm was escalated to Dr. Weber at 02:50
  await expect(page.getByText("10 minutes without a reaction")).toBeVisible();
  const tablet = page.frameLocator('iframe[name="careflow:lea.fontaine:tablet"]');
  const phone = page.frameLocator('iframe[name="careflow:jonas.weber:phone"]');
  await expect(tablet.getByText("ROCHAT, Paul").first()).toBeVisible({ timeout: 20_000 });
  await expect(tablet.getByText("Escalated to doctor 02:50")).toBeVisible();
  await expect(phone.getByRole("heading", { name: "Escalations" })).toBeVisible();
  await expect(phone.getByText("ROCHAT, Paul").first()).toBeVisible();
  const demo = await (await page.request.get("/api/demo")).json();
  expect(demo).toMatchObject({ minute: 171, running: false });

  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(/#9$/);
  await expect(page.getByText("Handover, patient by patient")).toBeVisible();
});

test("Presentation: the NEWS2 code slide shows the real source and Paul's score", async ({ page }) => {
  await page.goto("/present#7"); // right after Paul's alarm in S2
  await expect(page.locator(".code-block").first()).toContainText("export function scoreVital");
  await expect(page.locator(".code-block").last()).toContainText("export function alarmLevel");
  await expect(page.locator(".news-table tfoot")).toContainText("6");
  await expect(page.locator(".news-table tfoot")).toContainText("medium risk");
});
