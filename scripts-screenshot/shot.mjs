// Capture real screenshots of the running ClaimQuest app (login + all pages).
// Usage: node shot.mjs  (expects web on :4173, API on :8000)
import puppeteer from "puppeteer-core";
import fs from "fs";

const OUT = new URL("../screenshots/", import.meta.url).pathname;
fs.mkdirSync(OUT, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: "/usr/bin/google-chrome",
  headless: "new",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1.5 });

const base = "http://localhost:4173";
await page.goto(`${base}/login`, { waitUntil: "networkidle0" });
await page.screenshot({ path: `${OUT}/00-login.png` });

await page.type('input[type="text"]', "demo");
await page.type('input[type="password"]', "claimquest-demo");
await page.click("button.btn-primary");
await page.waitForFunction(() => location.pathname === "/", { timeout: 15000 });
await page.waitForNetworkIdle({ idleTime: 800 });
await new Promise((r) => setTimeout(r, 1500));
await page.screenshot({ path: `${OUT}/01-dashboard.png` });

const pages = [
  ["/claims", "02-claims-explorer.png"],
  ["/denials", "03-denial-analytics.png"],
  ["/risk", "04-risk-predictions.png"],
  ["/simulator", "05-simulator.png"],
  ["/assistant", "06-assistant.png"],
  ["/insights", "07-insights.png"],
];
for (const [path, file] of pages) {
  await page.goto(`${base}${path}`, { waitUntil: "networkidle0" });
  await new Promise((r) => setTimeout(r, 1200));
  await page.screenshot({ path: `${OUT}/${file}` });
  console.log("captured", file);
}

// Claim detail: click the first claim link in the explorer
await page.goto(`${base}/claims`, { waitUntil: "networkidle0" });
await new Promise((r) => setTimeout(r, 800));
await page.click("table.data tbody tr td a");
await page.waitForNetworkIdle({ idleTime: 800 });
await new Promise((r) => setTimeout(r, 800));
await page.screenshot({ path: `${OUT}/08-claim-detail.png` });
console.log("captured 08-claim-detail.png");

// Assistant with an answer rendered
await page.goto(`${base}/assistant`, { waitUntil: "networkidle0" });
await new Promise((r) => setTimeout(r, 500));
const sug = await page.$$(".suggestions button");
if (sug.length) {
  await sug[0].click();
  await page.waitForFunction(
    () => document.querySelectorAll(".chat-msg.bot").length >= 2 && !document.body.innerText.includes("Thinking..."),
    { timeout: 20000 }
  );
  await new Promise((r) => setTimeout(r, 1500));
  await page.screenshot({ path: `${OUT}/06-assistant.png` });
  console.log("captured 06-assistant.png (with answer)");
}

await browser.close();
console.log("done");
