// 算出網站畫面上「渲染失敗的文字」有幾處、在哪裡。只偵測，不改教材。
// 用法：node tools/render-text-audit.cjs [--lesson=對話ID …]  報告寫到 reports/course-render-text-audit.json
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');
const { slotCount } = require('./build-original-widgets.cjs');

// 文字規則：套在「畫面上看得到的一個區塊」上；公式、程式碼與 .math-fallback 已先拿掉。
// 一條露出原始碼的公式算一處，不按裡面的指令數算。
const formulaSpan = /\$\$[^$]+\$\$|\$(?=[^$]{0,400}?[\\^_=+<>])[^$]{1,400}\$(?!\d)|\\\([\s\S]{1,400}?\\\)|\\\[[\s\S]{1,400}?\\\]/g;
// 不成對的殘片：同一區塊合併算一處
const texFragment = /\\[a-zA-Z]{2,}|\\[()[\]]|\$\$|[A-Za-z0-9)\]][_^]\{/;
const textRules = {
  // 滑桿、按鈕、作答欄、核取方塊、評量外殼等元件被匯出成字面文字，學生無法操作
  'dead-component': /\[(?:滑桿|按鈕|填答欄位|作答欄位|輸入欄位提示文字)[：:][^\]\n]{0,200}\]|[☐☑]|客觀題總分|已作答\s*\/\s*題/g,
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
  // 一條公式（一個 <math>）最多算一處
  for (const el of root.querySelectorAll('math')) {
    if (!visible(el)) continue;
    // Chrome（MathML Core）只認 mathvariant="normal"；空心字、花體等屬性會被默默忽略，顯示成普通字母
    const ignored = [...el.querySelectorAll('[mathvariant]:not([mathvariant="normal"])')];
    if (ignored.length) {
      report(el, 'math-font-ignored', ignored.map(node => `${node.getAttribute('mathvariant')} ${node.textContent}`).join(', '));
    } else if (/\\/.test(el.textContent.replace(el.querySelector('annotation')?.textContent ?? '', ''))) {
      report(el, 'math-backslash', el.textContent);
    } else if ([...el.querySelectorAll('mtable')].some(table => ['columnlines', 'rowlines', 'frame']
      .some(name => /solid|dashed/.test(table.getAttribute(name) ?? '')))) {
      // Chrome 不畫 mtable 的框線屬性：增廣矩陣的直線、表格公式的橫線會消失
      report(el, 'matrix-lines', el.textContent);
    }
  }
  // 卡片、示意圖與公式版面：沒有露出原始碼，但畫面是壞的
  const flag = (el, rule, level, match) => math.push({ rule, level, match: match.replace(/\s+/g, ' ').slice(0, 80),
    context: (el.closest('.reading-block')?.textContent ?? el.textContent).replace(/\s+/g, ' ').slice(0, 60), ...where(el) });
  for (const el of root.querySelectorAll('.lesson-cards')) {
    if (visible(el) && el.children.length < 2) flag(el, 'broken-cards', 'confirmed', el.textContent);
  }
  for (const svg of root.querySelectorAll('svg')) {
    if (!visible(svg)) continue;
    const frame = svg.getBoundingClientRect();
    if (frame.width < 2 || frame.height < 2 || !svg.querySelector('path, rect, circle, line, text, polyline, polygon, ellipse, image, use')) {
      flag(svg, 'empty-figure', 'confirmed', svg.getAttribute('aria-label') ?? 'svg');
      continue;
    }
    const labels = [...svg.querySelectorAll('text')].filter(visible)
      .map(node => ({ text: node.textContent, box: node.getBoundingClientRect() })).filter(item => item.box.width > 0);
    const outside = labels.find(({ box }) => box.left < frame.left - 3 || box.right > frame.right + 3
      || box.top < frame.top - 3 || box.bottom > frame.bottom + 3);
    // 圖允許畫到框外時字仍看得到，只列疑似
    if (outside) flag(svg, 'figure-overflow', getComputedStyle(svg).overflow === 'visible' ? 'suspected' : 'confirmed', outside.text);
    // 重疊可能是刻意的疊字，列為疑似
    const overlap = labels.find(({ box: a }, i) => labels.slice(i + 1).some(({ box: b }) =>
      Math.min(a.right, b.right) - Math.max(a.left, b.left) > 4
      && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.4 * Math.min(a.height, b.height)));
    if (overlap) flag(svg, 'figure-text-overlap', 'suspected', overlap.text);
  }
  for (const el of root.querySelectorAll('math')) {
    if (!visible(el)) continue;
    // 以下兩類讀得懂但不好看，另計
    for (const node of el.querySelectorAll('msup, msubsup')) {
      if (node.lastElementChild?.textContent.trim() === '°') flag(el, 'raised-degree', 'minor', node.textContent);
    }
    for (const node of el.querySelectorAll('mi')) {
      if (/^(sin|cos|tan|log|ln)$/.test(node.textContent) && /^(mn|mi)$/.test(node.nextElementSibling?.localName ?? '')) {
        flag(el, 'function-spacing', 'minor', node.textContent + node.nextElementSibling.textContent);
      }
    }
  }
  return { texts, math };
}

// 原頁擷取（私有，不一定存在）裡的互動控制項比畫面上多幾個
function originalControls(capture) {
  if (!fs.existsSync(capture)) return null;
  return (JSON.parse(fs.readFileSync(capture, 'utf8')).observations ?? [])
    .reduce((sum, item) => sum + (item.code?.match(/__dil\.jsx\("(?:slider|segmented-control|select|pressable)"/g)?.length ?? 0), 0);
}

function shownControls(selector = '#body') {
  const wanted = ['input[type=range]', 'select', '[role=tablist]', '.segmented', '.press'].map(item => `${selector} ${item}`).join(', ');
  return [...document.querySelectorAll(wanted)]
    .filter(el => !el.closest('.quiz-item, .quiz-group, .annotation, .annotations') && el.checkVisibility()).length;
}

// 隔離框裡的原頁元件：空白、執行錯誤、不認得的元素、畫不出的公式都算壞
function widgetProblem() {
  const app = document.getElementById('app');
  const report = window.__report;
  if (!app?.childElementCount) return '元件是空的';
  if (report.errors.length) return `元件執行錯誤：${report.errors[0]}`;
  if (Object.keys(report.unknown).length) return `元件有不認得的元素：${Object.keys(report.unknown).join('、')}`;
  if (app.querySelector('.katex-error')) return '元件裡的公式畫不出來';
  if ([...app.querySelectorAll('.math')].some(node => !node.childElementCount)) return '元件裡的公式沒有畫';
  return null;
}

// 在框裡把控制項操作一遍，回傳操作中出現的錯誤
const exerciseWidget = async () => {
  const frame = () => new Promise(resolve => setTimeout(resolve, 0));
  const app = document.getElementById('app');
  const fire = (node, type) => node.dispatchEvent(new Event(type, { bubbles: true }));
  const count = selector => app.querySelectorAll(selector).length;
  for (const selector of ['input[type=range]', 'input:not([type=range]):not([type=checkbox]):not([type=radio])', 'select', 'input[type=checkbox]', 'input[type=radio]', 'button']) {
    for (let i = 0; i < count(selector); i++) {
      const node = app.querySelectorAll(selector)[i];
      if (selector === 'input[type=range]') {
        for (const value of [node.min, node.max]) { node.value = value; fire(node, 'input'); await frame(); }
      } else if (selector.startsWith('input:not')) {
        node.value = '1'; fire(node, 'input'); await frame();
      } else if (selector === 'select') {
        for (const option of [...node.options]) { node.value = option.value; fire(node, 'change'); await frame(); }
      } else {
        node.click();
        await frame();
      }
      if (!app.childElementCount) return '操作後畫面空白';
    }
  }
  const { errors, unknown } = window.__report;
  return errors.length ? `操作後出錯：${errors[0]}` : Object.keys(unknown).length ? `操作後出現沒支援的元件：${Object.keys(unknown)}` : null;
};

// 逐一進到每個元件框裡：回傳壞掉的元件與框內看得到的控制項數
async function inspectWidgets(page, expected = 0) {
  const problems = [];
  let controls = 0;
  await page.waitForFunction(() => !document.querySelector('#body .lesson-original-widget:not([data-state])'), null, { timeout: 15000 }).catch(() => {});
  const handles = await page.$$('#body .lesson-original-widget iframe');
  // 該有框卻沒有（資料沒載到、位置對不上、元件跑失敗）也是壞掉
  if (handles.length < expected) problems.push({ title: '原頁元件', problem: `應有 ${expected} 格，畫面 ${handles.length} 格` });
  for (const handle of handles) {
    const title = await handle.getAttribute('title');
    await handle.scrollIntoViewIfNeeded();
    const frame = await handle.contentFrame();
    await frame.waitForFunction(() => document.getElementById('app')?.childElementCount &&
      [...document.querySelectorAll('.math')].every(node => node.childElementCount), null, { timeout: 5000 }).catch(() => {});
    const problem = await frame.evaluate(widgetProblem);
    if (problem) problems.push({ title, problem });
    controls += await frame.evaluate(shownControls, '#app');
    const broken = await frame.evaluate(exerciseWidget);
    // 操作後的公式也要畫得出來
    await frame.waitForFunction(() => [...document.querySelectorAll('.math')].every(node => node.childElementCount), null, { timeout: 5000 }).catch(() => {});
    const after = broken || await frame.evaluate(widgetProblem);
    if (after && after !== problem) problems.push({ title, problem: after });
  }
  return { problems, controls };
}

const findingsOf = ({ texts, math }) => [
  ...texts.flatMap(({ text, ...place }) => findInText(text).map(item => ({ ...item, ...place }))),
  ...math,
];

// 送出作答後才會出現的文字。輸入是 Reader 整理過的題目；只取 reader.js 該題型真的會顯示的欄位。
// 「看解答」的參考答案與申論的引導一開始就在畫面上，不在這裡重畫。
function answerTexts({ groups, questions }) {
  const found = [];
  const add = (field, text) => { if (text) found.push({ field, text }); };
  groups.forEach((group, g) => group.questions.forEach((question, q) => {
    const at = `quizGroups.${g}.questions.${q}`;
    if (question.type === 'essay') add(`${at}.reference`, question.reference);
    const graded = question.type === 'fill' ? !question.answers.some(accepted => !accepted.length)
      : question.type === 'choice' && question.answers.length > 0;
    if (graded) {
      add(`${at}.explanation`, question.explanation);
      // 沒有任何錯誤選法的選擇題，引導不會顯示
      const canMiss = question.type === 'fill' || (question.multiple ? question.options.length > 1
        : question.options.some(option => !question.answers.includes(option.value)));
      if (canMiss) add(`${at}.guidance`, question.guidance);
    }
  }));
  questions.forEach((question, q) => {
    if (question?.answers.length) add(`questions.${q}.feedback`, question.feedback);
  });
  return found;
}

// 在頁面裡用 Reader 自己的函式整理題目
function normalizedQuiz(record) {
  return { groups: normalizeQuizGroups(record.quizGroups ?? []), questions: (record.questions ?? []).map(normalizeQuestion) };
}

// 缺任何一個渲染元件，Reader 仍會畫出正文，掃描結果就不可信
function missingRenderers() {
  const missing = [];
  if (typeof marked === 'undefined') missing.push('marked');
  if (typeof katex === 'undefined') missing.push('katex');
  if (typeof LessonMarkdown === 'undefined') missing.push('LessonMarkdown');
  if (!globalThis.LessonLegacyWidgets) missing.push('LessonLegacyWidgets');
  if (!globalThis.LessonVisualization) missing.push('LessonVisualization');
  if (!globalThis.LessonOriginalWidgets) missing.push('LessonOriginalWidgets');
  return missing;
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

// 教材已開啟時，收集這一篇畫面上的渲染失敗。會展開收合區並操作元件，所以排在其他檢查後面
async function inspectLesson(page, root, id) {
  const quiz = await page.evaluate(normalizedQuiz, lessonRecord(path.join(root, 'course-content', `${id}.js`)));
  await page.evaluate(reveal, answerTexts(quiz));
  const found = findingsOf(await page.evaluate(collect));
  const widgets = await inspectWidgets(page, slotCount(id));
  found.push(...widgets.problems.map(({ title, problem }) => ({ rule: 'broken-widget', level: 'confirmed',
    match: problem, context: title, anchor: null, quiz: null, field: null, block: -1 })));
  return { found, controls: widgets.controls };
}

async function main(args) {
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const root = path.resolve(__dirname, '..');
  const wanted = args.filter(arg => arg.startsWith('--lesson=')).map(arg => arg.slice(9));
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  const findings = [], failed = [];
  let lessons = [];
  let captured = 0;
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
    await page.route(/^https?:/, route => route.abort());
    let pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    page.on('requestfailed', request => {
      if (request.url().startsWith('file:')) pageErrors.push('載入失敗：' + request.url().split('/').pop());
    });
    await page.goto(pathToFileURL(path.join(root, 'index.html')).href, { waitUntil: 'load' });
    const missing = await page.evaluate(missingRenderers);
    if (missing.length || pageErrors.length) throw new Error('網站沒有完整載入：' + [...missing, ...pageErrors].join('、'));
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
        const { found, controls } = await inspectLesson(page, root, id);
        if (pageErrors.length) throw new Error('頁面錯誤：' + pageErrors[0]);
        findings.push(...found.map(item => ({ id, subject, title, ...item })));
        const original = originalControls(path.join(root, '.course-batch', 'original-pages', `${id}.json`));
        if (original === null) continue;
        captured++;
        const shown = await page.evaluate(shownControls) + controls;
        if (original > shown) findings.push({ id, subject, title, rule: 'missing-control', level: 'suspected',
          match: `原頁 ${original} 個，畫面 ${shown} 個`, context: '', anchor: null, quiz: null, field: null, block: -1 });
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
    confirmed: summarize('confirmed'), suspected: summarize('suspected'), minor: summarize('minor'),
    originalCaptures: captured, failed };
  const output = path.join(root, 'reports', wanted.length ? 'course-render-text-audit-selected.json' : 'course-render-text-audit.json');
  fs.writeFileSync(output, JSON.stringify({ summary, findings }, null, 1) + '\n');
  console.log(JSON.stringify(summary, null, 1));
  if (failed.length || !lessons.length) process.exitCode = 1;
}

module.exports = { findInText, findingsOf, answerTexts, collect, missingRenderers, inspectWidgets, inspectLesson };
if (require.main === module) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
