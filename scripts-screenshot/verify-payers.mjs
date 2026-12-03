// Verify the Payer Scorecard page: table render + drill-down panel.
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
await page.type('input[type="text"]', "demo");
await page.type('input[type="password"]', "claimquest-demo");
await page.click("button.btn-primary");
await page.waitForFunction(() => location.pathname === "/", { timeout: 15000 });
await page.waitForNetworkIdle({ idleTime: 800 });

await page.goto(`${base}/payers`, { waitUntil: "networkidle0" });
await new Promise((r) => setTimeout(r, 1500));
const rowCount = await page.$$eval("table.data tbody tr", (rows) => rows.length);
console.log("scorecard rows:", rowCount);
await page.screenshot({ path: `${OUT}/10-payer-scorecard.png` });
console.log("captured 10-payer-scorecard.png");

// Drill into the first payer
await page.click("table.data tbody tr");
await page.waitForFunction(
  () => document.body.innerText.includes("denial reasons") && !document.body.innerText.includes("Loading"),
  { timeout: 15000 }
);
await new Promise((r) => setTimeout(r, 1500));
await page.screenshot({ path: `${OUT}/11-payer-detail.png`, fullPage: true });
console.log("captured 11-payer-detail.png");

await browser.close();
console.log("done");
