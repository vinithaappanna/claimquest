// Verify viewer (read-only) vs analyst Claims Explorer.
import puppeteer from "puppeteer-core";
const OUT = new URL("../screenshots/", import.meta.url).pathname;
const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: "new", args: ["--no-sandbox", "--disable-dev-shm-usage"] });
async function run(user, pass, file) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1.5 });
  const base = "http://localhost:4173";
  await page.goto(`${base}/login`, { waitUntil: "networkidle0" });
  await page.type('input[type="text"]', user);
  await page.type('input[type="password"]', pass);
  await page.click("button.btn-primary");
  await page.waitForFunction(() => location.pathname === "/", { timeout: 15000 });
  await page.waitForNetworkIdle({ idleTime: 800 });
  await page.goto(`${base}/claims`, { waitUntil: "networkidle0" });
  await new Promise((r) => setTimeout(r, 1200));
  const info = await page.evaluate(() => ({
    foot: document.querySelector(".sidebar-foot").innerText.replace(/\n/g, " "),
    exportDisabled: [...document.querySelectorAll("button")].find((b) => /export/i.test(b.innerText))?.disabled,
    note: document.body.innerText.includes("Viewer role: read-only"),
    saveBtn: !![...document.querySelectorAll("button")].find((b) => /Save current filters/.test(b.innerText)),
  }));
  console.log(user, JSON.stringify(info));
  await page.screenshot({ path: `${OUT}/${file}` });
  await ctx.close();
}
await run("viewer", "claimquest-viewer", "15-viewer-readonly.png");
await run("demo", "claimquest-demo", "16-analyst-explorer.png");
await browser.close();
