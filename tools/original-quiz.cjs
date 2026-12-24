// 從原頁程式取出選擇題與答案：把題目畫出來，逐一作答並送出，看原頁自己怎麼批改。答案不靠人工推導。
// 用法：node tools/original-quiz.cjs <對話ID前8碼>… [--missing] [--write] [--extra=題目.json]
// --write：把還不能作答的題目換成題組寫回教材。教材裡的靜態題目文字、或重建工具留下的「【原頁題目】」段落會被取代。
// --extra：填空、申論等這裡取不出來的題目，格式 { "<前8碼>": [{ "match": "題目區開頭文字", "questions": [題組題目] }] }
// --missing：只列出網站上還不能作答的題目。輸出 JSON，每筆是網站題組可直接使用的一題，另附 entry（題目所在區塊的全文）供安排起點。
// 判不出唯一正解的題目 answers 為 null 並附上原頁回饋，由人判讀，不猜。
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { norm } = require('./source-parity.cjs');
const { literalArrays, question: fromData } = require('./convert-genui-capture.cjs');
const { readLesson, wrap, followAnchors } = require('./apply-original-cards.cjs');
const { split, linkAliases } = require('./rebuild-lesson.cjs');

const root = path.resolve(__dirname, '..');

// 在元件框裡執行：公式讀回 TeX，不讀排版後的字
function frameTools() {
  const text = node => {
    if (node.nodeType === 3) return node.textContent;
    if (node.nodeType !== 1 || node.localName === 'svg') return '';
    if (node.__math) return node.__math.startsWith('true') ? `\n\\[${node.__math.slice(4)}\\]\n` : `\\(${node.__math.slice(5)}\\)`;
    if (node.localName === 'table') {
      const rows = [...node.querySelectorAll('tr')].map(row => `| ${[...row.children].map(cell => text(cell).replace(/\s+/g, ' ').trim()).join(' | ')} |`);
      return `\n${[rows[0], `|${' --- |'.repeat(node.querySelector('tr').children.length)}`, ...rows.slice(1)].join('\n')}\n`;
    }
    const inner = [...node.childNodes].map(text).join('');
    return ['div', 'p', 'h2', 'h3', 'h4', 'li', 'tr', 'label', 'button'].includes(node.localName) ? `\n${inner}\n` : inner;
  };
  const clean = value => value.split('\n').map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const groups = () => {
    const app = document.getElementById('app');
    const radios = [...app.querySelectorAll('[role=radiogroup]')].map(box => ({ multiple: false, box, inputs: [...box.querySelectorAll('input')] }));
    const checks = new Map();
    for (const input of app.querySelectorAll('input[type=checkbox]')) {
      const box = input.closest('label').parentElement;
      checks.set(box, [...(checks.get(box) ?? []), input]);
    }
    return [...radios, ...[...checks].map(([box, inputs]) => ({ multiple: true, box, inputs }))]
      .filter(group => group.inputs.length > 1)
      .sort((a, b) => a.inputs[0].compareDocumentPosition(b.inputs[0]) & 4 ? -1 : 1); // 複選題的外框可能包住前一題，要看選項的位置
  };
  // 一題的範圍：只含這一組選項的最大容器
  const scopeOf = group => {
    let scope = group.box;
    const others = groups().filter(item => item.box !== group.box).map(item => item.box);
    while (scope.parentElement.id !== 'app' && !others.some(box => scope.parentElement.contains(box))) scope = scope.parentElement;
    return scope;
  };
  window.__quiz = {
    read: () => groups().map(group => {
      const scope = scopeOf(group), within = groups().filter(item => scope.contains(item.box));
      const lines = clean(text(scope)), first = clean(text(group.inputs[0].closest('label')))[0];
      // 題幹是第一個選項之前的文字；有些原頁把題幹和選項放在同一層
      return { at: within.findIndex(item => item.box === group.box), of: within.length, multiple: group.multiple, options: group.inputs.map(input => clean(text(input.closest('label'))).join(' ')), lines, before: lines.slice(0, Math.max(0, lines.indexOf(first))) };
    }),
    entry: () => clean(text(document.getElementById('app'))),
    answer: async picks => {
      const tick = () => new Promise(resolve => setTimeout(resolve, 0));
      const count = groups().length;
      for (let i = 0; i < count; i++) for (const at of picks[i] ?? []) { groups()[i].inputs[at].click(); await tick(); }
      for (let round = 0; round < 2; round++) {
        for (const button of [...document.querySelectorAll('#app button')].filter(item => !item.disabled && /提交|送出|確認|檢查|批改|核對|查看|顯示|答案|解析/.test(item.textContent) && !/重|清除|隱藏|收起/.test(item.textContent))) { button.click(); await tick(); }
      }
      return groups().map(group => clean(text(scopeOf(group))));
    },
  };
}

const RIGHT = /正確|答對|✓|很好/;
const WRONG = /不正確|未完全正確|不完全正確|尚未正確|錯誤|答錯|不對|再(?:想|檢查|試|看)|尚需|✗|未答對|有誤/;
// 原頁直接寫出答案時以它為準：「正確答案為 C」「答案：A、C」「正確答案：向右移動」
function stated(lines, options = []) {
  for (const line of lines) {
    const letters = /(?:答案|正解|正確選項)[^A-Za-z\u4e00-\u9fff]*(?:為|是)?[^A-Za-z\u4e00-\u9fff]*([A-H](?:\s*[、,，和及]\s*[A-H])*)(?![A-Za-z])/.exec(line);
    if (letters) return [...letters[1].matchAll(/[A-H]/g)].map(item => item[0]);
    const words = /(?:正確答案|正解)(?:為|是|：|:)\s*(.+)$/.exec(line)?.[1];
    const at = words ? options.findIndex(option => norm(option) && norm(words).startsWith(norm(option))) : -1;
    if (at >= 0) return [String.fromCharCode(65 + at)];
  }
  return null;
}
// 原頁回饋裡只剩批改字樣的行不是解析
const VERDICT = /^[✓✗\s]*(?:回答|答案)?(?:答對了|答錯了|正確|錯誤|需要再確認|尚未完全答對)?[，。！!.\s・]*(?:(?:正確)?(?:答案|正解|選項)(?:為|是)?[：:\s]*[A-H](?:[、,，\s]*[A-H])*|[A-H])?[。.]?$|^下一題|^上一題/;

function subsets(size) {
  const out = [];
  for (let mask = 1; mask < 2 ** size; mask++) out.push(Array.from({ length: size }, (_, i) => i).filter(i => mask & (1 << i)));
  return out;
}

async function lessonQuiz(page, short) {
  const captures = path.join(root, '.course-batch', 'original-pages');
  const file = fs.readdirSync(captures).find(name => name.startsWith(short));
  if (!file) throw new Error(`沒有原頁擷取：${short}`);
  const genui = JSON.parse(fs.readFileSync(path.join(captures, file), 'utf8')).observations.find(item => item.kind === 'genui');
  if (!genui) throw new Error(`${short} 沒有原頁程式`);
  const record = { code: genui.code, constants: genui.constants };
  // 題目若寫成資料陣列，題幹、答案與解析都以資料為準
  const bank = Object.values(literalArrays(genui.code, genui.constants)).flat().flatMap(item => {
    try { const made = item && typeof item === 'object' && fromData(item, ''); return made?.type === 'choice' ? [made] : []; } catch { return []; }
  });
  const optionKey = options => options.map(option => norm(String(option.label ?? option).replace(/^[（(]?[A-H][.．、)）]\s*/, ''))).join('|');
  const open = async pick => {
    await page.evaluate(([data, wanted]) => new Promise(resolve => {
      document.getElementById('quiz-frame')?.remove();
      const frame = document.createElement('iframe');
      frame.id = 'quiz-frame';
      frame.setAttribute('sandbox', 'allow-scripts');
      frame.srcdoc = LessonOriginalWidgets.frameHtml(data, wanted);
      frame.onload = resolve;
      document.body.append(frame);
    }), [record, pick]);
    const frame = await (await page.$('#quiz-frame')).contentFrame();
    await frame.evaluate(`(${frameTools.toString()})()`);
    return frame;
  };
  const entries = await (await open([])).evaluate(() => window.__describe().filter(entry => entry.kinds.some(kind => ['radio', 'checkbox'].includes(kind))).map(entry => entry.at));
  const out = [];
  for (const at of entries) {
    const questions = await (await open([at])).evaluate(() => window.__quiz.read());
    if (!questions.length || questions.every(question => question.options.length > 6)) continue; // 勾選清單不是題目
    const entry = await (await open([at])).evaluate(() => window.__quiz.entry());
    const tries = questions.map(question => question.multiple ? question.options.length > 6 ? [] : subsets(question.options.length) : question.options.map((_, i) => [i]));
    const replies = questions.map(() => []);
    for (let round = 0; round < Math.max(...tries.map(list => list.length)); round++) {
      const picks = tries.map(list => list[Math.min(round, list.length - 1)]);
      const after = await (await open([at])).evaluate(list => window.__quiz.answer(list), picks);
      questions.forEach((question, i) => {
        if (round < tries[i].length) replies[i].push({ pick: picks[i], added: after[i].filter(line => !question.lines.includes(line)) });
      });
    }
    questions.forEach((question, i) => {
      const letter = n => String.fromCharCode(65 + n);
      const good = replies[i].filter(({ added }) => added.some(line => RIGHT.test(line) && !WRONG.test(line)) && !added.some(line => WRONG.test(line) && line.length < 40));
      // 同一張卡片放好幾題時，公布的答案也有好幾行，要取輪到這一題的那行
      const told = replies[i].map(({ added }) => {
        const lines = added.filter(line => stated([line], question.options));
        return stated(question.of > 1 && lines.length === question.of ? [lines[question.at]] : lines, question.options);
      }).find(Boolean);
      const answers = told ?? (good.length === 1 ? good[0].pick.map(letter) : null);
      const right = answers && replies[i].find(({ pick }) => pick.map(letter).join() === answers.join());
      const feedback = (right || (good.length === 1 ? good[0] : replies[i][0]))?.added ?? [];
      out.push({
        type: 'choice', prompt: question.before.filter(line => !question.options.includes(line)).join('\n\n').replace(/\|\n\n(?=\|)/g, '|\n'),
        options: question.options.map((option, n) => ({ value: letter(n), label: `${letter(n)}. ${option.replace(/^[（(]?[A-H][.．、)）]\s*/, '')}` })),
        answers, multiple: question.multiple,
        explanation: feedback.filter(line => !VERDICT.test(line)).map(line => line.replace(/^(?:正確|✓)[・，]?/, '')).join('\n\n'),
        ...(answers ? {} : { replies: replies[i].slice(0, 6) }), entry: entry.join('\n'),
      });
      const data = bank.find(item => optionKey(item.options) === optionKey(question.options));
      if (data) {
        const { replies: _, ...rest } = out.pop();
        out.push({ ...rest, prompt: data.prompt || rest.prompt, answers: data.answers, multiple: data.multiple, explanation: data.explanation || rest.explanation });
      }
    });
  }
  return { id: file.slice(0, -5), questions: out, bank };
}

// 題目標題行（「理解檢查 A」「概念檢查 1｜…」）當題卡標題，題型字樣不重複顯示
function tidyQuestion({ entry, replies, ...question }, index, total) {
  const lines = question.prompt.split('\n\n').map(line => line.replace(/^(?:單選|多選|複選)題?(?=(?:理解|概念|觀念|隨堂|單元)檢查|$)/, '')).filter(Boolean);
  const heading = /^(?:理解|概念|觀念|隨堂|單元)?(?:檢查|測驗|練習)(?!答案)[^。？]{0,30}$/;
  let title = lines.length > 1 && heading.test(lines[0]) ? lines.shift() : entry.split('\n').find(line => heading.test(line)) ?? '理解檢查';
  title = title.replace(/\s*[（(]?(?:單選|多選|複選)題?[）)]?\s*$/, '');
  const { type, prompt, title: _, ...rest } = question;
  if (!lines.length) throw new Error(`「${title}」取不到題幹`);
  return { type, title: total > 1 ? `${title}・${index + 1}` : title, prompt: lines.join('\n\n').replace(/^\d+[.、]\s*/, ''), ...rest };
}

// 把題目放回正文：回傳換好的段落與新增的題組
function insert(blocks, questions, extra = [], bank = []) {
  const plain = block => norm(block.replace(/^#{1,6}\s+/, ''));
  const keysOf = question => question.options.map(option => norm(option.label.slice(3)));
  const waiting = [...questions], added = [], failed = [];
  const out = [...blocks];
  const put = (from, count, list) => {
    const start = `【互動題組 ${String.fromCharCode(65 + added.length)}】`;
    out.splice(from, count, start);
    added.push({ start, count: 1, questions: list });
  };
  for (let i = 0; i < out.length; i++) {
    if (!out[i].startsWith('【原頁題目】')) continue;
    const key = plain(out[i]);
    const given = extra.find(item => key.includes(norm(item.match)));
    const here = waiting.filter(question => keysOf(question).every(option => key.includes(option))).sort((a, b) => key.indexOf(norm(a.prompt).slice(0, 20)) - key.indexOf(norm(b.prompt).slice(0, 20)));
    const inKey = question => keysOf(question).every(option => key.includes(option));
    const found = here.length ? here : bank.filter(inKey).map(question => ({ ...question, entry: out[i].slice(6, 60) }));
    const list = given?.questions ?? found.map((question, n) => tidyQuestion(question, n, found.length));
    if (!given && list.some(question => !question.answers)) { failed.push(`判不出答案：${out[i].slice(0, 60)}`); continue; }
    if (!list.length) { failed.push(out[i].slice(0, 60)); continue; }
    here.forEach(question => waiting.splice(waiting.indexOf(question), 1));
    put(i, 1, list);
  }
  const entries = new Map();
  for (const question of waiting) entries.set(question.entry, [...(entries.get(question.entry) ?? []), question]);
  for (const [entry, list] of entries) {
    if (/^(?:互動|模擬)/.test(entry)) continue; // 用單選鈕切換條件的模型不是題目
    const whole = norm(entry);
    const inside = block => !block.startsWith('```') && !/^(?:---|【互動)/.test(block) && plain(block) !== '' && plain(block).split('\n').every(part => whole.includes(part));
    let best = null;
    for (let i = 0; i < out.length; i++) {
      if (!inside(out[i])) continue;
      let end = i;
      while (end + 1 < out.length && inside(out[end + 1])) end++;
      const text = out.slice(i, end + 1).map(plain).join('');
      if (list.every(question => keysOf(question).every(option => text.includes(option)))) best = [i, end];
      i = end;
    }
    if (best && list.some(question => !question.answers)) failed.push(`判不出答案：${list[0].options[0].label}`);
    else if (best) put(best[0], best[1] - best[0] + 1, list.map((question, n) => tidyQuestion(question, n, list.length)));
    else failed.push(list[0].prompt.slice(0, 60));
  }
  return { blocks: out, added, failed };
}

async function writeLesson(page, result, extra) {
  const file = path.join(root, 'course-content', `${result.id}.js`);
  const { record, eol } = readLesson(file);
  const message = record.messages.find(item => item.role === 'assistant');
  const before = message.text;
  const { blocks, added, failed } = insert(split(before), result.questions, extra, result.bank);
  message.text = blocks.join('\n\n');
  const at = group => message.text.indexOf(`\n${group.start}`);
  record.quizGroups = [...(record.quizGroups ?? []), ...added].map((group, i) => ({ group, i })).sort((a, b) => at(a.group) - at(b.group) || a.i - b.i).map(({ group }) => group);
  const [old, now] = await page.evaluate(texts => texts.map(text => {
    const counts = new Map();
    return markdownBlocks(text).map(block => {
      const print = fingerprint(block.text), n = (counts.get(print) ?? 0) + 1;
      counts.set(print, n);
      return { key: `${print}:${n}`, n, text: block.text, kind: block.kind };
    });
  }), [before, message.text]);
  const { pairs } = linkAliases(old, now, message.id);
  followAnchors(record, pairs);
  console.log(result.id.slice(0, 8), `新增題組 ${added.length}（${added.reduce((sum, group) => sum + group.questions.length, 0)} 題）`);
  for (const text of failed) { console.log('  找不到位置或沒有題目：', text); process.exitCode = 1; }
  if (added.length) fs.writeFileSync(file, wrap(record, eol));
}

// 原頁每一題的正解，給完成判準核對用。擷取檔不會變，算過一次就存在私有目錄，之後直接讀
const blankText = (prompt, parts) => [prompt, ...(parts ?? []).map(part => part.text ?? '')].join(' ');
async function originalAnswers(page, id, directory = path.join(root, '.course-batch')) {
  const source = path.join(directory, 'original-pages', `${id}.json`), text = fs.readFileSync(source, 'utf8');
  // 判讀規則改過就重算，不沿用舊規則的結果
  const capture = createHash('sha256').update(text).update(fs.readFileSync(__filename)).digest('hex').slice(0, 16);
  const cache = path.join(directory, 'original-answers', `${id}.json`);
  if (fs.existsSync(cache)) { const saved = JSON.parse(fs.readFileSync(cache, 'utf8')); if (saved.capture === capture) return saved.questions; }
  const genui = JSON.parse(text).observations?.find(item => item.kind === 'genui');
  const listed = genui ? Object.values(literalArrays(genui.code, genui.constants)).flat().flatMap(item => {
    try { const made = item && typeof item === 'object' && fromData(item, ''); return made && ['choice', 'fill'].includes(made.type) ? [made] : []; } catch { return []; }
  }) : [];
  const clicked = genui ? (await lessonQuiz(page, id)).questions : [];
  const questions = [...listed, ...clicked].filter(question => question.answers?.length)
    .map(({ type, prompt = '', options, answers, parts }) => ({ type, prompt: blankText(prompt, parts), ...(options ? { options: options.map(({ value, label }) => ({ value, label })) } : {}), answers }));
  fs.mkdirSync(path.dirname(cache), { recursive: true });
  fs.writeFileSync(cache, JSON.stringify({ capture, questions }) + '\n');
  return questions;
}

async function main(args) {
  const shorts = args.filter(arg => !arg.startsWith('--'));
  if (!shorts.length) throw new Error('用法：original-quiz.cjs 對話ID前8碼… [--missing]');
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  try {
    const page = await browser.newPage();
    await page.route(/^https?:/, route => route.abort());
    await page.goto(pathToFileURL(path.join(root, 'index.html')).href);
    const results = [];
    const given = args.find(arg => arg.startsWith('--extra='))?.slice(8);
    const extra = given ? JSON.parse(fs.readFileSync(path.resolve(given), 'utf8')) : {};
    for (const short of shorts) {
      const result = await lessonQuiz(page, short);
      if (args.includes('--missing') || args.includes('--write')) {
        const known = norm(await page.evaluate(async id => JSON.stringify((await loadCourseLesson(library.get(id)) ?? library.get(id)).quizGroups ?? []), result.id));
        result.questions = result.questions.filter(question => question.options.filter(option => known.includes(norm(option.label.slice(3)))).length < question.options.length * 0.75);
      }
      results.push(result);
      if (args.includes('--write')) await writeLesson(page, result, extra[short]);
    }
    if (!args.includes('--write')) console.log(JSON.stringify(results.map(({ bank, ...rest }) => rest), null, 1));
  } finally {
    await browser.close();
  }
}

module.exports = { originalAnswers, blankText, lessonQuiz, insert, tidyQuestion, stated, subsets };
if (require.main === module) main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
