// 把 chinese-lessons/ 的原稿做成網站教材，並檢查題目：
// lesson-*.md 是「學測國文（國綜）」，writing-*.md 是「學測國文（國寫）」。
// 用法：node tools/build-chinese-lessons.cjs [--check]
//   不帶參數：檢查全過才寫 course-content/、清單與 index.html 的目錄。
//   --check：只檢查，不寫檔。
// 寫法、範圍與題目格式看 chinese-lessons/guide.md。
const fs = require('node:fs');
const path = require('node:path');
const { projectIdOf, publish, uuid } = require('./authored-lessons.cjs');
const { checkWording } = require('./build-english-lessons.cjs');

const root = path.resolve(__dirname, '..');
const folder = path.join(root, 'chinese-lessons');
const subject = '國文';
const books = {
  lesson: { project: '學測國文（國綜）', projectId: projectIdOf('chinese'), last: '沒看過的短文', least: 12 },
  writing: { project: '學測國文（國寫）', projectId: projectIdOf('chinese-writing'), last: '沒看過的題目', least: 8 }, // 寫作題花時間，題數較少
};
const pageId = ({ number, book = 'lesson' }) => uuid(`lesson-desk/chinese/${book}-${number}`);
const read = name => fs.readFileSync(path.join(folder, name), 'utf8').replace(/\r\n/g, '\n');
// lesson-20-1.md 是第 20 單元的第 1 頁；網站標題的編號一律是整數，所以標題寫「20. …（1）…」
const pageOf = name => {
  const [, book, digits, part] = /^(lesson|writing)-(\d{2})(?:-(\d))?\.md$/.exec(name) ?? [];
  return book ? [{ name, book, number: part ? `${Number(digits)}-${part}` : Number(digits) }] : [];
};
const pages = () => fs.readdirSync(folder).sort().flatMap(pageOf);
// 同名的 .cjs 放這一篇的圖
const loadFigures = page => {
  const file = path.join(folder, page.name.replace(/\.md$/, '.cjs'));
  return fs.existsSync(file) ? require(file).figures : {};
};

// 行首記號開一個欄位，後面沒有記號的行都接在這個欄位。選項要緊接在題幹後面，
// 所以詳解和參考答案裡可以照常用「- 」列點，題幹裡可以用「> 」引文
const fields = { '@': 'title', '?': 'prompt', '=': 'reference', '#': 'placeholder', '!': 'explanation', '~': 'guidance' };
function parseQuestion(text, group) {
  const raw = { options: [] };
  let field;
  for (const line of text.split('\n')) {
    const [, mark, value = ''] = /^([@?=#!~])(?: (.*))?$/.exec(line) ?? [];
    const [, sign, label] = field === 'prompt' || field === 'options' ? /^([+-]) (.+)$/.exec(line) ?? [] : [];
    if (sign) {
      field = 'options';
      raw.options.push({ right: sign === '+', label });
    } else if (mark) {
      field = fields[mark];
      if (raw[field] !== undefined) throw new Error(`題組「${group}」有一題重複寫了「${mark}」：${raw.title ?? line}`);
      raw[field] = value;
    } else if (field && field !== 'options') raw[field] += `\n${line}`;
    else if (line.trim()) throw new Error(`題組「${group}」看不懂這一行：${line}`);
  }
  for (const key of Object.values(fields)) if (raw[key] !== undefined) raw[key] = raw[key].trim();
  const { title, prompt, reference, placeholder, explanation, guidance } = raw;
  if (!title || !prompt) throw new Error(`題組「${group}」有題目缺少標題（@）或題幹（?）：${text.slice(0, 40)}`);
  // 用不到的欄位直接報錯，不默默丟掉
  const extra = raw.options.length ? { '=': reference, '#': placeholder } : { '!': explanation };
  for (const [mark, value] of Object.entries(extra)) if (value !== undefined) throw new Error(`題組「${group}」的${raw.options.length ? '選擇題' : '簡答題'}不能有「${mark}」：${title}`);
  if (raw.options.length) {
    const letters = 'ABCDE';
    const answers = raw.options.flatMap((option, index) => option.right ? [letters[index]] : []);
    return { type: 'choice', title, prompt, options: raw.options.map((option, index) => ({ value: letters[index], label: `${letters[index]}. ${option.label}` })),
      answers, multiple: answers.length > 1, explanation, guidance };
  }
  if (!reference) throw new Error(`題組「${group}」有題目沒有選項也沒有參考答案：${title}`);
  return { type: 'essay', title, prompt, reference, placeholder, ...(guidance && { hint: guidance }) };
}

function parseLesson(source, figures = {}) {
  const quizGroups = [], issues = [];
  const [, title = '', body = ''] = /^# (.+)\n([\s\S]*)$/.exec(source.replace(/\r\n/g, '\n').trim()) ?? [];
  const text = body.replace(/^````quiz (.+)\n([\s\S]*?)\n````$/gm, (whole, name, content) => {
    const start = `【題組：${name}】`;
    quizGroups.push({ start, count: 1, questions: content.trim().split(/\n[ \t]*\n(?=@ )/).map(item => parseQuestion(item, name)) });
    return start;
  }).replace(/^!\[([\w-]+)\]$/gm, (whole, name) => {
    if (figures[name]) return `\`\`\`svg\n${figures[name]}\n\`\`\``;
    issues.push(`沒有這張圖：${name}`);
    return whole;
  }).trim();
  return { title, text, quizGroups, issues };
}

const length = text => [...text.replace(/\s/g, '')].length;
function checkLesson(page, source, figures = {}) {
  const { last, least } = books[page.book ?? 'lesson'];
  let lesson;
  try { lesson = parseLesson(source, figures); } catch (error) { return [error.message]; }
  const issues = [...lesson.issues, ...checkWording(source)];
  const [unit, part] = String(page.number).split('-');
  if (!lesson.title.startsWith(`${unit}. `) || (part && !lesson.title.includes(`（${part}）`))) issues.push(`第一行要是「# ${unit}. 標題${part ? `（${part}）` : ''}」`);
  for (const name of Object.keys(figures)) if (!source.includes(`![${name}]`)) issues.push(`圖沒有用到：${name}`);
  // 篇章的固定結構，照第 23 單元
  let from = 0;
  for (const heading of ['重點整理', '解題步驟', '例題詳解', '易錯處', '複習', '基本練習', last]) {
    const at = `\n${lesson.text}`.indexOf(`\n## ${heading}\n`, from);
    if (at < 0) issues.push(`缺少「## ${heading}」，或順序不對`); else from = at;
  }
  // 圍欄寫壞時整組題目連同答案會留在正文，或兩組被併成一組
  if ((source.match(/`{3,}[ \t]*quiz/g) ?? []).length !== lesson.quizGroups.length || lesson.text.includes('````')) issues.push('有題組的圍欄沒有對上，題目和答案會直接顯示在正文');
  const starts = lesson.quizGroups.map(group => group.start);
  if (new Set(starts).size < starts.length) issues.push('題組名稱重複');
  const questions = lesson.quizGroups.flatMap(group => group.questions);
  // 題號接續，學生才對得上「第 1 到 7 題依據短文甲作答」
  questions.filter(item => item.title.startsWith('第 ')).forEach((item, index) => {
    if (!new RegExp(`^第 ${index + 1} 題(?!\\d)`).test(item.title)) issues.push(`題號不接續：${item.title}`);
  });
  if (questions.length < least || questions.length > 20) issues.push(`題目 ${questions.length} 題，要 ${least}～20 題`);
  for (const item of questions) {
    if (item.type === 'essay') {
      if (!item.placeholder || !item.hint) issues.push(`簡答要有作答格提示（#）和引導（~）：${item.title}`);
      // 「參考寫法（35 字）」要和實際字數、題目的字數上限相符
      const [, stated, answer] = /^\*\*參考寫法（(\d+) 字）\*\*\n\n([\s\S]+?)(?=\n\n\*\*自己核對\*\*|$)/.exec(item.reference) ?? [];
      const limit = /文長不限/.test(item.prompt) ? Infinity : Number(/(\d+) 字以內/.exec(item.prompt)?.[1]);
      if (!stated || !limit) issues.push(`簡答要寫「N 字以內」（或「文長不限」）和「**參考寫法（N 字）**」：${item.title}`);
      else if (length(answer) !== Number(stated) || length(answer) > limit) issues.push(`${item.title}的參考寫法實際 ${length(answer)} 字，寫 ${stated} 字，上限 ${limit} 字`);
      continue;
    }
    if (item.options.length !== (item.multiple ? 5 : 4) || !item.answers.length) issues.push(`單選要四個選項、一個正解，多選要五個選項：${item.title}`);
    if (item.multiple !== item.title.includes('多選')) issues.push(`多選題的標題要寫（多選），單選不寫：${item.title}`);
    if (new Set(item.options.map(option => option.label.slice(3))).size < item.options.length) issues.push(`選項重複：${item.title}`);
    if (!item.explanation || !item.guidance) { issues.push(`選擇題要有詳解（!）和答錯時的引導（~）：${item.title}`); continue; }
    // 每個錯誤選項都要說明錯在哪裡
    for (const { value } of item.options) {
      if (!item.answers.includes(value) && !new RegExp(`(?<![A-Za-z])${value}(?![A-Za-z])`).test(item.explanation)) issues.push(`詳解沒有說明 ${value} 錯在哪裡：${item.title}`);
    }
  }
  const single = questions.filter(item => item.type === 'choice' && !item.multiple);
  for (const letter of 'ABCD') {
    const count = single.filter(item => item.answers[0] === letter).length;
    if (count > single.length * 0.5) issues.push(`單選題正解集中在 ${letter}：${count}／${single.length}`);
  }
  if (/\p{Extended_Pictographic}/u.test(source.replace(/[©®™↔]/g, ''))) issues.push('有 emoji');
  return issues;
}

function buildRecord(page) {
  const { title, text, quizGroups } = parseLesson(read(page.name), loadFigures(page));
  const { project, projectId } = books[page.book];
  return { conversationId: pageId(page), project, title, messages: [{ id: uuid(`lesson-desk/chinese/${page.book}-${page.number}/body`), role: 'assistant', text }],
    subject, projectId, source: 'authored', quizGroups };
}

// 完成判定用：原稿通過檢查，而且網站上的就是這份原稿
function checkAuthored(id, record) {
  const page = pages().find(item => pageId(item) === id);
  if (!page) return ['chinese-lessons 沒有這篇的原稿'];
  const issues = checkLesson(page, read(page.name), loadFigures(page));
  if (!issues.length && JSON.stringify(buildRecord(page)) !== JSON.stringify(record)) issues.push('網站上的教材和原稿不同，重跑 tools/build-chinese-lessons.cjs');
  return issues;
}

function main(args) {
  let failed = 0;
  for (const page of pages()) {
    const issues = checkLesson(page, read(page.name), loadFigures(page));
    failed += issues.length;
    console.log(`${page.name} ${pageId(page).slice(0, 8)}：${issues.length ? `${issues.length} 個問題` : '通過'}`);
    for (const issue of issues) console.log(`  ${issue}`);
  }
  if (failed) { process.exitCode = 1; return; }
  if (args.includes('--check')) return;
  for (const [book, { project, projectId }] of Object.entries(books)) {
    const records = pages().filter(page => page.book === book).map(buildRecord);
    if (records.length) console.log(`${project}：已寫入 ${publish(root, { project, projectId, subject, records }).length} 篇`);
  }
}

module.exports = { buildRecord, checkAuthored, checkLesson, pageId, pageOf, pages, parseLesson };
if (require.main === module) {
  try { main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
