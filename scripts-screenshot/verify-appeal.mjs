// Smoke the appeal preview against the production build and capture the final UI.
import assert from "node:assert/strict";
import puppeteer from "puppeteer-core";

const base = "http://localhost:4173";
const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  async function login(username, password) {
    await page.goto(`${base}/login`, { waitUntil: "networkidle0" });
    await page.type('input[type="text"]', username);
    await page.type('input[type="password"]', password);
    await page.click("button.btn-primary");
    await page.waitForFunction(() => location.pathname === "/");
  }
  async function openClaim(number) {
    await page.goto(`${base}/claims/${encodeURIComponent(number)}`, { waitUntil: "networkidle0" });
    await page.waitForSelector("main .page-head .mono");
  }
  await login("demo", "claimquest-demo");
  const { supported, excluded } = await page.evaluate(async () => {
    const headers = { Authorization: `Bearer ${localStorage.getItem("cq_token")}` };
    const { items } = await (await fetch("/api/claims?status=denied&page_size=30&to=2026-10-31", { headers })).json();
    const details = await Promise.all(items.map(async ({ claim_number }) =>
      (await fetch(`/api/claims/${encodeURIComponent(claim_number)}`, { headers })).json()
    ));
    return {
      supported: details.find((d) => d.denial_code === "CQD01")?.claim_number,
      excluded: details.find((d) => d.denial_category === "Medical Necessity")?.claim_number,
    };
  });
  assert(supported && excluded, "Expected synthetic documentation and medical-necessity examples");
  await openClaim(excluded);
  assert.equal(await page.$(".appeal-controls"), null);
  await openClaim(supported);
  await page.click(".appeal-controls button");
  await page.waitForSelector("[aria-label='Appeal draft preview'] pre");
  const letter = await page.$eval(".appeal-review pre", (node) => node.textContent);
  assert(letter.includes(supported) && letter.includes("signed records") && letter.includes("DO NOT SEND"));
  await page.screenshot({ path: new URL("../screenshots/18-appeal-draft.png", import.meta.url).pathname });
  await page.click(".appeal-controls button");
  await page.waitForSelector(".appeal-review", { hidden: true });
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
  await page.click(".appeal-controls button");
  await page.waitForSelector(".appeal-review pre");
  assert(await page.$eval(".appeal-review", (node) => node.scrollWidth <= node.clientWidth));
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  if (process.env.CQ_MOBILE_CHECK_PATH) await page.screenshot({ path: process.env.CQ_MOBILE_CHECK_PATH, fullPage: true });
  await page.evaluate(() => localStorage.removeItem("cq_token"));
  await login("viewer", "claimquest-viewer");
  await openClaim(supported);
  assert.equal(await page.$(".appeal-controls"), null);
  console.log("Analyst preview and dismissal, narrow layout, medical-necessity exclusion, and viewer state verified.");
} finally {
  await browser.close();
}
