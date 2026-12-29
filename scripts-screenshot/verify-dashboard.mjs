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
  const ready = () => page.waitForSelector('.dashboard-page .kpi-grid[aria-busy="false"]');
  const pause = () => new Promise(r => setTimeout(r, 900));
  const cards = () => page.$$eval('.dashboard-page .kpi-card', els => els.map(e => e.innerText.replace(/\n+/g, ' | ')));
  const number = text => Number(text.replaceAll(',', ''));

  await page.goto(`${base}/`, { waitUntil: "networkidle0" });
  await ready(); await pause();
  assert.equal(await page.$eval('#dash-period', el => el.value), '90');
  const ninety = await cards();
  assert([0, 1, 3].every(i => ninety[i].includes('vs prior')), ninety.join('\n'));
  assert(ninety[2].includes('Not compared'), ninety[2]);
  await page.screenshot({ path: new URL('../screenshots/01-dashboard.png', import.meta.url).pathname });
  const claims = number(ninety[0].match(/\| ([\d,]+) \|/)[1]);
  const denied = number(ninety[1].match(/([\d,]+) denied of/)[1]);

  await page.click('::-p-text(View these claims)');
  await page.waitForSelector('.claims-explorer .pager span');
  assert.equal(number(await page.$eval('.claims-explorer .pager span', el => el.textContent.match(/([\d,]+) claims/)[1])), claims);
  await page.goBack({ waitUntil: 'networkidle0' });
  await ready();
  await page.click('::-p-text(Denial analytics for this period)');
  await page.waitForSelector('.scope-summary strong');
  assert.equal(number(await page.$eval('.scope-summary strong', el => el.textContent.split(' ')[0])), denied);
  await page.goBack({ waitUntil: 'networkidle0' });
  await ready();

  await page.select('#dash-period', 'all');
  await page.waitForFunction(() => document.body.innerText.includes('No comparison'));
  await ready();
  assert((await cards()).every(c => !c.includes('vs prior')));
  await page.reload({ waitUntil: 'networkidle0' });
  await ready();
  assert.equal(await page.$eval('#dash-period', el => el.value), 'all');
  await page.goto(`${base}/?period=junk`, { waitUntil: 'networkidle0' });
  await ready();
  assert.equal(await page.$eval('#dash-period', el => el.value), '90');

  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
  await page.goto(`${base}/?period=30`, { waitUntil: "networkidle0" });
  await ready(); await pause();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  assert(width <= 390, `page scrolls sideways: ${width}`);
  await page.$eval('.dashboard-page', el => el.scrollIntoView());
  if (process.env.CQ_MOBILE_CHECK_PATH) await page.screenshot({ path: process.env.CQ_MOBILE_CHECK_PATH });
  await page.$eval('.dashboard-page .grid-3', el => el.scrollIntoView());
  if (process.env.CQ_MOBILE_END_PATH) await page.screenshot({ path: process.env.CQ_MOBILE_END_PATH });
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ claims, denied, ninety }));
} finally {
  await browser.close();
}
