import assert from "node:assert/strict";
import puppeteer from "puppeteer-core";

const base = "http://localhost:4173";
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
  const ready = () => page.waitForSelector('.digest-lines li');
  const lines = () => page.$$eval('.digest-lines li', els => els.map(e => e.textContent));
  const count = () => page.$eval('.claims-explorer .pager span', el => Number(el.textContent.match(/([\d,]+) claims/)[1].replaceAll(',', '')));

  await page.goto(`${base}/digest`, { waitUntil: "networkidle0" });
  await ready();
  const latest = await lines();
  assert(latest.some(l => l.includes('is partial')) && latest.some(l => l.startsWith('Open queue now')), latest.join('\n'));
  await page.screenshot({ path: new URL('../screenshots/14-digest-preview.png', import.meta.url).pathname });

  const past = await page.$$eval('#digest-month option', o => o[1].value);
  await page.select('#digest-month', past);
  await page.waitForFunction(m => document.querySelector('.digest-lines li')?.textContent.startsWith(m), {}, past);
  const earlier = await lines();
  assert(!earlier.some(l => l.includes('Open queue') || l.includes('is partial')), earlier.join('\n'));
  await page.screenshot({ path: new URL('../screenshots/26-digest-past-month.png', import.meta.url).pathname });
  await page.locator('::-p-text(Copy digest text)').click();
  await page.waitForFunction(() => document.body.textContent.includes('Nothing was sent'));
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  assert(earlier.every(l => copied.includes(l)) && copied.includes(past));

  const reason = await page.$eval('.digest-actions a[href*="denial_code"]', a => ({ n: Number(a.textContent.match(/\(([\d,]+)\)/)[1].replaceAll(',', '')), href: a.getAttribute('href') }));
  await page.click('.digest-actions a[href*="denial_code"]');
  await page.waitForSelector('.claims-explorer .pager span');
  assert.equal(await count(), reason.n);
  await page.goBack({ waitUntil: 'networkidle0' });
  await ready();
  assert.equal(await page.$eval('#digest-month', el => el.value), past);

  await page.goto(`${base}/digest?month=1999-01`, { waitUntil: 'networkidle0' });
  await page.locator('::-p-text(Show the latest month)').click();
  await ready();

  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
  await page.goto(`${base}/digest`, { waitUntil: "networkidle0" });
  await ready();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  assert(width <= 390, `page scrolls sideways: ${width}`);
  await page.$eval('.digest-page', el => el.scrollIntoView());
  if (process.env.CQ_MOBILE_CHECK_PATH) await page.screenshot({ path: process.env.CQ_MOBILE_CHECK_PATH });
  await page.$eval('.digest-lines', el => el.closest('.card').scrollIntoView());
  if (process.env.CQ_MOBILE_END_PATH) await page.screenshot({ path: process.env.CQ_MOBILE_END_PATH });
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ latest, past, earlier, reason: reason.n }));
} finally {
  await browser.close();
}
