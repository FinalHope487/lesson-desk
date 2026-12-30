const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

async function reader(t) {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  await page.route(/^https?:/, route => route.abort());
  await page.goto(pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href);
  await page.waitForSelector('#library li', { state: 'attached' });
  return page;
}

const card = (text, section = 's', extra = {}) => ({ text, section, card: true, ...extra });
const head = (text, section) => ({ text, section, card: false });
const named = async (page, entries) => (await page.evaluate(entries => exerciseTitles(entries), entries)).map((title, i) => title ? title.card : entries[i].text);

test('段落檢查的組號、題號與分隔統一', async t => {
  const page = await reader(t);
  assert.deepEqual(await named(page, [
    card('理解檢查 A｜價電子與八隅體・1', 'a'), card('理解檢查 A｜價電子與八隅體・2', 'a'),
    card('理解檢查 B｜第 2 題', 'b'), card('理解檢查 B1', 'b'),
    card('理解檢查 C・1', 'c'),
    head('理解檢查一：粒子分散與溶液分類', 'd'), card('理解檢查・1', 'd'), card('理解檢查・2', 'd'),
    head('理解檢查二', 'e'), card('理解檢查', 'e'),
    card('觀念理解檢查 A・1', 'f'), card('觀念理解檢查 A・2', 'f'),
    card('理解檢查 1：週期的判斷', 'g'), card('理解檢查 2｜', 'h'),
    head('理解檢查 ⑤', 'i'), card('第 1 題', 'i', { untitled: true }), card('第 2 題', 'i', { untitled: true }),
    card('理解檢查 4｜單選', 'j'), card('第 1 題', 'j', { untitled: true }),
  ]), [
    '理解檢查 1-1｜價電子與八隅體', '理解檢查 1-2｜價電子與八隅體',
    '理解檢查 2-2', '理解檢查 2-1',
    '理解檢查 3',
    '理解檢查 1｜粒子分散與溶液分類', '理解檢查 1-1', '理解檢查 1-2',
    '理解檢查 2', '理解檢查 2',
    '觀念理解檢查 1-1', '觀念理解檢查 1-2',
    '理解檢查 1｜週期的判斷', '理解檢查 2',
    '理解檢查 5', '理解檢查 5-1', '理解檢查 5-2',
    '理解檢查 4｜單選', '第 1 題',
  ]);
});

test('章末題改成「第 n 題｜主題」，清單省略題型與配分，歷屆年份題號不改', async t => {
  const page = await reader(t);
  const titles = await page.evaluate(entries => exerciseTitles(entries), [
    '章末第 1 題・物質組成', '習題 2', '題目 3｜加減法的不確定度', '題 1｜由重複單元反推單體（單選）', '填空第5題｜相對運動與追及',
    '第1題', '第 9 題：師說', '第 1 題（10 分）', '多選題 · 第 2 題', '3', '115 年第 56 題（單選，2 分）', '114 年第 1～5 題 1', '單字複習 1', '第 4 題（含準確度）',
  ].map(text => ({ text, section: 's', card: true })));
  assert.deepEqual(titles.map(title => title ? [title.card, title.list] : null), [
    ['第 1 題｜物質組成', '第 1 題｜物質組成'], ['第 2 題', '第 2 題'], ['第 3 題｜加減法的不確定度', '第 3 題｜加減法的不確定度'],
    ['第 1 題｜由重複單元反推單體（單選）', '第 1 題｜由重複單元反推單體'], ['填空第 5 題｜相對運動與追及', '填空第 5 題｜相對運動與追及'],
    ['第 1 題', '第 1 題'], ['第 9 題｜師說', '第 9 題｜師說'], ['第 1 題（10 分）', '第 1 題'], ['第 2 題（多選題）', '第 2 題'], ['第 3 題', '第 3 題'],
    ['115 年第 56 題（單選，2 分）', '115 年第 56 題'], ['114 年第 1～5 題 1', '114 年第 1～5 題 1'], null, ['第 4 題（含準確度）', '第 4 題（含準確度）'],
  ]);
});

test('題卡標題和右側清單一致，舊作答照常出現', async t => {
  const page = await reader(t);
  const open = () => page.evaluate(() => openLesson([...library.values()].find(item => item.title === '3. 化學鍵與物質結構')));
  await open();
  const shown = await page.evaluate(() => [...document.querySelectorAll('#exercise-links li > a')].map(link => {
    const node = document.getElementById(link.hash.slice(1));
    return [link.textContent, (node.querySelector('legend') ?? node).textContent];
  }));
  assert.deepEqual(shown.slice(0, 2).map(pair => pair[0]), ['理解檢查 1-1｜價電子與八隅體', '理解檢查 1-2｜價電子與八隅體']);
  assert.ok(shown.some(pair => pair[0] === '第 5 題｜過氧化氫結構'), JSON.stringify(shown));
  for (const [list, heading] of shown) assert.equal(heading, list);
  // 作答鍵跟著段落走，改顯示名稱不影響
  await page.locator('#body .quiz-group input[type=radio]').first().check();
  const keys = () => page.evaluate(() => [...[...library.values()].find(item => item.title === '3. 化學鍵與物質結構').answers.keys()]);
  const saved = await keys();
  await page.reload();
  await page.waitForSelector('#library li', { state: 'attached' });
  await open();
  assert.deepEqual(await keys(), saved);
  assert.equal(await page.locator('#body .quiz-group input[type=radio]').first().isChecked(), true);
});

test('章節標題和底下的題卡用同一個編號；沒有主題的「第 n 題」歸給那一組', async t => {
  const page = await reader(t);
  const outline = title => page.evaluate(async title => {
    await openLesson([...library.values()].find(item => item.title.includes(title)));
    const texts = selector => [...document.querySelectorAll(selector)].map(node => node.textContent.trim());
    return { heads: texts('#body h2, #body h3').filter(text => /^理解檢查/.test(text)), sections: texts('#sections a').filter(text => /^理解檢查/.test(text)), list: texts('#exercise-links li > a') };
  }, title);
  const plate = await outline('板塊構造');
  assert.deepEqual(plate.heads.slice(0, 5), ['理解檢查 1', '理解檢查 1-1', '理解檢查 1-2', '理解檢查 2（多選）', '理解檢查 2']);
  assert.deepEqual(plate.sections, ['理解檢查 1', '理解檢查 2（多選）', '理解檢查 3']);
  assert.deepEqual(plate.list.slice(0, 6), ['理解檢查 1-1', '理解檢查 1-2', '理解檢查 2', '理解檢查 3-1', '理解檢查 3-2', '理解檢查 3-3']);
  // 段落標題和它唯一的題卡同名時，清單只留一列；半形括號前保留空格
  const circular = await outline('等速圓周運動');
  assert.equal(new Set(circular.list).size, circular.list.length, circular.list.join('、'));
  const [spaced] = await page.evaluate(() => exerciseTitles([{ text: '第 1 題｜旋轉物體 (中等)', section: 's', card: true }]));
  assert.equal(spaced.card, '第 1 題｜旋轉物體 (中等)');
});

test('填空和選擇同題號分得出來；中文數字題號也統一', async t => {
  const page = await reader(t);
  assert.deepEqual(await named(page, [card('第1題｜位移'), card('填空第1題｜位移'), card('第一題｜能量守恆'), card('第十二題'), card('第一題之後的說明')]),
    ['第 1 題｜位移', '填空第 1 題｜位移', '第 1 題｜能量守恆', '第 12 題', '第一題之後的說明']);
});
