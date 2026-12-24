// 修「表格被壓扁成一格一段」的擷取殘影。只修這一種。
// 原始形狀：同一列的格子之間隔一行 Tab，換列只有空行。
//   緊接在同內容 Markdown 表格後面 → 刪掉重印；前面沒有表格 → 還原成 Markdown 表格。
// 夾在中間的程式區塊（示意圖）保留，移到表格之後。
// 用法：node tools/fix-flat-tables.cjs <教材 ID 或前 8 碼>... [--write]
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { readLesson, wrap, aliases, followAnchors } = require('./apply-original-cards.cjs');

const isBlank = line => !line.trim();
const isSeparator = line => line.includes('\t') && !line.trim();
// 數字格常被誤標成標題（### 2），在表格裡仍是一格
const cellText = line => line.trim().replace(/^#{1,6}\s+(?=-?\d[\d.,]*$)/, '');
const isCell = line => !isBlank(line) && !/^(#|\||```|\\\[|\\\]|\$\$|\[)/.test(cellText(line));
const plain = value => value.replace(/\\\(|\\\)|\*\*|[\\()\s]/g, '');

function nextContent(lines, from) {
  let at = from;
  while (at < lines.length && isBlank(lines[at]) && !isSeparator(lines[at])) at++;
  return at;
}

function fenceEnd(lines, at) {
  let end = at + 1;
  while (end < lines.length && !lines[end].startsWith('```')) end++;
  return end + 1;
}

// 往後找下一個有內容的行；途中的程式區塊收進 fences
function skipTo(lines, from, fences) {
  let at = nextContent(lines, from);
  while (lines[at]?.startsWith('```')) {
    const stop = fenceEnd(lines, at);
    fences.push(lines.slice(at, stop));
    at = nextContent(lines, stop);
  }
  return at;
}

// 從 at 起讀一段壓扁的表格；不是的話回傳 null。欄數一變就是下一張表
function readGrid(lines, at) {
  const rows = [];
  const fences = [];
  let end = at;
  for (let cursor = at; ;) {
    const found = [];
    const start = rows.length ? skipTo(lines, cursor, found) : cursor;
    if (start >= lines.length || !isCell(lines[start])) break;
    const row = lines[start].trim().split('\t').map(cellText);
    let after = start + 1;
    for (;;) {
      const inside = [];
      const mark = skipTo(lines, after, inside);
      const line = lines[mark] ?? '';
      if (isSeparator(line)) {
        const value = skipTo(lines, mark + 1, inside);
        if (value >= lines.length || !isCell(lines[value])) break;
        row.push(cellText(lines[value]));
        after = value + 1;
      } else if (line.startsWith('\t') && isCell(line)) {
        row.push(cellText(line));
        after = mark + 1;
      } else break;
      found.push(...inside);
    }
    if (row.length < 2 || (rows.length >= 2 && row.length !== rows[0].length)) break;
    rows.push(row);
    fences.push(...found);
    cursor = end = after;
  }
  return rows.length ? { rows, fences, end } : null;
}

// at 之前 30 行內各張 Markdown 表格的內容
function tablesBefore(lines, at) {
  const tables = [];
  let current = [];
  for (const line of [...lines.slice(Math.max(0, at - 60), at), '']) {
    if (line.startsWith('|')) current.push(line);
    else if (current.length) {
      tables.push(current.filter(row => !/^\|[\s:|-]+$/.test(row))
        .flatMap(row => row.trim().replace(/^\||\|$/g, '').split('|'))
        .map(plain).filter(Boolean));
      current = [];
    }
  }
  return tables;
}

function fixFlatTables(source) {
  const lines = source.split('\n');
  const out = [];
  const removed = [];
  const report = [];
  for (let at = 0; at < lines.length;) {
    if (lines[at].startsWith('```')) {
      const stop = fenceEnd(lines, at);
      out.push(...lines.slice(at, stop));
      at = stop;
      continue;
    }
    const grid = isCell(lines[at]) ? readGrid(lines, at) : null;
    if (!grid) { out.push(lines[at++]); continue; }
    const { rows, fences, end } = grid;
    const cells = rows.flat().map(plain).filter(Boolean).join('\n');
    const echo = tablesBefore(lines, at).some(table => table.join('\n') === cells);
    const even = rows.length >= 2 && rows.every(row => row.length === rows[0].length)
      && !rows.flat().some(cell => cell.includes('|'));
    if (!echo && !even) {
      report.push({ line: at + 1, ok: false, rows: rows.map(row => row.length), first: rows[0].join(' / ') });
      out.push(...lines.slice(at, end));
      at = end;
      continue;
    }
    report.push({ line: at + 1, ok: true, kind: echo ? 'echo' : 'table', rows: rows.length });
    removed.push(...rows.flat());
    if (!echo) {
      const draw = row => `| ${row.join(' | ')} |`;
      if (out.length && !isBlank(out[out.length - 1])) out.push('');
      out.push(draw(rows[0]), draw(rows[0].map(() => '---')), ...rows.slice(1).map(draw), '');
    }
    for (const fence of fences) out.push(...fence, '');
    at = end;
    while (at < lines.length && isBlank(lines[at]) && out.length && isBlank(out[out.length - 1])) at++;
  }
  return { text: out.join('\n'), removed, report };
}

// 題組裡的格子併掉後區塊變少：把用 count 界定的題組改數目，讓題組仍停在原本的下一段之前。
// 回傳調整後的題組，以及仍對不上的題組起點
function fitGroups(page, groups, oldText, newText) {
  return page.evaluate(([groups, oldText, newText]) => {
    const locate = (text, group) => {
      const blocks = markdownBlocks(text);
      const at = blocks.findIndex(block => block.text.trim() === group.start);
      return { blocks, at, end: at < 0 ? -1 : quizGroupEndIndex(blocks, at, group) };
    };
    const edge = (state, group, all) => state.at < 0 ? null
      : JSON.stringify([quizLead(state.blocks, state.at, group, all), state.blocks[state.end]?.text]);
    const problems = [];
    const fitted = groups.map(group => {
      const before = locate(oldText, group);
      let next = group;
      if (before.at >= 0 && group.count) {
        const after = locate(newText, group);
        const target = before.blocks[before.end]?.text;
        const end = after.blocks.findIndex((block, index) => index > after.at && block.text === target);
        if (after.at >= 0 && end > after.at && end - after.at !== group.count) next = { ...group, count: end - after.at };
      }
      if (edge(before, group, groups) !== edge(locate(newText, next), next, groups)) problems.push(group.start);
      return next;
    });
    return { fitted, problems };
  }, [groups, oldText, newText]);
}

async function main(args) {
  const write = args.includes('--write');
  const ids = args.filter(value => !value.startsWith('--'));
  if (!ids.length) throw new Error('用法：fix-flat-tables.cjs 教材ID... [--write]');
  const files = fs.readdirSync('course-content').filter(name => name.endsWith('.js'));
  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(pathToFileURL(path.resolve('index.html')).href);
  const writes = [];
  const problems = [];
  try {
    for (const id of ids) {
      const matches = files.filter(name => name.startsWith(id));
      if (matches.length !== 1) throw new Error(`找不到唯一的教材：${id}`);
      const file = path.join('course-content', matches[0]);
      const { record, eol } = readLesson(file);
      const message = record.messages.find(item => item.role === 'assistant');
      const before = message.text;
      const textEol = before.includes('\r\n') ? '\r\n' : '\n';
      const result = fixFlatTables(before.replace(/\r\n/g, '\n'));
      message.text = result.text.replace(/\n/g, textEol);
      const short = matches[0].slice(0, 8);
      const done = result.report.filter(item => item.ok);
      console.log(short, `重印 ${done.filter(item => item.kind === 'echo').length}，還原 ${done.filter(item => item.kind === 'table').length}`);
      problems.push(...result.report.filter(item => !item.ok).map(item => `${short} 第 ${item.line} 行列欄不齊：${item.first.slice(0, 40)} ${item.rows}`));
      if (message.text === before) continue;
      const { pairs, lost } = await aliases(page, message, before, message.text);
      // 被併掉的格子段落本來就不保留註解
      problems.push(...lost.filter(value => !result.removed.some(cell => value.includes(cell) || cell.includes(value)))
        .map(value => `${short} 註解會對不上：${value.slice(0, 60)}`));
      if (record.quizGroups) {
        const { fitted, problems: shifted } = await fitGroups(page, record.quizGroups, before, message.text);
        record.quizGroups = fitted;
        problems.push(...shifted.map(start => `${short} 題組邊界改變：${start}`));
      }
      followAnchors(record, pairs);
      writes.push([file, wrap(record, eol)]);
    }
  } finally {
    await browser.close();
  }
  problems.forEach(problem => console.log(problem));
  if (problems.length) { process.exitCode = 1; return; }
  if (write) for (const [file, content] of writes) fs.writeFileSync(file, content);
}

module.exports = { fixFlatTables, fitGroups };
if (require.main === module) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
