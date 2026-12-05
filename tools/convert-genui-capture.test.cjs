const test = require('node:test');
const assert = require('node:assert/strict');
const { literalArrays, question, reader, jsxMarkdown, domQuestions, attachMedia, walk } = require('./convert-genui-capture.cjs');

test('各篇不同的欄位寫法轉成同一種選擇題', () => {
  const expected = {
    type: 'choice', title: '題', prompt: '何者正確？', multiple: false,
    options: [{ value: 'A', label: 'A. 甲' }, { value: 'B', label: 'B. 乙' }], answers: ['B'], explanation: '因為乙',
  };
  const variants = [
    { q: '何者正確？', opts: ['甲', '乙'], ans: [1], multi: false, why: '因為乙' },
    { q: '何者正確？', o: ['A. 甲', 'B. 乙'], a: 1, e: '因為乙' },
    { t: '何者正確？', type: 'single', options: [['x', '甲'], ['y', '乙']], ans: ['y'], exp: '因為乙' },
    { stem: '何者正確？', title: '題', kind: 'single', opts: ['甲', '乙'], correct: [1], ex: '因為乙' },
  ];
  for (const item of variants) assert.deepEqual(question(item, '題'), expected);
});

test('多個正解、複選旗標或題目標明多選時為複選', () => {
  const base = { q: '選出正確者', opts: ['甲', '乙', '丙'] };
  assert.equal(question({ ...base, a: [0, 2] }, '題').multiple, true);
  assert.equal(question({ ...base, a: [0], m: true }, '題').multiple, true);
  assert.equal(question({ ...base, q: '選出正確者（多選）', a: [0] }, '題').multiple, true);
  assert.equal(question({ ...base, a: [0] }, '題').multiple, false);
});

test('填答欄位的三種寫法與配分標題', () => {
  for (const fields of [[['距離', 180]], [{ label: '距離', ans: 180 }], [{ l: '距離', a: 180, u: '' }]]) {
    const result = question({ type: 'fill', q: '求距離', fields, pts: 15 });
    assert.equal(result.title, '第 1 題（15 分）');
    assert.deepEqual(result.answers, [['180']]);
    assert.deepEqual(result.parts.map(part => part.text), ['求距離', '距離', undefined]);
  }
});

test('認不得的正解、題型或缺答案的填答直接丟錯', () => {
  assert.throws(() => question({ q: '？', opts: ['甲'], ans: [3] }, '題'), /正解格式不明/);
  assert.throws(() => question({ q: '？', opts: ['甲'] }, '題'), /正解格式不明/);
  assert.throws(() => question({ q: '？', type: 'matching', opts: ['甲'], ans: 0 }, '題'), /未知題型/);
  assert.throws(() => question({ q: '？', fields: [{ label: 'x' }] }, '題'), /填答格式不明/);
});

test('版面原始碼只接受字面值，含函式呼叫的內容不執行', () => {
  globalThis.gsatExecuted = false;
  assert.throws(() => reader('[(()=>{globalThis.gsatExecuted=true})()]', 0, {}).value(), /無法靜態解析/);
  assert.throws(() => reader('{a:`${globalThis.gsatExecuted=true}`}', 0, {}).value(), /無法靜態解析/);
  assert.equal(globalThis.gsatExecuted, false);
  delete globalThis.gsatExecuted;
  const code = 'const qa=__dilSafe(()=>([{q:__dilConstants["0"],a:1}]),undefined)\nconst bad=__dilSafe(()=>([x.map(y=>y)]),[])';
  assert.deepEqual(literalArrays(code, { 0: '題幹' }), { qa: [{ q: '題幹', a: 1 }] });
});

test('依起始文字切出寫死的填答與申論題，單位歸到前一欄', () => {
  const source = ['<strong>第 4 題</strong>', '題幹', '| 光照 | 速率 |\n| --- | --- |\n| 0 | -4 |', '(1) 呼吸速率', '⟦I⟧', 'mL/h',
    '(2) 總光合速率', '⟦I⟧', 'mL/h', '<strong>第 5 題</strong>', '請說明理由。', '⟦I⟧'].join('\n\n');
  const fill = { dom: '第 4 題', type: 'fill', answers: [4, 10] };
  const essay = { dom: '第 5 題', type: 'essay' };
  const result = domQuestions(source, [fill, essay]);
  assert.deepEqual(result.get(fill).parts, [
    { text: '題幹\n\n| 光照 | 速率 |\n| --- | --- |\n| 0 | -4 |' },
    { text: '(1) 呼吸速率' }, { blank: { hint: '', unit: 'mL/h' } },
    { text: '(2) 總光合速率' }, { blank: { hint: '', unit: 'mL/h' } },
  ]);
  assert.deepEqual(result.get(fill).answers, [['4'], ['10']]);
  assert.equal(result.get(essay).prompt, '請說明理由。');
  assert.match(result.get(essay).reference, /未附/);
  assert.throws(() => domQuestions(source, [{ ...fill, answers: [4] }]), /不符/);
  assert.throws(() => domQuestions(source, [{ ...essay, dom: '第 9 題' }]), /找不到/);
});

test('寫在版面裡的資料表補進對應題幹，不跨到下一題', () => {
  const table = '| 組 | 值 |\n| --- | --- |\n| 甲 | 1 |';
  const source = ['第一題題幹', '⟦O⟧ A', '⟦O⟧ B', '第二題題幹', table, '⟦O⟧ A', '⟦O⟧ B'].join('\n\n');
  const questions = [{ type: 'choice', prompt: '第一題題幹' }, { type: 'choice', prompt: '第二題題幹' }];
  attachMedia(source, questions);
  assert.equal(questions[0].prompt, '第一題題幹');
  assert.equal(questions[1].prompt, `第二題題幹\n\n${table}`);
});

let chromium;
try { ({ chromium } = require('playwright')); } catch { /* 未安裝 Playwright 的環境略過瀏覽器測試。 */ }

async function walked(html) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    return (await page.evaluate(walk, { html, images: {}, quizzes: [], stages: [], proxied: [] })).markdown;
  } finally {
    await browser.close();
  }
}

test('並列的內容區塊全部保留，不只留最長的一塊', { skip: !chromium }, async () => {
  const markdown = await walked('<div><p>前言段落</p></div><div><div><p>主要內容比前言長很多很多很多</p><p>第二段</p></div></div>');
  for (const text of ['前言段落', '主要內容比前言長很多', '第二段']) assert.ok(markdown.includes(text), text);
});

test('卡片大字中的小於號不被當成標籤', { skip: !chromium }, async () => {
  const markdown = await walked('<div data-d-component="grid"><h3>A&lt;B</h3></div>');
  assert.ok(markdown.includes('A&lt;B'), markdown);
});

test('小數值填答的容差不接受相鄰的錯誤值', () => {
  const result = question({ type: 'fill', q: '求梯度', fields: [['梯度', 0.04]] });
  assert.ok(result.tolerance < 0.01);
});

test('表格內公式的絕對值維持單豎線，公式外的豎線照常跳脫', { skip: !chromium }, async () => {
  const expected = String.raw`| \(\vert{}x-1\vert{}\) | a\|b |`;
  const markdown = await walked(String.raw`<div><table><tr><td>\(|x-1|\)</td><td>a|b</td></tr></table></div>`);
  assert.ok(markdown.includes(expected), markdown);
  const cell = children => ({ tag: 'table-cell', children });
  const jsx = jsxMarkdown({ tag: 'table', children: [{ tag: 'table-row', children: [
    cell([{ tag: 'math', children: ['|x-1|'] }]), cell(['a|b'])] }] });
  assert.ok(jsx.includes(expected), jsx);
});

test('手寫題目的填答容差同樣隨答案縮小', () => {
  const spec = { type: 'fill', answers: ['0.04'], dom: '求梯度', title: '題' };
  const [result] = domQuestions('求梯度\n\n梯度\n\n⟦I⟧', [spec]).values();
  assert.ok(result.tolerance < 0.01, String(result.tolerance));
});
