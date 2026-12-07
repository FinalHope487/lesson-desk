const test = require('node:test');
const assert = require('node:assert/strict');
const { findInText, collect, merge } = require('./render-text-audit.cjs');

const rules = text => findInText(text).map(item => item.rule);

test('露出的原始記號各自抓得到', () => {
  assert.deepEqual(rules('加速度 \\frac{F}{m}'), ['tex-command']);
  assert.deepEqual(rules('設 \\(x\\) 為實數'), ['tex-delimiter', 'tex-delimiter']);
  assert.deepEqual(rules('濃度 10^{-3}'), ['tex-script']);
  assert.deepEqual(rules('這是**重點'), ['markdown']);
  assert.deepEqual(rules('第一行<br>第二行'), ['html']);
  assert.deepEqual(rules('資料來源 turn763278view0'), ['import-marker']);
});

test('正常中文、不等式、化學式不誤報', () => {
  assert.deepEqual(rules('若 a<b 且 b>c，則 [Ar] 與 |x| 照常顯示；價格 $5。'), []);
});

test('公式層級：失敗標記與被忽略的字型都算，正常公式不算', async () => {
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  try {
    const page = await browser.newPage();
    await page.setContent('<div id="body"><p data-anchor="a">實數 <math><mi mathvariant="double-struck">R</mi></math>' +
      '<math><mi mathvariant="normal">m</mi></math><span class="math-fallback">\\bad{x}</span></p>' +
      '<p hidden>**看不到**</p></div>');
    const found = merge([await page.evaluate(collect), await page.evaluate(collect)]);
    assert.deepEqual(found.map(item => item.rule).sort(), ['math-fallback', 'math-font-ignored', 'tex-command']);
  } finally {
    await browser.close();
  }
});
