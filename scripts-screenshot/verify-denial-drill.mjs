import assert from "node:assert/strict";
import puppeteer from "puppeteer-core";

const base = "http://localhost:4173";
const out = name => new URL(`../screenshots/${name}`, import.meta.url).pathname;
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
  const open = path => page.goto(`${base}${path}`, { waitUntil: 'networkidle0' });
  const total = () => page.$eval('.claims-explorer .pager span', el => Number(el.textContent.match(/([\d,]+) claims/)[1].replaceAll(',', '')));

  await open('/denials');
  await page.waitForSelector('.denials-page tbody tr');
  await page.screenshot({ path: out('03-denial-analytics.png') });
  const payer = await page.$$eval('#denial-payer option', o => o.find(x => x.textContent.startsWith('Meridian'))?.value);
  assert(payer);
  await page.select('#denial-payer', payer);
  const setDate = (selector, value) => page.$eval(selector, (input, date) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, date);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
  const from = '2026-09-01', to = '2026-10-31';
  await setDate('#denial-from', from);
  await setDate('#denial-to', to);
  await page.waitForSelector('.denials-page tbody tr a');
  const summary = await page.$eval('.scope-summary span', el => el.textContent);
  const denied = Number(summary.match(/^([\d,]+) denied/)[1].replaceAll(',', ''));
  const code = await page.$eval('.denials-page tbody tr td', el => el.textContent);
  const reasonCount = await page.$eval('.denials-page tbody tr a', el => Number(el.textContent.replaceAll(',', '')));
  await page.screenshot({ path: out('22-denial-scope.png') });
  if (process.env.CQ_TABLE_PATH) {
    await page.$eval('.denials-page table', el => el.scrollIntoView({ block: 'center' }));
    await page.screenshot({ path: process.env.CQ_TABLE_PATH });
  }

  await page.click('.denials-page tbody tr a');
  await page.waitForSelector('.claims-explorer tbody tr');
  const qs = new URL(page.url()).searchParams;
  assert.deepEqual([qs.get('status'), qs.get('denial_code'), qs.get('payer_id'), qs.get('from'), qs.get('to')], ['denied', code, payer, from, to]);
  assert.equal(await total(), reasonCount);
  assert.equal(await page.$eval('#claim-denial-reason', el => el.value), code);
  const exported = page.waitForResponse(r => new URL(r.url()).pathname === '/api/claims/export');
  await page.locator('::-p-text(Export CSV)').click();
  assert.equal(Number((await exported).headers()['x-export-row-count']), reasonCount);
  await page.screenshot({ path: out('23-denial-drillthrough.png') });

  await page.goBack({ waitUntil: 'networkidle0' });
  await page.waitForSelector('.scope-summary a');
  assert.equal(await page.$eval('#denial-payer', el => el.value), payer);
  await page.click('.scope-summary a');
  await page.waitForSelector('.claims-explorer tbody tr');
  assert.equal(await total(), denied);

  await open(`/denials?from=${to}&to=${from}`);
  await page.waitForSelector('[role="alert"]');
  assert.equal(await page.$('.scope-summary'), null);
  await open('/denials?from=2001-01-01&to=2001-01-31');
  await page.waitForFunction(() => document.body.textContent.includes('No denied claims in this scope'));

  await open('/payers');
  await page.waitForSelector('tbody tr');
  await page.click('tbody tr');
  await page.waitForSelector('a[aria-label^="View "]');
  const payerCount = await page.$eval('a[aria-label^="View "]', el => Number(el.textContent.replaceAll(',', '')));
  await page.click('a[aria-label^="View "]');
  await page.waitForSelector('.claims-explorer tbody tr');
  assert.equal(await total(), payerCount);

  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
  await open(`/denials?payer_id=${payer}&from=${from}&to=${to}`);
  await page.waitForSelector('.denials-page tbody tr a');
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  assert(width <= 390, `page scrolls sideways: ${width}`);
  if (process.env.CQ_MOBILE_CHECK_PATH) await page.screenshot({ path: process.env.CQ_MOBILE_CHECK_PATH });
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ summary, code, reasonCount, denied, payerCount }));
} finally {
  await browser.close();
}
