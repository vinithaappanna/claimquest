import assert from "node:assert/strict";
import puppeteer from "puppeteer-core";

const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
try {
  const page = await browser.newPage();
  const base = "http://localhost:4173";
  await page.setViewport({ width: 1440, height: 1050, deviceScaleFactor: 1 });
  await page.goto(`${base}/login`, { waitUntil: "networkidle0" });
  await page.type('input[type="text"]', "demo");
  await page.type('input[type="password"]', "claimquest-demo");
  await page.click("button.btn-primary");
  await page.waitForFunction(() => location.pathname === "/");
  await page.goto(`${base}/risk`, { waitUntil: "networkidle0" });
  await page.waitForSelector(".risk-queue-table tbody tr");
  if (process.env.CQ_OVERVIEW_CHECK_PATH) await page.screenshot({ path: process.env.CQ_OVERVIEW_CHECK_PATH });
  const capture = (expected, act) => {
    const response = page.waitForResponse(r => {
      const u = new URL(r.url());
      return r.ok() && u.pathname === "/api/predictions/high-risk" && u.searchParams.get("scope") === "open" && expected(u.searchParams);
    });
    return act().then(() => response).then(r => r.json());
  };
  const payerId = await page.$eval('#queue-payer', el => [...el.options].find(o => o.text === 'Meridian Health Plan').value);
  const scoped = await capture(p => p.get("payer_id") === payerId && p.get("min_risk") === "0.25", () => page.select("#queue-payer", payerId));
  assert(scoped.total > 10);
  assert(scoped.items.every(row => row.status === "pending" && row.payer === "Meridian Health Plan" && row.risk_score >= 0.25));
  await page.waitForFunction(() => document.querySelector(".risk-queue .pager span")?.textContent.startsWith("Page 1"));
  const next = await capture(p => p.get("page") === "2", () => page.click(".risk-queue .pager button:last-child"));
  assert(next.items.every(row => !scoped.items.some(first => first.claim_number === row.claim_number)));
  await page.waitForFunction(() => document.querySelector(".risk-queue .pager span")?.textContent.startsWith("Page 2"));
  await capture(p => p.get("page") === "1", () => page.click(".risk-queue .pager button:first-child"));
  await page.waitForFunction(() => document.querySelector(".risk-queue .pager span")?.textContent.startsWith("Page 1"));
  await page.$eval(".risk-queue", el => el.closest(".card").scrollIntoView({ block: "start" }));
  await page.screenshot({ path: new URL("../screenshots/20-risk-queue.png", import.meta.url).pathname });
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
  await page.waitForFunction(() => document.documentElement.scrollWidth <= window.innerWidth);
  await page.$eval(".risk-queue", el => el.closest(".card").scrollIntoView({ block: "start" }));
  if (process.env.CQ_MOBILE_CHECK_PATH) await page.screenshot({ path: process.env.CQ_MOBILE_CHECK_PATH });
  const allScores = await capture(p => !p.has("min_risk"), () => page.click(".risk-cutoff input"));
  assert(allScores.total >= scoped.total);
  await page.waitForFunction(() => document.querySelector(".risk-queue .pager span")?.textContent.startsWith("Page 1"));
  await capture(p => p.get("min_risk") === "0.25", () => page.click(".risk-cutoff input"));
  await page.waitForFunction(() => document.querySelector(".risk-queue .pager span")?.textContent.startsWith("Page 1"));
  await page.focus('input[aria-label="Risk threshold"]');
  await page.keyboard.press("End");
  await page.waitForFunction(() => document.querySelector(".risk-queue [role=status]")?.textContent.includes("0.600") && document.querySelector(".risk-queue [role=status]")?.textContent.includes("matching"));
  assert(await page.evaluate(() => document.querySelector(".risk-page").textContent.includes("Independent holdout ROC-AUC (final)")));
  console.log("Risk queue payer, pagination, tuner linkage, cutoff toggle, holdout label, and narrow layout passed.");
} finally {
  await browser.close();
}
