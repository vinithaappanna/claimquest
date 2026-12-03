// Verify worklist dropdown persistence: applied state shows name+count, manual edit shows "(modified)".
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

await page.goto(`${base}/claims`, { waitUntil: "networkidle0" });
await new Promise((r) => setTimeout(r, 1200));

// Apply the saved worklist via its dropdown (first select in the filter bar)
const wlSelect = ".filter-bar select";
await page.select(wlSelect, "1");
await new Promise((r) => setTimeout(r, 1200));
const appliedLabel = await page.$eval(wlSelect, (el) => el.options[el.selectedIndex].textContent);
console.log("applied-state dropdown label:", appliedLabel);
await page.screenshot({ path: `${OUT}/02-claims-explorer.png` });
console.log("captured 02-claims-explorer.png (worklist applied)");

// Manually modify one filter -> dropdown should switch to "(modified)"
const statusSelect = await page.$$eval(".filter-bar select", (els) => els.length);
await page.evaluate(() => {
  const selects = document.querySelectorAll(".filter-bar select");
  // status select is the one containing a "Pending" option
  for (const s of selects) {
    const opt = [...s.options].find((o) => o.value === "pending");
    if (opt) {
      s.value = "denied";
      s.dispatchEvent(new Event("change", { bubbles: true }));
      break;
    }
  }
});
await new Promise((r) => setTimeout(r, 1200));
const modifiedLabel = await page.$eval(wlSelect, (el) => el.options[el.selectedIndex].textContent);
console.log("modified-state dropdown label:", modifiedLabel);
await page.screenshot({ path: `${OUT}/09-worklist-modified.png` });
console.log("captured 09-worklist-modified.png (filter modified)");

await browser.close();
console.log("done");
