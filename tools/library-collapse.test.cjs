const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const home = pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href;

async function open(t, width, colorScheme = 'light') {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width, height: 800 }, colorScheme });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route(/^https?:/, route => route.abort());
  await page.goto(home);
  await page.waitForSelector('#library li, #library details', { state: 'attached' });
  return { page, errors };
}

const layout = page => page.evaluate(() => {
  const box = id => document.getElementById(id).getBoundingClientRect();
  const button = document.getElementById('show-library');
  return {
    button: [button.getBoundingClientRect().width, button.getBoundingClientRect().height],
    listed: box('library-slot').width > 0,
    lesson: box('lesson').width,
    workspace: document.querySelector('.workspace').clientWidth,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    expanded: button.getAttribute('aria-expanded'),
    controls: button.getAttribute('aria-controls'),
    popup: button.getAttribute('aria-haspopup'),
  };
});

const openFirstLesson = page => page.evaluate(() => openLesson(library.get([...library.keys()][0])));

for (const width of [587, 768, 1080]) for (const scheme of ['light', 'dark']) {
  test(`${width}px ${scheme}：左側清單可收合，收合後正文用滿寬度，重新整理與換篇都記得`, async t => {
    const { page, errors } = await open(t, width, scheme);
    await openFirstLesson(page);
    const before = await layout(page);
    assert.ok(before.button[0] >= 44 && before.button[1] >= 44, `按鈕 ${before.button}`);
    assert.deepEqual([before.listed, before.expanded, before.controls, before.popup], [true, 'true', 'library-slot', null]);
    assert.equal(before.overflow, 0);

    await page.focus('#show-library');
    await page.keyboard.press('Enter');
    const collapsed = await layout(page);
    assert.deepEqual([collapsed.listed, collapsed.expanded], [false, 'false']);
    assert.ok(collapsed.lesson > before.lesson + 100 && collapsed.lesson > collapsed.workspace * .9, JSON.stringify(collapsed));
    assert.equal(collapsed.overflow, 0);
    // 收起的清單不能用 Tab 走進去
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => !!document.activeElement.closest('#library-slot')), false);
    }

    await page.reload();
    await page.waitForSelector('#library li, #library details', { state: 'attached' });
    await openFirstLesson(page);
    await page.evaluate(() => openLesson(library.get([...library.keys()][1])));
    assert.deepEqual([(await layout(page)).listed, (await layout(page)).expanded], [false, 'false']);

    await page.click('#show-library');
    assert.deepEqual([(await layout(page)).listed, (await layout(page)).expanded], [true, 'true']);
    await page.fill('#library-search', '原子');
    await page.locator('#library .open', { hasText: '原子說' }).first().click();
    await page.waitForFunction(() => document.getElementById('title').textContent.includes('原子說'), null, { timeout: 5000 });
    assert.deepEqual(errors, []);
  });
}

test('收合與展開時閱讀位置不跳（不靠瀏覽器自己的捲動錨定）', async t => {
  const { page } = await open(t, 768);
  await page.addStyleTag({ content: '* { overflow-anchor: none !important }' });
  await page.evaluate(() => openLesson([...library.values()].find(item => item.title.includes('原子說'))));
  await page.waitForSelector('#body .block-content');
  const top = await page.evaluate(async () => {
    const blocks = [...document.querySelectorAll('#body .block-content')];
    blocks[Math.floor(blocks.length * .6)].scrollIntoView();
    window.scrollBy(0, -120);
    await new Promise(done => setTimeout(done, 500));
    const nav = document.querySelector('.compact-navigation').getBoundingClientRect().bottom;
    window.anchor = blocks.find(block => block.getBoundingClientRect().top >= nav);
    return window.anchor.getBoundingClientRect().top;
  });
  for (let i = 0; i < 2; i++) {
    await page.click('#show-library');
    await page.waitForTimeout(400);
    const now = await page.evaluate(() => window.anchor.getBoundingClientRect().top);
    assert.ok(Math.abs(now - top) <= 2, `第 ${i + 1} 次切換跳了 ${now - top}px`);
  }
});

test('手機寬度仍開抽屜、寬螢幕仍三欄，收合記錄不影響它們', async t => {
  const { page } = await open(t, 768);
  await page.click('#show-library');
  assert.equal((await layout(page)).listed, false);

  await page.setViewportSize({ width: 375, height: 800 });
  await page.waitForFunction(() => document.getElementById('show-library').getAttribute('aria-controls') === 'navigation-dialog');
  assert.deepEqual([(await layout(page)).popup, (await layout(page)).expanded, (await layout(page)).overflow], ['dialog', 'false', 0]);
  await page.click('#show-library');
  assert.equal(await page.evaluate(() => document.getElementById('navigation-dialog').open), true);
  assert.equal(await page.isVisible('#navigation-dialog #library-search'), true);
  await page.click('#close-navigation');
  // close 事件晚一步才到：等清單搬回原位再往下
  await page.waitForSelector('#library-slot #library-search', { state: 'attached' });

  await page.setViewportSize({ width: 1280, height: 800 });
  const wide = await layout(page);
  assert.deepEqual([wide.listed, wide.button, wide.overflow], [true, [0, 0], 0]);

  // 寬螢幕上游標在清單裡，縮窄後清單收起來，焦點移到開關上
  await page.focus('#library-search');
  await page.setViewportSize({ width: 768, height: 800 });
  await page.waitForFunction(() => document.activeElement.id === 'show-library');
  assert.equal((await layout(page)).listed, false);
});

test('正在讀的長段落跨過頂端時收合，讀到的地方留在原處', async t => {
  const { page } = await open(t, 520);
  await page.evaluate(() => openLesson([...library.values()].find(item => item.id.startsWith('6af8b3dc'))));
  await page.waitForTimeout(500);
  // 每個夠高的段落都停在一半的位置試一次
  const count = await page.evaluate(() => (window.tall = [...document.querySelectorAll('#body .block-content')].filter(item => item.getBoundingClientRect().height > 250)).length);
  assert.ok(count > 2, String(count));
  for (let index = 0; index < Math.min(count, 8); index++) {
    const place = () => page.evaluate(index => {
      const box = window.tall[index].getBoundingClientRect();
      return (document.querySelector('.compact-navigation').getBoundingClientRect().bottom - box.top) / box.height;
    }, index);
    await page.evaluate(index => { const box = window.tall[index].getBoundingClientRect(); window.scrollBy({ top: box.top + box.height / 2 - 60, behavior: 'instant' }); }, index);
    await page.waitForTimeout(150);
    const before = await place();
    await page.click('#show-library');
    await page.waitForTimeout(700);
    const after = await place();
    assert.ok(Math.abs(after - before) < .06, `${index}：${before} → ${after}`);
  }
});
