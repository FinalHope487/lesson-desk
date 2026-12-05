// 依修補清單改教材正文，改過的段落自動補 annotationAliases，學生的舊註解跟著走。
// 用法：node tools/patch-lesson-text.cjs <修補清單 JSON> [--write]
// 清單格式：[{ "id": "對話 ID 或前 8 碼", "find": "原文（正文裡必須恰好出現一次）", "replace": "新文字" }]
//   加 "all": true 時 find 全部取代；改用 "pattern": "正規表示式"（多行模式）時一律全部取代，replace 可用 $1
//   id 給 "*" 時套到所有含該文字的教材
//   pattern 加 "drop": true 表示刻意刪掉整塊，被刪區塊上的註解不算對不上
// 不加 --write 只檢查：每筆 find 都唯一、改後沒有註解對不上，才會寫檔。
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { readLesson, wrap, aliases, mergeAliases } = require('./apply-original-cards.cjs');

async function main([listFile, ...flags]) {
  if (!listFile) throw new Error('用法：patch-lesson-text.cjs 修補清單 [--write]');
  const patches = JSON.parse(fs.readFileSync(listFile, 'utf8'));
  const files = fs.readdirSync('course-content').filter(name => name.endsWith('.js'));
  const byLesson = new Map();
  for (const patch of patches) {
    if (patch.id === '*') {
      const test = patch.pattern ? new RegExp(patch.pattern, 'm') : null;
      for (const name of files) {
        const raw = readLesson(path.join('course-content', name)).record.messages
          .filter(item => item.role === 'assistant').map(item => item.text.replace(/\r\n/g, '\n')).join('\n');
        if (test ? test.test(raw) : raw.includes(patch.find)) byLesson.set(name, [...(byLesson.get(name) ?? []), patch]);
      }
      continue;
    }
    const matches = files.filter(name => name.startsWith(patch.id));
    if (matches.length !== 1) throw new Error(`找不到唯一的教材：${patch.id}`);
    byLesson.set(matches[0], [...(byLesson.get(matches[0]) ?? []), patch]);
  }
  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(pathToFileURL(path.resolve('index.html')).href);
  const summary = { lessons: 0, patches: 0, aliases: 0, problems: [] };
  const writes = [];
  try {
    for (const [name, list] of byLesson) {
      const file = path.join('course-content', name);
      const { record, eol } = readLesson(file);
      const next = JSON.parse(JSON.stringify(record));
      const message = next.messages.find(item => item.role === 'assistant');
      const before = message.text;
      const eolText = before.includes('\r\n') ? '\r\n' : '\n';
      let text = before.replace(/\r\n/g, '\n');
      const removed = [];
      for (const { find, pattern, replace, all, drop } of list) {
        // pattern：正規表示式字串（多行模式），一律全部取代；find 加 all 也全部取代，否則必須恰好一次
        if (pattern) {
          const regex = new RegExp(pattern, 'gm');
          const found = text.match(regex) ?? [];
          const count = found.length;
          if (!count) { summary.problems.push(`${name.slice(0, 8)} 找不到：${pattern.slice(0, 30)}`); continue; }
          if (drop) removed.push(...found);
          text = text.replace(regex, replace);
          summary.patches += count;
          continue;
        }
        const count = text.split(find).length - 1;
        if (all ? !count : count !== 1) { summary.problems.push(`${name.slice(0, 8)} 出現 ${count} 次：${find.slice(0, 30)}`); continue; }
        text = all ? text.split(find).join(replace) : text.replace(find, () => replace);
        summary.patches += count;
      }
      message.text = text.replace(/\n/g, eolText);
      if (message.text === before) continue;
      const { pairs, lost } = await aliases(page, message, before, message.text);
      // 標了 drop 的項目是刻意刪掉整塊（例如製作者標籤），那些區塊的註解本來就不保留
      const unexpected = lost.filter(value => !removed.some(span => span.includes(value)));
      summary.dropped = (summary.dropped ?? 0) + lost.length - unexpected.length;
      summary.problems.push(...unexpected.map(value => `${name.slice(0, 8)} 註解會對不上：${value}`));
      if (pairs.length) next.annotationAliases = mergeAliases(next.annotationAliases, pairs);
      summary.aliases += pairs.length;
      summary.lessons++;
      writes.push([file, wrap(next, eol)]);
    }
  } finally {
    await browser.close();
  }
  console.log(JSON.stringify(summary, null, 1));
  if (summary.problems.length) { process.exitCode = 1; return; }
  if (flags.includes('--write')) for (const [file, content] of writes) fs.writeFileSync(file, content);
}

main(process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
