const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const { plan, insert } = require('./restore-original-figures.cjs');
const { tableMissing, norm } = require('./compare-original-layout.cjs');
const { checkLesson } = require('./course-quality.cjs');
const { rewrite, aliases, quizShifts } = require('./apply-original-cards.cjs');

const svg = '<svg viewBox="0 0 10 10"><circle cx="3" cy="4" r="2"/><path d="M0 0L9 9"/></svg>';
const paragraphs = ['第一段說明活塞容器的狀態變化。', '第二段說明粒子撞擊器壁的效果。'];
const blocks = paragraphs.map((text, index) => ({ kind: 'paragraph', text, startLine: index * 2 }));
const flow = [{ text: paragraphs[0] }, { svg }, { text: paragraphs[1] }];

test('缺的示意圖插在前後兩段之間，原段落不變，再跑一次不重插', () => {
  const result = plan(blocks, [], flow);
  assert.equal(result.inserts.length, 1);
  const text = insert(paragraphs.join('\n\n'), blocks, result.inserts);
  assert.ok(text.indexOf(paragraphs[0]) < text.indexOf('```svg') && text.indexOf('```svg') < text.indexOf(paragraphs[1]));
  assert.equal(text.replace(/```svg\n[\s\S]*?\n```\n\n/, ''), paragraphs.join('\n\n'));
  assert.equal(plan(blocks, [], flow, { drawn: [svg] }).inserts.length, 0);
});

test('落在題組範圍內的圖不插，列為略過', () => {
  const result = plan(blocks, [[0, 2]], flow);
  assert.equal(result.inserts.length, 0);
  assert.equal(result.skipped.length, 1);
});

test('表格的格子大多找得到就不算缺表，互動框的讀數不算', () => {
  const cells = ['物理量', '符號', '壓力', '體積', '溫度'];
  const all = norm('物理量 符號 壓力 體積 溫度');
  assert.equal(tableMissing({ cells }, all), false);
  assert.equal(tableMissing({ cells }, norm('物理量')), true);
  assert.equal(tableMissing({ cells, interactive: true }, ''), false);
});

test('題組轉換器寫回表格時保留分隔列', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'quiz-convert.js'), 'utf8');
  const body = source.slice(source.indexOf('const blockMarkdown'), source.indexOf('const joinMarkdown'));
  const blockMarkdown = vm.runInNewContext(`${body}\nblockMarkdown`);
  assert.equal(blockMarkdown({ kind: 'table', rows: ['| 甲 | 乙 |', '| 1 | 2 |'] }), '| 甲 | 乙 |\n| --- | --- |\n| 1 | 2 |');
});

test('品質檢查抓出露出直線的表格與少算一段的題組範圍', () => {
  const question = { type: 'choice', prompt: '| 甲 | 乙 |\n| 1 | 2 |', options: [{ value: 'a', label: '甲' }], answers: ['a'] };
  const scan = (prompt, count) => checkLesson({
    messages: [{ id: 'm', role: 'assistant', text: '[slot]\n\n題幹\n\n[確認答案]' }],
    quizGroups: [{ start: '[slot]', count, questions: [{ ...question, prompt }] }],
  }).map(issue => issue.code);
  assert.deepEqual(scan(question.prompt, 3), ['quiz-table']);
  assert.deepEqual(scan('| 甲 | 乙 |\n| --- | --- |\n| 1 | 2 |', 3), []);
  assert.deepEqual(scan('題幹', 2), ['quiz-range']);
});

test('lead 讓正文照常顯示、題卡延後，作答仍用起點段落當存檔鍵', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.goto(pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href);
  const open = lead => page.evaluate(lead => {
    const doc = normalizeCatalogLesson({ id: `test-lead-${lead}`, title: '延後題卡',
      markdown: '## 氣體\n\n活塞容器的正文。\n\n理解檢查\n\n[確認答案]\n\n題組之後的正文。',
      quizGroups: [{ start: '氣體', count: 4, lead, questions: [{ type: 'choice', prompt: '第一題', answers: ['a'],
        options: [{ value: 'a', label: '對' }, { value: 'b', label: '錯' }] }] }] });
    library.set(doc.id, doc);
    select(doc.id);
    const body = document.querySelector('#body');
    body.querySelector('.quiz-group input[value="a"]').click();
    return {
      order: [...body.querySelectorAll('h2, p, .quiz-group')].filter(el => el.matches('.quiz-group') || !el.closest('.quiz-group'))
        .map(el => el.matches('.quiz-group') ? 'card' : el.textContent.replace('＋註解', '')),
      keys: [...doc.answers.keys()],
    };
  }, lead);
  const plain = await open(0);
  const deferred = await open(2);
  assert.deepEqual(plain.order, ['card', '題組之後的正文。']);
  assert.deepEqual(deferred.order, ['氣體', '活塞容器的正文。', 'card', '題組之後的正文。']);
  assert.equal(deferred.keys.length, 1);
  assert.deepEqual(deferred.keys, plain.keys);
});

test('lead 指到題組範圍外、卡片標記或別的題組起點時忽略，題卡照舊只出現一次', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.goto(pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href);
  const question = { type: 'choice', prompt: '題', answers: ['a'], options: [{ value: 'a', label: '對' }] };
  const md = (...parts) => parts.join(`${String.fromCharCode(10)}${String.fromCharCode(10)}`);
  const fence = name => ['```' + name, '```'].join(String.fromCharCode(10));
  const cases = [
    { markdown: md('甲段', '乙段', '丙段'), groups: [{ start: '甲段', count: 2, lead: 2 }] },
    { markdown: md('甲段', '乙段', '丙段'), groups: [{ start: '甲段', count: 2, lead: 9 }] },
    { markdown: md('甲段', '乙段', fence('lesson-cards'), '丙段', fence('lesson-cards-end')), groups: [{ start: '甲段', count: 5, lead: 2 }] },
    { markdown: md('甲段', '乙段', '丙段', '丁段', '戊段'), groups: [{ start: '甲段', count: 5, lead: 3 }, { start: '乙段', count: 3, lead: 1 }] },
  ];
  for (const [i, item] of cases.entries()) {
    const cards = await page.evaluate(({ item, question, i }) => {
      const doc = normalizeCatalogLesson({ id: `test-bad-lead-${i}`, title: '壞的 lead', markdown: item.markdown,
        quizGroups: item.groups.map(group => ({ ...group, questions: [question] })) });
      library.set(doc.id, doc);
      select(doc.id);
      return document.querySelectorAll('#body .quiz-group').length;
    }, { item, question, i });
    assert.equal(cards, 1, `case ${i}`);
  }
  const bad = { messages: [{ id: 'm', role: 'assistant', text: md('甲段', '乙段', '丙段') }], quizGroups: [{ start: '甲段', count: 2, lead: 2, questions: [question] }] };
  assert.deepEqual(checkLesson(bad).map(issue => issue.code), ['quiz-anchor']);
});

test('卡片邊界落在段落中間而拒絕時，該組的標題也不改寫', () => {
  const text = ['### 甲卡標題', '甲卡說明文字很長。', '乙卡說明文字很長。'].join(String.fromCharCode(10));
  const card = (kind, value) => ({ parts: [{ kind, text: value }], texts: [value] });
  const grid = [card('title', '甲卡標題'), card('text', '乙卡說明文字很長。')];
  const result = rewrite(text, [grid]);
  assert.equal(result.report[0].ok, false);
  assert.equal(result.text, text);
});

test('掛在六個空項目上的舊註解重開網站後仍讀得到，刪掉後那一行收起來', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.goto(pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href);
  const keys = [1, 2, 3, 4, 5, 6].map(n => `8396997b-4bef-4f31-96e1-53b82b43638e:b41feg:${n}`);
  const open = () => page.evaluate(async () => {
    await openLesson(library.get([...library.keys()].find(key => key.startsWith('6b127d86'))));
  });
  const shown = () => page.evaluate(keys => keys.filter(key => document.querySelector(`#body [data-anchor="${key}"]`)).length, keys);
  await open();
  assert.equal(await shown(), 0);
  await page.evaluate(keys => {
    const doc = library.get(activeId);
    keys.forEach((key, i) => doc.annotations.set(key, { note: `舊筆記${i + 1}` }));
    render();
    saveCatalogAnnotations(doc);
  }, keys);
  await page.reload();
  await open();
  assert.equal(await shown(), 6);
  const body = await page.locator('#body').innerText();
  for (let n = 1; n <= 6; n++) assert.ok(body.includes(`舊筆記${n}`), `舊筆記${n}`);
  const row = page.locator(`#body .reading-block:has([data-anchor="${keys[2]}"])`);
  await row.locator('.note-edit').click();
  await page.locator('#note').fill('');
  await page.locator('#annotation-form').evaluate(form => form.requestSubmit());
  assert.equal(await shown(), 5);
});

test('卡片轉換搬不走的註解與改變的題組範圍都回報出來', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.goto(pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href);
  const join = (...parts) => parts.join(String.fromCharCode(10, 10));
  const message = { id: 'm', role: 'assistant' };
  const second = await aliases(page, message, join('重複段落', '中間', '重複段落'), join('重複段落', '中間', '**重複段落**'));
  assert.deepEqual(second.pairs, []);
  assert.equal(second.lost.length, 1);
  const renumbered = await aliases(page, message, join('甲', '同一段', '同一段'), join('同一段', '甲', '同一段', '同一段'));
  assert.ok(renumbered.lost.length > 0);
  const before = join('題目起點', '第一段', '第二段', '後文');
  const marked = join('題目起點', ['```lesson-cards', '```'].join(String.fromCharCode(10)), '第一段', '第二段', '後文');
  assert.deepEqual(await quizShifts(page, [{ start: '題目起點', count: 3 }], before, marked), ['題目起點']);
  assert.deepEqual(await quizShifts(page, [{ start: '題目起點', count: 3 }], before, before), []);
});
