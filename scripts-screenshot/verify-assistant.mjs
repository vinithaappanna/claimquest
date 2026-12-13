import assert from "node:assert/strict";
import puppeteer from "puppeteer-core";

const base = "http://localhost:4173";
const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1120, deviceScaleFactor: 1 });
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
  await open();
  await ask("What is our overall denial rate?", "All payers:");
  const followup = await ask("What about Meridian?", "Follow-up: Meridian Health Plan");
  assert.equal(followup.followup.payer, "Meridian Health Plan");
  await page.waitForFunction(() => [...document.querySelectorAll(".chat-msg.bot")].at(-1)?.textContent.includes("November 2026 is partial"));
  assert(await page.evaluate(() => document.querySelector(".assistant-page h2").getBoundingClientRect().top >= 0));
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
  console.log("Payer follow-up, scoped monthly breakdown, narrow layout and reset passed.");
} finally {
  await browser.close();
}
