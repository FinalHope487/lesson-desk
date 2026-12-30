// 比對 ChatGPT 原頁擷取與網站教材的版面元件：表格、示意圖、多欄卡片。
// 用法：node tools/compare-original-layout.cjs <擷取資料夾> <報告 JSON>
// 擷取檔是 tools/capture-course-page.js 的輸出（檔名為對話 ID）。需要 Playwright（只用來解析 HTML）。
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
// ChatGPT 的人名標記：私用區字元包住 ["people","人名",...]
const entityMark = /entity(\[[^]*\])/g;

const plain = text => String(text ?? '')
  // HTML 標籤要有標籤名後接空白或 >，否則「K_a<K_b … >」這類不等式會被當成標籤吃掉一大段
  .replace(/\\\(|\\\)|\\\[|\\\]|\$|\*\*|`|<\/?[a-z][a-z0-9-]*(?:\s[^<>]*)?\/?>/gi, '')
  .replace(/[\s|#>*_~\-：:，,。．.、；;（）()「」]/g, '');

function lessonRecord(file) {
  const context = { document: { currentScript: {} } };
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), context);
  return context.document.currentScript.lessonRecord;
}
// 比對時忽略標點、空白、Markdown 跳脫與 LaTeX 指令；人名標記只留人名
// 順序要緊：跳脫與指令要在刪空白之前拿掉，否則「\mathrm m」「2\. AgCl」會把後面的字母當成指令一起刪
const norm = value => plain(value.replace(/\\(?=[^A-Za-z])/g, '').replace(/\\(?:text|mathrm|mathbb|mathbf|operatorname)\b/g, '').replace(/\\[A-Za-z]+/g, ' ')
  .replace(entityMark, (raw, json) => { try { return String(JSON.parse(json)[1]); } catch { return raw; } }))
  .replace(/[{}^_\\]|[\s\p{P}\p{S}\p{Cf}]/gu, '');
// 超過兩成的格子在教材任何欄位都找不到才算缺表（表可能改放進題組）；互動框裡的表是元件即時讀數
const tableMissing = (table, all) => {
  const cells = table.cells.map(norm).filter(Boolean);
  return !table.interactive && cells.filter(cell => !all.includes(cell)).length > cells.length * 0.2;
};
const lessonText = record => record.messages.filter(message => message.role === 'assistant').map(message => message.text).join('\n\n');

// 在瀏覽器裡解析原頁 HTML，取出版面元件（不執行原頁程式）
function features(html) {
  const root = document.createElement('div');
  root.innerHTML = html;
  for (const math of root.querySelectorAll('.katex')) {
    math.replaceWith(math.querySelector('annotation')?.textContent ?? '');
  }
  const text = el => el.textContent.replace(/\s+/g, ' ').trim();
  const outside = (el, selector) => !el.parentElement.closest(selector);
  const grids = [...root.querySelectorAll('[data-d-component=grid]')]
    .filter(grid => outside(grid, '[data-d-component=grid]'))
    .map(grid => [...grid.children].filter(item => text(item) || item.querySelector('svg, img')))
    .filter(items => items.length > 1)
    .map(items => items.map(item => {
      // 卡片內容依原頁順序：文字（text/title/caption）與示意圖
      const parts = [...item.querySelectorAll('[data-d-component=text], [data-d-component=title], [data-d-component=caption], [data-d-component=svg], svg[data-lesson-diagram]')]
        .filter(el => !el.parentElement.closest('[data-d-component=text], [data-d-component=title], [data-d-component=caption], [data-d-component=svg]'))
        .map(el => {
          const kind = el.getAttribute('data-d-component') ?? 'svg';
          if (kind !== 'svg') return { kind, text: text(el) };
          const src = (el.localName === 'img' ? el : el.querySelector('img'))?.getAttribute('src') ?? '';
          const svg = src.startsWith('data:image/svg+xml') ? decodeURIComponent(src.slice(src.indexOf(',') + 1))
            : el.localName === 'svg' ? el.outerHTML : el.querySelector('svg')?.outerHTML ?? '';
          return { kind: 'svg', svg };
        });
      return { parts, texts: parts.filter(part => part.kind !== 'svg').map(part => part.text), figure: parts.some(part => part.kind === 'svg') };
    }));
  const tables = [...root.querySelectorAll('[data-d-component=table], table')]
    .filter(table => outside(table, '[data-d-component=table], table'))
    .map(table => {
      const rows = [...table.querySelectorAll('[data-d-component=table-row], tr')];
      return {
        rows: rows.length, cols: rows[0]?.children.length ?? 0, head: rows[0] ? text(rows[0]).slice(0, 40) : '',
        cells: [...table.querySelectorAll('[data-d-component=table-cell], td, th')].map(text),
        interactive: !!table.closest('[data-d-component=box], [data-d-component=card]')?.querySelector('button, input, [role=slider]'),
      };
    });
  // 只算靜態示意圖：網路搜尋圖片（image）不轉存；同一框裡有按鈕、輸入或滑桿的是互動元件畫面
  const figures = [...root.querySelectorAll('[data-d-component=svg], svg[data-lesson-diagram]')]
    .filter(figure => !figure.parentElement.closest('[data-d-component=svg]'))
    .filter(figure => !figure.closest('[data-d-component=box]')?.querySelector('button, input, [role=slider]')).length;
  // 全部文字元件：略過標籤徽章（來源網站、課綱代碼）、互動框與示意圖裡的字
  const textSelector = '[data-d-component=text], [data-d-component=title], [data-d-component=caption]';
  const texts = [...root.querySelectorAll(textSelector)]
    .filter(el => !el.parentElement.closest(textSelector))
    .filter(el => !el.closest('[data-d-component=badge], [data-d-component=svg]'))
    .filter(el => !el.closest('[data-d-component=box], [data-d-component=card]')?.querySelector('button, input, select, [role=slider]'))
    .map(text);
  return { grids, tables, figures, texts, rows: rowGroups() };

  // 左右並排的版面（grid、row）：長條圖、步驟清單、流程、數字卡。一組是同一個容器裡相鄰的幾列，
  // 每列是「各欄的文字」；bar 是那一列長條的百分比。只有一欄的列是上下排，不算。
  function rowGroups() {
    const layout = '[data-d-component=row],[data-d-direction=row],[data-d-component=grid]';
    const skip = 'table,[data-d-component=table],[data-d-component=svg],svg';
    const leaf = '[data-d-component=text],[data-d-component=title],[data-d-component=caption],[data-d-component=badge]';
    const leaves = el => (el.matches(leaf) ? [el] : [...el.querySelectorAll(leaf)])
      .filter(item => !item.parentElement.closest(leaf)).map(text).filter(Boolean);
    const groups = [];
    let last;
    for (const el of root.querySelectorAll(layout)) {
      if (el.parentElement.closest(`${layout},${skip}`) || el.closest(skip)) continue;
      const cells = [...el.children].map(leaves).filter(cell => cell.length);
      if (!cells.length) continue;
      const bars = [...el.querySelectorAll('[style]')].filter(item => item.style.width.endsWith('%') && item.style.backgroundColor);
      const row = { cells, bar: bars.length === 1 ? parseFloat(bars[0].style.width) : null };
      if (last && el.previousElementSibling === last.element) last.rows.push(row);
      else groups.push(last = { rows: [row] });
      last.element = el;
    }
    return groups.map(item => item.rows).filter(rows => rows.some(row => row.cells.length > 1));
  }
}

// 原頁文字元件在教材任何欄位（正文、題組、互動元件）都找不到的。
// 略過：製作者用語（已刻意改寫）、作答進度與計分說明（Reader 自己顯示）、題號（題組另存題幹）
// 也略過：頁首章名（網站另有標題）、參考資料列、題組說明與作答回饋（題組由 Reader 重畫）
const skipText = new RegExp([
  /你(提供|指定|列出)|課綱|課程綱要|資料依據|(官方|參考|原始)(資料|來源)/.source,
  /已作答|已完成|作答(欄位|進度)|評分|計分|給分|得分|每題 ?\d+ ?分|須完全正確|滿分|小題|題(客觀|選擇)題|章末測驗|需訂正/.source,
  /^(第\s*\S{1,3}\s*[章單元]|Ch(apter)?\s*\d|高[一二三]|高中|選修[^｜]*｜)/.source,
  /^(單選|多選)\s*\d+\s*題|完成題目後再展開/.source,
].join('|'));
// 人工確認過、不必補的段落（id 前 8 碼 → 段落開頭）。理由寫在每列註解。
const reviewed = {
  '6af8b7e4': ['下圖為示意', '動能 0 J', '動能 40 J', '動能 100 J'], // 已改寫成數值表
  '6af8c796': ['波峰與波峰重疊'], // 互動元件的即時讀數
  '6afd5396': ['通過原點的直線'], // 章末第 5 題的參考答案，網站題組已改寫得更完整
  '6af95743': ['概念示意', '圖形校正', '數值座標圖', '觀念檢查 3'], // 網站只留正確的那張圖，校正說明不需要；題組標題由 Reader 重畫
  '6b12efad': ['電場線由正電荷出發'], // 正文已改寫成更完整的說法（含孤立負電荷）
  '6afd6e80': ['示意色帶'], // 色帶已改成指示劑表，說明刪除
  '6b12edf6': ['絕對溫度：', '甲的溫度較高', '但乙的粒子數量'], // 內能比較例子已在正文改寫（600 K 與 300 K）
};
function lostTexts(texts, recordText, id = '') {
  const local = norm(recordText);
  const skip = reviewed[id.slice(0, 8)] ?? [];
  return texts
    .filter(value => /[一-鿿]/.test(value) && !skipText.test(value) && !skip.some(head => value.startsWith(head)))
    .map(value => ({ value, key: norm(value.replace(/^(\d+\.|第 ?\d+ ?題[｜|]?)\s*/, '')) }))
    .filter(({ key }) => key.length >= 8 && !local.includes(key.slice(0, 14)))
    .map(({ value }) => value);
}

function recordStrings(record) {
  const strings = [];
  const walk = value => typeof value === 'string' ? strings.push(value)
    : value && typeof value === 'object' && Object.values(value).forEach(walk);
  walk(record);
  return strings.join('\n\n');
}

async function main([captureDir, output]) {
  if (!captureDir || !output) throw new Error('用法：compare-original-layout.cjs 擷取資料夾 報告');
  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const lessons = [];
  try {
    for (const name of fs.readdirSync(captureDir).filter(file => /^[0-9a-f-]{36}\.json$/.test(file)).sort()) {
      const id = name.slice(0, -5);
      const lessonFile = path.join('course-content', `${id}.js`);
      if (!fs.existsSync(lessonFile)) continue;
      const capture = JSON.parse(fs.readFileSync(path.join(captureDir, name), 'utf8'));
      const assistant = capture.messages.find(message => message.id === capture.assistantId);
      const original = await page.evaluate(features, assistant.blocks.map(block => block.html).join(''));
      const record = lessonRecord(lessonFile);
      const local = lessonText(record);
      const localPlain = plain(local);
      const all = norm(recordStrings(record));
      const missingTables = original.tables.filter(table => tableMissing(table, all));
      const localFigures = (local.match(/```(?:svg|lesson-image)|!\[|genui/g) ?? []).length;
      // 卡片：每張卡的開頭文字要出現在網站上，且網站要有卡片版面標記
      // 只有互動讀數的組是互動元件，不算卡片缺失；能否轉換以 tools/apply-original-cards.cjs --check 為準
      const cardSyntax = (local.match(/^```lesson-cards\r?$/gm) ?? []).length;
      const grids = original.grids.map(items => ({
        cards: items.length,
        figures: items.filter(item => item.figure).length,
        first: (items[0].texts[0] ?? '').slice(0, 20),
        lostText: items.flatMap(item => item.texts).filter(value => plain(value).length > 3 && !localPlain.includes(plain(value).slice(0, 12))),
      }));
      lessons.push({
        id,
        tables: { original: original.tables.length, missing: missingTables.map(table => table.head.slice(0, 30)) },
        figures: { original: original.figures, local: localFigures },
        grids: { original: grids.length, local: cardSyntax, detail: grids },
        lostText: lostTexts(original.texts, recordStrings(record), id),
      });
    }
  } finally {
    await browser.close();
  }
  const total = {
    lessons: lessons.length,
    missingTables: lessons.reduce((sum, lesson) => sum + lesson.tables.missing.length, 0),
    figureGap: lessons.reduce((sum, lesson) => sum + Math.max(0, lesson.figures.original - lesson.figures.local), 0),
    grids: lessons.reduce((sum, lesson) => sum + lesson.grids.original, 0),
    gridsWithoutLayout: lessons.reduce((sum, lesson) => sum + Math.max(0, lesson.grids.original - lesson.grids.local), 0),
    lostText: lessons.reduce((sum, lesson) => sum + lesson.lostText.length, 0),
  };
  fs.writeFileSync(output, JSON.stringify({ total, lessons }, null, 2) + '\n');
  console.log(JSON.stringify(total));
}

module.exports = { plain, norm, features, lostTexts, tableMissing };
if (require.main === module) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
