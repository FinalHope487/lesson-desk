const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { features } = require('./compare-original-layout.cjs');
const { planRows, insertLayouts, moveSlots } = require('./apply-original-cards.cjs');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const bar = (label, value, width) => `<div data-d-component="row"><div data-d-component="box"><p data-d-component="text">${label}</p></div>`
  + `<div data-d-component="box"><div style="background-color: red; width: ${width}%;"></div></div>`
  + `<div data-d-component="box"><p data-d-component="text">${value}</p></div></div>`;
const step = (number, title, note) => `<div data-d-component="box"><div data-d-component="row"><p data-d-component="text">${number}</p>`
  + `<div data-d-component="box"><p data-d-component="text">${title}</p><p data-d-component="text">${note}</p></div></div></div>`;
const chips = (...words) => `<div data-d-component="row">${words.map(word => `<p data-d-component="text">${word}</p>`).join('')}</div>`;
const original = `<div><h3 data-d-component="title">原子量</h3><div data-d-component="box">${bar('H　氫', 1, 2.8169)}${bar('C　碳', 12, 33.8)}</div>`
  + `<p data-d-component="text">說明文字不在版面裡。</p>${step('1.1', '細胞學說', '生命的基本單位')}${step('1.2', '顯微鏡', '看見微小構造')}`
  + `<p data-d-component="text">接著看流程。</p>${chips('原料', '生產', '使用')}`
  + `<div data-d-component="row"><div data-d-component="box"><p data-d-component="text">只有一欄的框</p><p data-d-component="text">上下排就好</p></div></div></div>`;
const markdown = ['## 原子量', 'H 氫', '1', 'C 碳', '12', '說明文字不在版面裡。', '1.1', '細胞學說', '生命的基本單位',
  '1.2', '顯微鏡', '看見微小構造', '接著看流程。', '原料', '生產', '使用', '只有一欄的框', '上下排就好', '結尾段落。'].join('\n\n');

async function reader(t, width = 1100) {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  await page.route(/^https?:/, route => route.abort());
  await page.goto(pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href);
  return page;
}

async function converted(page) {
  const groups = await page.evaluate(features, original);
  const before = await page.evaluate(text => markdownBlocks(text).map(block => ({ ...block, visible: true })), markdown);
  const plan = planRows(before, groups.rows);
  const { text, moved } = insertLayouts(markdown, before, plan.layouts);
  const after = await page.evaluate(text => markdownBlocks(text), text);
  return { groups, before, after, plan, text, moved };
}

const open = (page, text) => page.evaluate(async text => {
  const id = 'test-layout';
  const doc = normalizeCatalogLesson({ id, title: '版面', questions: [], messages: [{ id: 'm', role: 'assistant', text }] });
  library.set(id, doc);
  const key = `m:${fingerprint('C 碳')}:1`;
  doc.annotations.set(key, { note: '我的註解' });
  select(id);
  return key;
}, text);

test('原頁的並排列只插版面標記，段落一字不動', async t => {
  const page = await reader(t);
  const { groups, before, after, plan } = await converted(page);
  assert.equal(groups.rows.length, 4, '單欄的框是上下排，不算');
  assert.deepEqual(plan.skipped, []);
  assert.deepEqual(plan.layouts.map(layout => [layout.variant, layout.rows.length]), [['rows', 2], ['rows', 2], ['flow', 1]]);
  assert.deepEqual(plan.layouts[0].rows.map(row => row.bar), [2.8169, 33.8]);
  const content = blocks => blocks.filter(block => !/^lesson-card/.test(block.language ?? '')).map(block => [block.kind, block.text]);
  assert.deepEqual(content(after), content(before));
});

test('排好版的教材再跑一次不會重排', async t => {
  const page = await reader(t);
  const { groups, after } = await converted(page);
  assert.deepEqual(planRows(after.map(block => ({ ...block, visible: true })), groups.rows).layouts, []);
});

test('前一列已經是卡片時，後面重列的標籤仍排成一排', async t => {
  const page = await reader(t);
  const text = ['```lesson-cards\n```', '高莖', '```lesson-card\n```', '矮莖', '```lesson-cards-end\n```', '高莖', '矮莖'].join('\n\n');
  const blocks = await page.evaluate(text => markdownBlocks(text).map(block => ({ ...block, visible: true })), text);
  const rows = [[{ cells: [['高莖'], ['矮莖']], bar: null }, { cells: [['高莖'], ['矮莖']], bar: null }]];
  assert.deepEqual(planRows(blocks, rows).layouts.map(layout => [layout.variant, layout.from]), [['flow', 5]]);
});

test('Reader 把原子量排成左右並排，舊註解留在原段落', async t => {
  const page = await reader(t);
  const { text } = await converted(page);
  const key = await open(page, text);
  const shown = await page.evaluate(key => {
    const box = node => node.getBoundingClientRect();
    const rows = [...document.querySelectorAll('#body .lesson-rows')];
    const cells = [...rows[0].querySelectorAll('.lesson-card')].map(card => [...card.querySelectorAll('.lesson-cell .block-content p')]);
    return {
      tables: rows.length,
      sameLine: cells.map(([label, value]) => Math.abs(box(label).top - box(value).top) < 4 && box(value).left > box(label).right),
      aligned: Math.abs(box(cells[0][1]).left - box(cells[1][1]).left) < 1,
      bars: [...rows[0].querySelectorAll('.lesson-bar > span')].map(node => node.style.width),
      steps: rows[1].querySelectorAll('.lesson-card:first-child .lesson-cell:last-child p').length,
      flow: new Set([...document.querySelectorAll('#body .lesson-flow p')].map(node => Math.round(box(node).top))).size,
      note: document.querySelector(`#body [data-anchor="${key}"]`).closest('.reading-block').textContent.includes('我的註解')
    };
  }, key);
  assert.deepEqual(shown, { tables: 2, sameLine: [true, true], aligned: true, bars: ['2.8169%', '33.8%'], steps: 2, flow: 1, note: true });
});

test('手機寬度不橫向溢出', async t => {
  const page = await reader(t, 375);
  const { text } = await converted(page);
  await open(page, text);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth
    && [...document.querySelectorAll('#body .lesson-cards')].every(node => node.scrollWidth <= node.clientWidth + 1)), true);
});

test('插了版面標記之後，元件仍插在原來的段落旁', async t => {
  const page = await reader(t);
  const { before, after, moved } = await converted(page);
  const prints = await page.evaluate(texts => texts.map(text => [text, fingerprint(text)]), [...before, ...after].map(block => block.text));
  const fingerprint = text => new Map(prints).get(text);
  const key = text => `${fingerprint(text)}:1`;
  const [first, second] = moveSlots([
    { after: key('接著看流程。'), replace: [], title: '插在流程前' },
    { after: key('上下排就好'), replace: [key('結尾段落。')], title: '換掉結尾' }
  ], before, after, moved, fingerprint);
  const at = slot => after.findIndex((block, i) => `${fingerprint(block.text)}:${after.slice(0, i + 1).filter(item => item.text === block.text).length}` === slot.after);
  assert.equal(after[at(first)].text, '接著看流程。');
  assert.equal(after[at(second)].text, '上下排就好');
  assert.equal(after[at(second) + 1].text, '結尾段落。');
});

test('公式裡匯出殘留的 escape 標籤不顯示，窄欄不因此超出', async t => {
  const page = await reader(t, 587);
  const shown = await page.evaluate(() => {
    const node = asMath('W<escape><</escape>0');
    return node.textContent;
  });
  assert.equal(shown, 'W<0');
});
