const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { test } = require('node:test');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

test('手機窄版的加框行內公式不超出段落、可捲到結尾，表格公式不被切掉', async t => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(pathToFileURL(path.join(__dirname, '..', 'index.html')).href);
  for (const id of ['6b12ecc9-b364-83e8-af14-0361e15be974', '6b12eb86', '6af95540']) {
    const result = await page.evaluate(async prefix => {
      const fullId = [...library.keys()].find(key => key.startsWith(prefix));
      await openLesson(library.get(fullId));
      const body = document.getElementById('body');
      const boxed = [...body.querySelectorAll('.formula.typeset > math[display="inline"]:has(.math-box)')];
      return {
        count: boxed.length,
        pageOverflow: body.scrollWidth - body.clientWidth,
        beyondParagraph: boxed.filter(math => math.getBoundingClientRect().right > math.closest('p').getBoundingClientRect().right + 1).length,
        unreachable: boxed.filter(math => {
          if (math.scrollWidth <= math.clientWidth + 1) return false;
          math.scrollLeft = math.scrollWidth;
          return math.scrollLeft < math.scrollWidth - math.clientWidth - 1;
        }).length,
        limitedInTables: [...body.querySelectorAll('td math')].filter(math => getComputedStyle(math).overflowX !== 'visible').length,
      };
    }, id);
    assert.ok(result.count > 0, id);
    assert.ok(result.pageOverflow <= 1, `${id} 整頁超寬 ${result.pageOverflow}px`);
    assert.deepEqual([result.beyondParagraph, result.unreachable, result.limitedInTables], [0, 0, 0], id);
  }
});
