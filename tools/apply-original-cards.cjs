// 依 ChatGPT 原頁擷取，把被壓成一行一段的多欄卡片還原成 Reader 的卡片版面，並補回卡片裡遺失的示意圖。
// 用法：node tools/apply-original-cards.cjs <擷取資料夾> [--write | --check] [--split]
// 只在網站教材找得到卡片全部文字、且順序相符時才改；找不到就列出，不猜。
// 卡片內被當成大標題的「## 標題」改成粗體段落；改過的段落補 annotationAliases，舊註解跟著走。
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');
const { plain, features } = require('./compare-original-layout.cjs');

const fence = name => '```' + name + '\n```';
const wrap = (record, eol) => `document.currentScript.lessonRecord = JSON.parse(${JSON.stringify(JSON.stringify(record))});${eol}`;

function readLesson(file) {
  const raw = fs.readFileSync(file, 'utf8');
  const context = { document: { currentScript: {} } };
  vm.runInNewContext(raw, context);
  const record = context.document.currentScript.lessonRecord;
  const eol = raw.endsWith('\r\n') ? '\r\n' : '\n';
  if (wrap(record, eol) !== raw) throw new Error(`教材檔格式無法原樣寫回：${file}`);
  return { record, eol };
}

// 找卡片每段文字所在的行；回傳 { ok, edits } 或 { ok: false, reason }
function locate(lines, grid, from) {
  const key = value => plain(value.replace(/^#{1,6}\s+/, ''));
  const found = [];
  let cursor = from;
  for (const [card, item] of grid.entries()) {
    for (const part of item.parts) {
      if (part.kind === 'svg') { found.push({ card, part }); continue; }
      const want = plain(part.text);
      if (want.length < 1) continue;
      let at = cursor;
      while (at < lines.length) {
        const have = key(lines[at]);
        if (have && (have === want || have.length > 3 && want.startsWith(have) || want.length > 6 && have.startsWith(want))) break;
        at++;
      }
      // 互動元件的讀數（例如「7 kg」「0°」）是當下狀態，不是教材文字，找不到就略過
      if (at >= lines.length && want.length <= 6) continue;
      if (at >= lines.length) return { ok: false, reason: `找不到「${part.text.slice(0, 20)}」` };
      // 卡片文字應緊鄰：中間只允許空行、圖（```svg、```lesson-image、![）、圖片來源列與獨立公式
      const last = found.findLast(entry => entry.line !== undefined);
      if (last) {
        const between = lines.slice(last.end + 1, at).join('\n')
          .replace(/^```[\s\S]*?^```/gm, '').replace(/^\\\[[\s\S]*?\\\]/gm, '').replace(/^\$\$[\s\S]*?\$\$/gm, '').replace(/^!\[.*$/gm, '')
          .replace(/^\\\(.*\\\)$/gm, '')
          // 原頁卡片裡網路圖片的來源列，屬於同一張卡
          .replace(/^圖片來源：.*$/gm, '')
          .split('\n').filter(line => line.trim());
        if (between.length) return { ok: false, reason: `「${part.text.slice(0, 20)}」前有其他內容：${between[0].slice(0, 20)}` };
      }
      // 一段原文可能被拆成幾行（例如粗體標題與說明），把連續吻合的行都算進來
      let end = at;
      while (end + 1 < lines.length && lines[end + 1].trim() && want.includes(key(lines[end + 1])) && key(lines[end + 1]).length > 1) end++;
      found.push({ card, part, line: at, end });
      cursor = end + 1;
    }
  }
  return { ok: true, found };
}

function rewrite(text, grids, { split = false } = {}) {
  const lines = text.split('\n');
  const report = [];
  const inserts = new Map(); // 行號 → 要插在該行之前的文字
  const replace = new Map();
  let cursor = 0;
  for (const grid of grids) {
    const result = locate(lines, grid, cursor);
    if (!result.ok) { report.push({ cards: grid.length, ok: false, reason: result.reason }); continue; }
    const placed = result.found.filter(entry => entry.line !== undefined);
    // 整組只有互動讀數（滑桿數值等）：那是互動元件，不是卡片
    if (!placed.length) { report.push({ cards: grid.length, ok: true, widget: true, figures: 0 }); continue; }
    const first = placed[0].line;
    // 已轉成卡片的組（前面緊接卡片標記，中間只隔示意圖）不再處理
    const before = lines.slice(Math.max(0, first - 400), first).join('\n');
    if (/```lesson-cards?\n```\s*(?:```svg\n[\s\S]*?\n```\s*)*$/.test(before)) { report.push({ cards: grid.length, ok: true, done: true, figures: 0 }); cursor = placed.at(-1).end + 1; continue; }
    // 網站已有的示意圖若在卡片第一段文字之前或最後一段文字之後，要一起包進卡片
    const figureBefore = line => {
      let at = line - 1;
      while (at >= 0 && !lines[at].trim()) at--;
      if (lines[at] !== '```') return line;
      let open = at - 1;
      while (open >= 0 && !lines[open].startsWith('```')) open--;
      return /^```(?:svg|lesson-image)$/.test(lines[open] ?? '') ? open : line;
    };
    const figureAfter = line => {
      let at = line + 1;
      while (at < lines.length && !lines[at].trim()) at++;
      if (!/^```(?:svg|lesson-image)$/.test(lines[at] ?? '')) return line;
      let close = at + 1;
      while (close < lines.length && lines[close] !== '```') close++;
      return close < lines.length ? close : line;
    };
    const startsWithFigure = item => item.parts[0]?.kind === 'svg';
    const endsWithFigure = item => item.parts.at(-1)?.kind === 'svg';
    const regionStart = startsWithFigure(grid[0]) ? figureBefore(first) : first;
    const last = endsWithFigure(grid.at(-1)) ? figureAfter(placed.at(-1).end) : placed.at(-1).end;
    const region = lines.slice(regionStart, last + 1).join('\n');
    const existingFigures = (region.match(/```(?:svg|lesson-image)|!\[/g) ?? []).length;
    const pending = [];
    const demoted = [];
    const add = (line, value) => pending.push([line, value]);
    let figures = 0;
    for (const [card] of grid.entries()) {
      const entries = result.found.filter(entry => entry.card === card);
      const start = entries.find(entry => entry.line !== undefined);
      if (!start) continue;
      add(existingFigures && startsWithFigure(grid[card]) ? figureBefore(start.line) : start.line, fence(card ? 'lesson-card' : 'lesson-cards'));
      for (const [i, entry] of entries.entries()) {
        if (entry.line !== undefined) {
          if (entry.part.kind === 'title') {
            for (let line = entry.line; line <= entry.end; line++) {
              const heading = /^#{1,6}\s+(.+)$/.exec(lines[line]);
              // 前後補空行：標題改成段落後不可和相鄰的行併成一段
              if (heading) demoted.push([line, `\n${/^\*\*.*\*\*$/.test(heading[1]) ? heading[1] : `**${heading[1]}**`}\n`]);
            }
          }
          continue;
        }
        if (existingFigures || !entry.part.svg) continue;
        // 示意圖插在下一段文字之前；卡片最後一張圖插在卡片結尾
        const next = entries.slice(i + 1).find(item => item.line !== undefined);
        // 原頁是深色主題時根元素帶淺色 color；拿掉讓 currentColor 跟網站的淺色底一致
        const svg = entry.part.svg.trim().replace(/\n\s*\n/g, '\n')
          .replace(/^<svg\b[^>]*>/, tag => tag.replace(/\s(?:style="color:[^"]*"|data-d-component="[^"]*")/g, ''));
        const block = '```svg\n' + (/\sxmlns=/.test(svg.match(/^<svg\b[^>]*>/)?.[0] ?? '') ? svg : svg.replace(/^<svg\b/, '<svg xmlns="http://www.w3.org/2000/svg"')) + '\n```';
        const previous = entries.slice(0, i).findLast(item => item.line !== undefined);
        add(next ? next.line : previous.end + 1, block);
        figures++;
      }
    }
    add(last + 1, fence('lesson-cards-end'));
    // 標記會落在同一段落中間時預設不轉；--split 才拆段，註解由別名跟到拆出的第一段
    const special = /^(?:#{1,6}\s|```|~~~|\\\[|\$\$|(?:[-*+]|\d+[.)])\s|>\s?|\|)/;
    const splits = pending.some(([line]) => line > 0 && line < lines.length && lines[line - 1].trim() && lines[line].trim() &&
      !special.test(lines[line].trimStart()) && !/^(?:#{1,6}\s|```)/.test(lines[line - 1].trimStart()));
    if (splits && !split) { report.push({ cards: grid.length, ok: false, reason: '卡片邊界在段落中間' }); continue; }
    for (const [line, value] of demoted) replace.set(line, value);
    for (const [line, value] of pending) inserts.set(line, [...(inserts.get(line) ?? []), value]);
    report.push({ cards: grid.length, ok: true, figures });
    cursor = last + 1;
  }
  const out = [];
  for (let i = 0; i <= lines.length; i++) {
    for (const value of inserts.get(i) ?? []) out.push('', value, '');
    if (i < lines.length) out.push(replace.get(i) ?? lines[i]);
  }
  return { text: out.join('\n').replace(/\n{3,}/g, '\n\n'), report };
}

// 在 Reader 裡比對新舊區塊，改過的段落產生 annotationAliases
async function aliases(page, message, oldText, newText) {
  return page.evaluate(([id, role, oldText, newText]) => {
    const keys = text => {
      const counts = new Map();
      return markdownBlocks(text).map(block => {
        const print = fingerprint(block.text);
        const n = (counts.get(print) ?? 0) + 1;
        counts.set(print, n);
        return { key: `${id}:${print}:${n}`, n, text: block.text, kind: block.kind };
      });
    };
    const x = keys(oldText), y = keys(newText);
    const L = Array.from({ length: x.length + 1 }, () => new Uint16Array(y.length + 1));
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--)
      L[i][j] = x[i].text === y[j].text ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const pairs = [];
    const lost = [];
    let gx = [], gy = [];
    const compatible = (o, n) => o.n === n.n && (o.kind === n.kind || o.kind === 'heading' && n.kind === 'paragraph');
    const flush = () => {
      const changed = gy.filter(block => block.kind !== 'code');
      if (gx.length === changed.length) gx.forEach((o, k) => {
        const n = changed[k];
        if (compatible(o, n)) pairs.push({ from: o.key, to: n.key, role, previous: o.text, text: n.text });
        else lost.push(o.text.slice(0, 40));
      });
      else {
        // 一段拆成幾段（或幾段併成一段）：舊段落的註解跟到含有它開頭文字的第一個新段落
        const used = new Set();
        const head = value => value.replace(/\s+/g, '').slice(0, 16);
        for (const o of gx) {
          const n = changed.find(item => !used.has(item) && compatible(o, item) &&
            (o.text.replace(/\s+/g, '').includes(head(item.text)) || item.text.replace(/\s+/g, '').includes(head(o.text))));
          if (n) { used.add(n); pairs.push({ from: o.key, to: n.key, role, previous: o.text, text: n.text }); }
          else lost.push(o.text.slice(0, 40));
        }
      }
      gx = []; gy = [];
    };
    let i = 0, j = 0;
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i].text === y[j].text) {
        flush();
        // 文字沒變但出現次序變了：舊註解鍵會指到別段
        if (x[i].n !== y[j].n) lost.push(x[i].text.slice(0, 40));
        i++; j++;
      }
      else if (j >= y.length || (i < x.length && L[i + 1][j] >= L[i][j + 1])) gx.push(x[i++]);
      else gy.push(y[j++]);
    }
    flush();
    // Reader 只認兩端都是第一次出現的別名；其他的搬不過去
    const movable = pair => pair.from === pair.to || /:1$/.test(pair.from) && /:1$/.test(pair.to);
    lost.push(...pairs.filter(pair => !movable(pair)).map(pair => pair.previous.slice(0, 40)));
    return { pairs: pairs.filter(movable), lost };
  }, [String(message.id ?? message.role), message.role, oldText, newText]);
}

// 題組按段數取代正文、作答鍵掛在起點段落：回傳蓋到的內容有變的題組起點
async function quizShifts(page, groups, oldText, newText) {
  return page.evaluate(([groups, oldText, newText]) => {
    const covered = (text, group) => {
      const blocks = markdownBlocks(text);
      const at = blocks.findIndex(block => block.text.trim() === group.start);
      if (at < 0) return null;
      return JSON.stringify([quizLead(blocks, at, group, groups), blocks.slice(at, quizGroupEndIndex(blocks, at, group))
        .filter(block => !cardMarkers.has(block.language)).map(block => block.text)]);
    };
    return groups.filter(group => covered(oldText, group) !== covered(newText, group)).map(group => group.start);
  }, [groups, oldText, newText]);
}

// 新別名併入舊別名：Reader 只認一跳，舊別名若已指向這次被改的段落（A→B，現在 B→C），改成 A→C，
// 並把 B 記進 also：沒看過 B 和看過 B 的學生，註解都跟到 C。Reader 只接受兩端都是第一次出現的段落。
// 段落改過或搬走時，舊註解（annotationAliases）和掛在上面的前導題（leadIns）一起跟到新位置
function followAnchors(record, pairs) {
  if (!pairs.length) return;
  record.annotationAliases = mergeAliases(record.annotationAliases, pairs);
  if (!record.leadIns) return;
  const moved = new Map(pairs.map(pair => [pair.from, pair.to]));
  const next = {};
  for (const [key, entry] of Object.entries(record.leadIns)) {
    const to = moved.get(key) ?? key;
    next[to] = { ...next[to], ...entry };
  }
  record.leadIns = next;
}

function mergeAliases(existing = [], pairs) {
  const result = existing.map(alias => ({ ...alias }));
  for (const pair of pairs) {
    if (pair.from === pair.to || !/:1$/.test(pair.from) || !/:1$/.test(pair.to)) continue;
    const at = result.findIndex(alias => alias.to === pair.from);
    if (at < 0) { result.push(pair); continue; }
    const chained = result[at];
    // 同一個位置只留最新一次；改回舊版時，舊版就是現行版，不必再指
    const steps = [chained, ...(chained.also ?? []), pair]
      .map(step => ({ from: step.from, previous: step.previous ?? step.text }))
      .filter((step, i, all) => step.from !== pair.to && all.findLastIndex(other => other.from === step.from) === i);
    if (!steps.length) { result.splice(at, 1); continue; }
    const [first, ...also] = steps;
    result[at] = { from: first.from, to: pair.to, role: chained.role, previous: first.previous, text: pair.text, ...(also.length && { also }) };
  }
  return result;
}

async function main([captureDir, ...flags]) {
  if (!captureDir) throw new Error('用法：apply-original-cards.cjs 擷取資料夾 [--write]');
  const write = flags.includes('--write');
  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const parser = await browser.newPage();
  await page.goto(pathToFileURL(path.resolve('index.html')).href);
  const summary = { lessons: 0, grids: 0, applied: 0, figures: 0, aliases: 0, lostAnnotations: [], skipped: [] };
  try {
    for (const name of fs.readdirSync(captureDir).filter(file => /^[0-9a-f-]{36}\.json$/.test(file)).sort()) {
      const id = name.slice(0, -5);
      const file = path.join('course-content', `${id}.js`);
      if (!fs.existsSync(file)) continue;
      const capture = JSON.parse(fs.readFileSync(path.join(captureDir, name), 'utf8'));
      const assistant = capture.messages.find(message => message.id === capture.assistantId);
      const { grids } = await parser.evaluate(features, assistant.blocks.map(block => block.html).join(''));
      if (!grids.length) continue;
      const { record, eol } = readLesson(file);
      summary.lessons++;
      summary.grids += grids.length;
      const next = JSON.parse(JSON.stringify(record));
      const message = next.messages.find(item => item.role === 'assistant');
      const before = message.text;
      const eolText = before.includes('\r\n') ? '\r\n' : '\n';
      const { text, report } = rewrite(before.replace(/\r\n/g, '\n'), grids, { split: flags.includes('--split') });
      for (const item of report) {
        if (item.done) summary.done = (summary.done ?? 0) + 1;
      else if (item.widget) summary.widgets = (summary.widgets ?? 0) + 1;
      else if (item.ok) { summary.applied++; summary.figures += item.figures; } else summary.skipped.push(`${id.slice(0, 8)} ${item.reason}`);
      if (process.env.CARDS_DEBUG === id.slice(0, 8)) console.log(JSON.stringify(report), text.slice(0, 0));
      }
      if (text === before.replace(/\r\n/g, '\n')) continue;
      message.text = text.replace(/\n/g, eolText);
      const { pairs, lost } = await aliases(page, message, before, message.text);
      followAnchors(next, pairs);
      summary.aliases += pairs.length;
      const shifted = await quizShifts(page, next.quizGroups ?? [], before, message.text);
      const stuck = [...lost, ...shifted.map(start => `題組範圍改變：${start}`)];
      summary.lostAnnotations.push(...stuck.map(value => `${id.slice(0, 8)} ${value}`));
      // 有註解或作答搬不過去就整篇不寫：回報不等於保住資料
      if (write && !stuck.length) fs.writeFileSync(file, wrap(next, eol));
    }
  } finally {
    await browser.close();
  }
  console.log(JSON.stringify(summary, null, 1));
  // --check：還有能轉成卡片卻沒轉的組就失敗，供提交前稽核
  if (flags.includes('--check') && summary.applied || summary.lostAnnotations.length) process.exitCode = 1;
}

module.exports = { rewrite, readLesson, wrap, aliases, mergeAliases, followAnchors, quizShifts };
if (require.main === module) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
