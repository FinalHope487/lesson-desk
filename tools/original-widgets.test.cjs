const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createHash } = require('node:crypto');
const { isQuiz, isComponent, place } = require('./build-original-widgets.cjs');
const { releaseEvidence } = require('./course-release.cjs');

const entry = (at, text, ...kinds) => ({ at, text, kinds, shapes: 0 });
const block = text => ({ text, kind: 'paragraph' });

test('只收實驗與檢核清單，測驗不收', () => {
  assert.equal(isQuiz(entry('o', 'A. 變成原來的 2 倍 B. 仍然是零', 'radio')), true);
  assert.equal(isComponent(entry('a', '拖曳滑桿觀察斜率', 'slider')), true);
  assert.equal(isComponent(entry('a', '我已完成', 'checkbox')), true);
  assert.equal(isQuiz(entry('a', '寫下你的想法', 'textarea')), true);
  assert.equal(isQuiz(entry('a', '看參考解答', 'button')), true);
  assert.equal(isQuiz(entry('a', '哪一個正確？ 甲 乙', 'radio')), true);
  assert.equal(isComponent(entry('a', '確認答案', 'button')), false);
  assert.equal(isComponent(entry('a', '選出正確敘述 甲 乙 送出', 'radio', 'button')), false);
  assert.equal(isComponent(entry('a', 'N 極朝向線圈 S 極朝向線圈 靠近', 'radio', 'button')), true);
});

const entries = [entry('0', '先看看以下的位移實驗說明'), entry('1', '拖曳下方滑桿觀察物體位置變化', 'slider'), entry('2', '做完實驗後回到課文繼續閱讀')];

test('元件開頭的標籤列和前一段共用字詞時，仍跟著元件一起換掉', () => {
  const blocks = [block('調整兩波的相位差，觀察合成波如何改變。'), block('**兩波的相位差** °'), block('0°：同相 180°：反相'), block('做完題目後回到課文繼續閱讀')];
  const entries = [entry('0', '調整兩波的相位差，觀察合成波如何改變。'), entry('1', '兩波的相位差 0 ° 0°：同相 180°：反相', 'slider'), entry('2', '做完題目後回到課文繼續閱讀')];
  assert.deepEqual(place(blocks, entries).slots.map(slot => [slot.index, slot.count]), [[1, 2]]);
});

test('元件換掉自己文字涵蓋的段落，前後課文保留', () => {
  const blocks = [block('先看看以下的位移實驗說明'), block('拖曳下方滑桿觀察物體位置變化'), block('做完實驗後回到課文繼續閱讀')];
  const { slots } = place(blocks, entries);
  assert.deepEqual(slots.map(slot => [slot.index, slot.count]), [[1, 1]]);
});

test('延伸範圍不跨進測驗', () => {
  // 佔位字和後面的測驗黏成同一段：只能放棄，不能為了配對把測驗收進來
  const blocks = [block('先看看以下的位移實驗說明'), block('[滑桿：1] 拖曳觀察位置 看參考解答'), block('做完實驗後回到課文繼續閱讀')];
  const quiz = [entries[0], entry('1', '拖曳觀察位置', 'slider'), entry('2', '看參考解答', 'button'), entry('3', '做完實驗後回到課文繼續閱讀')];
  assert.deepEqual(place(blocks, quiz).slots.flatMap(slot => slot.pick).filter(at => at === '2'), []);
});

test('作答欄壞成佔位字的題目照原頁嵌回，沒壞的測驗不動', () => {
  const quiz = [entry('0', '先看看以下的電阻計算說明'), entry('1', '第一題 求最後的電阻大小 最後電阻 提交第 1 題', 'input', 'button'),
    entry('2', '做完題目後回到課文繼續閱讀')];
  const lesson = middle => [block('先看看以下的電阻計算說明'), block('第一題 求最後的電阻大小'), block(middle), block('[提交第 1 題]'),
    block('做完題目後回到課文繼續閱讀')];
  const broken = place(lesson('最後電阻 [輸入欄位提示文字：輸入數值]（無法取得目前的值。）'), quiz);
  assert.deepEqual(broken.slots.map(slot => [slot.index, slot.count]), [[1, 3]]);
  assert.equal(place(lesson('最後電阻'), quiz).slots.length, 0);
  assert.equal(place(lesson('最後電阻 [輸入欄位提示文字：輸入數值]（無法取得目前的值。）'), quiz, { quiz: false }).slots.length, 0);
  // 連續兩題欄位文字相同：第二題不能因為看到第一題的欄位而放不進去
  const field = '最後電阻 [輸入欄位提示文字：輸入數值]（無法取得目前的值。）';
  const two = [quiz[0], quiz[1], entry('1b', '第二題 求支路的電流大小 最後電阻 提交第 2 題', 'input', 'button'), quiz[2]];
  const blocks = [block('先看看以下的電阻計算說明'), block('第一題 求最後的電阻大小'), block(field), block('[提交第 1 題]'),
    block('第二題 求支路的電流大小'), block(field), block('[提交第 2 題]'), block('做完題目後回到課文繼續閱讀')];
  const slots = place(blocks, two).slots;
  assert.deepEqual(slots.map(slot => [slot.pick, slot.index, slot.count]), [[['1'], 1, 3], [['1b'], 4, 3]]);
  // 同一篇裡沒壞的測驗仍不嵌
  const mixed = [quiz[0], entry('good', '好的題目 寫下想法 提交', 'input', 'button'), ...two.slice(1)];
  const withGood = [blocks[0], block('好的題目 寫下想法'), block('[提交]'), ...blocks.slice(1)];
  assert.deepEqual(place(withGood, mixed).slots.map(slot => slot.pick), [['1'], ['1b']]);
});

test('元件索引和元件檔一致', () => {
  const directory = path.resolve(__dirname, '..', 'course-widgets');
  const index = JSON.parse(fs.readFileSync(path.join(directory, 'index.js'), 'utf8').replace(/^[^{]*|;\s*$/g, ''));
  const files = Object.fromEntries(fs.readdirSync(directory).filter(name => name !== 'index.js').map(name => [name.slice(0, -3),
    createHash('sha256').update(fs.readFileSync(path.join(directory, name), 'utf8').replace(/\r\n/g, '\n')).digest('hex').slice(0, 12)]));
  assert.deepEqual(index, files);
  // 頁面的版本號要跟著索引走，不然瀏覽器拿舊快取
  const stamp = createHash('sha256').update(fs.readFileSync(path.join(directory, 'index.js'), 'utf8').replace(/\r\n/g, '\n')).digest('hex').slice(0, 12);
  assert.ok(fs.readFileSync(path.join(directory, '..', 'index.html'), 'utf8').includes(`course-widgets/index.js?v=${stamp}`));
});

test('原頁圖沒擷取完整時不取代教材的靜態圖', () => {
  const blocks = [block('先看看以下的位移實驗說明'), { text: '<svg><rect/><rect/><circle/></svg>', kind: 'paragraph' }, block('做完實驗後回到課文繼續閱讀')];
  const figure = [entries[0], { ...entries[1], kinds: ['slider', 'figure'] }, entries[2]];
  const { slots, skipped } = place(blocks, figure);
  assert.equal(slots.length, 0);
  assert.match(skipped[0].reason, /沒有擷取完整/);
});

test('元件框讀不到本頁也連不出網；有註解的原文不被蓋掉', async t => {
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const outside = [];
  await page.route(/^https?:/, route => { outside.push(route.request().url()); return route.abort(); });
  await page.goto(pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href);
  outside.length = 0;
  await page.evaluate(() => {
    const doc = normalizeCatalogLesson({ id: 'test-original-widget', title: '元件測試', markdown: '前文段落。\n\n[按鈕：加一]\n\n後文段落。' });
    const message = doc.messages[0];
    const prints = markdownBlocks(message.text).map(item => `${fingerprint(item.text)}:1`);
    const code = `function App(){const [n,setN]=DIL.useState(0);
      let access="讀得到本頁";try{parent.document.title}catch{access="讀不到本頁"}
      try{fetch("https://probe.invalid/a").catch(()=>{});new Image().src="https://probe.invalid/b"}catch{}
      return __dil.jsx(__dil.Fragment,{},__dil.jsx("button",{label:"加一",onClick:()=>setN(n+1)}),__dil.jsx("text",{},access+" 次數"+n))}
      DIL.render(__dil.jsx(App,{}))`;
    doc.widgets = { messageId: message.id, code, constants: {},
      slots: [{ title: '計數', pick: ['>.0', '>.1'], after: prints[0], replace: [prints[1]] }] };
    doc.annotations.set(`${message.id ?? message.role}:${prints[1]}`, { note: '我的筆記' });
    library.set(doc.id, doc);
    select(doc.id);
  });
  const handle = await page.waitForSelector('#body .lesson-original-widget iframe');
  const frame = await handle.contentFrame();
  await frame.getByRole('button', { name: '加一' }).click();
  await frame.getByText('讀不到本頁 次數1').waitFor();
  await page.waitForTimeout(300);
  assert.deepEqual(outside, []);
  assert.match(await page.locator('#body').innerText(), /按鈕：加一/, '有註解的原文段落要留著');
});

async function openReader(t) {
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  const outside = [];
  await page.route(/^https?:/, route => { outside.push(route.request().url()); return route.abort(); });
  await page.goto(pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href);
  return { page, outside };
}

// 教材：前文、標題（被元件換掉）、後面很多段
const openWidget = ({ code, id }) => {
  const markdown = ['前文段落。', '## 計數實驗', ...Array.from({ length: 60 }, (_, i) => `後文第 ${i + 1} 段。`)].join('\n\n');
  const doc = normalizeCatalogLesson({ id, title: '元件測試', markdown });
  const message = doc.messages[0];
  const prints = markdownBlocks(message.text).map(item => `${fingerprint(item.text)}:1`);
  doc.widgets = { messageId: message.id, code, constants: {}, slots: [{ title: '計數', pick: [''], after: prints[0], replace: [prints[1]] }] };
  library.set(doc.id, doc);
  select(doc.id);
};

test('元件跑不起來時顯示原文；被換掉的標題仍在目錄', async t => {
  const { page } = await openReader(t);
  await page.evaluate(openWidget, { id: 'test-widget-broken', code: 'missingThing.render()' });
  await page.locator('#body .lesson-original-widget h2', { hasText: '計數實驗' }).waitFor({ timeout: 15000 });
  assert.equal(await page.locator('#body .lesson-original-widget iframe').count(), 0);
  assert.equal(await page.locator('#sections a', { hasText: '計數實驗' }).count(), 1);
});

test('元件失敗後放回的原文可以加註解', async t => {
  const { page } = await openReader(t);
  await page.evaluate(openWidget, { id: 'test-widget-note', code: 'missingThing.render()' });
  const fallback = page.locator('#body .lesson-original-widget[data-state="failed"] .reading-block');
  await fallback.waitFor({ timeout: 15000 });
  assert.equal(await fallback.locator('.annotation-trigger').count(), 1);
});

test('元件失敗後，有註解的原文照原順序放回，刪掉註解不會連原文一起消失', async t => {
  const { page } = await openReader(t);
  await page.evaluate(() => {
    const doc = normalizeCatalogLesson({ id: 'test-widget-order', title: '元件測試', markdown: '前文段落。\n\n甲段。\n\n乙段。\n\n後文段落。' });
    const message = doc.messages[0];
    const prints = markdownBlocks(message.text).map(item => `${fingerprint(item.text)}:1`);
    doc.widgets = { messageId: message.id, code: 'missingThing.render()', constants: {},
      slots: [{ title: '順序', pick: [''], after: prints[0], replace: [prints[1], prints[2]] }] };
    doc.annotations.set(`${message.id ?? message.role}:${prints[2]}`, { note: '乙的筆記' });
    library.set(doc.id, doc);
    select(doc.id);
  });
  const figure = page.locator('#body .lesson-original-widget[data-state="failed"]');
  await figure.waitFor({ timeout: 15000 });
  assert.deepEqual(await figure.locator('.reading-block [data-anchor]').allInnerTexts(), ['甲段。', '乙段。']);
  assert.equal(await page.locator('#body [data-only-with-note]').count(), 0);
});

test('橫向堆疊的比例條照原頁橫排', async t => {
  const { page } = await openReader(t);
  await page.evaluate(openWidget, { id: 'test-widget-row', code: `DIL.render(__dil.jsx("box",{direction:"row",height:"32px",clip:true},
    __dil.jsx("box",{width:"30%",height:"100%",background:"#16a34a"}),__dil.jsx("box",{width:"70%",height:"100%",background:"#0ea5e9"})))` });
  const frame = await (await page.waitForSelector('#body .lesson-original-widget[data-state="ready"] iframe')).contentFrame();
  const boxes = await frame.evaluate(() => [...document.querySelector('#app > div').children].map(node => {
    const rect = node.getBoundingClientRect();
    return [Math.round(rect.top), Math.round(rect.width)];
  }));
  assert.equal(boxes[0][0], boxes[1][0]);
  assert.ok(boxes[1][1] > boxes[0][1] * 2);
});

test('折線圖每條序列畫一條線並附圖例；不認得的圖型不畫', async t => {
  const { page } = await openReader(t);
  await page.evaluate(openWidget, { id: 'test-widget-chart', code: `DIL.render(__dil.jsx("box",null,__dil.jsx("chart",{data:[{x:0,a:0,b:1},{x:90,a:1,b:0}],xAxis:{dataKey:"x"},
    series:[{type:"line",dataKey:"a",label:"波 1"},{type:"line",dataKey:"b",label:"波 2"}]}),__dil.jsx("chart",{data:[{x:0,a:1}],xAxis:{dataKey:"x"},series:[{type:"bar",dataKey:"a"}]}),__dil.jsx("chart",{data:[{x:"一月",a:1}],xAxis:{dataKey:"x"},series:[{type:"line",dataKey:"a"}]})))` });
  const frame = await (await page.waitForSelector('#body .lesson-original-widget[data-state="ready"] iframe')).contentFrame();
  const drawn = await frame.evaluate(() => ({ lines: document.querySelectorAll('polyline').length, names: [...document.querySelectorAll('.marks span')].map(node => node.textContent.trim()),
    unknown: window.__report.unknown }));
  assert.deepEqual(drawn, { lines: 2, names: ['波 1', '波 2'], unknown: { chart: 2 } });
});

test('元件載入後持續出錯，只通知本頁一次', async t => {
  const { page } = await openReader(t);
  await page.evaluate(() => { window.brokenCount = 0; addEventListener('message', event => { if (event.data?.widget === 'broken') window.brokenCount++; }); });
  await page.evaluate(openWidget, { id: 'test-widget-loud', code: `DIL.render(__dil.jsx("text",null,"內容"));
    setTimeout(() => { for (let i = 0; i < 5; i++) __dilSafe(() => { throw new Error("x"); }); window.parent.postMessage({ done: true }, "*"); }, 300)` });
  await page.waitForFunction(() => window.brokenCount > 0);
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => window.brokenCount), 1);
});

test('元件不能取代 lead 題組的起點段落，題卡照常出現', async t => {
  const { page } = await openReader(t);
  const cards = await page.evaluate(() => {
    const blocks = markdownBlocks(['甲段', '乙段', '丙段', '丁段'].join(String.fromCharCode(10, 10)));
    const plan = new Map([[0, { replace: ['甲'] }]]);
    settleQuizWidgets(blocks, [{ start: '甲段', count: 4, lead: 2, questions: [] }], plan);
    return plan.size;
  });
  assert.equal(cards, 0);
});

test('元件和既有題組重疊時不取代，題目照常出現', async t => {
  const { page } = await openReader(t);
  await page.evaluate(() => {
    const doc = normalizeCatalogLesson({ id: 'test-widget-quiz', title: '元件測試', markdown: '前文段落。\n\n[slot]\n\n後文段落。',
      quizGroups: [{ start: '[slot]', count: 1, questions: [{ type: 'choice', prompt: '第一題', multiple: false, answers: ['a'],
        options: [{ value: 'a', label: '對' }, { value: 'b', label: '錯' }] }] }] });
    const message = doc.messages[0];
    const prints = markdownBlocks(message.text).map(item => `${fingerprint(item.text)}:1`);
    doc.widgets = { messageId: message.id, code: 'DIL.render(__dil.jsx("text",{},"元件"))', constants: {},
      slots: [{ title: '重疊', pick: [''], after: prints[0], replace: [prints[1]] }] };
    library.set(doc.id, doc);
    select(doc.id);
  });
  assert.equal(await page.locator('#body .quiz-group').count(), 1);
  assert.equal(await page.locator('#body .lesson-original-widget').count(), 0);
});

test('作答欄壞掉的題組整段被元件涵蓋時讓位，舊作答保留；只蓋到一半時題組照舊', async t => {
  const { page } = await openReader(t);
  const run = covered => page.evaluate(covered => {
    const doc = normalizeCatalogLesson({ id: `test-widget-broken-quiz-${covered}`, title: '元件測試',
      markdown: '前文段落。\n\n第一題\n\n電阻 [輸入欄位提示文字：輸入數值]\n\n後文段落。',
      quizGroups: [{ start: '第一題', until: '後文段落。', questions: [{ type: 'essay', prompt: '電阻 [輸入欄位提示文字：輸入數值]' }] }] });
    const message = doc.messages[0];
    const prints = markdownBlocks(message.text).map(item => `${fingerprint(item.text)}:1`);
    doc.widgets = { messageId: message.id, code: 'DIL.render(__dil.jsx("text",{},"元件"))', constants: {},
      slots: [{ title: '題目', pick: [''], after: prints[0], replace: prints.slice(1, 1 + covered) }] };
    const old = `group:${message.id ?? message.role}:${prints[1]}:0`;
    doc.answers.set(old, ['我先前的作答']);
    library.set(doc.id, doc);
    select(doc.id);
    return { groups: document.querySelectorAll('#body .quiz-group').length,
      widgets: document.querySelectorAll('#body .lesson-original-widget').length, kept: doc.answers.get(old) };
  }, covered);
  assert.deepEqual(await run(2), { groups: 0, widgets: 1, kept: ['我先前的作答'] });
  const [download] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => document.getElementById('save').click())]);
  const backup = JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
  assert.deepEqual(Object.values(backup.responses), [['我先前的作答']]);
  assert.deepEqual(await run(1), { groups: 1, widgets: 0, kept: ['我先前的作答'] });
});

test('取代題組的元件跑不起來時，原本的題組回來', async t => {
  const { page } = await openReader(t);
  await page.evaluate(() => {
    const doc = normalizeCatalogLesson({ id: 'test-widget-quiz-failed', title: '元件測試',
      markdown: '前文段落。\n\n第一題\n\n電阻 [輸入欄位提示文字：輸入數值]\n\n後文段落。',
      quizGroups: [{ start: '第一題', until: '後文段落。', questions: [{ type: 'essay', prompt: '電阻 [輸入欄位提示文字：輸入數值]' }] }] });
    const message = doc.messages[0];
    const prints = markdownBlocks(message.text).map(item => `${fingerprint(item.text)}:1`);
    doc.widgets = { messageId: message.id, code: 'missingThing.render()', constants: {},
      slots: [{ title: '題目', pick: [''], after: prints[0], replace: prints.slice(1, 3) }] };
    doc.answers.set(`group:${message.id ?? message.role}:${prints[1]}:0`, ['我先前的作答']);
    library.set(doc.id, doc);
    select(doc.id);
  });
  await page.locator('#body .quiz-group textarea').waitFor({ timeout: 15000 });
  assert.equal(await page.locator('#body .quiz-group textarea').inputValue(), '我先前的作答');
  assert.equal(await page.locator('#body .lesson-original-widget').count(), 0);
});

test('元件還沒載完就切到別篇，逾時不會害那一篇退回舊題組', async t => {
  const { page } = await openReader(t);
  await page.evaluate(() => {
    const doc = normalizeCatalogLesson({ id: 'test-widget-quiz-left', title: '元件測試',
      markdown: '前文段落。\n\n第一題\n\n電阻 [輸入欄位提示文字：輸入數值]\n\n後文段落。',
      quizGroups: [{ start: '第一題', until: '後文段落。', questions: [{ type: 'essay', prompt: '電阻 [輸入欄位提示文字：輸入數值]' }] }] });
    const message = doc.messages[0];
    const prints = markdownBlocks(message.text).map(item => `${fingerprint(item.text)}:1`);
    doc.widgets = { messageId: message.id, code: 'DIL.render(__dil.jsx("text",{},"元件"))', constants: {},
      slots: [{ title: '題目', pick: [''], after: prints[0], replace: prints.slice(1, 3) }] };
    const other = normalizeCatalogLesson({ id: 'test-widget-elsewhere', title: '另一篇', markdown: '短文。' });
    library.set(doc.id, doc);
    library.set(other.id, other);
    select(doc.id);
    select(other.id);
  });
  await page.waitForTimeout(10500);
  await page.evaluate(() => select('test-widget-quiz-left'));
  await page.locator('#body .lesson-original-widget[data-state="ready"]').waitFor();
  assert.equal(await page.locator('#body .quiz-group').count(), 0);
});

const brokenQuizLesson = ({ id, markdown, groups, code, replace }) => {
  const doc = normalizeCatalogLesson({ id, title: '元件測試', markdown, quizGroups: groups });
  const message = doc.messages[0];
  const prints = markdownBlocks(message.text).map(item => `${fingerprint(item.text)}:1`);
  doc.widgets = { messageId: message.id, code, constants: {},
    slots: replace.map(([from, to]) => ({ title: '題目', pick: [''], after: prints[from - 1], replace: prints.slice(from, to) })) };
  library.set(doc.id, doc);
  select(doc.id);
};
const brokenGroup = { start: '第一題', until: '第二題', questions: [{ type: 'essay', prompt: '電阻 [輸入欄位提示文字：輸入數值]' }] };

test('留下來的元件蓋不滿壞題組時整組不換：不會只換掉一半', async t => {
  const { page } = await openReader(t);
  // 第二個元件同時壓到下一個好題組而被拿掉，第一個元件就不能單獨取代壞題組
  await page.evaluate(brokenQuizLesson, { id: 'test-widget-half', code: 'DIL.render(__dil.jsx("text",{},"元件"))',
    markdown: '前文段落。\n\n第一題\n\n電阻 [輸入欄位提示文字：輸入數值]\n\n第二題\n\n後文段落。',
    groups: [brokenGroup, { start: '第二題', until: '後文段落。', questions: [{ type: 'essay', prompt: '寫下想法' }] }],
    replace: [[1, 2], [2, 4]] });
  assert.equal(await page.locator('#body .quiz-group').count(), 2);
  assert.equal(await page.locator('#body .lesson-original-widget').count(), 0);
});

test('取代題組的元件載入後操作時出錯，原本的題組回來', async t => {
  const { page } = await openReader(t);
  await page.evaluate(brokenQuizLesson, { id: 'test-widget-late-error',
    code: 'DIL.render(__dil.jsx("button",{label:"提交",onClick:()=>missingThing.grade()}))',
    markdown: '前文段落。\n\n第一題\n\n電阻 [輸入欄位提示文字：輸入數值]\n\n第二題',
    groups: [brokenGroup], replace: [[1, 3]] });
  const handle = await page.waitForSelector('#body .lesson-original-widget[data-state="ready"] iframe');
  await (await handle.contentFrame()).getByRole('button', { name: '提交' }).click();
  await page.locator('#body .quiz-group textarea').waitFor({ timeout: 5000 });
});

test('《電流與電路》：嵌回計算題後，舊題組寫過的作答重開網頁仍在儲存與備份裡', async t => {
  const { page } = await openReader(t);
  const open = widgets => page.evaluate(async widgets => {
    if (!widgets) window.lessonWidgetIndex = {};
    await openLesson(library.get([...library.keys()].find(key => key.startsWith('6af8cab5'))));
  }, widgets);
  // 換版前：沒有元件，在第四組題組作答並提交
  await open(false);
  const group = page.locator('#body .quiz-group').last();
  await group.locator('textarea').first().fill('我先前的作答');
  await group.locator('button[type="submit"]').click();
  await page.reload();
  await open(true);
  await page.waitForFunction(() => document.querySelectorAll('#body .lesson-original-widget[data-state="ready"]').length === 4);
  assert.equal(await page.locator('#body .quiz-group').count(), 3);
  const frame = await (await page.$('#body .lesson-original-widget iframe')).contentFrame();
  assert.ok(await frame.locator('input').count() && await frame.locator('button', { hasText: '提交' }).count());
  const [download] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => document.getElementById('save').click())]);
  const backup = JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
  assert.ok(Object.values(backup.responses).some(values => values.includes('我先前的作答')));
});

test('框不能把自己導到外站', async t => {
  const { page, outside } = await openReader(t);
  outside.length = 0;
  await page.evaluate(openWidget, { id: 'test-widget-navigate',
    code: 'DIL.render(__dil.jsx("text",{},"離開"));setTimeout(()=>{location.href="https://probe.invalid/leak"},100)' });
  await page.waitForTimeout(1500);
  assert.deepEqual(outside, []);
});

test('元件在畫面外撐高後，回到教材仍是原來的閱讀位置', async t => {
  const { page } = await openReader(t);
  await page.evaluate(openWidget, { id: 'test-widget-scroll',
    code: 'DIL.render(__dil.jsx("col",{},...Array.from({length:30},(_,i)=>__dil.jsx("text",{},"第"+i+"行"))))' });
  await page.waitForFunction(() => parseFloat(document.querySelector('.lesson-original-widget iframe').style.height) > 600);
  await page.evaluate(() => document.querySelector('.lesson-original-widget').settled);
  const saved = await page.evaluate(() => {
    document.querySelector('#body').lastElementChild.scrollIntoView();
    return window.scrollY;
  });
  await page.evaluate(() => {
    const other = normalizeCatalogLesson({ id: 'test-widget-other', title: '另一篇', markdown: '短文。' });
    library.set(other.id, other);
    select(other.id);
    select('test-widget-scroll');
  });
  // 等到元件重新撐高、位置回來為止；電腦忙的時候固定秒數不夠
  await page.waitForFunction(saved => parseFloat(document.querySelector('.lesson-original-widget iframe').style.height) > 600 &&
    Math.abs(window.scrollY - saved) < 5, saved, { timeout: 15000 }).catch(async () => assert.fail(`應在 ${saved}，現況 ` + await page.evaluate(() => {
    const widget = document.querySelector('.lesson-original-widget');
    return JSON.stringify({ at: window.scrollY, page: document.documentElement.scrollHeight, view: innerHeight, frame: widget?.querySelector('iframe')?.style.height, state: widget?.dataset.state });
  })));
});

test('框還沒有寬度時不回報高度；等到有寬度，量到的就是最後的高度', async t => {
  const { page } = await openReader(t);
  await page.evaluate(() => { document.querySelector('#body').style.display = 'none'; });
  await page.evaluate(openWidget, { id: 'test-widget-width',
    code: 'DIL.render(__dil.jsx("col",{},...Array.from({length:30},(_,i)=>__dil.jsx("text",{},"第"+i+"行"))))' });
  await page.waitForTimeout(500);
  const early = await page.evaluate(() => { const widget = document.querySelector('.lesson-original-widget'); return [widget.dataset.state, widget.querySelector('iframe').style.height]; });
  assert.deepEqual(early, [undefined, ''], '寬度是 0 時字擠成一直排，高度不能用');
  const settled = await page.evaluate(async () => {
    document.querySelector('#body').style.display = '';
    const widget = document.querySelector('.lesson-original-widget');
    await widget.settled;
    const first = widget.querySelector('iframe').style.height;
    await new Promise(done => setTimeout(done, 500));
    return [widget.dataset.state, first, widget.querySelector('iframe').style.height];
  });
  assert.equal(settled[0], 'ready');
  assert.equal(settled[1], settled[2]);
});

test('改一篇的元件只讓那一篇的驗收版本失效', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'widget-release-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const [one, two] = ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002'];
  const write = (name, text) => {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  };
  const page = hash => `<script src="course-widgets/index.js?v=${hash}"></script>` +
    `<script id="course-catalog" type="application/json">${JSON.stringify({ conversations: [{ conversationId: one }, { conversationId: two }] })}</script>`;
  for (const name of ['reader.js', 'reader.css', 'lesson-markdown.js', 'lesson-visualization.js', 'marked.umd.js', 'katex.min.js']) write(name, name);
  write('index.html', page('aaaa'));
  write(`course-content/${one}.js`, '1');
  write(`course-content/${two}.js`, '2');
  write('course-widgets/index.js', 'a');
  const versions = () => {
    const evidence = releaseEvidence(root);
    return [evidence.lessonVersion('pages', one), evidence.lessonVersion('pages', two), evidence.release('pages').version];
  };
  const before = versions();
  write('index.html', page('bbbb'));
  write('course-widgets/index.js', 'b');
  write(`course-widgets/${one}.js`, 'widgets');
  const after = versions();
  assert.notEqual(after[0], before[0]);
  assert.equal(after[1], before[1]);
  assert.notEqual(after[2], before[2]);
  // 索引決定載不載入：索引少了那一篇，那一篇的版本也要變
  write('course-widgets/index.js', `{"${one}": "abc123"}`);
  assert.notEqual(versions()[0], after[0]);
  assert.equal(versions()[1], after[1]);
});
