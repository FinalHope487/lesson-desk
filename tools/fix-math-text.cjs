// 修正匯入時壞掉、會在畫面上露出 LaTeX 原文的公式。
// 用法：node tools/fix-math-text.cjs [--write | --check]
// 只改公式、程式碼與 SVG 以外的文字；正文改過的段落補 annotationAliases，題組文字直接改。
// 處理的情況：
//   1. 公式後面緊接 KaTeX 複製出的重複純文字：\(N_A\)NA​ → \(N_A\)
//   2. 少了反斜線的行內公式：(U=\dfrac32NkT) → \(U=\dfrac32NkT\)
//   3. 跨行的 $…$（Reader 的行內公式不跨行）：改成 \[…\]
//   4. 整行只有 LaTeX、沒有公式定界符：F_{\mathrm{net}} = ma → \[F_{\mathrm{net}} = ma\]
//   5. 原頁按鈕留下的「\text{瞭解更多}」獨立行：刪除
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { readLesson, wrap, aliases, mergeAliases } = require('./apply-original-cards.cjs');

// 至少兩個字母的指令才算 LaTeX：集合差 (A\B) 的 \B 是一般文字
const latex = /\\[a-zA-Z]{2,}|[_^]\{/;
const cjk = /[一-鿿]/;
// 公式、程式碼區塊以外的片段才處理；回傳 [{ text, protected }]
// 私用區字元包住的是 ChatGPT 元件資料（圖表 JSON、引用、人名），整段不動
const protectedPattern = /```[\s\S]*?```|[\s\S]*?|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\$\$[\s\S]+?\$\$|(?<![\\$])\$[^$]+?\$(?!\$)/g;

function segments(text) {
  const out = [];
  let end = 0;
  for (const match of text.matchAll(protectedPattern)) {
    out.push({ text: text.slice(end, match.index) }, { text: match[0], protected: true });
    end = match.index + match[0].length;
  }
  out.push({ text: text.slice(end) });
  return out;
}

// 公式攤平後的字元特徵：拿掉指令、括號與上下標記號，只留字母數字與中文
// \max、\log 這類運算子會印出字母，要留下
const signature = value => value.replace(/\\(?:mathrm|text|mathbf|operatorname)\b/g, '')
  .replace(/\\(max|min|log|ln|sin|cos|tan|lim|exp|det)(?![a-zA-Z])/g, '$1').replace(/\\[a-zA-Z]+/g, '')
  .replace(/[^0-9A-Za-zͰ-Ͽ一-鿿]/g, '');

// 1. 公式後緊接的重複純文字（KaTeX 的 HTML 版本被一併複製，常帶零寬空白）
// 分數等版面 KaTeX 攤平後字元順序會變（\frac{a}{a+b} → a+ba），所以比字元的多重集合而不是順序
const bag = value => [...value].sort().join('');
function dropDuplicate(math, after) {
  const want = signature(math.replace(/^\\\(|\\\)$|^\$|\$$/g, ''));
  if (!want) return after;
  // 表格儲存格：公式後到 | 為止的文字整段就是重複時刪掉（允許中間有空白，例如 6.02×1023 mol−1）
  const cell = /^([^|\n]*)\|/.exec(after);
  if (cell && cell[1].trim() && bag(signature(cell[1])) === bag(want)) return ' ' + after.slice(cell[1].length);
  // 一般文字：必須帶零寬空白（KaTeX 複製殘字的特徵），而且緊接在公式後
  let got = '';
  for (let i = 0; i < after.length; i++) {
    if (/[\s|，。、；：]/.test(after[i])) return after;
    got += signature(after[i]);
    if (got.length > want.length) return after;
    if (got.length === want.length) {
      if (bag(got) !== bag(want) || !after.slice(0, i + 2).includes('​')) return after;
      let cut = i + 1;
      while (after[cut] === '​') cut++;
      return after.slice(cut);
    }
  }
  return after;
}

// bareLines：整行 LaTeX 包成獨立公式只用在正文；題組欄位可能整個就是公式（選項、答案），不動
function fixText(text, { bareLines = true } = {}) {
  // 單個 $ 才算：$$…$$ 是獨立公式，不可拆開
  const parts = segments(text.replace(/(?<![$\\])\$(?!\$)((?:[^$\n]*\n)+[^$\n]*)(?<!\$)\$(?!\$)/g, (raw, body) =>
    /\\begin|\\\\/.test(body) && !/\$/.test(body) ? `\n\\[\n${body.trim()}\n\\]\n` : raw));
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (part.protected) {
      if (/^\\\(|^\$[^$]/.test(part.text) && parts[i + 1]) parts[i + 1].text = dropDuplicate(part.text, parts[i + 1].text);
      continue;
    }
    part.text = part.text
      // 5. 按鈕殘字
      .replace(/^\\text\{瞭解更多\}[ \t]*(?:\n[ \t]*(?=\n))?\n?/gm, '')
      // 2. 少了反斜線的行內公式（括號內可再有一層括號）
      .replace(/(?<![\\\w])\(((?:[^()\n]|\([^()\n]*\))*)\)/g, (raw, body) => latex.test(body) ? `\\(${body}\\)` : raw)
      // 4. 整行只有 LaTeX
      .replace(/^([^\n|<>#*`]*)$/gm, line => bareLines && latex.test(line) && !cjk.test(line) && !/\\[().[\]]/.test(line) && line.trim()
        ? `\\[\n${line.trim()}\n\\]` : line);
  }
  return parts.map(part => part.protected ? part.text : part.text.replace(/​/g, '')).join('');
}

async function main(flags) {
  const write = flags.includes('--write');
  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(pathToFileURL(path.resolve('index.html')).href);
  const summary = { lessons: 0, messages: 0, quizStrings: 0, aliases: 0, lostAnnotations: [] };
  try {
    for (const name of fs.readdirSync('course-content').filter(file => file.endsWith('.js')).sort()) {
      const file = path.join('course-content', name);
      const { record, eol } = readLesson(file);
      const next = JSON.parse(JSON.stringify(record));
      let changed = false;
      for (const message of next.messages.filter(item => item.role === 'assistant')) {
        const before = message.text;
        const eolText = before.includes('\r\n') ? '\r\n' : '\n';
        const after = fixText(before.replace(/\r\n/g, '\n')).replace(/\n/g, eolText);
        if (after === before) continue;
        message.text = after;
        const { pairs, lost } = await aliases(page, message, before, after);
        if (pairs.length) next.annotationAliases = mergeAliases(next.annotationAliases, pairs);
        summary.aliases += pairs.length;
        summary.lostAnnotations.push(...lost.map(value => `${name.slice(0, 8)} ${value}`));
        summary.messages++;
        changed = true;
      }
      const walk = holder => {
        for (const [key, value] of Object.entries(holder)) {
          if (typeof value === 'string') {
            const after = fixText(value, { bareLines: false });
            if (after !== value) { holder[key] = after; summary.quizStrings++; changed = true; }
          } else if (value && typeof value === 'object') walk(value);
        }
      };
      if (next.quizGroups) walk(next.quizGroups);
      if (!changed) continue;
      summary.lessons++;
      if (write) fs.writeFileSync(file, wrap(next, eol));
    }
  } finally {
    await browser.close();
  }
  console.log(JSON.stringify(summary, null, 1));
  if (flags.includes('--check') && summary.lessons) process.exitCode = 1;
}

module.exports = { fixText };
if (require.main === module) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
