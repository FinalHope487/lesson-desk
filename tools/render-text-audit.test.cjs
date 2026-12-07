const test = require('node:test');
const assert = require('node:assert/strict');
const { findInText, findingsOf, answerTexts, collect, missingRenderers } = require('./render-text-audit.cjs');

const rules = text => findInText(text).map(item => item.rule);

test('露出的原始記號各自抓得到', () => {
  assert.deepEqual(rules('加速度 \\frac{F}{m}'), ['tex-raw']);
  assert.deepEqual(rules('設 \\(x\\) 為實數'), ['tex-raw']);
  assert.deepEqual(rules('濃度 10^{-3}'), ['tex-raw']);
  assert.deepEqual(rules('式子 $x^2+1$ 與 $a+b=c$'), ['tex-raw', 'tex-raw']);
  assert.deepEqual(rules('這是**重點'), ['markdown']);
  assert.deepEqual(rules('第一行<br>第二行'), ['html']);
  assert.deepEqual(rules('資料來源 turn763278view0'), ['import-marker']);
});

test('一條壞公式只算一處，不按指令數算', () => {
  assert.deepEqual(rules('面積 $\\frac12(4)\\frac83=\\boxed{\\frac{32}{3}}$'), ['tex-raw']);
});

test('作答後文字只取該題型會顯示的欄位', () => {
  const question = extra => ({ type: 'choice', answers: ['A'], options: [{ value: 'A' }, { value: 'B' }], explanation: '解', guidance: '引', reference: '參', ...extra });
  const groups = [{ questions: [question(), question({ answers: [] }), question({ type: 'essay' }), question({ type: 'reveal' }),
    question({ type: 'fill', answers: [['1'], []] })] }];
  const questions = [{ answers: ['A'], feedback: '回饋' }, { answers: [], feedback: '不會顯示' }];
  assert.deepEqual(answerTexts({ groups, questions }).map(item => item.field), [
    'quizGroups.0.questions.0.explanation', 'quizGroups.0.questions.0.guidance',
    'quizGroups.0.questions.2.reference', 'questions.0.feedback']);
});

test('跨行的簡單公式也算；兩個金額不算', () => {
  assert.deepEqual(rules('例如 $x+\ny$。'), ['tex-raw']);
  assert.deepEqual(rules('價格 $5 + $3 起'), []);
});

test('不可能答錯的選擇題，引導文字不會顯示', () => {
  const choice = extra => ({ type: 'choice', answers: ['A'], options: [{ value: 'A' }], guidance: '引', ...extra });
  const groups = [{ questions: [choice(), choice({ multiple: true }), choice({ options: [{ value: 'A' }, { value: 'B' }] })] }];
  assert.deepEqual(answerTexts({ groups, questions: [] }).map(item => item.field), ['quizGroups.0.questions.2.guidance']);
});

test('被匯出成佔位字的元件要算', () => {
  assert.deepEqual(rules('[滑桿：8]'), ['dead-component']);
  assert.deepEqual(rules('☐ A. 持續向右移動'), ['dead-component']);
  assert.deepEqual(rules('想一想。[按鈕：檢查答案]'), ['dead-component']);
  assert.deepEqual(rules('濃度 [H+] 與選項 A.'), []);
});

test('各種匯出名稱的佔位字與任何勾選框都算', () => {
  assert.deepEqual(rules('☐ 10 顆☑ 100 顆'), ['dead-component', 'dead-component']);
  assert.deepEqual(rules('[填答欄位：輸入數值] [作答欄位：說明理由] [輸入欄位提示文字：答案]'), Array(3).fill('dead-component'));
  assert.deepEqual(rules('客觀題總分'), ['dead-component']);
});

test('卡片、示意圖與公式版面的壞法各自抓得到', async () => {
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  try {
    const page = await browser.newPage();
    await page.setContent('<div id="body"><div class="lesson-cards"><div>只剩一張</div></div>' +
      '<svg width="100" height="50"></svg>' +
      '<svg width="100" height="50"><text x="10" y="200">超出</text></svg>' +
      '<svg width="100" height="50"><text x="10" y="20">重疊字</text><text x="12" y="21">重疊字</text></svg>' +
      '<svg width="100" height="50" style="overflow:visible"><text x="10" y="200">畫布外看得到</text></svg>' +
      '<math><mtable columnlines="solid"><mtr><mtd><mn>1</mn></mtd></mtr></mtable></math>' +
      '<math><mtable columnlines="solid"><mtr><mtd><mi mathvariant="double-struck">R</mi></mtd></mtr></mtable></math>' +
      '<math><msup><mn>30</mn><mo>°</mo></msup><mi>cos</mi><mn>2</mn></math></div>');
    const found = findingsOf(await page.evaluate(collect)).map(item => `${item.level} ${item.rule}`).sort();
    assert.deepEqual(found, ['confirmed broken-cards', 'confirmed empty-figure', 'confirmed figure-overflow',
      'confirmed math-font-ignored', 'confirmed matrix-lines', 'minor function-spacing', 'minor raised-degree',
      'suspected figure-overflow', 'suspected figure-text-overlap']);
  } finally {
    await browser.close();
  }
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
      '<math><mi mathvariant="normal">m</mi></math><math><mi mathvariant="double-struck">Q</mi><mi mathvariant="double-struck">Z</mi></math><span class="math-fallback">\\bad{x}</span></p>' +
      '<p hidden>**看不到**</p></div>');
    const found = findingsOf(await page.evaluate(collect));
    // 渲染元件沒載入要被認出來
    assert.equal((await page.evaluate(missingRenderers)).length, 5);
    assert.deepEqual(found.map(item => item.rule).sort(), ['math-fallback', 'math-font-ignored', 'math-font-ignored']);
  } finally {
    await browser.close();
  }
});

test('Reader 把空心字與花體字畫成 Unicode 字母，不靠 Chrome 不支援的字型屬性', async () => {
  const path = require('node:path');
  const { pathToFileURL } = require('node:url');
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  try {
    const page = await browser.newPage();
    await page.route(/^https?:/, route => route.abort());
    await page.goto(pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href);
    const result = await page.evaluate(() => {
      const node = document.createElement('div');
      appendMarkdown(node, String.raw`$\mathbb{RQa}$ 與 $\mathcal{LA}$ 與 $\mathbb{109}$`);
      const variants = () => node.querySelectorAll('[mathvariant]:not([mathvariant="normal"])').length;
      const converted = { text: [...node.querySelectorAll('math')].map(math => math.textContent), variants: variants() };
      // 沒有對應字母的符號要保留屬性，偵測器才看得到它沒被畫出來
      appendMarkdown(node, String.raw`$\mathbb{\Gamma}$`);
      // 整張對照表：數學字母做 NFKC 正規化應還原成原字母
      const upper = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
      const sources = [['mathbb', upper + upper.toLowerCase() + '0123456789'], ['mathcal', upper]];
      const wrong = sources.filter(([command, letters]) => {
        const table = document.createElement('div');
        appendMarkdown(table, `$\\${command}{${letters}}$`);
        const shown = table.querySelector('math')?.textContent ?? '';
        const chars = Array.from(shown);
        return chars.length !== letters.length || chars.some((char, i) => char === letters[i] || char.normalize('NFKC') !== letters[i]);
      }).map(([command]) => command);
      // 匯出殘留的「數字****單位」只在顯示時修，教材原文（註解錨點）不動
      const heading = document.createElement('div');
      appendMarkdown(heading, '# **+5****m**');
      return { ...converted, unmapped: variants(), wrong, heading: heading.textContent.trim() };
    });
    assert.deepEqual(result, { text: ['ℝℚ𝕒', 'ℒ𝒜', '𝟙𝟘𝟡'], variants: 0, unmapped: 1, wrong: [], heading: '+5 m' });
  } finally {
    await browser.close();
  }
});
