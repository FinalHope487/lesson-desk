const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const lesson = '3. 化學鍵與物質結構';

async function reader(t, width = 1366, height = 800, colorScheme = 'light') {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width, height }, colorScheme });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route(/^https?:/, route => route.abort());
  await page.goto(pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href);
  await page.waitForSelector('#library li', { state: 'attached' });
  await page.evaluate(title => openLesson([...library.values()].find(item => item.title === title)), lesson);
  return { page, errors };
}

const current = page => page.evaluate(() => Object.fromEntries(['sections', 'exercise-links'].map(id =>
  [id, [...document.querySelectorAll(`[aria-current="location"]`)].filter(a => a.closest(`#${id}`) || a.dataset.list === id).map(a => a.textContent)])));
const scrollTo = (page, text) => page.evaluate(async text => {
  const node = [...document.querySelectorAll('#body h2, #body h3, #body legend')].find(item => item.textContent.startsWith(text));
  node.scrollIntoView();
  await new Promise(done => setTimeout(done, 250));
}, text);
// 亮起的項目在右側清單看得見
const visible = (page, list) => page.evaluate(list => {
  const link = [...document.querySelectorAll(`#${list} [aria-current="location"]`)].at(-1);
  let box = link.parentElement;
  while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
  const [a, b] = [link.getBoundingClientRect(), box.getBoundingClientRect()];
  return a.top >= b.top - 1 && a.bottom <= b.bottom + 1;
}, list);

test('捲動時目前的章節與習題亮起，清單自己捲到看得見，不動正文、不搶焦點', async t => {
  const { page, errors } = await reader(t);
  await scrollTo(page, '二、原子為什麼');
  assert.deepEqual(await current(page), { sections: ['3-1 價電子與化學鍵的形成', '二、原子為什麼形成化學鍵？'], 'exercise-links': ['3-1 價電子與化學鍵的形成'] });

  // 還沒讀到習題時，看得見的要是亮起的小節，不是上面習題區的章名
  for (const name of ['二、原子為什麼', '三、八隅體規則', '例題三：甲烷']) {
    await scrollTo(page, name);
    assert.equal(await visible(page, 'sections'), true, name);
  }

  await page.focus('#theme-toggle');
  await scrollTo(page, '理解檢查 2-2');
  const top = await page.evaluate(() => window.scrollY);
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => window.scrollY), top);
  assert.deepEqual((await current(page))['exercise-links'], ['3-4 路易士電子點式與結構式', '理解檢查 2-2｜離子鍵與共價鍵']);
  assert.equal(await visible(page, 'exercise-links'), true);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'theme-toggle');

  // 收合的那一組不強制展開
  const group = page.locator('#exercise-links details').last();
  await group.locator('summary').click({ position: { x: 4, y: 8 } });
  await scrollTo(page, '第 2 題');
  assert.equal(await group.evaluate(node => node.open), false);

  // 捲到最底亮最後一項
  await group.locator('summary').click({ position: { x: 4, y: 8 } });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(300);
  const bottom = await current(page);
  assert.deepEqual(bottom.sections.slice(-2), ['本章學習成果檢核', '本章能力清單']);
  assert.match(bottom['exercise-links'].at(-1), /^第 7 題/);
  assert.deepEqual(errors, []);
});

test('點清單跳轉後亮的就是那一項；換教材後不留舊的標記', async t => {
  const { page, errors } = await reader(t);
  for (const name of ['理解檢查 1-1｜價電子與八隅體', '第 6 題｜乙炔結構']) {
    await page.locator('#exercise-links li > a', { hasText: name }).click();
    await page.waitForTimeout(300);
    assert.equal((await current(page))['exercise-links'].at(-1), name);
  }
  await page.locator('#sections a', { hasText: '三、八隅體規則' }).click();
  await page.waitForTimeout(300);
  assert.equal((await current(page)).sections.at(-1), '三、八隅體規則');

  await page.evaluate(() => openLesson([...library.values()].find(item => item.title === '6. 練習')));
  await page.waitForTimeout(300);
  assert.ok((await current(page))['exercise-links'].length <= 1);
  await page.mouse.wheel(0, 4000);
  await page.waitForTimeout(300);
  assert.equal((await current(page))['exercise-links'].length, 1);
  assert.deepEqual(errors, []);
});

for (const scheme of ['light', 'dark']) {
  test(`587px ${scheme}：彈出的目錄打開時標出目前位置並捲到該處`, async t => {
    const { page } = await reader(t, 587, 800, scheme);
    await scrollTo(page, '理解檢查 3-2');
    await page.click('#show-outline');
    await page.waitForTimeout(400);
    const shown = await page.evaluate(() => {
      const box = document.getElementById('navigation-content').getBoundingClientRect();
      const link = [...document.querySelectorAll('#exercise-links li > a[aria-current="location"]')][0];
      const at = link.getBoundingClientRect();
      const style = getComputedStyle(link);
      return { text: link.textContent, inside: at.top >= box.top - 1 && at.bottom <= box.bottom + 1,
        // 不只靠顏色
        marked: parseInt(style.fontWeight, 10) >= 700 && style.boxShadow !== 'none' };
    });
    assert.deepEqual(shown, { text: '理解檢查 3-2｜物質結構與性質', inside: true, marked: true });
  });
}

// 第二篇的段落標題和唯一的題卡同名，清單只有標題那一列
for (const lessonId of ['6b127d86', '6afd56e7']) test(`${lessonId}：做完題後在同一節繼續讀內文，看得見的是亮起的小節`, async t => {
  const { page } = await reader(t, 1366, 768);
  await page.evaluate(id => openLesson([...library.values()].find(item => item.id.startsWith(id))), lessonId);
  await page.waitForTimeout(500);
  // 每張題卡剛整張捲過去、但還在同一小節的位置
  const checked = await page.evaluate(async () => {
    const wait = () => new Promise(done => setTimeout(done, 120));
    const hidden = [];
    let count = 0;
    for (const form of document.querySelectorAll('#body form.quiz-group')) {
      window.scrollBy({ top: form.getBoundingClientRect().bottom - 60, behavior: 'instant' });
      await wait();
      const marked = [...document.querySelectorAll('#sections [aria-current="location"]')].at(-1);
      if (document.getElementById(marked.hash.slice(1)).getBoundingClientRect().top > form.getBoundingClientRect().top) continue;
      count++;
      const box = marked.closest('.side-slot').getBoundingClientRect(), at = marked.getBoundingClientRect();
      if (at.top < box.top - 1 || at.bottom > box.bottom + 1 || document.querySelector('#exercise-links li > a[aria-current]')) hidden.push(marked.textContent);
    }
    return { count, hidden };
  });
  assert.ok(checked.count > 0);
  assert.deepEqual(checked.hidden, []);
});
