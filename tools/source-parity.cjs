// 完成判準：拿原頁擷取當標準答案，和網站實際畫面雙向比對。
// 原頁有的每一項（標題、段落、表格、圖、圖片、題目、可操作元件、分欄卡片）畫面上都要有；
// 畫面多出來的正文、重複出現的段落、排錯位置的段落都要有理由。不靠「已知壞法」清單，所以沒見過的壞法也抓得到。
//
// 用法：node tools/source-parity.cjs [--lesson=對話ID…] [--record] [--private] [--captures=資料夾] [--entry=入口.html] [--report=路徑] [--json]
// --record 把通過的篇目登記到 reports/source-parity.json；平常用 tools/finish-lesson.cjs，它會先更新版本號再比對。
// 擷取檔是 tools/capture-course-page.js 的輸出，預設放私有的 .course-batch/original-pages/<對話ID>.json。
// 刻意和原頁不同的項目登記在 tools/source-parity-reviewed.json，每筆必填理由；登記後卻對不到的舊條目也算錯。
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { releaseEvidence } = require('./course-release.cjs');
const { prepare } = require('./convert-genui-capture.cjs');
const { inspectLesson } = require('./render-text-audit.cjs');
const { readLesson } = require('./apply-original-cards.cjs');

const root = path.resolve(__dirname, '..');
const REVIEWED = path.join(__dirname, 'source-parity-reviewed.json');

// 比對用文字：只留字母、數字與漢字。粗體、標點、上標線、公式排版的差異不算內容差異。
const norm = text => String(text ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]|\p{Lm}/gu, '');

// 在瀏覽器裡執行，兩邊共用：依畫面順序抽出結構項目。reader=false 時 root 是原頁 HTML（沒有版面，不能查可見性）。
async function extract(rootNode, reader, annotate = false) {
  const items = [];
  // 原頁公式裡有匯出殘留的 <escape> 外殼，Reader 只顯示裡面的字
  const clean = value => value.replace(/<escape>([\s\S]*?)<\/escape>/g, '$1').replace(/\s+/g, ' ').trim();
  const noise = 'annotation, annotation-xml, .katex-html, script, style, title, desc, .sr-only, .annotation-trigger, [data-d-component=favicon]';
  const textOf = el => {
    const copy = el.cloneNode(true);
    copy.querySelectorAll(noise).forEach(node => node.remove());
    return clean(copy.textContent);
  };
  const shapes = 'path, rect, circle, ellipse, line, polygon, polyline';
  const figureOf = svg => ({
    labels: [...svg.querySelectorAll('text')].filter(node => !node.parentElement.closest('text')).map(node => clean(node.textContent)).filter(Boolean),
    shapes: svg.querySelectorAll(shapes).length,
  });
  const shown = el => !reader || el.checkVisibility({ visibilityProperty: true });
  const component = el => el.getAttribute('data-d-component');
  const blockNames = new Set(['p', 'li', 'td', 'th', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'summary', 'label', 'figcaption', 'button', 'div', 'legend',
    'caption', 'section', 'article', 'form', 'fieldset', 'blockquote', 'pre', 'dt', 'dd', 'figure', 'details', 'ul', 'ol', 'x-p']);

  // 原頁：含控制項的最外層框是「互動區」，裡面的文字是讀數或題目，不當正文比
  const controlSelector = reader ? 'input, textarea, select, button'
    : '[data-d-component=slider], [data-d-component=segmented-control], [data-d-component=select], [data-d-component=radio-group], [data-d-component=checkbox], input, textarea, math-field, button:not([data-d-component=popover-trigger]), [data-d-component=pressable]:not([data-d-inline])';
  // 引用標籤（網站圖示、「網域+2」）不是教材；句子裡直接寫出名稱的連結是
  const linked = el => !!el.closest('[data-d-component=popover-trigger][data-d-inline-text]') && !/\+\d+$|^[\w-]+(?:\.[\w-]+)+$/.test(el.closest('[data-d-component=popover-trigger]').textContent.trim());
  const citation = el => !!el.querySelector('[data-d-component=favicon]') || !linked(el) && !!el.closest('[data-d-component=popover-trigger]');
  const regions = new Map();
  if (!reader) {
    const outer = '[data-d-component=box], [data-d-component=card], [data-d-component=form], [data-client-defined-widget], [data-learning-block-root]';
    for (const control of rootNode.querySelectorAll(controlSelector)) {
      if (citation(control)) continue;
      let region = null;
      for (let el = control.parentElement; el && el !== rootNode; el = el.parentElement) {
        if (!el.matches(outer)) continue;
        // 把整章包起來的外框不是互動區
        if (region ? el.querySelectorAll('h1, h2').length > 1 || el.textContent.length > 12000 : textOf(el).length > 2500) break;
        region = el;
      }
      if (!region) region = textOf(control.parentElement).length > 2500 ? control : control.parentElement;
      if (!regions.has(region)) regions.set(region, []);
      regions.get(region).push(control);
    }
    // 只留最外層
    for (const region of [...regions.keys()]) {
      const parent = [...regions.keys()].find(other => other !== region && other.contains(region));
      if (parent) { regions.get(parent).push(...regions.get(region)); regions.delete(region); }
    }
  }
  const describe = (region, controls) => {
    const kinds = controls.map(el => component(el) ?? (el.localName === 'input' ? el.type : el.localName));
    const text = textOf(region);
    const options = [...region.querySelectorAll('[data-d-component=radio-group], [data-d-component=segmented-control]')]
      .map(group => ({ kind: component(group), options: [...new Set([...group.querySelectorAll('label, [data-d-component=radio], [data-d-component=segmented-control-option]')].map(textOf).filter(Boolean))] }));
    const checks = [...region.querySelectorAll('[data-d-component=checkbox]')].map(el => textOf(el.closest('label') ?? el.parentElement)).filter(Boolean);
    const buttons = controls.filter(el => el.localName === 'button' || component(el) === 'pressable').map(textOf).filter(Boolean);
    return { y: 'region', builtin: region.matches('[data-client-defined-widget=learning_block]') || region.querySelectorAll('[data-client-defined-widget=learning_block]').length || undefined, client: !!region.closest('[data-client-defined-widget]') || !!region.querySelector('[data-client-defined-widget]') && !options.length, kinds, text, options, checks: [...new Set(checks)], buttons: [...new Set(buttons)],
      heads: [...region.querySelectorAll('h1, h2, h3, h4, h5, h6')].map(textOf).filter(Boolean),
      figures: [...region.querySelectorAll('svg')].map(figureOf).filter(item => item.shapes + item.labels.length > 2).length };
  };

  const areaOf = el => !reader ? 'body'
    : el.closest('.quiz-item, .quiz-group, form.quiz') ? 'quiz'
      : el.closest('.lead-in, [class*=lead-in]') ? 'leadin'
        : el.closest('.lesson-original-widget, [class*=legacy-widget], [class*=lesson-visualization], [class*=lesson-widget], .chart-figure, .chart-data, figure.chart') ? 'widget' : 'body';
  const svgSource = async src => {
    if (src.startsWith('blob:')) return fetch(src).then(reply => reply.text()).catch(() => '');
    if (!src.startsWith('data:image/svg+xml')) return '';
    const body = src.slice(src.indexOf(',') + 1);
    try {
      return src.slice(0, src.indexOf(',')).endsWith(';base64')
        ? new TextDecoder().decode(Uint8Array.from(atob(body), c => c.charCodeAt(0))) : decodeURIComponent(body);
    } catch { return ''; }
  };
  const flush = (buffer, owner) => {
    const text = clean(buffer.text);
    buffer.text = '';
    if (text) items.push({ y: 'text', text, area: areaOf(owner), card: !!owner.closest('.lesson-card, [data-d-component=grid-item]') });
  };
  const walk = async (node, buffer) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) { buffer.text += child.textContent; continue; }
      if (child.nodeType !== 1) continue;
      const el = child;
      const name = el.localName;
      if (el.matches(noise) || ['template', 'noscript'].includes(name)) continue;
      if (reader && el.matches('.annotation, .annotations, .user-turn')) continue;
      if (!reader && (el.hidden || ['icon', 'loading-block'].includes(component(el)) && !el.querySelector('img') || citation(el) && !el.querySelector('p, h1, h2, h3, table'))) continue;
      if (regions.has(el)) {
        flush(buffer, node);
        // 重建工具靠這個編號找回同一區
        if (annotate) el.setAttribute('data-parity-region', items.length);
        items.push(describe(el, regions.get(el)));
        continue;
      }
      if (name === 'math') { buffer.text += textOf(el); continue; }
      if (reader && !shown(el)) continue;
      if (!reader && el.getAttribute('aria-hidden') === 'true' && name !== 'svg' && !el.querySelector('svg, img')) continue;
      if (name === 'svg') {
        const figure = figureOf(el);
        if (figure.shapes + figure.labels.length > 2) { flush(buffer, node); items.push({ y: 'figure', ...figure, area: areaOf(el), width: reader ? el.getBoundingClientRect().width : 1 }); }
        continue;
      }
      if (name === 'img') {
        const src = el.getAttribute('src') ?? '';
        const svg = await svgSource(src);
        flush(buffer, node);
        if (/<svg/.test(svg)) items.push({ y: 'figure', ...figureOf(new DOMParser().parseFromString(svg, 'text/html')), area: areaOf(el), width: reader ? el.getBoundingClientRect().width : 1 });
        else if (!/favicon/.test(src)) items.push({ y: 'image', src, area: areaOf(el) });
        continue;
      }
      if (name === 'table') {
        flush(buffer, node);
        items.push({ y: 'table', cells: [...el.querySelectorAll('td, th')].map(textOf), rows: el.querySelectorAll('tr').length, area: areaOf(el) });
        // 表格裡的圖片與圖仍要逐張比
        for (const picture of el.querySelectorAll('img, svg')) {
          const holder = document.createElement('div');
          const src = picture.localName === 'img' ? picture.getAttribute('src') ?? '' : '';
          if (picture.localName === 'img' && !/favicon|^data:|^blob:/.test(src)) items.push({ y: 'image', src, area: areaOf(el) });
          holder.remove();
        }
        continue;
      }
      if (reader && ['input', 'textarea', 'select'].includes(name)) { items.push({ y: 'control', kind: name === 'input' ? el.type : name, area: areaOf(el) }); continue; }
      if (reader && name === 'button') { items.push({ y: 'control', kind: 'button', text: textOf(el), area: areaOf(el) }); if (areaOf(el) !== 'widget') continue; }
      if (reader && el.matches('.legacy-lesson-widget, .interactive-triangle')) items.push({ y: 'builtin', text: el.querySelector('figcaption')?.textContent ?? '' });
      if (reader && el.matches('.widget-lost, .missing')) { items.push({ y: 'notice', text: textOf(el) }); continue; }
      const inlineText = !reader && el.hasAttribute('data-d-inline');
      if (blockNames.has(name) && !inlineText || !reader && ['text', 'title', 'caption', 'list-item'].includes(component(el)) && !inlineText) {
        flush(buffer, node);
        const start = items.length;
        const inner = { text: '' };
        await walk(el, inner);
        flush(inner, el);
        const level = /^h([1-6])$/.exec(name)?.[1];
        if (level) for (const item of items.slice(start)) if (item.y === 'text') item.level = Number(level);
      } else await walk(el, buffer);
    }
  };
  const buffer = { text: '' };
  await walk(rootNode, buffer);
  flush(buffer, rootNode);

  // 分欄卡片：每組是「各卡文字」的清單
  const groups = reader ? [...rootNode.querySelectorAll('.lesson-cards')].filter(shown).map(group => [...group.children].map(textOf))
    : [...rootNode.querySelectorAll('[data-d-component=grid]')]
      .filter(grid => !grid.parentElement.closest('[data-d-component=grid]') && ![...regions.keys()].some(region => region.contains(grid) || region === grid))
      .map(grid => [...grid.children].map(textOf)).filter(cards => cards.length > 1);
  const questions = reader ? [...rootNode.querySelectorAll('.quiz-item')].filter(shown).map(textOf) : [];
  // 原頁左右並排的列：整列與各欄的文字，網站的列、流程版面要逐字對得上其中之一
  const rows = reader ? [] : [...rootNode.querySelectorAll('[data-d-component=row], [data-d-direction=row]')]
    .flatMap(row => [textOf(row), ...[...row.children].map(textOf)]);
  return { items, groups, rows, questions };
}

// —— 以下是純函式：輸入兩邊的結構項目，輸出差異 ——

// 不是教材內容，兩邊本來就不同：原頁的製作者對話、引用來源、計分與作答介面字樣
const MAKER_TEXT = /你(?:所|原本|此次|這次)?(?:提供|指定|列出|給|的範圍)|課綱|課程綱要|超綱|學習內容|(?:官方|參考|原始|查證)(?:資料|來源|依據)|查證|本教材|正在產生|實機測試|章節範圍|編排說明|教材範圍/;
const QUIZ_UI = /已作答|已完成|作答|評分|計分|給分|得分|每題 ?\d+ ?分|滿分|總分|(?:單選|多選|填空|申論|計算)題?|第 ?[\d一二三四五六七八九十]+ ?題|理解檢查|按下|提交|^\d+ ?分$|^\d+ ?\/ ?\d+|答案|解析|批改|練習進度|評量結果|完成進度|答對題數|客觀題(?:合計|小計)|^客觀題$|^(?:基礎整合|基礎|中等|中等偏難|進階|挑戰題?|多步推理|反應推論|定量應用|觀念分析|綜合計算)$/;
// 圖片下方只寫網域的來源列；網站用自己的「圖片來源」呈現
const CREDIT = /^[\w-]+(?:\.[\w-]+)+$/;
// 原頁的作答介面或對話留下的字：網站上沒有那個按鈕、不會計分，也沒有人會回覆
const DEAD_UI = new RegExp([
  /^(?:—|0)?\s*\/\s*\d+(?:\s*[題項分])?(?:\s*已\p{Script=Han}+)?$/, /[\/／]\s*\d+\s*(?:題已|項$)/, /^0\s*%$|^已(?:完成|掌握)\s*0\s*\//, // 空的分數與進度
  /輸入欄位提示文字|無法取得目前的值|選取項目無法使用|^\[\p{Script=Han}{2,20}\]$|^\[已補回|^(?:單選|多選|填充|申論)題\s*·/, // 轉換殘留
  /未批改|待批改|另行(?:批改|評分)|尚未(?:完成|確認|作答|評分|批改)$|已批改的|已取得分數|(?:評量|測驗)(?:結果|成績(?:統整)?)$|客觀題合計|自動顯示總分|未自動併入/, // 成績面板
  /我會[^。]{0,30}(?:批改|判斷|回饋|解釋|檢查|指出|分析|說明|確認)|逐題批改|系統會(?:在你|依)|會依(?:照)?(?:你的|實際)?(?:答案|作答)|後續對話|新訊息/, // 等人回覆
  /(?:直接|一次|一起|依序|先)(?:提交|送出|回覆|繳交)|(?:提交|送出|繳交)(?:後|並|答案|部分|此題|一併)/, // 送出作答
].map(rule => rule.source).join('|'), 'u');
// 網站自己的介面字樣
const READER_UI = /^(?:圖片來源|補充圖表|互動模型：以下為|全部步驟|可切換項目|前導題|查看提示|查看前導題解答|以表格形式查看|下載為圖像|查看資料表|複製資料表|正在建立圖表|原頁這裡是)/;

function positions(text, list) {
  // 每個關鍵字在串流裡的起點；只用唯一出現的，才談得上順序
  return list.map(key => { const at = text.indexOf(key); return at >= 0 && text.indexOf(key, at + 1) < 0 ? at : -1; });
}

// 最長遞增子序列以外的就是被搬動的
function outOfOrder(values) {
  const tails = [], previous = [], at = [];
  values.forEach((value, i) => {
    let low = 0, high = tails.length;
    while (low < high) { const mid = (low + high) >> 1; if (values[tails[mid]] < value) low = mid + 1; else high = mid; }
    previous[i] = tails[low - 1] ?? -1;
    tails[low] = i;
    at[i] = low;
  });
  const keep = new Set();
  for (let i = tails.at(-1) ?? -1; i >= 0; i = previous[i]) keep.add(i);
  return values.map((_, i) => i).filter(i => !keep.has(i));
}

// 兩段文字的雙字組重疊比例：同一句話換了說法時很高
function similar(a, b) {
  const grams = text => { const list = new Map(); for (let i = 0; i + 1 < text.length; i++) list.set(text.slice(i, i + 2), (list.get(text.slice(i, i + 2)) ?? 0) + 1); return list; };
  if (a.length < 2 || b.length < 2) return 0;
  const left = grams(a), right = grams(b);
  let same = 0;
  for (const [gram, n] of left) same += Math.min(n, right.get(gram) ?? 0);
  return same / Math.min(a.length - 1, b.length - 1);
}

// 原頁分開的兩段在畫面上連在一起，而且中間沒有空白或標點
function glued(text, sources) {
  const at = [];
  let key = '', offset = 0;
  for (const char of text) { const part = norm(char); for (const _ of part) at.push(offset); key += part; offset += char.length; }
  for (let start = 0; start < key.length;) {
    let low = 0, high = key.length - start;
    while (low < high) { const mid = (low + high + 1) >> 1; if (sources.some(source => source.includes(key.slice(start, start + mid)))) low = mid; else high = mid - 1; }
    if (!low || start + low >= key.length) return false;
    start += low;
    if (!/[\s\p{P}\p{S}]/u.test(text.slice(at[start - 1] + 1, at[start]))) return true;
  }
  return false;
}

const countOf = (text, key) => { let n = 0; for (let at = text.indexOf(key); at >= 0; at = text.indexOf(key, at + key.length)) n++; return n; };
const overlap = (a, b) => a.length ? a.filter(item => b.includes(item)).length / a.length : 0;

const ANSWER_WORDS = /答案|解析|解答|詳解|提示|批改|提交|回饋|重[作做新]|作答|確認第|數值填空|[單多複]選題/;
const FIELDS = ['textarea', 'text', 'number', 'math-field'];
// 勾選清單：只有核取方塊，沒有要人作答的字樣
const isChecklist = region => region.checks.some(check => !QUIZ_UI.test(check)) && !region.options.length && !region.kinds.some(kind => FIELDS.includes(kind)) &&
  (/檢核|檢查清單|能力清單|學習清單|自我檢查|學習成果|完成標準/.test(region.text) || !region.buttons.some(text => ANSWER_WORDS.test(text)));
// 用單選鈕切換條件的模型：沒有批改鈕，標題自己寫明是互動示意
const switches = region => /^(?:互動|模擬)/.test(region.text) && !region.buttons.some(text => ANSWER_WORDS.test(text)) ||
  region.kinds.some(kind => ['slider', 'range'].includes(kind)) && !ANSWER_WORDS.test(region.text);
// 有些題目的選項是一顆顆按鈕，不是單選鈕
const pressed = region => region.buttons.filter(text => /^[（(]?[A-H][.．、)）]\s*\S/.test(text));
// 只有欄位與送出鈕、題目寫在別處的作答區
const isAnswerSheet = region => norm(region.text.replace(/[^。；！？]*(?:批改|送出|提交|作答|參考解答|配分|已填寫)[^。；！？]*/g, '').replace(/第\s*\d+\s*題|[A-H]{2,}/g, '')).length < 12;
const isQuiz = region => !region.client && !isChecklist(region) && !switches(region) && (region.options.some(group => group.kind === 'radio-group') || pressed(region).length > 1 || region.kinds.includes('textarea') ||
  (region.checks.length > 0 || region.kinds.some(kind => FIELDS.includes(kind))) && ANSWER_WORDS.test(region.text) ||
  region.buttons.length > 0 && region.buttons.every(text => ANSWER_WORDS.test(text)));
const isModel = region => switches(region) || region.kinds.some(kind => ['slider', 'segmented-control', 'select', 'range'].includes(kind)) ||
  region.buttons.some(text => text && !/答案|解析|解答|提示|批改|提交|回饋|重[作做新]|複製|copy|重試|展開|收起|顯示/i.test(text));

function compare(original, page, frames = []) {
  const findings = [];
  const add = (rule, text, extra = {}) => findings.push({ rule, text: String(text).slice(0, 160), ...extra });
  const shown = [...page.items, ...frames.flatMap(frame => frame.items.map(item => ({ ...item, area: 'widget' })))];
  const wordsOf = item => norm([item.text, ...(item.cells ?? []), ...(item.labels ?? [])].filter(Boolean).join(' '));
  const everything = shown.map(wordsOf).join('\n');
  const flat = everything.replace(/\n/g, '');
  const body = page.items.filter(item => item.area === 'body' && item.y === 'text');
  const bodyFlat = page.items.filter(item => item.area === 'body').map(wordsOf).join('');
  const sourceFlat = original.items.map(item => norm([item.text, ...(item.cells ?? []), ...(item.labels ?? []), ...(item.checks ?? []), ...(item.options ?? []).flatMap(group => group.options)].filter(Boolean).join(' '))).join('');

  // 1. 正文與標題
  const headings = page.items.filter(item => item.level).map(item => norm(item.text));
  original.items.forEach((item, index) => {
    if (item.y !== 'text') return;
    const whole = norm(item.text);
    // 題型與難度寫在題卡的標籤上，標題後面不一定重複
    const key = flat.includes(whole) ? whole : whole.replace(/(?:可複選|多選|單選|中等偏難|中等|進階|挑戰題?)$/, '');
    if (key.length < 2 || !/\p{L}/u.test(key) || CREDIT.test(item.text)) return;
    if (!flat.includes(key)) {
      if (index > 0 && !MAKER_TEXT.test(item.text) && !QUIZ_UI.test(item.text) && !DEAD_UI.test(item.text)) add('lost-text', item.text, item.level ? { level: item.level } : {});
    } else if (key.length < 12 && /\p{Script=Han}/u.test(key) && !shown.some(other => wordsOf(other).includes(key))) {
      add('lost-text', item.text); // 只是剛好跨段拼得出來
    } else if (item.level && !item.card && /\p{Script=Han}/u.test(item.text) && !headings.some(heading => heading.includes(key) || heading.includes(norm(item.text).replace(/(?:多選|單選)$/, ''))) && !shown.some(other => other.area !== 'body' && norm(other.text).includes(key.replace(/(?:多選|單選)$/, '')))) {
      add('lost-heading', item.text, { level: item.level });
    }
  });

  // 2. 表格：格子要一格不少，而且畫成表格
  const tables = shown.filter(item => item.y === 'table').map(item => ({ cells: item.cells.map(norm), used: false }));
  for (const item of original.items.filter(entry => entry.y === 'table')) {
    const cells = item.cells.map(norm);
    const match = tables.find(table => !table.used && table.cells.length === cells.length && table.cells.every((cell, i) => cell === cells[i]))
      ?? tables.filter(table => !table.used).map(table => ({ table, score: overlap(cells, table.cells) })).sort((a, b) => b.score - a.score).filter(entry => entry.score >= 0.85)[0]?.table;
    if (match) match.used = true;
    else if (!item.cells.some(cell => MAKER_TEXT.test(cell))) add(cells.filter(Boolean).every(cell => flat.includes(cell)) ? 'table-as-text' : 'lost-table', item.cells.slice(0, 8).join('｜'));
  }

  // 3. 圖與圖片
  const figures = shown.filter(item => item.y === 'figure').map(item => ({ labels: item.labels.map(norm), shapes: item.shapes, width: item.width, used: false }));
  for (const item of original.items.filter(entry => entry.y === 'figure')) {
    const labels = item.labels.map(norm);
    const best = figures.filter(figure => !figure.used).map(figure => ({ figure,
      score: (labels.length ? overlap(labels, figure.labels) : 0.5) + Math.min(figure.shapes, item.shapes) / Math.max(figure.shapes, item.shapes, 1) }))
      .sort((a, b) => b.score - a.score)[0];
    if (best && best.score >= (labels.length ? 1.2 : 1)) best.figure.used = true;
    else if (!labels.length || !labels.every(label => flat.includes(label))) add('lost-figure', `${item.labels.slice(0, 8).join('、') || '無文字的圖'}（${item.shapes} 個圖形）`);
  }
  const pictures = side => side.filter(item => item.y === 'image').length;
  if (pictures(shown) < pictures(original.items)) add('lost-image', `原頁 ${pictures(original.items)} 張圖片，畫面 ${pictures(shown)} 張`);

  // 4. 題目與可操作的模型
  const answerable = norm(shown.filter(item => item.area === 'quiz' || item.area === 'widget').map(item => item.text ?? '').join(' '));
  const operable = shown.filter(item => item.y === 'control' && item.area === 'widget').length;
  const models = [];
  // ChatGPT 內建的教學元件沒有原始碼，網站要有自己的版本；兩邊名稱語言不同，只比數量
  const builtins = original.items.filter(item => item.builtin);
  const present = shown.filter(item => item.y === 'builtin').length;
  if (present < builtins.length) for (const region of builtins.slice(present)) add('lost-model', `內建教學元件：${region.text}`);
  for (const region of original.items.filter(item => item.y === 'region' && !item.builtin)) {
    if (isQuiz(region)) {
      if (isAnswerSheet(region) && !region.checks.length) {
        if (!shown.some(item => item.area === 'quiz')) add('lost-question', region.text);
        continue;
      }
      for (const group of [...region.options.filter(entry => entry.kind === 'radio-group'), ...(pressed(region).length > 1 ? [{ options: pressed(region) }] : [])]) {
        const keys = group.options.map(option => norm(option.replace(/^[（(]?[A-H][.．、)）]\s*/, ''))).filter(Boolean);
        if (keys.length && overlap(keys, keys.filter(key => answerable.includes(key))) < 0.75) add('lost-question', group.options.join('｜'));
      }
      // 填空與申論：題目文字要出現在題卡裡，不是只剩正文
      if (region.kinds.some(kind => FIELDS.includes(kind))) {
        const pieces = Array.from({ length: Math.max(0, norm(region.text).length - 7) }, (_, i) => norm(region.text).slice(i, i + 8));
        if (pieces.filter(piece => answerable.includes(piece)).length < pieces.length * 0.3) add('lost-question', region.text);
      }
      const checks = region.checks.filter(check => !/^已完成/.test(check)).map(check => norm(check.replace(/^[（(]?[A-H][.．、)）]\s*/, ''))).filter(Boolean);
      const lost = checks.filter(key => !answerable.includes(key));
      if (lost.length > checks.length * 0.25) add('lost-question', region.checks.filter(check => lost.includes(norm(check.replace(/^[（(]?[A-H][.．、)）]\s*/, '')))).join('｜'));
    } else if (isChecklist(region)) {
      const missing = region.checks.filter(check => !flat.includes(norm(check)));
      if (missing.length) add('lost-checklist', missing.join('｜'));
    } else if (isModel(region)) models.push(region);
  }
  if (models.length && operable === 0) for (const model of models) add('lost-model', model.heads[0] ?? model.text);
  else if (models.length) {
    for (const model of models) {
      // 模型的名稱或控制項標籤要出現在畫面上的元件裡，且那裡能操作
      const names = [...model.heads, ...model.options.flatMap(group => group.options), ...model.buttons].map(norm).filter(key => key.length > 1);
      // 逐步解題的按鈕換成網站的題卡時，按鈕字樣不同但內容要在
      const words = norm(model.text), pieces = Array.from({ length: Math.max(0, words.length - 7) }, (_, i) => words.slice(i, i + 8));
      if (names.length && !names.some(name => answerable.includes(name)) && pieces.filter(piece => answerable.includes(piece)).length < pieces.length * 0.5) add('lost-model', model.heads[0] ?? model.text);
    }
  }

  // 5. 畫面多出來的正文與重複段落
  const sources = original.items.flatMap(item => [item.text, ...(item.cells ?? []), ...(item.labels ?? []), ...(item.checks ?? []), ...(item.buttons ?? []), ...(item.options ?? []).flatMap(group => group.options)]).map(norm).filter(Boolean);
  const asked = original.items.filter(item => item.y === 'region' && isQuiz(item)).map(item => norm(item.text)).join('');
  const makers = original.items.filter(item => item.y === 'text' && (MAKER_TEXT.test(item.text) || DEAD_UI.test(item.text))).map(item => norm(item.text));
  for (const item of body) {
    const key = norm(item.text);
    if (DEAD_UI.test(item.text)) { add('dead-ui', item.text); continue; }
    if (!key || READER_UI.test(item.text)) continue;
    if (!sourceFlat.includes(key) && !(key.length > 7 && asked.includes(key))) {
      // 製作者對話、「提交後批改」之類的句子改寫成教材語氣：仍要看得出是原句，否則就是多出來的內容
      if (!makers.some(maker => similar(key, maker) >= 0.55)) add('extra-text', item.text);
    } else if (/^[\p{N}a-z]{1,2}$/u.test(key)) {
      if (!sources.includes(key)) add('extra-text', item.text); // 落單的一兩個數字或字母
    } else if (!sources.some(source => source.includes(key)) && !/^\d+[.、]?\s/.test(item.text) && glued(item.text, sources)) add('glued-text', item.text);
  }
  const cards = page.items.filter(item => item.area === 'quiz').map(wordsOf).join('');
  const sourceAll = original.items.map(item => item.y === 'region' ? norm(item.text) : wordsOf(item)).join('');
  const repeated = new Map();
  for (const item of body) {
    const key = norm(item.text);
    if (key.length < 8 || repeated.has(key) || !/\p{Script=Han}/u.test(key)) continue; // 同一條公式本來就會在圖說和正文各出現一次
    const here = countOf(bodyFlat, key), there = countOf(sourceFlat, key);
    repeated.set(key, true);
    if (there && here > there) add('repeated-text', item.text, { times: here - there });
    // 題目已經在題卡裡，正文又留一份
    else if (!item.level && key.length > 11 && cards.includes(key) && here + countOf(cards, key) > countOf(sourceAll, key)) add('question-twice', item.text);
  }

  // 同一題做成兩張題卡（例如申論版和選擇版並存）。原頁本來就出現兩次的不算
  const cardTexts = (page.questions ?? []).map(norm);
  cardTexts.forEach((key, at) => {
    const first = key.length > 20 ? cardTexts.findIndex(other => Math.min(other.length, key.length) > Math.max(other.length, key.length) * 0.6 && similar(other, key) >= 0.97) : at;
    if (first < at && countOf(sourceAll, key.slice(8, 32)) < 2) add('question-twice', page.questions[at]);
  });

  // 6. 順序：表格、圖說、段落不可跑到別的段落前後
  const ordered = original.items.filter(item => ['text', 'table'].includes(item.y)).map(item => ({ item, key: item.y === 'table' ? item.cells.map(norm).join('') : norm(item.text) })).filter(entry => entry.key.length >= 8);
  // 元件框裡的文字另外收集、排在最後，不能拿來判斷順序
  const place = positions(page.items.map(wordsOf).join(''), ordered.map(entry => entry.key));
  const known = ordered.map((entry, i) => ({ ...entry, at: place[i] })).filter(entry => entry.at >= 0);
  for (const i of outOfOrder(known.map(entry => entry.at))) add('moved', known[i].item.text ?? known[i].item.cells.slice(0, 6).join('｜'));

  // 7. 分欄卡片：畫面上的每張卡都要是原頁的一張卡
  const sourceCards = original.groups.flat().map(norm);
  const sourceRows = new Set((original.rows ?? []).map(norm));
  page.groups.forEach(group => {
    const wrong = group.map(norm).filter(card => card && !sourceRows.has(card) && !sourceCards.includes(card) && !sourceCards.some(entry => entry.includes(card) && card.length > entry.length * 0.8 || card.includes(entry) && entry.length > card.length * 0.8));
    if (group.length < 2 || wrong.length) add('wrong-cards', group.join(' ▏ '));
  });
  for (const item of page.items.filter(entry => entry.y === 'notice')) add('reader-notice', item.text);
  return findings;
}

const keyOf = finding => `${finding.rule}:${norm(finding.text).slice(0, 40)}`;

// 比對題目用：TeX 的排版指令在原頁和題卡寫法不同，不影響題意
const plain = text => norm(String(text).replace(/<\/?strong>/g, '').replace(/\\(?:mathrm|text|[dt]?frac|left|right|displaystyle|times|cdot|quad|boxed|[,;])/g, ''));

// 原頁程式常把填空正解寫成 ["4a",216,5],["4b",1296,5] 這種代號表，對不到題幹；
// 改看各格的正解有沒有依序出現在相近的位置（中間隔著題號、配分，所以容許 14 個數字以內）
const numbersIn = text => [...String(text).normalize('NFKC').replace(/[−–—]/g, '-').matchAll(/-?\d[\d,]*(?:\.\d+)?(?:e[+-]?\d+)?/gi)].map(([value]) => Number(value.replace(/,/g, '')));
function inOrder(answers, source) {
  const seen = numbersIn(source);
  const wanted = answers.map(accepted => [accepted].flat().map(value => String(value).normalize('NFKC').replace(/[−–—]/g, '-').replace(/[\s,]/g, '')).filter(Boolean).map(Number).filter(Number.isFinite));
  // 正負號不比：原頁常把號另外寫（減 5）
  const same = (a, b) => Math.abs(Math.abs(a) - Math.abs(b)) <= 1e-9 * Math.max(1, Math.abs(a));
  return wanted.every(values => values.length) && seen.some((_, start) => {
    let at = start - 1;
    return wanted.every((values, index) => {
      const limit = index ? at + 14 : start + 1;
      for (at++; at < limit; at++) if (values.some(value => same(value, seen[at]))) return true;
      return false;
    });
  });
}

// 題卡的正解要和原頁程式的一樣。原頁同一組選項可能出現在好幾題，所以選項對得上之後再比題幹。
// 對不到原頁的題目（改寫過的、另外補的）不在這裡判斷
function wrongAnswers(groups, original, source) {
  const bare = text => plain(String(text).replace(/^\s*[（(]?[A-H][.．、)）]\s*/, ''));
  const chosen = question => question.answers.map(value => bare(question.options.find(option => option.value === value)?.label ?? '？')).sort().join('｜');
  const found = [];
  for (const question of groups.flatMap(group => group.questions)) {
    const name = `${question.title ?? ''} ${question.prompt ?? ''}`.replace(/\s+/g, ' ').slice(0, 60);
    if (question.type === 'choice') {
      const values = question.options.map(option => option.value);
      if (new Set(values).size !== values.length) found.push(`${name}：選項代號重複`);
      const labels = question.options.map(option => bare(option.label));
      const rivals = original.filter(item => item.type === 'choice').map(item => {
        const theirs = item.options.map(option => bare(option.label));
        return { item, options: labels.filter(label => theirs.includes(label)).length / Math.max(labels.length, theirs.length), prompt: similar(bare(question.prompt ?? ''), bare(item.prompt)) };
      }).filter(rival => rival.options >= 0.75).sort((a, b) => b.prompt - a.prompt || b.options - a.options);
      if (!rivals.length || rivals.length > 1 && rivals[0].prompt < 0.5) continue;
      const answers = rivals.filter(rival => rival.prompt >= rivals[0].prompt - 0.02).map(rival => chosen(rival.item));
      if (!answers.includes(chosen(question))) found.push(`${name}：題卡 ${chosen(question)}，原頁 ${answers[0]}`);
    } else if (question.type === 'fill') {
      // 原頁資料常把題幹另外放，只剩「半長軸 __；週期 __」這串，所以整題和只有空格這串都比
      const line = (question.parts ?? []).map(part => part.text ?? '').join(' ');
      const asked = [bare(`${question.prompt ?? ''} ${line}`), bare(line)].filter(text => text.length > 3);
      const [best] = original.filter(item => item.type === 'fill').map(item => { const theirs = bare(item.prompt); // 題幹很短時單向相似度會誤配，長度也要相當
        return { item, prompt: Math.max(0, ...asked.map(mine => similar(mine, theirs) * Math.min(mine.length, theirs.length) / Math.max(mine.length, theirs.length, 1))) }; }).sort((a, b) => b.prompt - a.prompt);
      if (!best || best.prompt < 0.6 || best.item.answers.length !== question.answers.length) {
        if (source !== undefined && !inOrder(question.answers, source)) found.push(`正解 ${question.answers.map(accepted => [accepted].flat()[0]).join('、')} 在原頁查不到｜${name}`); // 正解放前面：登記之後再改答案，會重新變成未處理
        continue;
      }
      const clean = value => String(value).normalize('NFKC').replace(/[\s,]/g, '').replace(/[−–—]/g, '-').toLowerCase();
      question.answers.forEach((accepted, blank) => {
        const theirs = [best.item.answers[blank]].flat().map(clean);
        if (!accepted.some(value => theirs.includes(clean(value)))) found.push(`${name}：第 ${blank + 1} 格題卡 ${accepted.join('／')}，原頁 ${theirs.join('／')}`);
      });
    }
  }
  return found;
}

// 題目要照原頁寫：題幹濃縮、選項改寫後，題號和正解都還對得上，只有逐句比才看得出來。
// source 是原頁全部文字（公式用 TeX）加上原頁程式裡的文字
function changedQuestions(groups, source) {
  const known = plain(source);
  const missing = text => {
    const key = plain(text);
    return key.length > 3 && /\p{Script=Han}/u.test(key) && !known.includes(key);
  };
  const found = [];
  for (const question of groups.flatMap(group => group.questions)) {
    if (question.type === 'reveal') continue;
    const body = [question.prompt, ...(question.parts ?? []).map(part => part.text)].filter(Boolean).join('\n').replace(/```[\s\S]*?```/g, '');
    const lost = [
      ...body.split(/[。？；，：\n]/).map(line => line.replace(/^\s*(?:[-*]|\d+[.、)]|[（(][\da-z][)）])\s*/, ''))
        // 站內補的兩種話不算：把別處給的常數寫進題幹（取 g=10）、指向題卡上方的原文
        .filter(line => plain(line).length > 5 && !/^取?\s*[a-z]\s*=/i.test(line.trim()) && !/上方/.test(line)),
      ...(question.options ?? []).map(option => option.label.replace(/^[A-H]\s*[.．、]\s*/, '')),
    ].filter(missing);
    if (lost.length) found.push(`${question.title || question.prompt.replace(/\s+/g, ' ').slice(0, 24)}：${lost.length} 句不是原頁的寫法｜${lost[0].trim().slice(0, 60)}`);
  }
  return found;
}

// 原頁的公式只取 TeX，程式裡的文字連同常數一起算。先還原跳脫字元，否則 \\ne（不等號）會被當成換行
const unescape = (_, char) => char === 'n' ? ' ' : char === '\\' ? '\\' : char;
const sourceText = async (page, reply, capture) => [
  await page.evaluate(html => {
    const { body } = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
    for (const node of body.querySelectorAll('.katex')) node.replaceWith(node.querySelector('annotation')?.textContent ?? node.textContent);
    const texts = document.createTreeWalker(body, NodeFilter.SHOW_TEXT), found = [];
    while (texts.nextNode()) found.push(texts.currentNode.data); // 分開放，表格相鄰兩格的數字才不會黏成一個
    return found.join(' ');
  }, reply.blocks.map(block => block.html).join('')),
  ...(capture.observations ?? []).filter(item => item.kind === 'genui').flatMap(item =>
    [item.fallbackMarkdown ?? '', JSON.stringify(item.constants ?? {}).replace(/\\(.)/g, unescape), item.code, item.code.replace(/\\(.)/g, unescape)]),
].join(' ');

// 扣掉登記過的差異。回傳未解釋的差異與已經用不到的登記。
function settle(findings, reviewed = []) {
  const used = new Set();
  const open = findings.filter(finding => {
    const at = reviewed.findIndex(entry => entry.rule === finding.rule && norm(finding.text).startsWith(norm(entry.text)));
    if (at < 0) return true;
    used.add(at);
    return false;
  });
  return { open, stale: reviewed.filter((_, i) => !used.has(i)) };
}

function readReviewed(file = REVIEWED) {
  const reviewed = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  for (const [id, { items }] of Object.entries(reviewed)) for (const item of items) {
    if (!item.rule || !item.reason?.trim()) throw new Error(`${id} 的登記少了規則或理由：${item.text}`);
  }
  return reviewed;
}

async function audit({ lessons, captures = path.join(root, '.course-batch', 'original-pages'), entry = path.join(root, 'index.html'), directory = path.dirname(entry), workers = 5 } = {}) {
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  const results = [];
  try {
    const open = async () => {
      const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
      await page.route(/^https?:/, route => route.abort());
      await page.goto(pathToFileURL(entry).href, { waitUntil: 'load' });
      await page.addScriptTag({ content: `window.__extract = ${extract.toString()}; window.__prepare = ${prepare.toString()};` });
      return page;
    };
    const first = await open();
    const catalog = await first.evaluate(() => JSON.parse(document.getElementById('course-catalog').textContent).conversations);
    const unknown = (lessons ?? []).filter(id => !catalog.some(item => item.conversationId === id));
    if (unknown.length) throw new Error('目錄沒有這些教材：' + unknown.join(', '));
    const queue = catalog.filter(item => !lessons?.length || lessons.includes(item.conversationId));
    let next = 0;
    const work = async page => {
      while (next < queue.length) {
        const { conversationId: id, title, project, version } = queue[next++];
        const result = { id, title, project, version, findings: [] };
        results.push(result);
        const { record } = readLesson(path.join(directory, 'course-content', `${id}.js`));
        if (record.source === 'authored') {
          // 本站自寫的教材沒有原頁：改驗原稿的選字與題目，再看畫面上題組齊不齊、有沒有露出記號
          try {
            result.findings = require('./authored-lessons.cjs').checkAuthored(id, record).map(text => ({ rule: 'authored', text }));
            await page.evaluate(async lesson => { await openLesson(library.get(lesson)); }, id);
            const missing = await page.evaluate(lesson => {
              const shown = [...document.querySelectorAll('#body .quiz-item')].length;
              return library.get(lesson).quizGroups.reduce((sum, group) => sum + group.questions.length, 0) - shown;
            }, id);
            if (missing) result.findings.push({ rule: 'lost-group', text: `畫面上少 ${missing} 題` });
            // 參考答案自己也要通過給學生的寫法提醒
            const tips = await page.evaluate(lesson => library.get(lesson).quizGroups.flatMap(group => group.questions)
              .flatMap(question => question.short ? answerTips(question.reference, question.short).map(tip => `${question.reference}：${tip}`) : []), id);
            for (const text of tips) result.findings.push({ rule: 'reference-form', text });
            const { found } = await inspectLesson(page, directory, id);
            for (const item of found) if (item.level === 'confirmed') result.findings.push({ rule: 'raw-markup', text: `${item.rule} ${item.match}｜${item.context}`.slice(0, 160) });
          } catch (error) { result.error = error.message.split('\n')[0]; }
          continue;
        }
        const file = path.join(captures, `${id}.json`);
        if (!fs.existsSync(file)) { result.error = '沒有原頁擷取，無法判定完成'; continue; }
        try {
          const capture = JSON.parse(fs.readFileSync(file, 'utf8'));
          const reply = capture.messages.find(message => message.id === capture.assistantId);
          const original = await page.evaluate(html => { const { body } = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html'); __prepare(body, { slots: false }); return __extract(body, false); }, reply.blocks.map(block => block.html).join(''));
          await page.evaluate(async lesson => {
            await openLesson(library.get(lesson));
            document.querySelectorAll('#body details').forEach(details => { details.open = true; });
          }, id);
          await page.waitForFunction(() => !document.querySelector('#body .lesson-original-widget:not([data-state])'), null, { timeout: 15000 }).catch(() => {});
          // 習題標題在畫面上統一過寫法，和原頁比的是原標題
          const view = await page.evaluate(() => { restoreSourceTitles(document.getElementById('body')); return __extract(document.getElementById('body'), true); });
          // 題組的起點對不到段落時 Reader 不會報錯，題卡只是不見
          const lostGroups = await page.evaluate(lesson => {
            const doc = library.get(lesson), texts = new Set(doc.messages.flatMap(message => markdownBlocks(message.text).map(block => block.text.trim())));
            return (doc.quizGroups ?? []).filter(group => !texts.has(group.start.trim())).map(group => group.start);
          }, id);
          // 前導題也是：段落改寫後錨點對不到，題目或解答就不見
          const leadIns = await page.evaluate(lesson => {
            const entries = [...library.get(lesson).leadIns.values()];
            const shown = [...document.querySelectorAll('#body .lead-in[aria-label="前導題"]')].length;
            const answers = [...document.querySelectorAll('#body summary')].filter(node => node.textContent === '查看前導題解答').length;
            return { questions: entries.filter(entry => entry.question).length - shown, answers: entries.filter(entry => entry.answer).length - answers };
          }, id);
          const frames = [];
          for (const handle of await page.$$('#body .lesson-original-widget iframe')) {
            await handle.scrollIntoViewIfNeeded();
            const frame = await handle.contentFrame();
            await frame.waitForFunction(() => document.getElementById('app')?.childElementCount &&
              [...document.querySelectorAll('.math')].every(node => node.childElementCount), null, { timeout: 5000 }).catch(() => {});
            frames.push(await frame.evaluate(source => (0, eval)(`(${source})`)(document.getElementById('app'), true), extract.toString()));
          }
          const lengthOf = item => [item.text, ...(item.cells ?? [])].filter(Boolean).join('').length;
          const [body, region] = [original.items.filter(item => item.y !== 'region'), original.items.filter(item => item.y === 'region')].map(list => list.reduce((sum, item) => sum + lengthOf(item), 0));
          // 大半內容被當成互動區就等於沒比，不能算通過
          if (region > body) throw new Error(`原頁 ${region + body} 字只比到 ${body} 字，判不出是否完成`);
          result.findings = compare(original, view, frames);
          for (const start of lostGroups) result.findings.push({ rule: 'lost-group', text: start.slice(0, 160) });
          // 文字都在，也可能露出星號、TeX 原始碼，或元件少畫一格
          const { found } = await inspectLesson(page, directory, id);
          for (const item of found) if (item.level === 'confirmed') result.findings.push({ rule: 'raw-markup', text: `${item.rule} ${item.match}｜${item.context}`.slice(0, 160) });
          if (leadIns.questions || leadIns.answers) result.findings.push({ rule: 'lost-lead-in', text: `前導題少 ${leadIns.questions} 題、解答少 ${leadIns.answers} 則` });
          // 最後才核對答案：第一次要把原頁的題目逐一點過，會用到這個頁面
          const { originalAnswers } = require('./original-quiz.cjs'); // 兩個檔互相引用，用到才載入
          const answers = await originalAnswers(page, id, path.dirname(captures));
          // 讓位給原頁元件的題組不會畫成題卡，學生看不到，不比
          const groups = await page.evaluate(lesson => {
            const shown = new Set([...document.querySelectorAll('#body .quiz-item')].map(item => item.dataset.title || ''));
            return (library.get(lesson).quizGroups ?? []).map(group => ({ ...group, questions: group.questions.filter(question => !question.title || shown.has(inline(element('span'), question.title).textContent)) }));
          }, id);
          const source = await sourceText(page, reply, capture);
          for (const text of wrongAnswers(groups, answers, source)) result.findings.push({ rule: 'wrong-answer', text });
          for (const text of changedQuestions(groups, source)) result.findings.push({ rule: 'changed-question', text });
        } catch (error) {
          result.error = error.message.split('\n')[0];
        }
      }
    };
    const pages = [first, ...await Promise.all(Array.from({ length: Math.min(workers, queue.length) - 1 }, open))];
    await Promise.all(pages.map(work));
  } finally {
    await browser.close();
  }
  const reviewed = readReviewed();
  for (const result of results) Object.assign(result, settle(result.findings, reviewed[result.id]?.items));
  return results.sort((a, b) => a.id < b.id ? -1 : 1);
}

const passed = result => !result.error && !result.open.length && !result.stale.length;

// 通過紀錄。content 只看教材與元件檔，一般測試拿它確認「改過的教材有重新比對」，沒有私有擷取檔的電腦也查得了；
// lesson 是 course-release 的單篇版本（含 Reader），批次登記 verify 用。
const RECORD = path.join('reports', 'source-parity.json');
const digest = text => createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex');
function contentVersion(directory, id) {
  const read = name => { const file = path.join(directory, name, `${id}.js`); return fs.existsSync(file) ? digest(fs.readFileSync(file, 'utf8')) : ''; };
  return digest(`${read('course-content')}\n${read('course-widgets')}`).slice(0, 16);
}
const readRecord = directory => { const file = path.join(directory, RECORD); return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}; };

function writeRecord(directory, edition, results) {
  const record = readRecord(directory), evidence = releaseEvidence(root);
  for (const result of results) {
    if (passed(result)) record[result.id] = { content: contentVersion(directory, result.id), lesson: evidence.lessonVersion(edition, result.id), reviewed: result.findings.length };
    else delete record[result.id]; // 沒過就不能留著舊的通過紀錄
  }
  const sorted = Object.fromEntries(Object.entries(record).sort(([a], [b]) => a < b ? -1 : 1));
  fs.mkdirSync(path.join(directory, 'reports'), { recursive: true });
  fs.writeFileSync(path.join(directory, RECORD), JSON.stringify(sorted, null, 1) + '\n');
}

async function main(args) {
  const value = name => args.find(arg => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
  const lessons = args.filter(arg => arg.startsWith('--lesson=')).map(arg => arg.slice(9));
  const directory = args.includes('--private') ? path.join(root, 'local-handouts') : root;
  const entry = value('entry') ? path.resolve(value('entry')) : path.join(directory, args.includes('--private') ? 'library.html' : 'index.html');
  if (args.includes('--record') && value('entry')) throw new Error('--record 只登記正式入口的結果，不能和 --entry 併用');
  const results = await audit({ lessons, captures: value('captures') && path.resolve(value('captures')), entry });
  if (args.includes('--record')) writeRecord(directory, args.includes('--private') ? 'private' : 'pages', results);
  const byRule = {};
  for (const result of results) for (const finding of result.open) byRule[finding.rule] = (byRule[finding.rule] ?? 0) + 1;
  const summary = { lessons: results.length, passed: results.filter(passed).length, open: Object.values(byRule).reduce((sum, n) => sum + n, 0), byRule,
    reviewed: results.reduce((sum, result) => sum + result.findings.length - result.open.length, 0),
    stale: results.reduce((sum, result) => sum + result.stale.length, 0), errors: results.filter(result => result.error).length };
  if (value('report')) fs.writeFileSync(path.resolve(value('report')), JSON.stringify({ summary, lessons: results.map(({ findings, ...rest }) => rest) }, null, 1) + '\n');
  if (args.includes('--json')) console.log(JSON.stringify({ summary, lessons: results.map(({ findings, ...rest }) => rest) }));
  else {
    for (const result of results.filter(item => !passed(item))) {
      console.log(`${result.id.slice(0, 8)} ${result.title}${result.error ? `：${result.error}` : ''}`);
      for (const finding of result.open.slice(0, 40)) console.log(`  ${finding.rule}：${finding.text.slice(0, 90)}`);
      for (const entry of result.stale) console.log(`  stale：登記的差異已不存在，請刪掉：${entry.text}`);
    }
    console.log(JSON.stringify(summary));
  }
  if (summary.passed !== summary.lessons) process.exitCode = 1;
}

module.exports = { contentVersion, readRecord, readReviewed, norm, similar, glued, extract, compare, isQuiz, isModel, isChecklist, wrongAnswers, changedQuestions, settle, outOfOrder, audit, passed, keyOf };
if (require.main === module) main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
