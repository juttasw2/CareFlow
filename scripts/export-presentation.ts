/// <reference lib="dom" />
/**
 * Exports the presentation (all slides and live steps) as a PDF handout, one page per step.
 *
 *   npm run dev                  (or npm start; the server must run in demo mode)
 *   npm run present:pdf          → CareFlow-presentation.pdf
 *
 * Options: CAREFLOW_URL (default http://localhost:3000), first argument = output file.
 * Moves the story clock of the running server, like clicking through the presentation does.
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "@playwright/test";
import { STEPS } from "../client/src/present/steps";

const BASE = process.env.CAREFLOW_URL ?? "http://localhost:3000";
const OUT = path.resolve(process.argv[2] ?? "CareFlow-presentation.pdf");
const W = 1600;
const H = 900;

async function launch(): Promise<Browser> {
  try {
    return await chromium.launch({ channel: "chrome" });
  } catch {
    return chromium.launch();
  }
}

/** Waits until the step is shown: right address, no loading overlay, every visible frame rendered. */
async function settle(page: Page, n: number) {
  await page.waitForFunction((n) => location.hash === `#${n}` && !document.querySelector(".present-busy, .present-transition"), n, { timeout: 30_000 });
  if (STEPS[n - 1].kind !== "live") return page.waitForTimeout(600);
  await page.waitForFunction(() => {
    const frames = Array.from(document.querySelectorAll<HTMLIFrameElement>(".device:not(.off) iframe"));
    return frames.length > 0 && frames.every((f) => (f.contentDocument?.querySelector("main")?.textContent ?? "").trim().length > 40);
  }, undefined, { timeout: 30_000 });
  await page.waitForTimeout(2500); // first monitor readings, fonts and charts
}

async function main() {
  const browser = await launch();
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1.5 });
  const status = await page.request.get(`${BASE}/api/demo`).catch(() => null);
  if (!status?.ok()) throw new Error(`No CareFlow server in demo mode at ${BASE}. Start it with "npm run dev" first.`);

  const shots: string[] = [];
  await page.goto(`${BASE}/present?export#1`);
  for (let n = 1; n <= STEPS.length; n++) {
    if (n > 1) await page.keyboard.press("ArrowRight");
    await settle(page, n);
    shots.push((await page.screenshot({ type: "jpeg", quality: 88 })).toString("base64"));
    console.log(`${String(n).padStart(2)}/${STEPS.length} ${STEPS[n - 1].title}`);
  }

  const pdf = await browser.newPage();
  await pdf.setContent(`<!doctype html><style>
    @page { size: ${W}px ${H}px; margin: 0 }
    body { margin: 0 }
    .page { display: block; width: ${W}px; height: ${H}px; break-after: page }
    img { display: block; width: 100%; height: 100% }
  </style>${shots
    .map((s) => `<div class="page"><img src="data:image/jpeg;base64,${s}"></div>`)
    .join("")}`);
  writeFileSync(OUT, await pdf.pdf({ width: `${W}px`, height: `${H}px`, printBackground: true }));
  await browser.close();
  console.log(`Saved ${OUT}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
