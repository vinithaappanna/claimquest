import assert from "node:assert/strict";
import puppeteer from "puppeteer-core";
const base = "http://localhost:4173";
const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
  async function login(username, password) {
    await page.goto(`${base}/login`, { waitUntil: "networkidle0" });
    await page.type('input[type="text"]', username);
    await page.type('input[type="password"]', password);
    await page.click("button.btn-primary");
    await page.waitForFunction(() => location.pathname === "/");
  }
  const handoff = () => page.click('.queue-handoff a');
  const options = (id, label) => page.$eval(id, (el, label) => [...el.options].find(o => o.text === label)?.value, label);
  await login("demo", "claimquest-demo");
  await page.goto(`${base}/risk`, { waitUntil: "networkidle0" });
  const payer = await options('#queue-payer', 'Meridian Health Plan');
  assert(payer);
  await page.select('#queue-payer', payer);
  await page.focus('input[aria-label="Risk threshold"]');
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(payer => {
    const link = document.querySelector('.queue-handoff a');
    return link?.href.includes(`payer_id=${payer}`) && link.href.includes('min_risk=0.275');
  }, {}, payer);
  const queueClaims = await page.$$eval('.risk-queue-table tbody tr td:first-child', els => els.map(e => e.textContent));
  const queueCount = await page.$eval('.risk-queue [role="status"]', el => Number(el.textContent.match(/(\d+) matching/)[1]));
  await page.$eval('.risk-queue', el => el.closest('.card').scrollIntoView({ block: 'start' }));
  if (process.env.CQ_QUEUE_CHECK_PATH) await page.screenshot({ path: process.env.CQ_QUEUE_CHECK_PATH });
  await handoff();
  await page.waitForSelector('.claims-explorer table tbody tr');
  assert.equal(await page.$eval('#claim-min-risk option:checked', el => el.textContent), 'At least 27.5%');
  assert.equal(await page.$eval('#claim-sort', el => el.value), 'risk');
  assert.deepEqual(await page.$$eval('.claims-explorer table tbody tr', (rows, length) => rows.slice(0, length).map(row => row.children[0].textContent), queueClaims.length), queueClaims);
  assert((await page.$eval('.claims-explorer .pager', el => el.textContent)).includes(`${queueCount} claims`));
  const listName = `Meridian pending at 27.5%`;
  const api = (method, path, body) => page.evaluate(async ({ method, path, body }) => {
    const res = await fetch(`/api${path}`, { method, headers: { Authorization: `Bearer ${localStorage.getItem('cq_token')}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    return res.status === 204 ? null : res.json();
  }, { method, path, body });
  const previous = (await api('GET', '/worklists')).items.find(w => w.name === listName);
  assert(!previous, 'Use a clean demo database');
  let saved;
  try {
    await page.locator('::-p-text(Save current filters as worklist)').click();
    await page.type('input[placeholder="e.g. High-risk pending"]', listName);
    const created = page.waitForResponse(r => r.url().endsWith('/api/worklists') && r.request().method() === 'POST');
    await page.keyboard.press('Enter');
    const response = await created;
    assert.equal(response.status(), 201);
    saved = await response.json();
    assert.deepEqual(saved.filters, { status: 'pending', payer_id: Number(payer), min_risk: 0.275 });
    await page.waitForFunction(id => document.querySelector('#claim-worklist')?.value === id, {}, String(saved.id));
    await page.locator('::-p-text(Reset)').click();
    await page.select('#claim-worklist', String(saved.id));
    await page.waitForFunction(() => document.querySelector('#claim-min-risk').value === '0.275' && document.querySelector('.claims-explorer tbody tr'));
    await page.select('#claim-sort', 'risk');
    await page.waitForFunction(first => document.querySelector('.claims-explorer tbody td')?.textContent === first, {}, queueClaims[0]);
    await page.screenshot({ path: new URL('../screenshots/21-risk-worklist.png', import.meta.url).pathname });
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    if (process.env.CQ_MOBILE_CHECK_PATH) await page.screenshot({ path: process.env.CQ_MOBILE_CHECK_PATH });
    const exportResponse = page.waitForResponse(r => new URL(r.url()).pathname === '/api/claims/export');
    await page.locator('::-p-text(Export CSV)').click();
    const csv = await exportResponse;
    assert.equal(csv.status(), 200);
    assert.equal(Number(csv.headers()['x-export-row-count']), queueCount);
    const query = new URL(csv.url()).searchParams;
    assert.deepEqual([query.get('status'), query.get('payer_id'), query.get('min_risk')], ['pending', payer, '0.275']);
  } finally {
    if (saved) await api('DELETE', `/worklists/${saved.id}`);
  }
  await page.evaluate(() => localStorage.removeItem('cq_token'));
  await login('viewer', 'claimquest-viewer');
  await page.goto(`${base}/risk`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('.queue-handoff a');
  await page.click('.risk-cutoff input');
  await page.waitForFunction(() => new URL(document.querySelector('.queue-handoff a')?.href || location.href).searchParams.get('min_risk') === '0');
  await handoff();
  await page.waitForSelector('.claims-explorer table tbody tr');
  assert.equal(await page.$eval('#claim-min-risk option:checked', el => el.textContent), 'Scored only');
  assert(await page.evaluate(() => document.querySelector('.claims-explorer').textContent.includes('Viewer role: read-only')));
  assert(await page.$eval('.claims-explorer button[title="CSV export needs the analyst role"]', el => el.disabled));
  console.log('Exact cutoff, ordered queue matches, save/reapply and CSV parity, narrow layout, scored-only transfer and viewer permissions passed.');
} finally {
  await browser.close();
}
