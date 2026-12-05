// Verify the Risk page threshold tuner at two slider positions.
import puppeteer from "puppeteer-core";
import fs from "fs";
const OUT = new URL("../screenshots/", import.meta.url).pathname;
fs.mkdirSync(OUT, { recursive: true });
const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: "new", args: ["--no-sandbox", "--disable-dev-shm-usage"] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1.5 });
const base = "http://localhost:4173";
await page.goto(`${base}/login`, { waitUntil: "networkidle0" });
await page.type('input[type="text"]', "demo");
await page.type('input[type="password"]', "claimquest-demo");
await page.click("button.btn-primary");
await page.waitForFunction(() => location.pathname === "/", { timeout: 15000 });
await page.waitForNetworkIdle({ idleTime: 800 });
await page.goto(`${base}/risk`, { waitUntil: "networkidle0" });
await new Promise((r) => setTimeout(r, 1500));
async function setSlider(v) {
  await page.evaluate((val) => {
    const el = document.querySelector('input[type="range"]');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    setter.call(el, String(val));
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, v);
  await new Promise((r) => setTimeout(r, 1200));
}
async function shot(file) {
  const card = await page.evaluateHandle(() => document.querySelector('input[type="range"]').closest(".card") || document.querySelector('input[type="range"]').parentElement.parentElement.parentElement);
  await card.asElement().scrollIntoView();
  await card.asElement().screenshot({ path: `${OUT}/${file}` });
  console.log(file, (await page.evaluate(() => document.querySelector('input[type="range"]').closest(".card")?.innerText || "")).replace(/\n+/g, " | ").slice(0, 400));
}
await shot("12-threshold-default.png");
await setSlider(0.4);
await shot("13-threshold-strict.png");
await browser.close();
