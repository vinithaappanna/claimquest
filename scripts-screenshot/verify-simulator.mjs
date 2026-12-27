import assert from "node:assert/strict";
import puppeteer from "puppeteer-core";

const base = "http://localhost:4173";
const shot = name => new URL(`../screenshots/${name}`, import.meta.url).pathname;
const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await browser.defaultBrowserContext().overridePermissions(base, ["clipboard-read", "clipboard-write", "clipboard-sanitized-write"]);
  await page.setViewport({ width: 1440, height: 1040, deviceScaleFactor: 1 });
  await page.goto(`${base}/login`, { waitUntil: "networkidle0" });
  await page.type('input[type="text"]', 'demo');
  await page.type('input[type="password"]', 'claimquest-demo');
  await page.click('button.btn-primary');
  await page.waitForFunction(() => location.pathname === '/');
  const settled = () => page.waitForSelector('.sim-results[aria-busy="false"] .sim-breakdown tfoot');
  const total = () => page.$eval('.sim-breakdown tfoot td:nth-child(2)', el => el.textContent);
  const set = (name, value) => page.$eval(`input[aria-label="${name} reduction"]`, (input, v) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, v);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, String(value));

  await page.goto(`${base}/simulator`, { waitUntil: "networkidle0" });
  await settled();
  const defaultTotal = await total();
  await page.screenshot({ path: shot('05-simulator.png') });
  await page.$eval('.sim-breakdown', el => el.closest('.card').scrollIntoView({ block: 'center' }));
  assert(await page.$eval('.sim-breakdown', el => el.scrollWidth <= el.clientWidth), 'desktop breakdown is clipped');
  await page.screenshot({ path: shot('25-simulator-breakdown.png') });

  // Delay the first reply so it lands after a newer one.
  await page.setRequestInterception(true);
  let calls = 0;
  page.on('request', r => {
    if (r.url().endsWith('/api/simulator') && ++calls === 1) setTimeout(() => r.continue(), 1500);
    else r.continue();
  });
  await set('Coding', 100);
  await new Promise(r => setTimeout(r, 400));
  await set('Coding', 20);
  await new Promise(r => setTimeout(r, 2000));
  await settled();
  const coding = () => page.$$eval('.sim-breakdown tbody tr', trs => trs.map(t => [...t.children].map(c => c.textContent)).find(r => r[0].startsWith('Coding'))[0].match(/(\d+%) reduction/)[1]);
  assert.equal(await coding(), '20%');
  const changed = await total();
  assert.notEqual(changed, defaultTotal);

  await page.locator('::-p-text(Copy scenario link)').click();
  await page.waitForFunction(() => document.body.textContent.includes('Link copied'));
  const link = await page.evaluate(() => navigator.clipboard.readText());
  await page.goto(link, { waitUntil: "networkidle0" });
  await settled();
  assert.equal(await coding(), '20%');
  assert.equal(await total(), changed);

  await page.locator('::-p-text(Reset all)').click();
  await page.waitForFunction(() => document.body.textContent.includes('No reductions set'));
  await page.reload({ waitUntil: "networkidle0" });
  await settled();
  assert.equal(await total(), '$0');
  await page.goto(`${base}/simulator?scenario=custom&Coding=abc&Duplicate=900`, { waitUntil: "networkidle0" });
  await settled();
  assert.equal(await coding(), '0%');
  assert.equal(await page.$eval('input[aria-label="Duplicate reduction"]', el => el.value), '100');

  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
  await page.goto(`${base}/simulator`, { waitUntil: "networkidle0" });
  await settled();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  assert(width <= 390, `page scrolls sideways: ${width}`);
  await page.$eval('.simulator-page .grid-3', el => el.scrollIntoView());
  if (process.env.CQ_MOBILE_CHECK_PATH) await page.screenshot({ path: process.env.CQ_MOBILE_CHECK_PATH });
  await page.$eval('.sim-breakdown', el => el.closest('.card').scrollIntoView({ block: 'center' }));
  if (process.env.CQ_MOBILE_END_PATH) await page.screenshot({ path: process.env.CQ_MOBILE_END_PATH });
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ defaultTotal, changed }));
} finally {
  await browser.close();
}
