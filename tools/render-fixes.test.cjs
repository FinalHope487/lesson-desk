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
