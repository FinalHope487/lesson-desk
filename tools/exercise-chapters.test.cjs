const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

async function reader(t, title) {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  await page.route(/^https?:/, route => route.abort());
  await page.goto(pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href);
  await page.waitForSelector('#library li', { state: 'attached' });
  await page.evaluate(title => openLesson([...library.values()].find(item => item.title === title)), title);
  return page;
}

const exercises = page => page.evaluate(() => [...document.querySelectorAll('#exercise-links > li')].map(row => {
  const details = row.querySelector(':scope > details');
  return details ? { chapter: details.querySelector('summary').textContent, open: details.open, items: [...details.querySelectorAll(':scope > ol a')].map(a => a.textContent) }
    : row.textContent;
}));

test('習題依最上層章節分組，章名可跳轉也可收合', async t => {
  const page = await reader(t, '3. 化學鍵與物質結構');
  const groups = await exercises(page);
  assert.deepEqual(groups.map(group => [group.chapter, group.items.length]), [
    ['3-1 價電子與化學鍵的形成', 2], ['3-4 路易士電子點式與結構式', 3], ['3-8 四大類固體與物質性質比較', 3], ['3-10 章末綜合習題', 7]]);
  assert.ok(groups.every(group => group.open));

  const last = page.locator('#exercise-links details').last();
  await last.locator('summary').click({ position: { x: 4, y: 8 } });
  assert.equal(await last.evaluate(node => node.open), false);
  await last.locator('summary').click({ position: { x: 4, y: 8 } });
  await page.locator('#exercise-links summary a', { hasText: '3-4' }).click();
  assert.equal(await page.evaluate(() => decodeURIComponent(location.hash) !== '' && document.getElementById(location.hash.slice(1)).textContent.includes('3-4')), true);
  assert.equal(await page.locator('#exercise-links details').nth(1).evaluate(node => node.open), true);
});

test('教材章節顯示上下層：「一、」在「3-1」底下', async t => {
  const page = await reader(t, '3. 化學鍵與物質結構');
  const depth = text => page.locator('#sections li', { hasText: text }).first().evaluate(row => ({
    name: row.className, indent: parseFloat(getComputedStyle(row).paddingInlineStart) }));
  const [chapter, sub, detail] = [await depth('3-1 價電子'), await depth('一、價電子'), await depth('如何由週期表判斷')];
  assert.deepEqual([chapter.name, sub.name, detail.name], ['', 'depth-1', 'depth-2']);
  assert.ok(chapter.indent < sub.indent && sub.indent < detail.indent);
});

test('沒有章節的教材維持一串；第一個章節之前的習題放最前面，不加假章名', async t => {
  const flat = await exercises(await reader(t, '6. 練習'));
  assert.ok(flat.length > 5 && flat.every(row => typeof row === 'string'), JSON.stringify(flat.slice(0, 3)));
  const rows = await exercises(await reader(t, '8. 練習'));
  assert.ok(rows.length > 10 && typeof rows[0] === 'string' && typeof rows.at(-1) !== 'string', JSON.stringify(rows.slice(-3)));
});

test('孤立的假標題不把後面的習題吃成一組', async t => {
  const rows = await exercises(await reader(t, '7. 物理光學：干涉與繞射'));
  const chapters = rows.filter(row => typeof row !== 'string').map(row => row.chapter);
  assert.ok(chapters.length > 1 && !chapters.includes('mm'), JSON.stringify(chapters));
});
