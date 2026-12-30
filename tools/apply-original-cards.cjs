// 依 ChatGPT 原頁擷取，把被壓成一行一段的多欄卡片還原成 Reader 的卡片版面，並補回卡片裡遺失的示意圖。
// 用法：node tools/apply-original-cards.cjs <擷取資料夾> [--write | --check] [--split]
// 只在網站教材找得到卡片全部文字、且順序相符時才改；找不到就列出，不猜。
// 卡片內被當成大標題的「## 標題」改成粗體段落；改過的段落補 annotationAliases，舊註解跟著走。
// --rows：原頁左右並排的 row／grid（長條圖、步驟清單、流程、數字卡）只在段落之間插版面標記，
// 段落文字不動，註解、前導題、題組起點的錨點都不變；元件位置的鍵跟著重算。
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');
const { createHash } = require('node:crypto');
const { plain, norm, features } = require('./compare-original-layout.cjs');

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
    if (/```lesson-cards?\n(?:[^`\n]+\n)*```\s*(?:```svg\n[\s\S]*?\n```\s*)*$/.test(before)) { report.push({ cards: grid.length, ok: true, done: true, figures: 0 }); cursor = placed.at(-1).end + 1; continue; }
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
async function quizShifts(page, groups, oldText, newText, newGroups = groups) {
  return page.evaluate(([groups, oldText, newText, newGroups]) => {
    const covered = (text, group, all) => {
      const blocks = markdownBlocks(text);
      const at = blocks.findIndex(block => block.text.trim() === group.start);
      if (at < 0) return null;
      // 版面標記不算內容：先蓋到哪裡、題卡放在第幾段，都只數內容段落
      const content = slice => slice.filter(block => !cardMarkers.has(block.language)).map(block => block.text);
      return JSON.stringify([content(blocks.slice(at, at + quizLead(blocks, at, group, all))), content(blocks.slice(at, quizGroupEndIndex(blocks, at, group)))]);
    };
    return groups.filter((group, i) => covered(oldText, group, groups) !== covered(newText, newGroups[i], newGroups)).map(group => group.start);
  }, [groups, oldText, newText, newGroups]);
}

// 題組的 lead、count 是區塊數：範圍裡插了版面標記就跟著加
function moveQuizGroups(groups, before, after, moved) {
  const place = at => after.findIndex(block => block.startLine === moved[before[at].startLine] && block.text === before[at].text);
  return groups.map(group => {
    const start = before.findIndex(block => block.text.trim() === group.start);
    if (start < 0) return group;
    const next = { ...group };
    if (group.lead && before[start + group.lead]) next.lead = place(start + group.lead) - place(start);
    if (group.count && before[start + group.count - 1]) next.count = place(start + group.count - 1) + 1 - place(start);
    return next;
  });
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

// —— 並排版面 ——

const cellKey = value => norm(value) || value.replace(/[\s*$\\()]/g, '');
const isMarker = block => block.kind === 'code' && /^lesson-card/.test(block.language ?? '');
// 並排的兩欄之間常夾著箭頭圖或獨立公式，跟著前一欄走
const attachable = block => block.kind === 'math' || block.kind === 'code' && !isMarker(block);

// 一個原頁列群在教材裡的位置：依序找每一欄的段落。blocks 要帶 visible（學生看得到才需要排版）
function locateFrom(blocks, group, from) {
  let cursor = from;
  let started = false;
  const rows = [];
  for (const row of group) {
    const starts = [];
    for (const cell of row.cells) {
      const found = [];
      for (const text of cell) {
        const want = cellKey(text);
        const limit = started ? Math.min(blocks.length, cursor + 6) : blocks.length;
        let at = cursor;
        while (at < limit && !(blocks[at].kind !== 'code' && cellKey(blocks[at].text) === want)) at++;
        if (at >= limit) continue;
        found.push(at);
        started = true;
        cursor = at + 1;
      }
      if (!found.length) return { reason: started ? `找不到「${cell[0].slice(0, 20)}」` : undefined };
      starts.push(found[0]);
    }
    rows.push({ starts, bar: row.bar });
  }
  const first = rows[0].starts[0];
  const last = cursor - 1;
  const assigned = new Set(rows.flatMap(row => row.starts));
  for (let i = first; i <= last; i++) {
    const block = blocks[i];
    if (isMarker(block) || block.boxed) return { done: true, end: last };
    if (!block.visible && block.kind !== 'code') return { hidden: true, end: last };
    // 欄裡的第二段以後一定是原頁這一欄的文字；其他只能是附著的圖或公式
    if (!assigned.has(i) && !attachable(block) && !group.some(row => row.cells.flat().some(text => cellKey(text) === cellKey(block.text)))) {
      return { reason: `中間夾著其他內容：${block.text.slice(0, 20)}`, end: last };
    }
  }
  return { rows, from: first, to: last };
}

// 第一欄常是「1」這種到處都有的字：對不上就從下一個同樣的段落再試
function locateRows(blocks, group, from) {
  const want = cellKey(group[0].cells[0][0]);
  let failure = {};
  // 同樣的字可能先出現在已排好版的卡片裡（圖卡下面又重列一次標籤）：先找還沒排版的那一處
  let done;
  for (let at = from; at < blocks.length; at++) {
    if (blocks[at].kind === 'code' || cellKey(blocks[at].text) !== want) continue;
    const found = locateFrom(blocks, group, at);
    if (found.rows || found.hidden) return found;
    if (found.done) done ??= found;
    else if (failure.reason === undefined) failure = found;
  }
  return done ?? failure;
}

// 每一列各欄的段數
const sizesOf = (layout, index) => {
  const starts = layout.rows[index].starts;
  const end = layout.rows[index + 1]?.starts[0] ?? layout.to + 1;
  return starts.map((start, i) => (starts[i + 1] ?? end) - start);
};
const columns = layout => Math.max(...layout.rows.map(row => row.starts.length));
// 每一格都有兩段以上：是一張張的卡片，不是表
const symmetric = layout => layout.rows.every((row, i) => row.starts.length > 1 && sizesOf(layout, i).every(size => size > 1));

// 同一群裡欄數不同或長條有無不同的列，分開排（圖例不是長條圖的一列，元素清單不是標題的一列）
function splitRows(layout) {
  const parts = [];
  // 只有一欄、又有好幾段的列是上下排的框，不是表的一列
  const stacked = i => layout.rows[i].starts.length === 1 && sizesOf(layout, i)[0] > 1;
  for (const [i, row] of layout.rows.entries()) {
    const before = layout.rows[i - 1];
    const splits = before && ((before.bar === null) !== (row.bar === null) || stacked(i) || stacked(i - 1) ||
      before.starts.length !== row.starts.length && before.starts.length > 1 && row.starts.length > 1);
    if (!before || splits) parts.push({ from: row.starts[0], rows: [] });
    parts.at(-1).rows.push(row);
  }
  return parts.map((part, i) => ({ ...part, to: (parts[i + 1]?.from ?? layout.to + 1) - 1 }))
    .filter(part => columns(part) > 1);
}

// 決定排法：cards＝各欄一張卡；flow＝一排短詞；rows＝欄對齊的列
function variantOf(blocks, layout) {
  if (symmetric(layout)) return 'cards';
  if (layout.rows.length > 1) return 'rows';
  // 只有一列就不做成表：每欄一張卡，至少兩張
  const sizes = sizesOf(layout, 0);
  if (sizes.every(size => size === 1)) {
    const longest = Math.max(...layout.rows[0].starts.map(at => cellKey(blocks[at].text).length));
    return sizes.length > 2 || longest <= 14 ? 'flow' : 'cards';
  }
  return sizes.length > 2 ? 'cards' : 'flow';
}

// 已經在某組卡片裡的區塊不再排一次（版面不能套版面）
function markBoxed(blocks) {
  let inside = false;
  return blocks.map(block => {
    if (block.language === 'lesson-cards-end') inside = false;
    const boxed = inside;
    if (block.language === 'lesson-cards') inside = true;
    return { ...block, boxed };
  });
}

function planRows(source, groups) {
  const blocks = markBoxed(source);
  const layouts = [];
  const skipped = [];
  let cursor = 0;
  const queue = [...groups];
  while (queue.length) {
    const group = queue.shift();
    const found = locateRows(blocks, group, cursor);
    // 一群裡前幾列早就排成卡片（圖卡下面再列一次標籤）：剩下的列一列一列找
    if (found.done && group.length > 1) {
      queue.unshift(...group.map(row => [row]).filter(([row]) => row.cells.length > 1));
      continue;
    }
    // 只在已排版處找到的不推游標：同樣的字（圖下重列的標籤）可能還在前面沒排版
    if (found.end !== undefined && !found.done) cursor = found.end + 1;
    if (found.reason) skipped.push(found.reason);
    if (!found.rows) continue;
    cursor = found.to + 1;
    layouts.push(...splitRows(found));
  }
  // 原頁一個步驟一個容器：緊鄰且形狀相同的併成一張表
  const merged = [];
  for (const layout of layouts) {
    const before = merged.at(-1);
    if (before && before.to + 1 === layout.from && symmetric(before) === symmetric(layout) && (symmetric(layout) ||
        columns(before) === columns(layout) && columns(layout) > 1 && (before.rows.at(-1).bar === null) === (layout.rows[0].bar === null))) {
      before.rows.push(...layout.rows);
      before.to = layout.to;
    } else merged.push(layout);
  }
  return { layouts: merged.map(layout => ({ ...layout, variant: variantOf(blocks, layout) })), skipped };
}

// 插版面標記。回傳新文字與「舊行號 → 新行號」
function insertLayouts(text, blocks, layouts) {
  const inserts = new Map();
  const add = (line, lines) => inserts.set(line, [...(inserts.get(line) ?? []), lines]);
  const marker = (name, body = []) => ['```' + name, ...body, '```'];
  for (const layout of layouts) {
    let first = true;
    const open = (at, body) => {
      add(blocks[at].startLine, marker(first ? 'lesson-cards' : 'lesson-card', body));
      first = false;
    };
    for (const [i, row] of layout.rows.entries()) {
      if (layout.variant === 'rows') {
        const sizes = sizesOf(layout, i);
        open(row.starts[0], [first && 'rows', sizes.some(size => size > 1) && sizes.join('+'), row.bar !== null && `bar=${row.bar}`].filter(Boolean));
      } else {
        for (const at of row.starts) open(at, first && layout.variant === 'flow' ? ['flow'] : []);
      }
    }
    add(blocks[layout.to].endLine, marker('lesson-cards-end'));
  }
  const lines = text.split('\n');
  const out = [];
  const moved = [];
  for (let i = 0; i <= lines.length; i++) {
    for (const block of inserts.get(i) ?? []) {
      if (out.length && out.at(-1) !== '') out.push('');
      out.push(...block);
      if (i < lines.length && lines[i] !== '') out.push('');
    }
    if (i < lines.length) { moved[i] = out.length; out.push(lines[i]); }
  }
  return { text: out.join('\n'), moved };
}

// 元件用「段落指紋:第幾次」定位。標記本身也是區塊，插了新的就要重算
function moveSlots(slots, before, after, moved, fingerprint) {
  const keys = blocks => {
    const counts = new Map();
    return blocks.map(block => {
      const print = fingerprint(block.text);
      counts.set(print, (counts.get(print) ?? 0) + 1);
      return `${print}:${counts.get(print)}`;
    });
  };
  const oldKeys = keys(before), newKeys = keys(after);
  const place = at => after.findIndex(block => block.startLine === moved[before[at].startLine] && block.text === before[at].text);
  return slots.map(slot => {
    const anchor = slot.after === null ? -1 : oldKeys.indexOf(slot.after);
    if (slot.after !== null && anchor < 0 || slot.replace.some((key, i) => oldKeys[anchor + 1 + i] !== key)) return slot;
    if (!slot.replace.length) return { ...slot, after: anchor < 0 ? null : newKeys[place(anchor)] };
    const start = place(anchor + 1);
    const replace = slot.replace.map((key, i) => {
      if (after[start + i]?.text !== before[anchor + 1 + i].text) throw new Error(`元件取代的段落中間被插了版面標記：${slot.title}`);
      return newKeys[start + i];
    });
    return { ...slot, after: start ? newKeys[start - 1] : null, replace };
  });
}

// Reader 畫完之後每個區塊學生看不看得到
function readView(page, id, messageIndex) {
  return page.evaluate(async ([id, messageIndex]) => {
    await openLesson(library.get(id));
    const message = library.get(id).messages.filter(item => item.role === 'assistant')[messageIndex];
    if (!message) return null;
    const counts = new Map();
    return markdownBlocks(message.text).map(block => {
      const print = fingerprint(block.text);
      counts.set(print, (counts.get(print) ?? 0) + 1);
      const node = document.querySelector(`#body [data-anchor="${message.id ?? message.role}:${print}:${counts.get(print)}"]`);
      return { ...block, key: print, visible: !!node && !node.classList.contains('reading-anchor') && node.getClientRects().length > 0 };
    });
  }, [id, messageIndex]);
}

function writeWidgets(id, record, eol) {
  const file = path.join('course-widgets', `${id}.js`);
  const text = `document.currentScript.widgetRecord = JSON.parse(${JSON.stringify(JSON.stringify(record))});${eol}`;
  fs.writeFileSync(file, text);
  const index = path.join('course-widgets', 'index.js');
  const stamp = createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex').slice(0, 12);
  fs.writeFileSync(index, fs.readFileSync(index, 'utf8').replace(new RegExp(`("${id}": ")[0-9a-f]+`), `$1${stamp}`));
}

function readWidgets(id) {
  const file = path.join('course-widgets', `${id}.js`);
  if (!fs.existsSync(file)) return null;
  const raw = fs.readFileSync(file, 'utf8');
  const context = { document: { currentScript: {} } };
  vm.runInNewContext(raw, context);
  return { record: context.document.currentScript.widgetRecord, eol: raw.endsWith('\r\n') ? '\r\n' : '\n' };
}

async function mainRows(captureDir, write) {
  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const parser = await browser.newPage();
  await page.route(/^https?:/, route => route.abort());
  await page.goto(pathToFileURL(path.resolve('index.html')).href);
  const summary = { lessons: 0, layouts: 0, rows: 0, widgets: 0, changed: [], skipped: [], stuck: [] };
  try {
    for (const name of fs.readdirSync(captureDir).filter(file => /^[0-9a-f-]{36}\.json$/.test(file)).sort()) {
      const id = name.slice(0, -5);
      const file = path.join('course-content', `${id}.js`);
      if (!fs.existsSync(file)) continue;
      const capture = JSON.parse(fs.readFileSync(path.join(captureDir, name), 'utf8'));
      const reply = capture.messages.find(message => message.id === capture.assistantId);
      const { rows } = await parser.evaluate(features, reply.blocks.map(block => block.html).join(''));
      if (!rows.length) continue;
      const view = await readView(page, id, 0);
      const { layouts, skipped } = planRows(view, rows);
      summary.skipped.push(...skipped.map(reason => `${id.slice(0, 8)} ${reason}`));
      if (!layouts.length) continue;
      const { record, eol } = readLesson(file);
      const message = record.messages.find(item => item.role === 'assistant');
      const before = message.text;
      const textEol = before.includes('\r\n') ? '\r\n' : '\n';
      const { text, moved } = insertLayouts(before.replace(/\r\n/g, '\n'), view, layouts);
      message.text = text.replace(/\n/g, textEol);
      const after = await page.evaluate(text => markdownBlocks(text), message.text);
      // 只准多出版面標記：原有區塊一字不差、順序不變
      const content = blocks => JSON.stringify(blocks.filter(block => !isMarker(block)).map(block => [block.kind, block.text]));
      const groups = record.quizGroups && moveQuizGroups(record.quizGroups, view, after, moved);
      const shifted = await quizShifts(page, record.quizGroups ?? [], before, message.text, groups ?? []);
      if (groups) record.quizGroups = groups;
      if (content(view) !== content(after) || shifted.length) {
        summary.stuck.push(`${id.slice(0, 8)} ${shifted.length ? `題組範圍改變：${shifted.join('、')}` : '區塊內容改變'}`);
        continue;
      }
      const widgets = readWidgets(id);
      let slots;
      if (widgets && widgets.record.messageId === message.id) {
        const prints = await page.evaluate(texts => texts.map(fingerprint), [...view, ...after].map(block => block.text));
        const table = new Map([...view, ...after].map((block, i) => [block.text, prints[i]]));
        try { slots = moveSlots(widgets.record.slots, view, after, moved, text => table.get(text)); }
        catch (error) { summary.stuck.push(`${id.slice(0, 8)} ${error.message}`); continue; }
      }
      summary.lessons++;
      summary.changed.push(`${id.slice(0, 8)} ${layouts.map(layout => view[layout.from].text.slice(0, 12)).join('／')}`);
      summary.layouts += layouts.length;
      summary.rows += layouts.reduce((sum, layout) => sum + layout.rows.length, 0);
      if (!write) continue;
      fs.writeFileSync(file, wrap(record, eol));
      if (slots && JSON.stringify(slots) !== JSON.stringify(widgets.record.slots)) {
        summary.widgets++;
        writeWidgets(id, { ...widgets.record, slots }, widgets.eol);
      }
    }
  } finally {
    await browser.close();
  }
  console.log(JSON.stringify(summary, null, 1));
  if (summary.stuck.length) process.exitCode = 1;
}

async function main([captureDir, ...flags]) {
  if (!captureDir) throw new Error('用法：apply-original-cards.cjs 擷取資料夾 [--write]');
  const write = flags.includes('--write');
  if (flags.includes('--rows')) return mainRows(captureDir, write);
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

module.exports = { rewrite, readLesson, wrap, aliases, mergeAliases, followAnchors, quizShifts, planRows, insertLayouts, moveSlots };
if (require.main === module) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
