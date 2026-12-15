import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, copyFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer-core";

const downloadDir = await mkdtemp(join(tmpdir(), "cq-chart-"));
const base = "http://localhost:4173";
const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
try {
  const page = await browser.newPage();
  const cdp = await page.createCDPSession();
  await cdp.send("Page.setDownloadBehavior", { behavior: "allow", downloadPath: downloadDir });
  await page.setViewport({ width: 1440, height: 1230, deviceScaleFactor: 1 });
  await page.goto(`${base}/login`, { waitUntil: "networkidle0" });
  await page.type('input[type="text"]', "demo");
  await page.type('input[type="password"]', "claimquest-demo");
  await page.click("button.btn-primary");
  await page.waitForFunction(() => location.pathname === "/");
  const open = () => page.goto(`${base}/assistant`, { waitUntil: "networkidle0" });
  async function ask(question, expected) {
    const response = page.waitForResponse(r => r.url().endsWith("/api/assistant") && r.request().method() === "POST");
    await page.type(".ask-bar input", question);
    await page.click(".ask-bar button");
    const res = await response;
    assert(res.ok(), `${question}: ${res.status()}`);
    await page.waitForFunction(text => [...document.querySelectorAll(".chat-msg.bot")].at(-1)?.textContent.includes(text), {}, expected);
    return res.json();
  }
  async function download(filename, copyTo) {
    const selector = ".chat-msg.bot:last-child .chart-export button:not([disabled])";
    await page.waitForSelector(selector);
    await page.click(selector);
    const file = join(downloadDir, filename);
    for (let i = 0; i < 100 && !(await readdir(downloadDir)).includes(filename); i++) {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    const bytes = await readFile(file);
    assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    assert.equal(bytes.readUInt32BE(16), 1200);
    assert(bytes.readUInt32BE(20) >= 650);
    if (copyTo) await copyFile(file, copyTo);
  }
  await open();
  await ask("What is our overall denial rate?", "All payers:");
  const followup = await ask("What about Meridian?", "Follow-up: Meridian Health Plan");
  assert.equal(followup.followup.payer, "Meridian Health Plan");
  await page.waitForFunction(() => [...document.querySelectorAll(".chat-msg.bot")].at(-1)?.textContent.includes("November 2026 is partial"));
  assert(await page.evaluate(() => document.querySelector(".assistant-page h2").getBoundingClientRect().top >= 0));
  assert(await page.evaluate(() => [...document.querySelectorAll(".chat-msg.bot")].at(-1).querySelector("th:nth-child(2)").textContent === "decided claims"));
  for (const row of followup.table) {
    assert.equal(row.denial_rate, `${(100 * row.denied / row.decided_claims).toFixed(1)}%`);
  }
  await download("claimquest-monthly-denial-rate-meridian-health-plan.png", process.env.CQ_CHART_CHECK_PATH);
  await page.screenshot({ path: new URL("../screenshots/19-assistant-followup.png", import.meta.url).pathname });
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
  const monthly = await ask("Break that down by month", "Follow-up: Meridian Health Plan");
  assert.equal(monthly.followup.payer, "Meridian Health Plan");
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  if (process.env.CQ_MOBILE_CHECK_PATH) await page.screenshot({ path: process.env.CQ_MOBILE_CHECK_PATH, fullPage: true });
  await page.click(".assistant-toolbar button");
  await page.waitForFunction(() => document.querySelector(".assistant-toolbar").innerText.includes("No follow-up context"));
  const cleared = await ask("What about Meridian?", "Start with a denial rate");
  assert.equal(cleared.intent, "clarification");
  const revenue = await ask("How much revenue is at stake from denials?", "65% recovery assumption");
  assert(revenue.chart.note.includes("historical paid-amount basis"));
  await download("claimquest-modeled-collectible-by-denial-category-hypothetical.png", process.env.CQ_REVENUE_CHECK_PATH);
  console.log("Payer follow-up, decided denominator, narrow layout, reset, and two PNG downloads passed.");
} finally {
  await browser.close();
  await rm(downloadDir, { recursive: true, force: true });
}
