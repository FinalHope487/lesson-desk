const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const url = pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href;
const record = {
  id: 'test-reader-answers',
  title: '作答測試',
  markdown: '## 練習\n\n[slot]',
  questions: [{ type: 'single-choice', prompt: '舊式單題', options: ['A. 甲', 'B. 乙'], answers: ['A'] }],
  quizGroups: [{ start: '[slot]', count: 1, questions: [
    { type: 'choice', prompt: '第一題', multiple: false, answers: ['a'],
      options: [{ value: 'a', label: '對' }, { value: 'b', label: '錯' }] },
    { type: 'choice', prompt: '第二題', multiple: false, answers: ['a'],
      options: [{ value: 'a', label: '對' }, { value: 'b', label: '錯' }] },
  ] }],
};

async function openFixture(page) {
  await page.evaluate(fixture => {
    const doc = normalizeCatalogLesson(fixture);
    library.set(doc.id, doc);
    select(doc.id);
  }, record);
}

async function fresh(browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(url);
  return { context, page };
}

test('作答自動保存，重新整理後還在，不先顯示對錯', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { page } = await fresh(browser);
  await openFixture(page);
  await page.locator('form.quiz input[value="B"]').check();
  await page.locator('.quiz-group input[name="answer-0"][value="a"]').check();
  await page.reload();
  await openFixture(page);
  assert.equal(await page.locator('form.quiz input[value="B"]').isChecked(), true, '舊式單題沒按檢查也要保存');
  assert.equal(await page.locator('.quiz-group input[name="answer-0"][value="a"]').isChecked(), true);
  assert.equal(await page.locator('form.quiz .quiz-status').textContent(), '', '恢復作答時不直接揭曉對錯');
  assert.equal(await page.locator('#draft-count').textContent(), '', '已保存就不算未保存');
});

test('改答案後舊的判分消失；得分分母是可判分題數', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { page } = await fresh(browser);
  await openFixture(page);
  const group = page.locator('.quiz-group');
  await group.locator('input[name="answer-0"][value="a"]').check();
  await group.locator('button[type="submit"]').click();
  assert.equal(await group.locator('.quiz-score').textContent(), '本組得分：1 / 2');
  await group.locator('input[name="answer-0"][value="b"]').check();
  assert.equal(await group.locator('.quiz-item').first().locator('.quiz-slot').textContent(), '');
  assert.equal(await group.locator('.quiz-score').textContent(), '');
  const legacy = page.locator('form.quiz');
  await legacy.locator('input[value="A"]').check();
  await legacy.locator('button[type="submit"]').click();
  assert.match(await legacy.locator('.quiz-status').textContent(), /答對了/);
  await legacy.locator('input[value="B"]').check();
  assert.equal(await legacy.locator('.quiz-status').textContent(), '');
});

test('保存失敗時在畫面上持續提醒並可下載', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { page } = await fresh(browser);
  await page.evaluate(() => {
    Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); };
  });
  await openFixture(page);
  await page.locator('.quiz-group input[name="answer-0"][value="a"]').check();
  const warning = page.locator('#save-warning');
  assert.equal(await warning.isVisible(), true);
  assert.match(await warning.textContent(), /沒有保存/);
  assert.equal(await warning.getByRole('button', { name: '下載我的筆記與作答' }).isVisible(), true);
  assert.match(await page.locator('#draft-count').textContent(), /1 篇未保存/);
});

test('讀不到先前保存的資料時告知，並保留原始資料', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { page } = await fresh(browser);
  await page.evaluate(id => localStorage.setItem(`lesson-desk-catalog-annotations:${id}`, '{broken'), record.id);
  await openFixture(page);
  assert.match(await page.locator('#save-warning').textContent(), /讀不到/);
  await page.locator('.quiz-group input[name="answer-0"][value="a"]').check();
  assert.equal(await page.evaluate(id => localStorage.getItem(`lesson-desk-catalog-annotations-unreadable:${id}`), record.id), '{broken');
});

test('目錄教材旁沒有關閉鈕', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { page } = await fresh(browser);
  assert.equal(await page.locator('#library .close').count(), 0);
});

test('英文教材讀完可以直接走到練習，其他科目沒有這個按鈕', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { page } = await fresh(browser);
  const open = english => page.evaluate(async english => openLesson([...library.values()].find(item => (item.subject === '英文') === english && item.project)), english);
  await open(true);
  await page.locator('#next-lesson').click();
  await page.waitForFunction(() => document.querySelector('#title').textContent === '1. 練習');
  await open(false);
  assert.equal(await page.locator('#next-lesson').isVisible(), false);
});

test('重新開啟網站回到上次的教材與位置', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { page } = await fresh(browser);
  const id = '6af954d9-f778-83ee-a844-d106aa582725';
  await page.evaluate(async id => { await openLesson(library.get(id)); }, id);
  await page.evaluate(() => window.scrollTo(0, 1500));
  await page.reload();
  await page.waitForFunction(id => activeId === id && document.querySelector('#body').childElementCount > 0, id);
  await page.waitForFunction(() => Math.abs(window.scrollY - 1500) < 2);
});

test('按 × 後到重新開啟網頁前都不提醒；按「不再顯示」重開也不提醒', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { page } = await fresh(browser);
  const key = `lesson-desk-catalog-annotations:${record.id}`;
  await page.evaluate(key => localStorage.setItem(key, '{broken'), key);
  await openFixture(page);
  const warning = page.locator('#save-warning');
  assert.equal(await warning.isVisible(), true);
  await page.getByRole('button', { name: '關閉提醒' }).click();
  assert.equal(await warning.isVisible(), false);
  await page.evaluate(() => {
    Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); };
  });
  await page.locator('.quiz-group input[name="answer-0"][value="a"]').check();
  assert.equal(await warning.isVisible(), false, '換成保存失敗的提醒也不再跳出');
  assert.match(await page.locator('#draft-count').textContent(), /1 篇未保存/);

  await page.reload();
  await openFixture(page);
  assert.equal(await warning.isVisible(), true, '重新開啟網頁後再提醒');
  await page.getByRole('button', { name: '不再顯示' }).click();
  await page.reload();
  await openFixture(page);
  assert.equal(await warning.isVisible(), false);
});

test('封面顯示作答進度；沒有參考答案的申論題直接說明', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { page } = await fresh(browser);
  await page.evaluate(fixture => {
    const doc = normalizeCatalogLesson({ ...fixture, id: 'test-reader-progress', questions: [],
      quizGroups: [{ start: '[slot]', count: 1, questions: [{ type: 'essay', prompt: '寫寫看' }] }] });
    library.set(doc.id, doc);
    select(doc.id);
  }, record);
  const progress = page.locator('#subtitle');
  assert.equal(await progress.textContent(), '已作答 0 / 1 題');
  await page.locator('.quiz-group textarea').fill('我的想法');
  assert.equal(await progress.textContent(), '已作答 1 / 1 題');
  await page.locator('.quiz-group button[type="submit"]').click();
  assert.equal(await page.locator('.quiz-slot').textContent(), '這題沒有參考答案。');
  assert.equal(await page.locator('.quiz-slot details').count(), 0);
});

test('搜尋只留下符合的教材，清除後回到原本的收合狀態', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { page } = await fresh(browser);
  assert.equal(await page.locator('#welcome').isVisible(), true);
  const search = page.getByRole('searchbox', { name: '搜尋教材' });
  await search.fill('必修物理 運動');
  const titles = await page.locator('#library .open:visible').allTextContents();
  assert.ok(titles.length > 0 && titles.every(title => title.includes('運動')), titles.join('、'));
  await search.fill('沒有這個章節');
  assert.equal(await page.locator('#library-empty').isVisible(), true);
  await search.fill('');
  assert.equal(await page.locator('#library details[open]').count(), 0);
  assert.equal(await page.locator('#library-empty').isVisible(), false);
});

test('教材文字改寫後，原本的段落註解跟到新段落', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { page } = await fresh(browser);
  const shown = await page.evaluate(() => {
    const previous = '## 你提供的範圍';
    const markdown = '## 本章範圍';
    const key = text => `document:${fingerprint(markdownBlocks(text)[0].text)}:1`;
    const id = 'test-reader-rewrite';
    localStorage.setItem(`lesson-desk-catalog-annotations:${id}`,
      JSON.stringify({ annotations: [[key(previous), { note: '舊註解', guide: '', side: 'right' }]] }));
    const doc = normalizeCatalogLesson({ id, title: '改寫', markdown, annotationAliases: [{ from: key(previous), to: key(markdown),
      role: 'assistant', previous: markdownBlocks(previous)[0].text, text: markdownBlocks(markdown)[0].text }] });
    library.set(doc.id, doc);
    select(doc.id);
    return document.querySelector('#body .annotation-copy')?.textContent ?? '';
  });
  assert.match(shown, /舊註解/);
});

test('段落改寫過兩次，寫在最早版與中間版的註解都跟到新段落；兩版都有時顯示較新的', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { page } = await fresh(browser);
  const shown = await page.evaluate(() => {
    const [first, middle, markdown] = ['## 你提供的範圍', '## 0.2 本章範圍', '## 本章範圍'];
    const text = source => markdownBlocks(source)[0].text;
    const key = source => `document:${fingerprint(text(source))}:1`;
    const open = (name, notes) => {
      const id = `test-reader-twice-${name}`;
      localStorage.setItem(`lesson-desk-catalog-annotations:${id}`, JSON.stringify({ annotations: notes.map(([source, note]) =>
        [key(source), { note, guide: '', side: 'right' }]) }));
      const doc = normalizeCatalogLesson({ id, title: '改寫兩次', markdown, annotationAliases: [{ from: key(first), to: key(markdown),
        role: 'assistant', previous: text(first), text: text(markdown), also: [{ from: key(middle), previous: text(middle) }] }] });
      library.set(doc.id, doc);
      select(doc.id);
      return [document.querySelector('#body .annotation-copy')?.textContent ?? '', document.querySelectorAll('#body .stray-notes').length,
        [...doc.annotations.values()].map(item => item.note)];
    };
    return [open('first', [[first, '最早版']]), open('middle', [[middle, '中間版']]), open('both', [[first, '最早版'], [middle, '中間版']])];
  });
  assert.match(shown[0][0], /最早版/);
  assert.match(shown[1][0], /中間版/);
  assert.match(shown[2][0], /中間版/);
  assert.deepEqual(shown.map(item => item[1]), [0, 0, 0]);
  // 較舊那則不顯示，但留在資料裡
  assert.deepEqual(shown[2][2].sort(), ['中間版', '最早版'].sort());
});

test('兩個段落用過同一段舊文字：只有共用的位置歸後來那段，其他舊註解照常跟到；中間版很多也不整筆失效', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { page } = await fresh(browser);
  const result = await page.evaluate(() => {
    const at = text => `m:${fingerprint(text)}:1`;
    const step = text => ({ from: at(text), previous: text });
    const alias = (first, text, ...also) => ({ ...step(first), to: at(text), role: 'assistant', text, also: also.map(step) });
    const read = raw => [...normalizeAnnotationAliases(raw).values()].map(item => [item.previous, item.also.map(entry => entry.previous), item.text]);
    const many = Array.from({ length: 25 }, (_, i) => `版本 ${i}`);
    return [read([alias('甲', '丙', '乙', '乙二'), alias('乙', '戊')]), read([alias('甲', '丙', '乙'), alias('丁', '戊', '乙')]), read([alias('甲', '丙', ...many)])[0]?.[1].at(-1)];
  });
  assert.deepEqual(result[0], [['甲', ['乙二'], '丙'], ['乙', [], '戊']]);
  // 分不出是哪一段的就都不用
  assert.deepEqual(result[1], [['甲', [], '丙'], ['丁', [], '戊']]);
  assert.equal(result[2], '版本 24');
});

test('觸控裝置不替段落保留按鈕欄，點段落才出現帶字的註解按鈕', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await page.goto(url);
  await openFixture(page);
  const block = page.locator('#body .block-content').first();
  const trigger = block.locator('.annotation-trigger');
  assert.equal(await block.evaluate(node => getComputedStyle(node).gridTemplateColumns.split(' ').length), 1);
  assert.ok((await trigger.boundingBox()).height <= 2);
  await block.locator(':scope > :first-child').click();
  const box = await trigger.boundingBox();
  assert.ok(box.height >= 44);
  assert.match(await trigger.innerText(), /註解/);
  await trigger.click();
  assert.equal(await page.locator('#annotation').evaluate(node => node.open), true);
});

test('舊存檔的引導問題併進同一個全寬註解泡泡，編輯時一起帶出', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { page } = await fresh(browser);
  const result = await page.evaluate(() => {
    const id = 'test-reader-legacy-guide';
    const markdown = '一段教材文字。';
    const key = `document:${fingerprint(markdownBlocks(markdown)[0].text)}:1`;
    localStorage.setItem(`lesson-desk-catalog-annotations:${id}`,
      JSON.stringify({ annotations: [[key, { note: '我的想法', guide: '為什麼？', side: 'left' }]] }));
    const doc = normalizeCatalogLesson({ id, title: '舊註解', markdown });
    library.set(doc.id, doc);
    select(doc.id);
    const bubbles = [...document.querySelectorAll('#body .annotation-note')];
    bubbles[0].querySelector('.note-edit').click();
    return { count: bubbles.length, text: bubbles[0].textContent, note: $('note').value,
      fields: document.querySelectorAll('#annotation textarea, #annotation input[type=radio]').length };
  });
  assert.equal(result.count, 1);
  assert.match(result.text, /為什麼？[\s\S]*我的想法/);
  assert.equal(result.note, '為什麼？\n\n我的想法');
  assert.equal(result.fields, 1);
});

test('全形標點旁的粗體能顯示，分隔線緊接大標題時只畫一條', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { page } = await fresh(browser);
  const result = await page.evaluate(() => {
    const doc = normalizeCatalogLesson({ id: 'test-reader-strong', title: '粗體',
      markdown: '**誤差（Error）**是測量值。\n\n---\n\n## 二、有效數字\n\n內容' });
    library.set(doc.id, doc);
    select(doc.id);
    const visibleRules = [...document.querySelectorAll('#body hr')].filter(hr => hr.getClientRects().length).length;
    return { strong: document.querySelector('#body strong')?.textContent, text: document.querySelector('#body').textContent, visibleRules };
  });
  assert.equal(result.strong, '誤差（Error）');
  assert.doesNotMatch(result.text, /\*\*/);
  assert.equal(result.visibleRules, 0);
});

test('原頁的人名標記只顯示人名，不露出標記原文', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { page } = await fresh(browser);
  const text = await page.evaluate(() => {
    const mark = name => 'entity' + JSON.stringify(['people', name, '說明']) + '';
    const doc = normalizeCatalogLesson({ id: 'test-reader-entity', title: '人名',
      markdown: `1. **1662 年｜${mark('羅伯特·波以耳')}（Robert Boyle）**\n\n   研究氣體。\n\n${mark('德布羅意')}提出物質波。` });
    library.set(doc.id, doc);
    select(doc.id);
    return document.querySelector('#body').textContent;
  });
  assert.match(text, /1662 年｜羅伯特·波以耳（Robert Boyle）/);
  assert.match(text, /德布羅意提出物質波/);
  assert.doesNotMatch(text, /entity|people|[-]/);
});

test('原頁的多欄卡片排成並排卡片，卡片裡的段落仍可註解，窄螢幕改成一欄', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { page } = await fresh(browser);
  const read = () => page.evaluate(() => {
    const grid = document.querySelector('#body .lesson-cards');
    return {
      cards: [...grid.children].map(card => card.textContent.replace(/[＋✎註解]/g, '').trim()),
      columns: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
      triggers: grid.querySelectorAll('.annotation-trigger').length,
      after: grid.nextElementSibling?.textContent.replace(/[＋✎註解]/g, '').trim(),
      code: document.querySelectorAll('#body pre').length,
    };
  });
  await page.evaluate(() => {
    const doc = normalizeCatalogLesson({ id: 'test-reader-cards', title: '卡片',
      markdown: '前言\n\n```lesson-cards\n```\n\n**情況 A**\n\n同方向\n\n```lesson-card\n```\n\n**情況 B**\n\n反方向\n\n```lesson-cards-end\n```\n\n結語' });
    library.set(doc.id, doc);
    select(doc.id);
  });
  const wide = await read();
  assert.deepEqual(wide.cards, ['情況 A同方向', '情況 B反方向']);
  assert.equal(wide.columns, 2);
  assert.equal(wide.triggers, 4);
  assert.equal(wide.after, '結語');
  assert.equal(wide.code, 0);
  await page.setViewportSize({ width: 375, height: 812 });
  assert.equal((await read()).columns, 1);
});

test('只寬一點的公式縮字放進去，寬很多的保留捲動並以淡出提示', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { page } = await fresh(browser);
  await openFixture(page);
  await page.evaluate(() => {
    const make = (id, times) => {
      const box = element('div', undefined, 'formula block');
      box.id = id;
      box.style.width = '300px';
      const content = element('span');
      content.style.display = 'inline-block';
      box.append(content);
      $('body').append(box);
      const style = getComputedStyle(box);
      const inner = 300 - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      content.style.width = `${inner * times / parseFloat(style.fontSize)}em`;
    };
    make('slightly-wide', 1.1);
    make('very-wide', 2);
  });
  await page.waitForFunction(() => document.querySelector('#very-wide')?.classList.contains('more-end'));
  const result = await page.evaluate(() => {
    const read = id => { const box = $(id); return { over: box.scrollWidth - box.clientWidth, font: box.style.fontSize,
      end: box.classList.contains('more-end'), tab: box.tabIndex, mask: getComputedStyle(box).maskImage }; };
    return { slight: read('slightly-wide'), wide: read('very-wide') };
  });
  assert.ok(result.slight.font, '應縮字');
  assert.ok(result.slight.over <= 1, '縮字後應放得下');
  assert.equal(result.slight.end, false);
  assert.equal(result.wide.font, '');
  assert.equal(result.wide.end, true);
  assert.equal(result.wide.tab, 0);
  assert.notEqual(result.wide.mask, 'none');
});

test('短答不計分：提醒看得準的寫法，並直接打開參考答案', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { page } = await fresh(browser);
  await page.evaluate(() => {
    const doc = normalizeCatalogLesson({ id: 'test-short', title: '短答', markdown: '## 練習\n\n[slot]', quizGroups: [{ start: '[slot]', count: 1, questions: [
      { type: 'essay', short: '形容詞', prompt: '甲', reference: '無害的', explanation: '想法甲' },
      { type: 'essay', short: '動詞', prompt: '乙', reference: '預訂' }] }] });
    library.set(doc.id, doc);
    select(doc.id);
  });
  const group = page.locator('.quiz-group');
  const send = group.getByRole('button', { name: '看參考答案' });
  assert.equal(await send.isDisabled(), true);
  const first = group.locator('.quiz-item').first();
  await first.locator('textarea').fill('沒有傷害');
  await send.click();
  assert.match(await first.locator('.quiz-slot').innerText(), /通常會加「的」[\s\S]*無害的[\s\S]*想法甲/);
  assert.equal(await group.locator('.quiz-item').nth(1).locator('.quiz-slot').innerText(), '', '沒寫的題不先給答案');
  assert.equal(await group.locator('.quiz-score').textContent(), '');
  await first.locator('textarea').fill('不會傷人的');
  await send.click();
  assert.doesNotMatch(await first.locator('.quiz-slot').innerText(), /通常/);

  const tips = await page.evaluate(() => [['無害的、不會傷人的。', '形容詞'], ['安全', '形容詞'], ['預訂', '動詞'], ['預訂的', '動詞'],
    ['harmless', '形容詞'], ['桌上有水果', '句子'], ['  ', '形容詞']].map(args => answerTips(...args).length));
  assert.deepEqual(tips, [0, 1, 0, 1, 1, 0, 0]);
});
