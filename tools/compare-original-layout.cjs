// 比對 ChatGPT 原頁擷取與網站教材的版面元件：表格、示意圖、多欄卡片。
// 用法：node tools/compare-original-layout.cjs <擷取資料夾> <報告 JSON>
// 擷取檔是 tools/capture-course-page.js 的輸出（檔名為對話 ID）。需要 Playwright（只用來解析 HTML）。
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const plain = text => String(text ?? '')
  // HTML 標籤要有標籤名後接空白或 >，否則「K_a<K_b … >」這類不等式會被當成標籤吃掉一大段
  .replace(/\\\(|\\\)|\\\[|\\\]|\$|\*\*|`|<\/?[a-z][a-z0-9-]*(?:\s[^<>]*)?\/?>/gi, '')
  .replace(/[\s|#>*_~\-：:，,。．.、；;（）()「」]/g, '');

function lessonText(file) {
  const context = { document: { currentScript: {} } };
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), context);
  const record = context.document.currentScript.lessonRecord;
  return record.messages.filter(message => message.role === 'assistant').map(message => message.text).join('\n\n');
}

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
      return { rows: rows.length, cols: rows[0]?.children.length ?? 0, head: rows[0] ? text(rows[0]).slice(0, 40) : '' };
    });
  // 只算靜態示意圖：網路搜尋圖片（image）不轉存；同一框裡有按鈕、輸入或滑桿的是互動元件畫面
  const figures = [...root.querySelectorAll('[data-d-component=svg], svg[data-lesson-diagram]')]
    .filter(figure => !figure.parentElement.closest('[data-d-component=svg]'))
    .filter(figure => !figure.closest('[data-d-component=box]')?.querySelector('button, input, [role=slider]')).length;
  return { grids, tables, figures };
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
      const local = lessonText(lessonFile);
      const localPlain = plain(local);
      const localTables = (local.match(/^\|.*\|\s*\n\|(?:\s*:?-+:?\s*\|)+/gm) ?? []).map(plain);
      const missingTables = original.tables.filter(table => {
        const key = plain(table.head).slice(0, 12);
        return !localTables.some(head => head.includes(key));
      });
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
  };
  fs.writeFileSync(output, JSON.stringify({ total, lessons }, null, 2) + '\n');
  console.log(JSON.stringify(total));
}

module.exports = { plain, features };
if (require.main === module) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
