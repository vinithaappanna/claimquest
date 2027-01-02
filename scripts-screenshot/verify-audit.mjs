// Audit log: action filter, paging, and "Open these claims" matching the recorded export.
import assert from "node:assert/strict";
import puppeteer from "puppeteer-core";

const base = "http://localhost:4173";
const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  await page.goto(`${base}/login`, { waitUntil: "networkidle0" });
  await page.type('input[type="text"]', "demo");
  await page.type('input[type="password"]', "claimquest-demo");
  await page.click("button.btn-primary");
  await page.waitForFunction(() => location.pathname === "/");

  // Seed real actions through the API with the signed-in session.
  const exported = await page.evaluate(async () => {
    const login = await (await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "demo", password: "claimquest-demo" }) })).json();
    const headers = { Authorization: `Bearer ${login.token}`, "Content-Type": "application/json" };
    const meta = await (await fetch("/api/meta/filters", { headers })).json();
    for (let i = 0; i < 24; i++) await fetch(`/api/claims/export?status=pending&min_risk=${i % 2 ? 0.35 : 0.18}&payer_id=${meta.payers[i % meta.payers.length].id}`, { headers });
    const wl = await (await fetch("/api/worklists", { method: "POST", headers, body: JSON.stringify({ name: "Documentation denials", filters: { status: "denied", denial_code: "CQD01" } }) })).json();
    await fetch(`/api/worklists/${wl.id}`, { method: "DELETE", headers });
    const res = await fetch("/api/claims/export?status=denied&from=2026-10-01&to=2026-10-31", { headers });
    return Number(res.headers.get("X-Export-Row-Count"));
  });

  const rows = () => page.$$eval(".audit-page tbody tr", els => els.map(e => e.textContent));
  const pager = () => page.$eval(".audit-page .pager span", e => e.textContent);
  await page.goto(`${base}/audit`, { waitUntil: "networkidle0" });
  await page.waitForSelector(".audit-page tbody tr");
  assert.equal((await rows()).length, 25);
  await page.screenshot({ path: new URL("../screenshots/17-audit-log.png", import.meta.url).pathname });
  await page.locator("::-p-text(Next)").click();
  await page.waitForFunction(() => document.querySelector(".audit-page .pager span")?.textContent.startsWith("Page 2"));

  await page.select("#audit-action", "worklist.delete");
  await page.waitForFunction(() => location.search === "?action=worklist.delete" && document.querySelector(".audit-page tbody tr"));
  await page.waitForNetworkIdle({ idleTime: 500 });
  assert((await rows()).every(r => r.includes("Worklist deleted")), (await rows()).join("\n"));
  assert((await pager()).startsWith("Page 1"));

  await page.select("#audit-action", "claims.export");
  await page.waitForNetworkIdle({ idleTime: 500 });
  await page.waitForSelector(".audit-page tbody tr a");
  await page.click(".audit-page tbody tr a");
  await page.waitForSelector(".claims-explorer .pager span");
  const shown = await page.$eval(".claims-explorer .pager span", e => Number(e.textContent.match(/([\d,]+) claims/)[1].replaceAll(",", "")));
  assert.equal(shown, exported);
  await page.goBack({ waitUntil: "networkidle0" });
  assert((await page.evaluate(() => location.search)).includes("claims.export"));

  await page.goto(`${base}/audit?action=bogus&page=999`, { waitUntil: "networkidle0" });
  await page.waitForSelector(".audit-page tbody tr");
  assert(/^Page (\d+) of \1 /.test(await pager()), await pager());

  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
  await page.goto(`${base}/audit`, { waitUntil: "networkidle0" });
  await page.waitForSelector(".audit-page tbody tr");
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  assert(width <= 390, `page scrolls sideways: ${width}`);
  await page.$eval(".audit-page", el => el.scrollIntoView());
  await page.screenshot({ path: "/downloads/claimquest-audit-mobile.png" });
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ exported, ok: true }));
} finally {
  await browser.close();
}
