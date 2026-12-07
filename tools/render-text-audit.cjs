// 算出網站畫面上「渲染失敗的文字」有幾處、在哪裡。只偵測，不改教材。
// 用法：node tools/render-text-audit.cjs [--lesson=對話ID …]  報告寫到 reports/course-render-text-audit.json
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

// 文字規則：套在「畫面上看得到的一個區塊」上；公式與程式碼區塊已先拿掉
const textRules = {
  'tex-command': /\\[a-zA-Z]{2,}/g,
  'tex-delimiter': /\\[()[\]]|\$\$/g,
  'tex-script': /[A-Za-z0-9)\]][_^]\{[^}\n]{0,20}\}?/g,
  'markdown': /\*\*|~~|```|(?:^|\n)#{1,6}\s|!\[|\]\(https?:|\|\s*:?-{3,}|\\[.*#|_]/g,
  // 標籤名後只能接 >、/> 或「屬性=」，否則「a<b 且 b>c」這種不等式會被當成標籤
  'html': /<\/?(?:br|sub|sup|div|span|p|b|i|em|strong|table|tr|td|svg|path|img)\s*\/?>|<(?:div|span|p|table|td|svg|path|img)\s+[a-z-]+=[^>]*>|&(?:nbsp|amp|lt|gt|quot|#\d+);/gi,
  'import-marker': /[\uE000-\uF8FF\uFFFD]+|turn\d+(?:search|view|image|news|file)\d+|（無法取得目前的值。）|目前的選取項目無法使用|\[已補回[^\]]*\]|\[object Object\]|\bundefined\b/g,
};
// 疑似類：靠經驗判斷，另外計數
const suspectRules = {
  'repeated-text': /([\u4e00-\u9fff][^\n]{7,60}?)\1/g,
};

function findInText(text) {
  const found = [];
  for (const [level, rules] of [['confirmed', textRules], ['suspected', suspectRules]]) {
    for (const [rule, pattern] of Object.entries(rules)) {
      for (const match of text.matchAll(pattern)) {
        found.push({ rule, level, match: match[0].slice(0, 80),
          context: text.slice(Math.max(0, match.index - 30), match.index + match[0].length + 30).replace(/\s+/g, ' ') });
      }
    }
  }
  return found;
}

// 在頁面裡執行：收集每個可見區塊的文字，以及公式層級的失敗
function collect() {
  const body = document.getElementById('body');
  const skip = '.annotation-trigger, .annotation, .annotations, .user-turn, textarea, input, pre, code, script, style, annotation';
  const blockSelector = 'p, li, td, th, h1, h2, h3, h4, h5, h6, summary, label, figcaption, button, text, div';
  const visible = el => el.checkVisibility({ visibilityProperty: true });
  const where = el => {
    const reading = el.closest('.reading-block');
    const anchor = el.closest('[data-anchor]')?.dataset.anchor ?? reading?.querySelector('[data-anchor]')?.dataset.anchor ?? null;
    const quiz = el.closest('.quiz-item')?.dataset.title ?? null;
    return { anchor, quiz };
  };
  const blocks = new Map();
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  for (let node; (node = walker.nextNode());) {
    const parent = node.parentElement;
    if (!parent || parent.closest(skip) || parent.closest('math') || !visible(parent)) continue;
    const block = parent.closest(blockSelector) ?? parent;
    blocks.set(block, (blocks.get(block) ?? '') + node.textContent);
  }
  const texts = [...blocks].map(([el, text]) => ({ text, ...where(el) }));
  const math = [];
  const report = (el, rule, match) => math.push({ rule, level: 'confirmed', match: match.slice(0, 80),
    context: (el.closest(blockSelector)?.textContent ?? '').replace(/\s+/g, ' ').slice(0, 60), ...where(el) });
  for (const el of body.querySelectorAll('.math-fallback')) if (visible(el)) report(el, 'math-fallback', el.textContent);
  // Chrome（MathML Core）只認 mathvariant="normal"；空心字、花體等屬性會被默默忽略，顯示成普通字母
  for (const el of body.querySelectorAll('math [mathvariant]:not([mathvariant="normal"])')) {
    if (visible(el)) report(el, 'math-font-ignored', `${el.getAttribute('mathvariant')} ${el.textContent}`);
  }
  for (const el of body.querySelectorAll('math')) {
    if (visible(el) && /\\/.test(el.textContent.replace(el.querySelector('annotation')?.textContent ?? '', ''))) {
      report(el, 'math-backslash', el.textContent);
    }
  }
  return { texts, math };
}

// 作答一次讓解答出現，並展開所有收合區
function reveal() {
  const body = document.getElementById('body');
  for (const form of body.querySelectorAll('form')) {
    for (const input of form.querySelectorAll('input[type=radio], input[type=checkbox]')) input.click();
    for (const input of form.querySelectorAll('input[type=text], textarea')) {
      input.value = 'x';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (form.querySelector('button[type=submit]')) form.requestSubmit();
  }
  for (const details of body.querySelectorAll('details')) details.open = true;
}

// 同一篇同一處只算一次（作答前後各掃一次）
function merge(snapshots) {
  const seen = new Map();
  for (const { texts, math } of snapshots) {
    const counts = new Map();
    const items = [
      ...texts.flatMap(block => findInText(block.text).map(item => ({ ...item, anchor: block.anchor, quiz: block.quiz }))),
      ...math,
    ];
    for (const item of items) {
      const base = [item.rule, item.anchor, item.quiz, item.match, item.context].join('\u0000');
      const n = (counts.get(base) ?? 0) + 1;
      counts.set(base, n);
      seen.set(base + '\u0000' + n, item);
    }
  }
  return [...seen.values()];
}

async function main(args) {
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const root = path.resolve(__dirname, '..');
  const wanted = args.filter(arg => arg.startsWith('--lesson=')).map(arg => arg.slice(9));
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  const findings = [], failed = [];
  let lessons = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
    await page.route(/^https?:/, route => route.abort());
    await page.goto(pathToFileURL(path.join(root, 'index.html')).href, { waitUntil: 'domcontentloaded' });
    const catalog = await page.evaluate(() => JSON.parse(document.getElementById('course-catalog').textContent).conversations);
    lessons = wanted.length ? catalog.filter(item => wanted.includes(item.conversationId)) : catalog;
    for (const { conversationId: id, title, subject } of lessons) {
      try {
        await page.evaluate(async id => openLesson(library.get(id)), id);
        const loaded = await page.evaluate(id => activeId === id && !document.getElementById('body').hidden, id);
        if (!loaded) throw new Error('教材未載入');
        const before = await page.evaluate(collect);
        await page.evaluate(reveal);
        const after = await page.evaluate(collect);
        findings.push(...merge([before, after]).map(item => ({ id, subject, title, ...item })));
      } catch (error) {
        failed.push({ id, title, error: error.message.split('\n')[0] });
      }
    }
  } finally {
    await browser.close();
  }
  const summarize = level => {
    const list = findings.filter(item => item.level === level);
    const byRule = {};
    for (const item of list) byRule[item.rule] = (byRule[item.rule] ?? 0) + 1;
    // places：不同段落／題目數（一條壞公式可能含好幾個指令）
    const places = new Set(list.map(item => [item.id, item.anchor, item.quiz].join(' '))).size;
    return { total: list.length, places, lessons: new Set(list.map(item => item.id)).size, byRule };
  };
  const summary = { scanned: lessons.length - failed.length, catalog: lessons.length,
    confirmed: summarize('confirmed'), suspected: summarize('suspected'), failed };
  const output = path.join(root, 'reports', wanted.length ? 'course-render-text-audit-selected.json' : 'course-render-text-audit.json');
  fs.writeFileSync(output, JSON.stringify({ summary, findings }, null, 1) + '\n');
  console.log(JSON.stringify(summary, null, 1));
  if (failed.length || !lessons.length) process.exitCode = 1;
}

module.exports = { findInText, collect, merge };
if (require.main === module) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
