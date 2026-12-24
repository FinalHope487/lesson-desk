// 從原頁擷取重建教材正文：標題層級、表格位置、分欄、示意圖都取自原頁結構，題組沿用教材既有的（學生作答鍵不變）。
// 用途：匯入時沒照原頁結構轉換、正文走樣的篇目。
// 用法：node tools/rebuild-lesson.cjs <對話ID前8碼>… [--write] [--condensed]
// --condensed：題組是改寫過的濃縮版、已涵蓋整章題目，對不到的原頁題目區不另外處理
// 需要私有擷取檔 .course-batch/original-pages/<對話ID>.json。
// 寫入後接著跑 tools/build-original-widgets.cjs（嵌回互動模型）與 tools/source-parity.cjs（完成判準）。
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { readLesson, wrap, followAnchors } = require('./apply-original-cards.cjs');
const { walk, prepare } = require('./convert-genui-capture.cjs');
const { extract, norm, isQuiz } = require('./source-parity.cjs');

const root = path.resolve(__dirname, '..');
const captures = path.join(root, '.course-batch', 'original-pages');
const slotText = index => `⟦題目區${index}⟧`;
// 內建圖表的資料在原稿的 genui 標記裡，Reader 直接畫得出來；頁面 HTML 只剩座標軸數字
const chartMarks = markdown => [...(markdown ?? '').matchAll(/\uE200genui\uE202[^\uE201]*\uE201/g)].map(match => match[0]).filter(mark => mark.includes('charts_widget'));

// 依空行切塊；程式碼區塊與獨立公式不切開
function split(text) {
  const blocks = [];
  let buffer = [];
  let closing = null;
  const flush = () => { if (buffer.length) blocks.push(buffer.join('\n')); buffer = []; };
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (closing) {
      buffer.push(line);
      if (closing === '```' ? line.trim() === closing : line.includes(closing)) { closing = null; flush(); }
      continue;
    }
    if (line.startsWith('```')) { flush(); buffer.push(line); closing = '```'; continue; }
    if (/^\s*\\\[/.test(line) && !line.includes('\\]')) { flush(); buffer.push(line); closing = '\\]'; continue; }
    if (!line.trim()) { flush(); continue; }
    if (/^#{1,6}\s/.test(line)) { flush(); blocks.push(line); continue; }
    buffer.push(line);
  }
  flush();
  return blocks;
}

const decode = text => text.replace(/<\/?(?:strong|em)>/g, '').replace(/&#(\d+);/g, (_, code) => String.fromCharCode(code))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\\([.)+#>-])/g, '$1');
const headline = block => /^#{1,6}\s+([\s\S]+)$/.exec(block)?.[1];
const keyOf = block => norm(decode(headline(block) ?? block));

// 轉換器用 HTML 標籤與字元編碼避開 Markdown 解析問題；沒有歧義的地方換回教材慣用的寫法
const tidy = block => /^(?:```|\\\[|\uE200)/.test(block) ? block : joinBold(block
  .replace(/<strong>([^<*]+)<\/strong>/g, (_, inner) => `**${inner}**`)
  .replace(/&#42;&#42;([^\n]+?)&#42;&#42;/g, (_, inner) => `**${inner}**`)
  .replace(/&#(95|91|93);/g, (_, code) => String.fromCharCode(code)));

// 原頁的粗體遇到公式或人名連結會斷成好幾截（「**週期 **\(T\)」「**林奈****（1707）**」）。
// 內側有空白的 ** 不算粗體，星號會露出來：把緊鄰的公式收進粗體，再把相連的粗體接起來。
const inlineMath = '\\\\\\((?:(?!\\\\[()])[^\\n])+?\\\\\\)';
function joinBold(block) {
  return block.split('\n').map(line => {
    const parts = line.split('**');
    if (parts.length < 3 || parts.length % 2 === 0) return line;
    if (!parts.some((part, i) => i % 2 ? part !== part.trim() : !part && i > 0 && i < parts.length - 1)) return line;
    for (let i = 1; i < parts.length; i += 2) {
      const after = /\s$/.test(parts[i]) && new RegExp(`^${inlineMath}`).exec(parts[i + 1]);
      if (after) { parts[i] += after[0]; parts[i + 1] = parts[i + 1].slice(after[0].length); }
      const before = /^\s/.test(parts[i]) && new RegExp(`${inlineMath}$`).exec(parts[i - 1]);
      if (before) { parts[i] = before[0] + parts[i]; parts[i - 1] = parts[i - 1].slice(0, before.index); }
    }
    for (let i = 2; i < parts.length - 1; i += 2) if (!parts[i]) { parts.splice(i - 1, 3, parts[i - 1] + parts[i + 1]); i -= 2; }
    return parts.map((part, i) => i % 2 ? part.replace(/^(\s*)([\s\S]*?)(\s*)$/, '$1**$2**$3') : part).join('');
  }).join('\n');
}

// 題卡已經顯示題幹、選項與提示，起點前後就不再重複一份。只看題卡上看得到的文字，不看解析
function dropRepeats(blocks, groups) {
  const out = [...blocks];
  const at = start => out.findIndex(item => (headline(item) ?? item).trim() === start.trim());
  for (const group of groups) {
    const here = at(group.start);
    if (here < 0) continue;
    const asked = norm(decode(JSON.stringify(group.questions.map(({ title, prompt, options, parts }) => [title, prompt, options, parts])).replace(/\\\\/g, '\\').replace(/\\n/g, ' ')));
    const labels = block => [...block.matchAll(/>([^<>]+)<\//g)].map(match => norm(match[1])).filter(Boolean);
    const repeats = block => block.startsWith('```svg') ? labels(block).length > 2 && labels(block).every(label => asked.includes(label)) && /```svg/.test(JSON.stringify(group.questions))
      : !block.startsWith('```') && keyOf(block).length > 3 && asked.includes(keyOf(block).replace(/(?:基礎|中等偏難|中等|進階|挑戰題?|綜合)$/, '').slice(0, 80));
    const others = groups.filter(item => item !== group).map(item => at(item.start)).filter(i => i >= 0);
    const fence = block => !repeats(block) && (/^```|^【|⟦|\uE200/.test(block) || !!headline(block));
    // 難度標籤、「以下哪些正確」之類夾在題目中間的短句跟著題目走
    const reach = (step, limit) => {
      let edge = here;
      for (let i = here + step, gap = 0; i !== limit && gap < 4; i += step) {
        if (repeats(out[i])) { edge = i; gap = 0; } else if (fence(out[i])) break; else if (keyOf(out[i]).length > 3 && !/^\\\[/.test(out[i])) gap++;
      }
      return edge;
    };
    const from = reach(-1, Math.max(-1, ...others.filter(i => i < here)));
    const to = group.until || group.count > 1 ? here : reach(1, Math.min(out.length, ...others.filter(i => i > here)));
    out.splice(from, to - from + 1, out[here]);
  }
  return out;
}

// 原頁的成績面板（「— / 40」「0 / 8」）：網站的題卡自己計分，正文不留空的分數
const score = block => /^\*{0,2}(?:—|0)\s*\/\s*\d+(?:\s*題)?\*{0,2}$/.test(block.trim());
function stripScores(blocks) {
  const out = [];
  for (let i = 0; i < blocks.length; i++) {
    const end = /^```lesson-cards\n/.test(blocks[i]) ? blocks.findIndex((block, k) => k > i && /^```lesson-cards-end/.test(block)) : -1;
    if (end > i && blocks.slice(i, end).some(score)) { i = end; continue; }
    if (score(blocks[i])) { if (/合計|完成度|進度$/.test(out.at(-1) ?? '')) out.pop(); continue; }
    out.push(blocks[i].replace(/\s*｜\s*0\s*\/\s*\d+$/, ''));
  }
  return out.filter((block, i) => !(/(?:評量|測驗)結果\**$/.test(block) && (i + 1 === out.length || /^(?:---|#)|自動/.test(out[i + 1]))));
}

// 題組起點放回對應的題目區。回傳正文區塊、題組與問題清單
// 還不能作答的原頁題目先整題寫成一段，由 tools/original-quiz.cjs --write 換成題組
const unasked = '【原頁題目】';
function placeGroups(blocks, regions, quizGroups, { condensed = false } = {}) {
  const notes = [];
  const starts = new Map(); // 題目區 → 起點文字
  const byHeading = [], loose = [];
  let floor = 0;
  const probesOf = group => group.questions.flatMap(question => [question.prompt, ...(question.options ?? []).map(option => option.label), ...(question.parts ?? []).map(part => part.text), question.title])
    .flatMap(text => String(text ?? '').split('\n')).map(line => norm(decode(line)).slice(0, 20)).filter(key => key.length > 4);
  // 題目文字在某個題組裡出現過，就不是漏掉的題目
  const known = quizGroups.flatMap(probesOf);
  const asked = norm(decode(JSON.stringify(quizGroups.map(group => group.questions)).replace(/\\n/g, ' ')));
  const covered = region => {
    const pieces = Array.from({ length: Math.max(0, region.key.length - 7) }, (_, i) => region.key.slice(i, i + 8));
    return known.some(probe => region.key.includes(probe)) || pieces.filter(piece => asked.includes(piece)).length > pieces.length * 0.3;
  };
  const groups = quizGroups.map(group => {
    const first = norm(group.start.split('\n')[0]);
    const probes = probesOf(group);
    const score = region => probes.filter(probe => region.key.includes(probe)).length + (region.key.includes(first) ? 1 : 0);
    // 起點就是某個題目區的標題：不管題組排在第幾個都放那裡；其餘依原頁順序往後找
    const titled = first.length > 5 ? regions.filter(region => region.key.startsWith(first)) : [];
    const ranked = titled.length === 1 ? { region: titled[0], i: floor, score: 1 }
      : regions.map((region, i) => ({ region, i, score: i >= floor ? score(region) : 0 })).sort((a, b) => b.score - a.score || a.i - b.i)[0];
    const { until, lead, count, ...rest } = group;
    // 題目文字對不上，但起點就是題目區前的標題：靠標題放
    if (!ranked?.score) { const placed = { ...rest, count: 1 }; byHeading.push(placed.start); loose.push(placed); return placed; }
    floor = ranked.i;
    starts.set(ranked.region.index, [...(starts.get(ranked.region.index) ?? []), group.start]);
    return { ...rest, count: 1 };
  });
  // 起點是匯入時留的佔位文字、題目又對不上（公式寫法不同）：只剩一個沒有題組的作答區時就是它
  const unnamed = loose.filter(group => /^\[已補回/.test(group.start));
  const free = regions.filter(region => region.fields && !starts.has(region.index) && !loose.some(group => region.key.startsWith(norm(group.start))));
  if (unnamed.length && unnamed.length === free.length) unnamed.forEach((group, i) => { starts.set(free[i].index, [group.start]); byHeading.splice(byHeading.indexOf(group.start), 1); });
  const out = [];
  for (const block of blocks) {
    const index = /^⟦題目區(\d+)⟧$/.exec(block)?.[1];
    if (index === undefined) { out.push(block); continue; }
    const region = regions.find(item => item.index === Number(index));
    const near = byHeading.findIndex(start => out.slice(-14).some(item => keyOf(item) === norm(start)));
    const here = starts.get(Number(index)) ?? (near >= 0 ? byHeading.splice(near, 1) : undefined);
    if (!here) {
      // 只有「展開參考答案」按鈕的區塊：答案已在題卡裡
      if (region.fields && !condensed && !covered(region)) {
        notes.push(`原頁題目區沒有對應的題組：${region.text.slice(0, 60)}`);
        out.push(`${unasked}${region.text}`);
      }
      continue;
    }
    for (const start of here) {
      // 題目區前的標題就是起點：讓它當題卡位置，不重複一次
      const at = out.findLastIndex(item => keyOf(item) === norm(start));
      // 作答區前面還有別題的標題：這一題留在自己的標題下，不跨過別題
      const crosses = out.slice(at + 1).some(item => quizGroups.some(group => group.start !== start && keyOf(item) === norm(group.start)));
      const sole = at >= 0 && norm(start).length > 5 && blocks.filter(item => keyOf(item) === norm(start)).length === 1;
      // 「1. 題目」直接寫會被當成編號清單，用標題寫法起點才對得上
      const plainStart = /^(?:\d+[.)]|[-*+>#|])\s/.test(start) ? `#### ${start}` : start;
      if (sole && at < out.length - 14 && !region.key.startsWith(norm(start))) out[at] = headline(out[at]) ? `${/^#+/.exec(out[at])[0]} ${start}` : plainStart;
      else if (at >= 0 && at >= out.length - 14 && !start.includes('\n') && here.length === 1 && !crosses && (at < out.length - 1 || quizGroups.find(group => group.start === start)?.lead)) {
        // 標題與題目區之間還有說明，或標題本身要留在正文：題卡放在作答區那一段，前面照常顯示
        out[at] = headline(out[at]) ? `${/^#+/.exec(out[at])[0]} ${start}` : plainStart;
        const slot = `【作答區 ${1 + groups.filter(group => group.slot).length}】`;
        groups.find(group => group.start === start).slot = slot;
        out.push(slot);
      } else if (at >= 0 && at >= out.length - 14 && !start.includes('\n')) {
        out[at] = headline(out[at]) ? `${/^#+/.exec(out[at])[0]} ${start}` : plainStart;
      } else out.push(plainStart);
    }
  }
  // 原頁沒有獨立題目區的題組：標題還在就直接當起點
  for (const start of byHeading) {
    let at = out.findLastIndex(item => keyOf(item) === norm(start));
    // 「**第 1 題｜標題** (中等)」在原頁是標題和難度兩段：起點改用標題那一段
    const bold = /^\*\*[^*]+\*\*(?=\s)/.exec(start)?.[0];
    if (at < 0 && bold && (at = out.findLastIndex(item => keyOf(item) === norm(bold))) >= 0) {
      const group = loose.find(item => item.start === start);
      group.start = headline(out[at]) ?? out[at];
      continue;
    }
    if (at < 0) notes.push(`題組找不到原頁位置：${start.slice(0, 40)}`);
    else out[at] = headline(out[at]) && !start.startsWith('**') ? `${/^#+/.exec(out[at])[0]} ${start}` : start;
  }
  return { blocks: dropRepeats(out, groups), groups, notes };
}

// 之前在網站上刻意改寫過的句子（例如拿掉「你提供的範圍」）：同一句再套用一次
function reapply(blocks, aliases = []) {
  const changes = new Map();
  for (const { previous, text } of aliases) {
    if (!previous || previous === text) continue;
    const from = previous.split('\n'), to = text.split('\n');
    from.forEach((line, i) => {
      if (from.length === to.length && line !== to[i] && norm(line).length >= 6 && norm(line) !== norm(to[i])) changes.set(norm(decode(line)), to[i]);
    });
  }
  const applied = [];
  const next = blocks.map(block => {
    const change = !/^(?:```|\\\[|\|)/.test(block) && changes.get(keyOf(block));
    if (!change) return block;
    applied.push(change);
    return headline(block) ? `${/^#+/.exec(block)[0]} ${change.replace(/^#+\s+/, '')}` : change;
  });
  return { blocks: next, applied };
}

// 圖片沿用教材已收錄的來源（本機副本或核可的網址），用替代文字對應
const altKey = alt => norm(decode(decode(alt)));
function reuseImages(blocks, oldText) {
  const known = new Map();
  const add = (alt, item) => known.set(altKey(alt), [...(known.get(altKey(alt)) ?? []), item]);
  // 替代文字裡的直線會把圖片表格切壞
  for (const [, alt, src] of oldText.matchAll(/!\[([^\]\n]*)\]\((<[^>\n]*>|[^)\s]*)\)/g)) add(alt, { inline: `![${alt.replace(/\|/g, '｜')}](${src})` });
  for (const [block, json] of oldText.matchAll(/```lesson-image\n([^\n]*)\n```/g)) {
    const { src, alt } = JSON.parse(json);
    add(alt, { block, inline: `![${alt.replace(/[|\[\]]/g, c => ({ '|': '｜', '[': '［', ']': '］' })[c])}](${src})` });
  }
  const missing = [];
  const picture = /!\[([^\]\n]*)\]\((?:<[^>\n]*>|[^)\s]*)\)/g;
  const next = blocks.map(block => {
    if (block.startsWith('```')) return block;
    const alone = block.replace(picture, '').trim() === '';
    return block.replace(picture, (whole, alt) => {
      const list = known.get(altKey(alt));
      if (!list?.length) { missing.push(alt); return whole; }
      const item = list.length > 1 ? list.shift() : list[0];
      return alone && item.block || item.inline;
    });
  });
  return { blocks: next, missing };
}

// 舊段落的註解跟到新段落：文字相同優先，其次是包含關係
function linkAliases(before, after, prefix) {
  const seen = new Set();
  const targets = new Map();
  for (const block of after) if (block.n === 1) for (const line of [block.text, ...block.text.split('\n')]) { const key = norm(decode(line)); if (key.length > 1 && !targets.has(key)) targets.set(key, block); }
  const pairs = [], lost = [];
  for (const block of before) {
    if (after.some(item => item.key === block.key)) continue;
    const key = norm(decode(block.text));
    if (!key) continue;
    const head = norm(decode(block.text.split('\n').find(line => norm(line).length > 5) ?? block.text));
    const target = block.n === 1 && (targets.get(key) ?? targets.get(head) ?? (head.length > 9 ? after.find(item => item.n === 1 && norm(decode(item.text)).includes(head.slice(0, 40))) : undefined));
    if (!target || seen.has(target.key) || before.some(item => item.key === target.key) || block.kind === 'code' || target.kind === 'code') { lost.push(block.text.slice(0, 40)); continue; }
    seen.add(target.key);
    pairs.push({ from: `${prefix}:${block.key}`, to: `${prefix}:${target.key}`, role: 'assistant', previous: block.text, text: target.text });
  }
  return { pairs, lost };
}

async function main(args) {
  const write = args.includes('--write');
  const shorts = args.filter(arg => !arg.startsWith('--'));
  if (!shorts.length) throw new Error('用法：rebuild-lesson.cjs 對話ID前8碼… [--write]');
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  let failed = false;
  try {
    const page = await browser.newPage();
    await page.route(/^https?:/, route => route.abort());
    await page.goto(pathToFileURL(path.join(root, 'index.html')).href);
    await page.addScriptTag({ content: `window.__extract = ${extract.toString()}; window.__prepare = ${prepare.toString()};` });
    for (const short of shorts) {
      const name = fs.readdirSync(captures).find(file => file.startsWith(short));
      if (!name) throw new Error(`沒有原頁擷取：${short}`);
      const capture = JSON.parse(fs.readFileSync(path.join(captures, name), 'utf8'));
      const source = capture.messages.find(message => message.id === capture.assistantId).blocks.map(block => block.html).join('');
      const { items } = await page.evaluate(async html => {
        window.__doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
        return __extract(window.__doc.body, false, true);
      }, source);
      const regions = items.flatMap((item, index) => item.y === 'region' && isQuiz(item) ? [{ index, text: item.text, key: norm(item.text), fields: item.kinds.some(kind => !['button', 'pressable'].includes(kind)) }] : []);
      const { html, charts, builtins } = await page.evaluate(list => {
        const doc = window.__doc;
        for (const { index, slot } of list) {
          const paragraph = doc.createElement('p');
          paragraph.setAttribute('data-d-component', 'text');
          paragraph.textContent = slot;
          doc.querySelector(`[data-parity-region="${index}"]`).replaceWith(paragraph);
        }
        const found = __prepare(doc.body);
        return { html: doc.body.innerHTML, ...found };
      }, regions.map(({ index }) => ({ index, slot: slotText(index) })));
      const { markdown } = await page.evaluate(walk, { html, images: {}, quizzes: [], stages: [], proxied: [], cards: true });

      const file = path.join(root, 'course-content', name.replace(/\.json$/, '.js'));
      const { record, eol } = readLesson(file);
      const message = record.messages.find(item => item.role === 'assistant');
      const before = message.text;
      // 沒擷取到原稿時，教材裡既有的圖表資料也能用
      const marks = [capture.observations.find(item => item.kind === 'genui')?.fallbackMarkdown, before].map(chartMarks).find(list => list.length === charts);
      if (charts && !marks) throw new Error(`${short} 的圖表 ${charts} 張，找不到對應的圖表資料`);
      const boundIn = text => page.evaluate(async ({ id, messageId, text }) => {
        const blocks = markdownBlocks(text);
        const doc = await loadCourseLesson(library.get(id)) ?? library.get(id);
        return [...LessonLegacyWidgets.planMessage(doc, { ...doc.messages.find(item => item.id === messageId), text }, blocks).keys()].map(index => blocks[index].text);
      }, { id: record.conversationId, messageId: message.id, text });
      // 已經綁好的內建教學元件沿用原來那一段文字，註解與綁定都不用改
      const already = (await boundIn(before)).filter(text => !/^【互動圖/.test(text));
      const builtinText = n => already.length === builtins ? already[n - 1] : `【互動圖 ${n}】`;
      let blocks = split(markdown).map(block => { const index = /^⟦圖表(\d+)⟧$/.exec(block)?.[1]; return index === undefined ? block.replace(/^⟦互動圖(\d+)⟧$/, (_, n) => builtinText(+n + 1)) : marks[index]; }).map(tidy).filter(block => !/^>? ?互動模型：以下為初始畫面|^可切換(?:項目)?：/.test(block));
      blocks = stripScores(blocks);
      if (/^#\s/.test(blocks[0] ?? '')) blocks.shift(); // 網站另有標題
      const placed = placeGroups(blocks, regions, record.quizGroups ?? [], { condensed: args.includes('--condensed') });
      const reworded = reapply(placed.blocks, record.annotationAliases);
      const pictured = reuseImages(reworded.blocks, before);
      message.text = pictured.blocks.join('\n\n');
      if (record.quizGroups) record.quizGroups = placed.groups;
      const [old, now] = await page.evaluate(texts => texts.map(text => {
        const counts = new Map();
        return markdownBlocks(text).map(block => {
          const print = fingerprint(block.text), n = (counts.get(print) ?? 0) + 1;
          counts.set(print, n);
          return { key: `${print}:${n}`, n, text: block.text, kind: block.kind };
        });
      }), [before, message.text]);
      for (const group of placed.groups) {
        if (!group.slot) continue;
        const from = now.findIndex(block => block.text.trim() === group.start.trim()), to = now.findIndex(block => block.text.trim() === group.slot);
        delete group.slot;
        if (from < 0 || to <= from) throw new Error(`${short} 的作答區放不回去：${group.start.slice(0, 40)}`);
        Object.assign(group, { lead: to - from, count: to - from + 1 });
      }
      const { pairs, lost } = linkAliases(old, now, message.id);
      followAnchors(record, pairs);
      // 每個題組起點都要是獨立一段，題卡才放得進去
      const missing = placed.groups.filter(group => !now.some(block => block.text.trim() === group.start.trim()));
      const bound = await boundIn(message.text);
      const unbound = Array.from({ length: builtins }, (_, i) => builtinText(i + 1)).filter(text => !bound.includes(text));
      const notes = [...unbound.map(text => `內建教學元件還沒有網站版本：${text}`), ...placed.notes, ...missing.map(group => `題組起點不是獨立段落：${group.start.slice(0, 40)}`), ...pictured.missing.map(alt => `教材沒收錄這張圖：${alt.slice(0, 40)}`)];
      console.log(short, `${before.length} → ${message.text.length} 字，題組 ${placed.groups.length}，重套改寫 ${reworded.applied.length}，註解別名 ${pairs.length}，沒有對應新段落的舊段落 ${lost.length}`);
      for (const note of notes) console.log('  ', note);
      if (args.includes('--verbose')) for (const text of lost) console.log('   舊段落：', JSON.stringify(text));
      if (notes.length) failed = true;
      if (write) fs.writeFileSync(file, wrap(record, eol));
    }
  } finally {
    await browser.close();
  }
  if (failed) process.exitCode = 1;
}

module.exports = { split, stripScores, dropRepeats, placeGroups, reapply, reuseImages, linkAliases, tidy, joinBold };
if (require.main === module) main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
