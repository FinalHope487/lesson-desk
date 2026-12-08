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

test('元件索引和元件檔一致', () => {
  const directory = path.resolve(__dirname, '..', 'course-widgets');
  const index = JSON.parse(fs.readFileSync(path.join(directory, 'index.js'), 'utf8').replace(/^[^{]*|;\s*$/g, ''));
  const files = Object.fromEntries(fs.readdirSync(directory).filter(name => name !== 'index.js').map(name => [name.slice(0, -3),
    createHash('sha256').update(fs.readFileSync(path.join(directory, name), 'utf8').replace(/\r\n/g, '\n')).digest('hex').slice(0, 12)]));
  assert.deepEqual(index, files);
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
  await page.waitForTimeout(1500);
  assert.ok(Math.abs(await page.evaluate(() => window.scrollY) - saved) < 5);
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
