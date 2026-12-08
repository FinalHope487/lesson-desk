// 原頁的靜態示意圖，網站正文的同一位置沒有任何圖時，插回 ```svg 區塊。
// 用法：node tools/restore-original-figures.cjs <擷取資料夾> [--write] [--only=id8,id8] [--report=檔案]
// 位置用圖前後在教材裡只出現一次的段落決定；題組、已嵌元件佔用的範圍與定位不到的圖只列出、不動。
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { readLesson, wrap } = require('./apply-original-cards.cjs');
const { norm } = require('./compare-original-layout.cjs');

// 瀏覽器裡解析原頁 HTML：依文件順序列出文字、靜態示意圖與圖表（不執行原頁程式）
function flowOf(html) {
  // 圖表元件畫好的 SVG 靠原頁樣式表上色、圖例是 HTML：換成固定顏色並把圖例畫進圖裡
  const palette = { blue: '#3b82f6', purple: '#a855f7', orange: '#f97316', green: '#16a34a', red: '#ef4444' };
  const paint = value => value.replace(/var\(--([a-z]+)[a-z0-9-]*\)/g, (all, name) => palette[name] ?? (name === 'color' ? '#fff' : 'currentColor'));
  const chartSvg = chart => {
    const svg = chart.querySelector('svg')?.cloneNode(true);
    const [, , width, height] = (svg?.getAttribute('viewBox') ?? '').split(/\s+/).map(Number);
    if (!height) return '';
    for (const hidden of svg.querySelectorAll('[style*="display: none"], title, desc')) hidden.remove();
    for (const el of [svg, ...svg.querySelectorAll('*')]) {
      for (const name of ['class', 'tabindex', 'role', 'style', 'id']) el.removeAttribute(name);
      for (const name of ['fill', 'stroke']) if (el.hasAttribute(name)) el.setAttribute(name, paint(el.getAttribute(name)));
    }
    const make = (tag, attributes, text) => {
      const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
      if (text) node.textContent = text;
      svg.append(node);
    };
    [...chart.querySelectorAll('span')].filter(span => span.previousElementSibling?.style.backgroundColor).forEach((span, i) => {
      make('rect', { x: 50 + i * 120, y: height + 6, width: 12, height: 12, fill: paint(span.previousElementSibling.style.backgroundColor) });
      make('text', { x: 68 + i * 120, y: height + 17, fill: '#444' }, span.textContent);
    });
    for (const [name, value] of Object.entries({ viewBox: `0 0 ${width} ${height + 26}`, width: '100%', 'font-family': 'sans-serif', 'font-size': '13' })) svg.setAttribute(name, value);
    svg.removeAttribute('height');
    return svg.outerHTML;
  };
  const root = document.createElement('div');
  root.innerHTML = html;
  for (const math of root.querySelectorAll('.katex')) math.replaceWith(`\\(${math.querySelector('annotation')?.textContent ?? ''}\\)`);
  const figureSelector = '[data-d-component=svg], svg[data-lesson-diagram], [data-d-component=chart]';
  const textSelector = '[data-d-component=text], [data-d-component=title], [data-d-component=caption], p, li, h1, h2, h3, h4, h5, h6, td, th';
  return [...root.querySelectorAll(`${figureSelector}, ${textSelector}`)]
    .filter(el => !el.parentElement.closest(`${figureSelector}, ${textSelector}`))
    .map(el => {
      if (!el.matches(figureSelector)) return { text: el.textContent.replace(/\s+/g, ' ').trim() };
      // 同一框裡有按鈕、輸入或滑桿的是互動元件畫面，交給 build-original-widgets
      if (el.closest('[data-d-component=box]')?.querySelector('button, input, [role=slider]')) return null;
      if (el.matches('[data-d-component=chart]')) {
        if (el.parentElement.parentElement?.querySelector('button, input, [role=slider]')) return null;
        const svg = chartSvg(el);
        // 圖表的軸名與圖說是同一框裡的文字
        const labels = [...el.parentElement.querySelectorAll(textSelector)].filter(node => !el.contains(node) && !node.parentElement.closest(textSelector))
          .map(node => node.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean);
        return svg ? { svg, labels } : null;
      }
      const src = (el.localName === 'img' ? el : el.querySelector('img'))?.getAttribute('src') ?? '';
      const svg = src.startsWith('data:image/svg+xml') ? decodeURIComponent(src.slice(src.indexOf(',') + 1))
        : el.localName === 'svg' ? el.outerHTML : el.querySelector('svg')?.outerHTML ?? '';
      if (!svg) return null;
      // 並排的圖記下所在的分欄與該欄的文字，之後照原樣排成卡片
      const grid = el.closest('[data-d-component=grid]');
      const card = grid && [...grid.children].find(child => child.contains(el));
      if (!card) return { svg };
      const labels = [...card.querySelectorAll(textSelector)].filter(node => !node.parentElement.closest(textSelector))
        .map(node => node.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean);
      return { svg, grid: [...root.querySelectorAll('[data-d-component=grid]')].indexOf(grid), labels };
    })
    .filter(Boolean);
}

const geometry = svg => new Set(svg.match(/\b(?:d|points|x|y|x1|y1|x2|y2|cx|cy|width|height)="[^"]*"/g) ?? []);
const sameDrawing = (a, b) => {
  const own = geometry(a), other = geometry(b);
  return own.size > 0 && [...own].filter(value => other.has(value)).length >= own.size * 0.6;
};

const hasFigure = block => block.kind === 'chart' || block.kind === 'code' && /^(?:svg|lesson-image)$/.test(block.language) ||
  block.kind !== 'code' && /!\[|<svg\b/.test(block.text);

const clean = svg => {
  const body = svg.trim().replace(/\n\s*\n/g, '\n')
    .replace(/^<svg\b[^>]*>/, tag => tag.replace(/\s(?:style="color:[^"]*"|data-d-component="[^"]*")/g, ''));
  return /^<svg\b[^>]*\sxmlns=/.test(body) ? body : body.replace(/^<svg\b/, '<svg xmlns="http://www.w3.org/2000/svg"');
};

// 原頁本身畫壞、插回去會誤導的圖（對話 ID 前 8 碼 → 圖前一段文字的開頭）
const reviewed = {
  '6afd74ed': ['以乙醇為例'], // 結構式整張沒有鍵線
  '6b12edf6': ['考慮兩個裝有', '內能 ∝ 400N'], // 圖旁標 400 K，網站正文已改寫成 600 K 與 300 K
};

// 教材任何欄位（正文、題組題目、引導問題）裡的圖
function drawings(value) {
  if (typeof value === 'string') return value.match(/<svg\b[\s\S]*?<\/svg>/g) ?? [];
  return value && typeof value === 'object' ? Object.values(value).flatMap(drawings) : [];
}

// blocks：Reader 解析出的段落；busy：題組與元件佔用的 [起, 迄) 範圍。回傳 { inserts, skipped, present }
function plan(blocks, busy, flow, { skip = [], drawn = [] } = {}) {
  const prose = blocks.map(block => block.kind === 'code' ? '' : norm(block.text));
  // 錨點：原頁一段文字只對得到教材的一個段落
  const anchors = flow.map(item => {
    if (item.svg !== undefined) return undefined;
    const key = norm(item.text).slice(0, 24);
    if (key.length < 8) return undefined;
    const hits = prose.flatMap((text, index) => text.includes(key) ? [index] : []);
    return hits.length === 1 ? hits[0] : undefined;
  });
  // 短標籤（例如「固體」）只在前後兩個錨點之間找整段相同的，用來決定圖貼在哪個標籤旁
  const near = flow.map((item, at) => {
    if (anchors[at] !== undefined || item.svg !== undefined) return anchors[at];
    const key = norm(item.text);
    const from = anchors.slice(0, at).findLast(value => value !== undefined) ?? 0;
    const to = anchors.slice(at).find(value => value !== undefined) ?? blocks.length - 1;
    const hits = prose.flatMap((text, index) => index >= from && index <= to && text === key ? [index] : []);
    return key.length >= 2 && hits.length === 1 ? hits[0] : undefined;
  });
  const result = { inserts: [], skipped: [], present: 0 };
  flow.forEach((item, at) => {
    if (item.svg === undefined) return;
    const label = (flow.slice(0, at).findLast(entry => entry.text)?.text ?? '').slice(0, 24);
    if (skip.some(head => label.startsWith(head))) return result.skipped.push({ label, reason: '原頁的圖本身有缺' });
    if (drawn.some(svg => sameDrawing(item.svg, svg))) return result.present++;
    let left = at - 1;
    while (left >= 0 && anchors[left] === undefined) left--;
    let right = at + 1;
    while (right < flow.length && anchors[right] === undefined) right++;
    const from = left >= 0 ? anchors[left] : -1;
    const to = right < flow.length ? anchors[right] : blocks.length;
    if (from < 0 || to < from || to - from > 20) return result.skipped.push({ label, reason: `定位不到（${from}–${to}）` });
    if (blocks.slice(from, to + 1).some(hasFigure)) return result.present++;
    // 緊鄰的下一段或上一段對得到就貼著它，否則貼向比較近的錨點
    const index = near[at + 1] > from && near[at + 1] <= to ? near[at + 1]
      : near[at - 1] >= from && near[at - 1] < to ? near[at - 1] + 1
        : to === from ? from + 1 : at - left <= right - at ? from + 1 : to;
    if (busy.some(([start, end]) => index > start && index < end || from >= start && from < end)) {
      return result.skipped.push({ label, reason: '落在題組或已嵌元件的範圍' });
    }
    // 欄內文字在附近找不到的，跟圖一起補
    const nearby = prose.slice(Math.max(0, from - 3), to + 4);
    const labels = (item.labels ?? []).filter(value => !nearby.some(text => text.includes(norm(value).slice(0, 14))));
    result.inserts.push({ index, svg: clean(item.svg), grid: item.grid, labels, all: item.labels ?? [], label, after: blocks[index - 1]?.text.slice(0, 40) ?? '' });
  });
  // 同一分欄的圖落在同一位置，或有缺標籤時：整組放在第一張的位置、每張帶自己的標籤，才分得出哪張是哪張
  for (const grid of new Set(result.inserts.map(item => item.grid))) {
    const group = result.inserts.filter(item => item.grid === grid);
    const missing = group.some(item => item.labels.length);
    if (grid === undefined || group.length < 2 || !missing && !group.every(item => item.index === group[0].index)) continue;
    // 沒缺字時只帶短標題，長段說明正文裡已經有
    for (const item of group) Object.assign(item, { index: group[0].index, labels: missing ? item.all : item.all.filter(value => value.length <= 12) });
  }
  return result;
}

// 只在段落邊界插入，原有段落文字不變，註解與作答鍵不受影響
function insert(text, blocks, inserts) {
  const lines = text.split('\n');
  // 同一位置、同一分欄的幾張圖排成一組卡片
  const groups = [];
  for (const item of inserts) {
    const last = groups.at(-1);
    if (last && item.grid !== undefined && last[0].grid === item.grid && last[0].index === item.index) last.push(item);
    else groups.push([item]);
  }
  const marker = name => ['```' + name, '```', ''];
  for (const group of groups.reverse()) {
    const cards = group.length > 1;
    const body = group.flatMap(({ svg, labels = [] }, at) => [
      ...(cards ? marker(at ? 'lesson-card' : 'lesson-cards') : []),
      '```svg', svg, '```', '', ...labels.flatMap(value => [value, '']),
    ]);
    if (cards) body.push(...marker('lesson-cards-end'));
    const { index } = group[0];
    const line = index < blocks.length ? blocks[index].startLine : lines.length;
    lines.splice(line, 0, '', ...body);
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n');
}

async function main([captureDir, ...flags]) {
  if (!captureDir) throw new Error('用法：restore-original-figures.cjs 擷取資料夾 [--write]');
  const option = name => flags.find(flag => flag.startsWith(`--${name}=`))?.slice(name.length + 3);
  const only = option('only')?.split(',');
  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const parser = await browser.newPage();
  await page.goto(pathToFileURL(path.resolve('index.html')).href);
  const summary = { present: 0, inserted: 0, skipped: [], lessons: [] };
  try {
    for (const name of fs.readdirSync(captureDir).filter(file => /^[0-9a-f-]{36}\.json$/.test(file)).sort()) {
      const id = name.slice(0, -5);
      const file = path.join('course-content', `${id}.js`);
      if (!fs.existsSync(file) || only && !only.includes(id.slice(0, 8))) continue;
      const capture = JSON.parse(fs.readFileSync(path.join(captureDir, name), 'utf8'));
      const assistant = capture.messages.find(message => message.id === capture.assistantId);
      const flow = await parser.evaluate(flowOf, assistant.blocks.map(block => block.html).join(''));
      if (!flow.some(item => item.svg !== undefined)) continue;
      const { record, eol } = readLesson(file);
      const message = record.messages.find(item => item.id === capture.assistantId) ?? record.messages.find(item => item.role === 'assistant');
      const eolText = message.text.includes('\r\n') ? '\r\n' : '\n';
      const text = message.text.replace(/\r\n/g, '\n');
      const { blocks, busy } = await page.evaluate(async ([id, messageId, text]) => {
        await openLesson(library.get([...library.keys()].find(key => key.startsWith(id.slice(0, 8)))));
        const doc = library.get(activeId);
        const blocks = markdownBlocks(text);
        const target = doc.messages.find(item => item.id === messageId) ?? doc.messages.find(item => item.role === 'assistant');
        const busy = blocks.flatMap((block, index) => {
          const group = doc.quizGroups.find(item => item.start === block.text.trim());
          // 含 lead 的正文也算佔用：在題組範圍內插圖就得跟著改 count／lead
          return group ? [[index, quizGroupEndIndex(blocks, index, group)]] : [];
        });
        for (const [index, slot] of LessonOriginalWidgets.plan(doc.widgets, target, blocks, fingerprint)) busy.push([index, index + slot.replace.length]);
        for (const [index, widget] of LessonLegacyWidgets.planMessage(doc, target, blocks)) busy.push([index, index + widget.skippedCount + 1]);
        return { blocks, busy };
      }, [id, message.id, text]);
      const result = plan(blocks, busy, flow, { skip: reviewed[id.slice(0, 8)], drawn: drawings(record) });
      summary.present += result.present;
      summary.skipped.push(...result.skipped.map(item => `${id.slice(0, 8)} ${item.reason}｜${item.label}`));
      if (!result.inserts.length) continue;
      summary.inserted += result.inserts.length;
      summary.lessons.push({ id: id.slice(0, 8), figures: result.inserts });
      if (!flags.includes('--write')) continue;
      message.text = insert(text, blocks, result.inserts).replace(/\n/g, eolText);
      fs.writeFileSync(file, wrap(record, eol));
    }
  } finally {
    await browser.close();
  }
  if (option('report')) fs.writeFileSync(option('report'), JSON.stringify(summary, null, 1) + '\n');
  console.log(JSON.stringify({ present: summary.present, inserted: summary.inserted, skipped: summary.skipped.length, lessons: summary.lessons.length }));
}

module.exports = { flowOf, plan, insert, drawings };
if (require.main === module) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.stack);
    process.exitCode = 1;
  });
}
