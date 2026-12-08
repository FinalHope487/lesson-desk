const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

async function withReader(run) {
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  try {
    const page = await browser.newPage();
    await page.route(/^https?:/, route => route.abort());
    await page.goto(pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href);
    await run(page);
  } finally {
    await browser.close();
  }
}

const open = (page, short) => page.evaluate(async short => {
  const list = JSON.parse(document.getElementById('course-catalog').textContent).conversations;
  await openLesson(library.get(list.find(item => item.conversationId.startsWith(short)).conversationId));
}, short);

test('增廣矩陣的直線畫得出來', () => withReader(async page => {
  await open(page, '6af9590b');
  const widths = await page.evaluate(() => {
    const node = document.createElement('div');
    document.getElementById('body').append(node);
    appendMarkdown(node, String.raw`\[\left[\begin{array}{cc|c}1&2&3\\\hline 4&5&6\end{array}\right]\]`);
    const rows = node.querySelectorAll('mtr');
    const cell = (row, column) => getComputedStyle(rows[row].children[column]);
    return [cell(0, 1).borderRightWidth, cell(1, 1).borderRightWidth, cell(0, 0).borderRightWidth, cell(0, 0).borderBottomWidth];
  });
  assert.deepEqual(widths, ['1px', '1px', '0px', '1px']);
}));

test('自我評量清單上方沒有空白圖框', () => withReader(async page => {
  await open(page, '6b105e39');
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('[data-visualization="selfAssessment"] svg')]
    .map(svg => getComputedStyle(svg).display)), ['none']);
}));

test('長條圖的長條不超出座標軸', () => withReader(async page => {
  for (const short of ['6afd583c', '6afd75aa']) {
    await open(page, short);
    assert.ok(await page.locator('#body .chart-bar').count() > 0, short + ' 沒畫出長條');
    const outside = await page.evaluate(() => [...document.querySelectorAll('#body .chart-plot')].flatMap(plot => {
      const lines = [...plot.querySelectorAll('.chart-grid line')].flatMap(line => [line.y1.baseVal.value, line.y2.baseVal.value]);
      const top = Math.min(...lines), bottom = Math.max(...lines);
      return [...plot.querySelectorAll('.chart-bar')].filter(bar =>
        bar.y.baseVal.value < top - 1 || bar.y.baseVal.value + bar.height.baseVal.value > bottom + 1);
    }).length);
    assert.equal(outside, 0, short);
  }
}));

test('食鹽晶格上下左右相鄰的離子電荷相反', () => withReader(async page => {
  await open(page, '6afd79be');
  const same = await page.evaluate(() => {
    const svg = document.querySelector('[data-visualization="dissolution"] svg');
    const ions = [...svg.querySelectorAll('text')].filter(node => /^[+−]$/.test(node.textContent))
      .map(node => ({ sign: node.textContent, x: node.x.baseVal[0].value, y: node.y.baseVal[0].value }));
    if (ions.length < 36) return '離子太少';
    return ions.filter(a => ions.some(b => a !== b && a.sign === b.sign && Math.abs(a.x - b.x) <= 14 && Math.abs(a.y - b.y) <= 14
      && (Math.abs(a.x - b.x) < 1 || Math.abs(a.y - b.y) < 1))).length;
  });
  assert.equal(same, 0);
}));

test('複利圖的標籤在桌面與手機寬度都不超出畫布', () => withReader(async page => {
  for (const width of [1280, 375, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await open(page, '6b105e39');
    const outside = await page.evaluate(() => {
      const label = [...document.querySelectorAll('#body svg text')].find(node => node.textContent.startsWith('利息部分'));
      const frame = label.ownerSVGElement.getBoundingClientRect(), box = label.getBoundingClientRect();
      return Math.max(frame.left - box.left, box.right - frame.right);
    });
    assert.ok(outside <= 0, width + 'px 超出 ' + outside);
  }
}));

test('填空與申論題卡看得到題幹的已知條件', () => withReader(async page => {
  const missing = await page.evaluate(async () => {
    const list = JSON.parse(document.getElementById('course-catalog').textContent).conversations;
    const squash = text => text.replace(/\s+/g, '');
    const missing = [];
    for (const { conversationId: id } of list) {
      const short = id.slice(0, 8);
      await openLesson(library.get(id));
      const cards = [...document.querySelectorAll('#body .quiz-item')].map(item => squash(item.textContent));
      for (const question of library.get(id).quizGroups.flatMap(group => group.questions)) {
        if (!question.parts.length || !question.prompt) continue;
        const expected = squash(appendMarkdown(document.createElement('div'), question.prompt).textContent);
        if (!cards.some(card => card.includes(expected))) missing.push(`${short} ${question.title}`);
      }
    }
    return missing;
  });
  assert.deepEqual(missing, []);
}));

test('題組起點與被蓋掉的段落若有註解，註解仍看得到', () => withReader(async page => {
  await open(page, '6b12ef1b');
  const result = await page.evaluate(async () => {
    const list = JSON.parse(document.getElementById('course-catalog').textContent).conversations;
    const doc = library.get(list.find(item => item.conversationId.startsWith('6b12ef1b')).conversationId);
    const message = doc.messages.find(item => item.role === 'assistant');
    const blocks = markdownBlocks(message.text);
    const start = blocks.findIndex(block => doc.quizGroups.some(group => group.start === block.text.trim()));
    // 理解檢查的起點不是章末標題，起點與下一段平常都不顯示
    const inner = blocks.findIndex(block => block.text.includes('理解檢查 A｜波的基本概念'));
    const keys = [inner, inner + 1, start + 1].map(index => {
      const print = fingerprint(blocks[index].text);
      return `${message.id}:${print}:${blocks.slice(0, index + 1).filter(block => fingerprint(block.text) === print).length}`;
    });
    const shown = () => keys.map(key => Boolean(document.querySelector(`[data-anchor="${key}"] , [data-anchor="${key}"] ~ *`)));
    const before = shown();
    keys.forEach(key => doc.annotations.set(key, { note: '我的舊註記' }));
    render();
    return [before, shown()];
  });
  assert.deepEqual(result, [[false, false, false], [true, true, true]]);
}));

test('波動篇章末題卡蓋掉整份原頁考卷', () => withReader(async page => {
  await open(page, '6b12ef1b');
  const result = await page.evaluate(() => {
    const text = document.getElementById('body').textContent;
    return ['觀念綜合測驗', '[填答欄位', '[作答欄位', '本章公式與範圍的最終說明'].map(word => text.includes(word));
  });
  assert.deepEqual(result, [false, false, false, true]);
}));
