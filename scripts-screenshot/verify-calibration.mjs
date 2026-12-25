import assert from "node:assert/strict";
import puppeteer from "puppeteer-core";

const base = "http://localhost:4173";
const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.setViewport({ width: 1440, height: 1040, deviceScaleFactor: 1 });
  await page.goto(`${base}/login`, { waitUntil: "networkidle0" });
  await page.type('input[type="text"]', 'demo');
  await page.type('input[type="password"]', 'claimquest-demo');
  await page.click('button.btn-primary');
  await page.waitForFunction(() => location.pathname === '/');
  const open = () => page.goto(`${base}/risk`, { waitUntil: 'networkidle0' });
  const show = () => page.$eval('.calibration-table', el => el.closest('.card').scrollIntoView({ block: 'start' }));
  await open();
  await page.waitForSelector('.calibration-table tbody tr');
  const metrics = await page.evaluate(async () => (await (await fetch('/api/predictions/summary', { headers: { Authorization: `Bearer ${localStorage.getItem('cq_token')}` } })).json()).metrics);
  const rows = await page.$$eval('.calibration-table tbody tr', trs => trs.map(tr => [...tr.children].map(td => td.textContent)));
  assert.equal(rows.length, metrics.dev_payer_calibration.length);
  const sum = i => rows.reduce((n, r) => n + Number(r[5].split('/')[i].replaceAll(',', '')), 0);
  assert.equal(sum(1), metrics.test_rows);
  await show();
  await page.screenshot({ path: new URL('../screenshots/24-payer-calibration.png', import.meta.url).pathname });
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
  await open();
  await page.waitForSelector('.calibration-table tbody tr');
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  assert(width <= 390, `page scrolls sideways: ${width}`);
  await show();
  if (process.env.CQ_MOBILE_CHECK_PATH) await page.screenshot({ path: process.env.CQ_MOBILE_CHECK_PATH });
  const scrolled = await page.$eval('.calibration-table', el => { el.scrollLeft = el.scrollWidth; return [el.scrollLeft, el.scrollWidth, el.clientWidth]; });
  assert(scrolled[0] > 0 && scrolled[0] + scrolled[2] >= scrolled[1] - 1, `table does not scroll: ${scrolled}`);
  await page.evaluate(() => new Promise(r => setTimeout(r, 500)));
  if (process.env.CQ_MOBILE_END_PATH) await page.screenshot({ path: process.env.CQ_MOBILE_END_PATH });
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ rows: rows.length, decided: sum(1), summary: await page.$eval('.calibration-table', el => el.parentElement.querySelector('p').textContent), readings: rows.map(r => r[4]) }));
} finally {
  await browser.close();
}
