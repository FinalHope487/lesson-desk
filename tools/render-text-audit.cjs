// 算出網站畫面上「渲染失敗的文字」有幾處、在哪裡。只偵測，不改教材。
// 用法：node tools/render-text-audit.cjs [--lesson=對話ID …]  報告寫到 reports/course-render-text-audit.json
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');

// 文字規則：套在「畫面上看得到的一個區塊」上；公式、程式碼與 .math-fallback 已先拿掉。
// 一條露出原始碼的公式算一處，不按裡面的指令數算。
const formulaSpan = /\$\$[^$]+\$\$|\$(?=[^$]{0,400}?[\\^_=])[^$]{1,400}\$|\\\([\s\S]{1,400}?\\\)|\\\[[\s\S]{1,400}?\\\]/g;
// 不成對的殘片：同一區塊合併算一處
const texFragment = /\\[a-zA-Z]{2,}|\\[()[\]]|\$\$|[A-Za-z0-9)\]][_^]\{/;
const textRules = {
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
  const add = (level, rule, index, match) => found.push({ rule, level, match: match.slice(0, 80),
    context: text.slice(Math.max(0, index - 30), index + match.length + 30).replace(/\s+/g, ' ') });
  // 公式整段先認掉，換成等長空白，後面的規則不再重複命中
  const rest = text.replace(formulaSpan, (match, index) => {
    add('confirmed', 'tex-raw', index, match);
    return ' '.repeat(match.length);
  });
  const fragment = texFragment.exec(rest);
  if (fragment) add('confirmed', 'tex-raw', fragment.index, fragment[0]);
  for (const [level, rules] of [['confirmed', textRules], ['suspected', suspectRules]]) {
    for (const [rule, pattern] of Object.entries(rules)) {
      for (const match of rest.matchAll(pattern)) add(level, rule, match.index, match[0]);
    }
  }
  return found;
}

// 在頁面裡執行：收集 root 底下每個可見區塊的文字，以及公式層級的失敗
function collect(selector = '#body') {
  const root = document.querySelector(selector);
  const skip = '.annotation-trigger, .annotation, .annotations, .user-turn, .math-fallback, textarea, input, pre, code, script, style, annotation';
  const blockSelector = 'p, li, td, th, h1, h2, h3, h4, h5, h6, summary, label, figcaption, button, text, div';
  const visible = el => el.checkVisibility({ visibilityProperty: true });
  const order = new Map([...root.querySelectorAll('*')].map((el, i) => [el, i]));
  const where = el => {
    const block = el.closest(blockSelector) ?? el;
    const anchor = el.closest('[data-anchor]')?.dataset.anchor
      ?? el.closest('.reading-block')?.querySelector('[data-anchor]')?.dataset.anchor ?? null;
    const quiz = el.closest('.quiz-item')?.dataset.title ?? null;
    const field = el.closest('[data-field]')?.dataset.field ?? null;
    return { anchor, quiz, field, block: order.get(block) ?? -1 };
  };
  const blocks = new Map();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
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
  for (const el of root.querySelectorAll('.math-fallback')) if (visible(el)) report(el, 'math-fallback', el.textContent);
  // Chrome（MathML Core）只認 mathvariant="normal"；空心字、花體等屬性會被默默忽略，顯示成普通字母
  for (const el of root.querySelectorAll('math [mathvariant]:not([mathvariant="normal"])')) {
    if (visible(el)) report(el, 'math-font-ignored', `${el.getAttribute('mathvariant')} ${el.textContent}`);
  }
  for (const el of root.querySelectorAll('math')) {
    if (visible(el) && /\\/.test(el.textContent.replace(el.querySelector('annotation')?.textContent ?? '', ''))) {
      report(el, 'math-backslash', el.textContent);
    }
  }
  return { texts, math };
}

// 「看解答」題的參考答案本來就在畫面上，又會由 reveal 另畫一次：同樣內容只算畫面上那處
function findingsOf({ texts, math }) {
  const all = [
    ...texts.flatMap(({ text, ...place }) => findInText(text).map(item => ({ ...item, ...place }))),
    ...math,
  ];
  const key = item => [item.rule, item.match, item.context].join('\n');
  const shown = new Map();
  for (const item of all) if (!item.field) shown.set(key(item), (shown.get(key(item)) ?? 0) + 1);
  return all.filter(item => {
    const left = item.field ? shown.get(key(item)) ?? 0 : 0;
    if (!left) return true;
    shown.set(key(item), left - 1);
    return false;
  });
}

// 作答後才出現的文字（解析、引導、參考答案、回饋）：不模擬作答，直接從教材資料取出
function answerTexts(record) {
  const found = [];
  const walk = (value, field) => {
    if (!value || typeof value !== 'object') return;
    for (const [key, child] of Object.entries(value)) {
      const name = field ? `${field}.${key}` : key;
      if (typeof child === 'string' && /^(explanation|guidance|reference|feedback)$/.test(key) && child) {
        found.push({ field: name, text: child });
      } else if (key !== 'messages') walk(child, name);
    }
  };
  walk(record, '');
  return found;
}

// 展開收合區，並用 Reader 同一個渲染函式把作答後的文字畫出來
function reveal(answers) {
  const body = document.getElementById('body');
  for (const details of body.querySelectorAll('details')) details.open = true;
  document.getElementById('audit-answers')?.remove();
  const holder = document.createElement('div');
  holder.id = 'audit-answers';
  body.append(holder);
  for (const { field, text } of answers) {
    const node = document.createElement('div');
    node.dataset.field = field;
    holder.append(node);
    appendMarkdown(node, text);
  }
}

function lessonRecord(file) {
  const context = { document: { currentScript: {} } };
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), context);
  return context.document.currentScript.lessonRecord;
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
    let pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.goto(pathToFileURL(path.join(root, 'index.html')).href, { waitUntil: 'domcontentloaded' });
    const catalog = await page.evaluate(() => JSON.parse(document.getElementById('course-catalog').textContent).conversations);
    const ids = new Set(catalog.map(item => item.conversationId));
    if (ids.size !== catalog.length) throw new Error('目錄的對話 ID 重複');
    const unknown = wanted.filter(id => !ids.has(id));
    if (unknown.length) throw new Error('目錄沒有這些教材：' + unknown.join(', '));
    lessons = wanted.length ? catalog.filter(item => wanted.includes(item.conversationId)) : catalog;
    for (const { conversationId: id, title, subject } of lessons) {
      try {
        pageErrors = [];
        await page.evaluate(async id => openLesson(library.get(id)), id);
        const loaded = await page.evaluate(id => activeId === id && !document.getElementById('body').hidden, id);
        if (!loaded) throw new Error('教材未載入');
        await page.evaluate(reveal, answerTexts(lessonRecord(path.join(root, 'course-content', `${id}.js`))));
        const snapshot = await page.evaluate(collect);
        if (pageErrors.length) throw new Error('頁面錯誤：' + pageErrors[0]);
        findings.push(...findingsOf(snapshot).map(item => ({ id, subject, title, ...item })));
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
    const blocks = new Set(list.map(item => `${item.id} ${item.block}`)).size;
    return { total: list.length, blocks, lessons: new Set(list.map(item => item.id)).size, byRule };
  };
  const summary = { scanned: lessons.length - failed.length, catalog: lessons.length,
    confirmed: summarize('confirmed'), suspected: summarize('suspected'), failed };
  const output = path.join(root, 'reports', wanted.length ? 'course-render-text-audit-selected.json' : 'course-render-text-audit.json');
  fs.writeFileSync(output, JSON.stringify({ summary, findings }, null, 1) + '\n');
  console.log(JSON.stringify(summary, null, 1));
  if (failed.length || !lessons.length) process.exitCode = 1;
}

module.exports = { findInText, findingsOf, answerTexts, collect };
if (require.main === module) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
