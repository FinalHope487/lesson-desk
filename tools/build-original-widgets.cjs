// 產生原頁互動元件資料：node tools/build-original-widgets.cjs [--no-quiz] <對話ID前8碼>...
// --check：只列出放得下幾格，不寫任何檔案
// --no-quiz：作答欄壞掉的題目也不嵌（框內作答不保存，嵌題目要使用者同意）
// 讀私有的原頁擷取（.course-batch/original-pages），寫 course-widgets/<對話ID>.js 與索引。
// 只收實驗與檢核清單；測驗沿用網站題組，只有教材裡的作答欄已壞成佔位字的題目照原頁嵌回。取代的每一段文字都出現在元件裡才取代，否則列出來不動。
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '..');
const output = path.join(root, 'course-widgets');

// 匯出時作答欄變成的佔位字：網站上完全不能作答
const brokenInput = /\[輸入欄位提示文字/;

// 比對用：拿掉匯出時留下的元件佔位字，只留中英數字
const sliderNote = text => text.includes('**滑桿**') && text.includes('調整幅度');
// 匯入時補的說明行（「互動模型：以下為初始畫面」「可切換：…」）在元件嵌回後就沒有用處
const placeholder = /^>?\s*互動模型：以下為初始畫面。?$|^可切換(?:項目)?：[^\n]*$|^應用程式原始碼[^\n]*$|<script\b[^]*<\/script>\s*$/;
const norm = text => (sliderNote(text) || placeholder.test(text.trim()) ? [] : text.replace(/<\/?(?:strong|em|sub|sup|br|u)\b[^<>]*>/g, '').replace(/&#?\w+;/g, '').replace(/\[(?:滑桿|按鈕|填答欄位|作答欄位|輸入欄位提示文字)[^\]]*\]|（無法取得目前的值。）/g, '')
  .match(/[\p{Script=Han}\p{Script=Greek}A-Za-z0-9]/gu) || []).join('');

// 教材把元件的圖存成靜態 SVG 段落：比的是圖裡寫的字
const isFigure = text => text.trimStart().startsWith('<svg');
const visible = text => sliderNote(text) || placeholder.test(text.trim()) ? '' : isFigure(text) ? [...text.matchAll(/>([^<>]+)</g)].map(match => match[1]).join(' ') : text;
// 靜態文字常缺目前數值（「質量： kg」），比對時兩邊都不看數字
const letters = text => norm(text).replace(/[0-9]/g, '');

// 測驗沿用網站題組，不嵌：有作答欄位、提到答案或解答，單選前面是問句，或可勾選的選項標 A. B.
// 逐步解析（上一步／下一步）與填數字即時換算的計算器不批改，仍是互動元件
const graded = /提交|送出|批改|作答|得分|核對|檢查答案|確認答案/;
const isStepper = entry => /上一步/.test(entry.text) && !graded.test(entry.text);
const isCalculator = entry => entry.kinds.includes('input') && !entry.kinds.includes('textarea') && /^互動/.test(entry.text) && !graded.test(entry.text);
const isQuiz = entry => !isStepper(entry) && !isCalculator(entry) && (entry.kinds.some(kind => ['input', 'textarea'].includes(kind)) ||
  /提交|送出|批改|作答|得分|答案|解答|解析|提供回饋|理解檢查|單選|多選|選出|下列/.test(entry.text) || ['radio', 'checkbox'].some(kind => entry.kinds.includes(kind)) && /(?:^|\s)A[.．、].*\sB[.．、]/.test(entry.text) || entry.kinds.includes('radio') && /[？?]/.test(entry.text));
const isComponent = entry => entry.kinds.some(kind => ['slider', 'button', 'checkbox', 'select', 'radio', 'app'].includes(kind)) && !isQuiz(entry) || isCalculator(entry);

// 原頁的小程式（app_block）：原始碼在原稿文字裡，依出現順序配回版面程式的呼叫編號
function appsOf(html, code, constants, markdown) {
  const kinds = [...html.matchAll(/data-client-defined-widget="([^"]+)"/g)].map(match => match[1]);
  const calls = [...code.matchAll(/__chatgptClientDefinedWidget",\{"key":"cdw:\d+","invocationId":__dilConstants\["(\d+)"\]/g)].map(match => constants[match[1]]);
  const sources = [...(markdown ?? '').matchAll(/^#+ ([^\n]+)\n+應用程式原始碼[^\n]*\n+```html\n([^]*?)\n```/gm)].map(([, title, source]) => ({ title, html: source }));
  const wanted = kinds.filter(kind => kind === 'app_block').length;
  if (!wanted) return {};
  if (kinds.length !== calls.length || sources.length !== wanted) throw new Error(`原頁有 ${wanted} 個小程式，擷取檔只有 ${sources.length} 份原始碼`);
  let next = 0;
  return Object.fromEntries(kinds.flatMap((kind, i) => kind === 'app_block' ? [[calls[i], sources[next++]]] : []));
}

const shapesIn = svg => (svg.match(/<(?:path|rect|circle|ellipse|line|polygon|polyline)\b/g) || []).length;

// 分欄用的版面標記不是內容：可以一起取代，但一組分欄要整組換掉或完全不碰到
const markerOf = block => block.kind === 'code' && /^lesson-card/.test(block.language ?? '') ? block.language : null;
const keepsLayout = (blocks, range) => {
  let depth = 0;
  for (const i of range) {
    const marker = markerOf(blocks[i]);
    if (!marker) continue;
    if (marker === 'lesson-cards') depth++;
    else if (!depth) return false;
    else if (marker === 'lesson-cards-end') depth--;
  }
  return !depth;
};

// 依序把每一段教材配給包含它的原頁元素
function owners(blocks, entries) {
  const texts = entries.map(entry => norm(entry.text));
  let cursor = 0;
  return blocks.map(block => {
    const text = norm(block.text);
    if (isFigure(block.text) || text.length < 6) return undefined;
    for (let j = cursor; j < Math.min(texts.length, cursor + 40); j++) {
      if (texts[j].includes(text)) return cursor = j;
    }
    return undefined;
  });
}

function place(blocks, entries, { quiz = true } = {}) {
  const owner = owners(blocks, entries);
  const slots = [];
  const skipped = [];
  // 教材有時把元件佔位字和後面的說明黏成同一段：這時連原頁緊接著的說明一起放進元件
  const attempt = (c, extra, floor) => {
    const tail = entries.slice(c, c + extra + 1);
    const entry = { text: tail.map(item => item.text).join(' '), kinds: tail.flatMap(item => item.kinds), picks: tail.map(item => item.at),
      shapes: tail.reduce((sum, item) => sum + (item.shapes ?? 0), 0) };
    const title = entry.text.trim().split(/\s{1,}/).slice(0, 3).join(' ').slice(0, 30) || '互動元件';
    let before = Math.max(owner.findLastIndex(item => item !== undefined && item < c), floor);
    let after = owner.findIndex(item => item !== undefined && item > c + extra);
    if (after < 0) after = blocks.length;
    const text = letters(entry.text);
    const covered = i => !!markerOf(blocks[i]) || (!isFigure(blocks[i].text) || entry.kinds.includes('figure')) &&
      letters(visible(blocks[i].text)).length <= text.length && visible(blocks[i].text).split(isFigure(blocks[i].text) ? />|\s+/ : /\n|\[(?:按鈕|滑桿)[^\]]*\]/).every(part => text.includes(letters(part)));
    // 元件開頭的標籤列字很短，常被配給前一段正文：元件文字以它開頭就一起取代
    while (before > floor && before >= 0 && !markerOf(blocks[before]) && letters(blocks[before].text) && text.startsWith(letters(blocks[before].text))) before--;
    // 兩個定位段落之間，取文字最多的一段「每一段元件裡都有」的連續範圍
    const weight = list => list.reduce((sum, i) => sum + letters(visible(blocks[i].text)).length + 1, 0);
    const runs = [[]];
    for (let i = before + 1; i < after; i++) {
      if (covered(i)) runs.at(-1).push(i);
      else runs.push([]);
    }
    const range = runs.reduce((best, run) => weight(run) > weight(best) ? run : best);
    while (range.length && markerOf(blocks[range.at(-1)]) && !keepsLayout(blocks, range)) range.pop();
    while (range.length && markerOf(blocks[range[0]]) && !keepsLayout(blocks, range)) range.shift();
    if (!keepsLayout(blocks, range)) return { title, reason: '會拆散分欄版面' };
    // 取代掉的靜態圖有多少圖形，元件的圖至少要有六成，否則等於把圖弄丟
    const drawn = range.reduce((sum, i) => sum + (isFigure(blocks[i].text) ? shapesIn(blocks[i].text) : 0), 0);
    if (entry.shapes < drawn * 0.6) return { title, reason: `原頁圖沒有擷取完整（教材的圖 ${drawn} 個圖形，元件 ${entry.shapes} 個）` };
    const start = range[0];
    // 範圍外若還留著元件佔位字，代表只換掉一半
    const left = [];
    for (let i = before + 1; i < after; i++) if (!range.includes(i) && (/\[(?:滑桿|按鈕)[^\]]*\]|\*\*滑桿\*\*|[☐☑]/.test(blocks[i].text) || brokenInput.test(blocks[i].text))) left.push(i);
    if (before < 0 || after - before > 80 || left.length) {
      return { title, reason: left.length ? `會留下一部分佔位內容：${blocks[left[0]].text.slice(0, 40)}` : '找不到唯一位置' };
    }
    // 沒有可取代的段落時，插在下一個定位段落之前
    const index = range.length ? start : after;
    if (index >= blocks.length) return { title, reason: '位置在教材結尾之後' };
    // 下一段開頭又重複元件裡的字，代表說明和後文黏在同一段
    const next = blocks[index + range.length];
    const repeats = range.length && next && letters(visible(next.text)).length >= 10 && text.includes(letters(visible(next.text)).slice(0, 10));
    return { title, picks: entry.picks, index, count: range.length, repeats };
  };
  const hasBrokenInput = blocks.some(block => brokenInput.test(block.text));
  entries.forEach((entry, c) => {
    const brokenQuiz = quiz && hasBrokenInput && entry.kinds.includes('input') && entry.kinds.includes('button');
    if (!isComponent(entry) && !brokenQuiz) return;
    // 連續幾題的作答欄長得一樣：從上一格之後找起，才不會把上一題的欄位算成這題漏掉的
    const floor = brokenQuiz && slots.length ? slots.at(-1).index + slots.at(-1).count - 1 : -1;
    let result = attempt(c, 0, floor);
    for (let extra = 1; (result.reason || result.repeats) && extra <= 4 && entries[c + extra] && !isComponent(entries[c + extra]) && !isQuiz(entries[c + extra]); extra++) {
      const longer = attempt(c, extra, floor);
      if (!longer.reason && (result.reason || longer.count > result.count)) result = longer;
    }
    // 沒換到壞掉的作答欄就不嵌：好的測驗留給網站題組
    if (!result.reason && brokenQuiz && !blocks.slice(result.index, result.index + result.count).some(block => brokenInput.test(block.text))) {
      result = { title: result.title, reason: '對不到壞掉的作答欄' };
    }
    if (result.reason) skipped.push(result);
    else slots.push(result);
  });
  // 相鄰又沒有取代段落的元件併在一格
  const merged = [];
  for (const slot of slots) {
    const last = merged.at(-1);
    if (last && slot.index === last.index + (slot.count ? last.count : 0) && !(slot.count && last.count)) {
      last.pick.push(...slot.picks);
      last.count += slot.count;
    } else if (last && slot.index < last.index + Math.max(last.count, 1)) {
      skipped.push({ title: slot.title, reason: '和前一個元件的位置重疊' });
    } else merged.push({ title: slot.title, pick: [...slot.picks], index: slot.index, count: slot.count });
  }
  return { slots: merged, skipped };
}

async function main(args) {
  const quiz = !args.includes('--no-quiz');
  const check = args.includes('--check');
  const shorts = args.filter(arg => !arg.startsWith('--'));
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  if (!check) fs.mkdirSync(output, { recursive: true });
  const originals = path.join(root, '.course-batch', 'original-pages');
  try {
    const page = await browser.newPage();
    await page.route(/^https?:/, route => route.abort());
    await page.goto(pathToFileURL(path.join(root, 'index.html')).href);
    for (const short of shorts) {
      const file = fs.readdirSync(originals).find(name => name.startsWith(short) && name.endsWith('.json'));
      if (!file) throw new Error(`沒有原頁擷取：${short}`);
      const id = file.slice(0, -5);
      const capture = JSON.parse(fs.readFileSync(path.join(originals, file), 'utf8'));
      const genui = capture.observations.filter(item => item.kind === 'genui');
      if (genui.length !== 1) throw new Error(`${short} 的原頁元件程式不是剛好一份`);
      const html = capture.messages.find(item => item.id === capture.assistantId).blocks.map(block => block.html).join('');
      const apps = appsOf(html, genui[0].code, genui[0].constants, genui[0].fallbackMarkdown);
      const record = { code: genui[0].code, constants: genui[0].constants, ...(Object.keys(apps).length ? { apps } : {}) };
      const { messageId, blocks, keys } = await page.evaluate(async lesson => {
        window.lessonWidgetIndex = {};
        await loadCourseLesson(library.get(lesson));
        const message = library.get(lesson).messages.filter(item => item.role === 'assistant').sort((a, b) => b.text.length - a.text.length)[0];
        const list = markdownBlocks(message.text);
        const counts = new Map();
        return { messageId: message.id, blocks: list.map(block => ({ text: block.text, kind: block.kind, language: block.language })), keys: list.map(block => {
          const print = fingerprint(block.text);
          counts.set(print, (counts.get(print) ?? 0) + 1);
          return `${print}:${counts.get(print)}`;
        }) };
      }, id);
      await page.evaluate(data => {
        const frame = document.createElement('iframe');
        frame.id = 'describe';
        frame.setAttribute('sandbox', 'allow-scripts');
        frame.srcdoc = LessonOriginalWidgets.frameHtml(data, []);
        return new Promise(resolve => { frame.onload = resolve; document.body.append(frame); });
      }, record);
      const frame = await (await page.$('#describe')).contentFrame();
      const { entries, report } = await frame.evaluate(() => ({ entries: window.__describe(), report: window.__report }));
      await page.evaluate(() => document.getElementById('describe').remove());
      if (report.errors.length || Object.keys(report.unknown).length) throw new Error(`${short} 的元件畫不完整：${JSON.stringify(report).slice(0, 300)}`);
      const { slots: placed, skipped } = place(blocks, entries, { quiz });
      // 和可作答題組重疊的格子 Reader 不會畫，留在檔裡只會讓稽核以為少了一格
      const shown = new Set(await page.evaluate(([lesson, slots]) => {
        const doc = library.get(lesson);
        const message = doc.messages.filter(item => item.role === 'assistant').sort((a, b) => b.text.length - a.text.length)[0];
        const plan = new Map(slots.map(slot => [slot.index, { replace: Array(slot.count).fill('') }]));
        settleQuizWidgets(markdownBlocks(message.text), doc.quizGroups, plan);
        return [...plan.keys()];
      }, [id, placed.map(({ index, count }) => ({ index, count }))]));
      const slots = placed.filter(slot => shown.has(slot.index));
      skipped.push(...placed.filter(slot => !shown.has(slot.index)).map(slot => ({ title: slot.title, reason: '已由可作答的題組呈現' })));
      const data = { messageId, ...record, slots: slots.map(slot => ({ title: slot.title, pick: slot.pick,
        after: slot.index ? keys[slot.index - 1] : null, replace: keys.slice(slot.index, slot.index + slot.count) })) };
      const target = path.join(output, `${id}.js`);
      if (check) { /* 只回報 */ }
      else if (slots.length) fs.writeFileSync(target, `document.currentScript.widgetRecord = JSON.parse(${JSON.stringify(JSON.stringify(data))});\n`);
      else fs.rmSync(target, { force: true });
      console.log(short, `元件 ${slots.length} 格（取代 ${slots.reduce((sum, slot) => sum + slot.count, 0)} 段），未放 ${skipped.length}`);
      for (const item of skipped) console.log('  未放：', item.title, '—', item.reason);
    }
  } finally {
    await browser.close();
    // 中途失敗時，索引仍要對得上已經寫出的檔
    if (!check) writeIndex();
  }
}

function writeIndex() {
  const index = {};
  for (const name of fs.readdirSync(output).sort()) {
    if (name === 'index.js') continue;
    const text = fs.readFileSync(path.join(output, name), 'utf8').replace(/\r\n/g, '\n');
    index[name.slice(0, -3)] = createHash('sha256').update(text).digest('hex').slice(0, 12);
  }
  const text = `globalThis.lessonWidgetIndex = ${JSON.stringify(index, null, 2)};\n`;
  fs.writeFileSync(path.join(output, 'index.js'), text);
  // 頁面的版本號跟著索引走，瀏覽器才會換掉快取
  const page = path.join(root, 'index.html');
  const stamp = createHash('sha256').update(text).digest('hex').slice(0, 12);
  fs.writeFileSync(page, fs.readFileSync(page, 'utf8').replace(/(course-widgets\/index\.js\?v=)[0-9a-f]+/g, `$1${stamp}`));
}

// 一篇該嵌幾格元件，稽核用
function slotCount(id) {
  const file = path.join(output, `${id}.js`);
  if (!fs.existsSync(file)) return 0;
  const payload = /JSON\.parse\(("[^]*")\);\s*$/.exec(fs.readFileSync(file, 'utf8'))[1];
  return JSON.parse(JSON.parse(payload)).slots.length;
}

module.exports = { isQuiz, isComponent, place, slotCount, appsOf };
if (require.main === module) main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
