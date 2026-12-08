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
