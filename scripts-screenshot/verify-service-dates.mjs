import assert from "node:assert/strict";
import puppeteer from "puppeteer-core";

const base = "http://localhost:4173";
const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1040, deviceScaleFactor: 1 });
  await page.goto(`${base}/login`, { waitUntil: "networkidle0" });
  await page.type('input[type="text"]', 'demo');
  await page.type('input[type="password"]', 'claimquest-demo');
  await page.click('button.btn-primary');
  await page.waitForFunction(() => location.pathname === '/');
  const open = params => page.goto(`${base}/claims?${params}`, { waitUntil: 'networkidle0' });
  const start = '2026-11-26', end = '2026-11-28';
  await open(`from=${end}&to=${start}`);
  await page.waitForSelector('[role="alert"]');
  assert(await page.$eval('[role="alert"]', el => el.textContent.includes('Change either date')));
  assert(await page.$eval('.claims-explorer button[title^="Download the current"]', el => el.disabled));
  const setDate = (selector, value) => page.$eval(selector, (input, date) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, date);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
  await setDate('#claim-service-from', start);
  await page.waitForSelector('.claims-explorer tbody tr');
  assert.equal(new URL(page.url()).searchParams.get('from'), start);
  await open(`from=${start}&to=${end}&status=pending&page=999`);
  await page.waitForSelector('.claims-explorer tbody tr');
  assert(await page.evaluate(() => Number(new URL(location.href).searchParams.get('page')) < 999));
  await open(`from=${start}&to=${end}&status=pending`);
  await page.waitForSelector('.claims-explorer tbody tr');
  const dates = await page.$$eval('.claims-explorer tbody tr', rows => rows.map(row => row.children[1].textContent));
  assert(dates.length > 0 && dates.every(date => date >= start && date <= end));
  const count = await page.$eval('.claims-explorer .pager span', el => Number(el.textContent.match(/([\d,]+) claims/)[1].replaceAll(',', '')));
  const api = (method, path) => page.evaluate(async ({ method, path }) => {
    const res = await fetch(`/api${path}`, { method, headers: { Authorization: `Bearer ${localStorage.getItem('cq_token')}` } });
    return res.status === 204 ? null : res.json();
  }, { method, path });
  const name = 'Pending: Nov 26 to Nov 28';
  assert(!(await api('GET', '/worklists')).items.some(w => w.name === name));
  let saved;
  try {
    await page.locator('::-p-text(Save current filters as worklist)').click();
    await page.type('input[placeholder="e.g. High-risk pending"]', name);
    const savedResponse = page.waitForResponse(r => r.url().endsWith('/api/worklists') && r.request().method() === 'POST');
    await page.keyboard.press('Enter');
    const result = await savedResponse;
    assert.equal(result.status(), 201);
    saved = await result.json();
    assert.deepEqual(saved.filters, { status: 'pending', from: start, to: end });
    await page.waitForFunction(id => document.querySelector('#claim-worklist')?.value === id, {}, String(saved.id));
    await page.locator('::-p-text(Reset)').click();
    await page.select('#claim-worklist', String(saved.id));
    await page.waitForFunction((start, end) => {
      const qs = new URL(location.href).searchParams;
      return qs.get('from') === start && qs.get('to') === end && document.querySelector('.claims-explorer tbody tr');
    }, {}, start, end);
    assert((await page.$eval('#claim-worklist option:checked', el => el.textContent)).includes(`${count} claims`));
    const exportResponse = page.waitForResponse(r => new URL(r.url()).pathname === '/api/claims/export');
    await page.locator('::-p-text(Export CSV)').click();
    const csv = await exportResponse;
    assert.equal(csv.status(), 200);
    assert.equal(Number(csv.headers()['x-export-row-count']), count);
    const query = new URL(csv.url()).searchParams;
    assert.deepEqual([query.get('status'), query.get('from'), query.get('to')], ['pending', start, end]);
    await page.waitForFunction(count => document.querySelector('.claims-explorer .notice')?.textContent.includes(`Exported ${count}`), {}, count);
    await page.screenshot({ path: new URL('../screenshots/02-claims-explorer.png', import.meta.url).pathname });
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await page.$eval('#claim-service-from', el => el.scrollIntoView({ block: 'center' }));
    if (process.env.CQ_MOBILE_CHECK_PATH) await page.screenshot({ path: process.env.CQ_MOBILE_CHECK_PATH });
    console.log(`Validated input correction, bad-page recovery, worklist and CSV parity (${count} pending), and 390px layout.`);
  } finally {
    if (saved) await api('DELETE', `/worklists/${saved.id}`);
  }
} finally {
  await browser.close();
}
