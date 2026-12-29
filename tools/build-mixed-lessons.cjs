// 把 mixed-lessons/ 的 lesson-*.md（方法）和 round-*.md（題組與歷屆試題）做成網站教材「學測混合題」，並檢查題目。
// 另外把 chapters.md 做成 exam-notes.js：接在八個必修章節後面的示範。
// 用法：node tools/build-mixed-lessons.cjs [--check]
//   不帶參數：檢查全過才寫 course-content/、清單與 index.html 的目錄。
//   --check：只檢查，不寫檔。
// 寫法與依據看 mixed-lessons/guide.md。
const fs = require('node:fs');
const path = require('node:path');
const { projectIdOf, publish, readMarks, uuid } = require('./authored-lessons.cjs');
const { checkWording } = require('./build-english-lessons.cjs');

const root = path.resolve(__dirname, '..');
const folder = path.join(root, 'mixed-lessons');
const project = '學測混合題', subject = '自然', projectId = projectIdOf('mixed');
const pageId = ({ kind, number }) => uuid(`lesson-desk/mixed/${kind}-${number}`);
// 題型固定四種，對應四篇方法；頁尾的得分表用它指回去
const kinds = { 選擇與填答: 1, 圖表與作圖: 2, 理由與實驗設計: 3, 計算與化學式: 4 };
const read = name => fs.readFileSync(path.join(folder, name), 'utf8').replace(/\r\n/g, '\n');
const examKeys = () => JSON.parse(read('exam-keys.json'));

// 網站上的順序：每篇方法後面接它的練習
const pages = () => fs.readdirSync(folder).flatMap(name => {
  const [, kind, digits] = /^(lesson|round)-(\d)\.md$/.exec(name) ?? [];
  return kind ? [{ name, kind, number: Number(digits) }] : [];
}).sort((a, b) => a.number - b.number || a.kind.localeCompare(b.kind));

// 同名的 .cjs 放這一頁的圖、由程式算出的文字，和要跟題目核對的答案
const loadData = page => {
  const file = path.join(folder, page.name.replace(/\.md$/, '.cjs'));
  return { figures: {}, text: {}, answers: {}, mentions: {}, ...(fs.existsSync(file) ? require(file) : {}) };
};

function catalog() {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  return JSON.parse(/<script id="course-catalog" type="application\/json">([\s\S]*?)<\/script>/.exec(html)[1]).conversations;
}

// ![名稱] 換成圖（參考答案裡寫 > ![名稱]）、{{名稱}} 換成算出來的文字、[[必修化學 5]] 和 [[練習 1]] 換成站內連結
function expand(source, data, lessons, issues) {
  const expanded = source
    .replace(/^(> )?!\[([\w-]+)\]$/gm, (whole, quote = '', name) => {
      if (!data.figures[name]) return whole;
      return `\`\`\`svg\n${data.figures[name]}\n\`\`\``.replace(/^/gm, quote);
    })
    .replace(/\{\{([\w-]+)\}\}/g, (whole, name) => {
      if (data.text[name] === undefined) { issues.push(`沒有這段文字：${name}`); return whole; }
      return data.text[name];
    })
    .replace(/\[\[(\S+) (\d+)\]\]/g, (whole, name, number) => {
      const found = name === '練習' ? lessons.filter(item => item.project === project && item.title.startsWith(`${number}. 練習`))
        : lessons.filter(item => item.project === name && item.title.startsWith(`${number}. `));
      if (!found.length) { issues.push(`目錄沒有這一篇：${name} ${number}`); return whole; }
      const label = name !== '練習' ? `${name} ${found[0].title}` : /計時$/.test(found[0].title) ? '整份計時' : `第 ${number} 回練習`;
      return `[${label}](#lesson=${found[0].conversationId})`;
    });
  for (const [, name] of expanded.matchAll(/!\[([\w-]+)\](?!\()/g)) issues.push(data.figures[name] ? `圖沒有換上去，記號要自己一行：${name}` : `沒有這張圖：${name}`);
  return expanded;
}

const letters = 'ABCDE';
const fail = (title, reason, prompt = '') => { throw new Error(`題組「${title}」${reason}${prompt ? `：${prompt.slice(0, 40)}` : ''}`); };

// 一題 → 網站格式。number 是這一頁的題號；歷屆試題用 @ 標原題號
function parseQuestion(text, title, number, year) {
  const raw = readMarks(text, title);
  const [, kind, points] = /^(\S+) (\d+(?:\.\d+)?)$/.exec(raw.tags['#']?.[0] ?? '') ?? [];
  if (!kinds[kind]) fail(title, '的題目要用 # 標題型和配分', raw.prompt);
  const base = { kind, points: Number(points) }, notes = raw.explanation ? { explanation: raw.explanation } : {};
  const key = raw.tags['^']?.[0];
  let form, question;
  if (raw.options.length || key) {
    const options = key ? [...letters].map(value => ({ value, label: value })) : raw.options.map((option, index) => ({ value: letters[index], label: `${letters[index]}. ${option.label}` }));
    const answers = key ? [...key] : raw.options.flatMap((option, index) => option.right ? [letters[index]] : []);
    if (options.length !== 5 || !answers.length || answers.some(value => !letters.includes(value))) fail(title, '的選擇題要五個選項，至少一個正解', raw.prompt);
    const multiple = answers.length > 1;
    form = multiple ? `多選，應選 ${answers.length} 項，` : '單選，';
    question = { type: 'choice', prompt: raw.prompt ?? '在試題本上作答，把代號填在這裡。', options, multiple, answers };
  } else if (raw.answers.length) {
    // = 390 ± 5 [nm]：正解、容許誤差、單位；可接受的寫法用 ｜ 分開
    const blanks = raw.answers.map(value => /^(.*?)(?:\s*±\s*([\d.]+))?(?:\s*\[(.+)\])?$/.exec(value));
    const tolerance = Math.max(0, ...blanks.map(match => Number(match[2] ?? 0)));
    form = '';
    question = { type: 'fill', prompt: '', parts: [{ text: raw.prompt }, ...blanks.map((match, index) => ({ blank: { hint: blanks.length > 1 ? `第 ${index + 1} 格` : '', unit: match[3] ?? '' } }))],
      answers: blanks.map(match => match[1].split('｜').map(item => item.trim())), ...(tolerance && { tolerance }) };
  } else {
    const rubric = (raw.tags.$ ?? []).map(line => { const [, value, item] = /^(\d+(?:\.\d+)?) (.+)$/.exec(line) ?? []; return { text: item ?? '', points: Number(value) }; });
    if (!raw.reference || !rubric.length) fail(title, '的說明、計算、作圖題要有參考答案（>）和給分點（$）', raw.prompt);
    const sum = rubric.reduce((total, item) => total + item.points, 0);
    if (Math.abs(sum - base.points) > 1e-9) fail(title, `的給分點加起來 ${sum} 分，配分是 ${base.points} 分`, raw.prompt);
    form = '';
    question = { type: 'essay', prompt: raw.prompt, reference: raw.reference, rubric, ...(raw.flags.includes('*') ? { paper: true } : { placeholder: '可以寫在紙上，送出後再對照' }) };
  }
  if (!question.prompt && !question.parts) fail(title, '有題目沒有題幹');
  const name = year ? `${year} 年第 ${raw.tags['@']?.[0]} 題` : `第 ${number} 題`;
  return { ...question, ...base, ...notes, title: `${name}（${form}${points} 分）` };
}

function parsePage(page, source, data, lessons) {
  const issues = [];
  let number = 0;
  const quizGroups = [];
  const text = expand(source.replace(/^<!--[\s\S]*?-->\n/, ''), data, lessons, issues).replace(/^````quiz (.+)\n([\s\S]*?)\n````$/gm, (whole, title, content) => {
    const start = `［題組 ${page.number}-${quizGroups.length + 1}｜${title}］`;
    const year = /^(\d{3}) 年/.exec(title)?.[1];
    const questions = content.trim().split(/\n[ \t]*\n(?=\? |@ )/).map(item => parseQuestion(item, title, year ? 0 : ++number, year));
    quizGroups.push({ start, count: 1, questions });
    return start;
  });
  const [, title = '', body = ''] = /^# (.+)\n([\s\S]*)$/.exec(text.trim()) ?? [];
  return { title: `${page.number}. ${title}`, text: body.trim(), quizGroups, issues };
}

function buildRecord(page, lessons = catalog()) {
  const { title, text, quizGroups } = parsePage(page, read(page.name), loadData(page), lessons);
  const scoreGuide = Object.fromEntries(Object.entries(kinds).filter(([, number]) => pages().some(item => item.kind === 'lesson' && item.number === number))
    .map(([kind, number]) => [kind, pageId({ kind: 'lesson', number })]));
  return { conversationId: pageId(page), project, title, messages: [{ id: uuid(`lesson-desk/mixed/${page.kind}-${page.number}/text`), role: 'assistant', text }],
    subject, projectId, source: 'authored', quizGroups, scoreGuide };
}

// chapters.md：接在必修章節後面的示範。每章 = 考過的題組、## 情境、? 小題
function chapterNotes(lessons, source = read('chapters.md'), data = loadData({ name: 'chapters.md' })) {
  const issues = [...checkWording(source)], notes = {};
  for (const name of Object.keys(data.figures)) if (!source.includes(`![${name}]`)) issues.push(`圖沒有用到：${name}`);
  for (const chapter of expand(source.replace(/^<!--[\s\S]*?-->\n/, ''), data, lessons, issues).trim().split(/\n(?=# 必修)/)) {
    const [, name, number, seen, title, scene, asks] = /^# (\S+) (\d+)\n([\s\S]*?)\n## (.+)\n([\s\S]*?)\n(?=\? )([\s\S]*)$/.exec(chapter) ?? [];
    const lesson = lessons.find(item => item.project === name && item.title.startsWith(`${number}. `));
    if (!lesson) { issues.push(`章節示範的格式不對，或目錄沒有這一章：${chapter.slice(0, 30)}`); continue; }
    const steps = asks.trim().split(/\n[ \t]*\n(?=\? )/).map((text, index) => {
      const { prompt, kind, points, explanation, reference, rubric } = parseQuestion(text, `${name} ${number}`, index + 1);
      if (!explanation) issues.push(`${name} ${number} 第 ${index + 1} 題沒有作法`);
      return { title: `第 ${index + 1} 題（${kind}，${points} 分）`, prompt, method: explanation, answer: reference, rubric: rubric.map(item => `${item.text}（${item.points} 分）`) };
    });
    notes[lesson.conversationId] = { title, seen: seen.trim(), scene: scene.trim(), steps };
  }
  return { notes, issues };
}
const notesFile = path.join(root, 'exam-notes.js');
const notesSource = notes => `// 由 tools/build-mixed-lessons.cjs 從 mixed-lessons/chapters.md 產生，不要手改\nwindow.lessonExamNotes = ${JSON.stringify(notes, null, 1).replace(/</g, '\\u003c')};\n`;

// 填答的數值要等於 .cjs 重算出來的值：差距在容許誤差內，沒寫容許誤差就要在末位四捨五入以內
function checkNumber(written, tolerance, computed) {
  const digits = /\.(\d+)$/.exec(written)?.[1].length ?? 0;
  return Math.abs(Number(written) - computed) <= Math.max(tolerance, 0.5 * 10 ** -digits + 1e-9);
}

function checkPage(page, source, data, lessons = catalog()) {
  let parsed;
  try { parsed = parsePage(page, source, data, lessons); } catch (error) { return [error.message]; }
  const issues = [...parsed.issues];
  const questions = parsed.quizGroups.flatMap(group => group.questions);
  if (parsed.title.endsWith('. ')) issues.push('第一行要是「# 標題」');
  for (const group of parsed.quizGroups) if (group.questions.length > 7) issues.push(`一組超過 7 題：${group.start}`);
  const own = questions.filter(item => item.title.startsWith('第 '));
  // 自編題用題號（13），歷屆試題用「115 年第 46-1」
  const byNumber = number => questions.find(item => item.title.startsWith(/年/.test(number) ? `${number} 題` : `第 ${number} 題`));
  for (const item of questions) {
    if (item.type === 'choice') {
      if (!item.explanation) issues.push(`沒有詳解：${item.title}`);
      if (new Set(item.options.map(option => option.label)).size < 5) issues.push(`選項重複：${item.title}`);
      if (item.points !== 2 && page.kind === 'round') issues.push(`選擇題每題 2 分：${item.title}`);
      const [, year, number] = /^(\d{3}) 年第 (\d+) 題/.exec(item.title) ?? [];
      if (year && examKeys()[year]?.[number] !== item.answers.join('')) issues.push(`${item.title}的官方答案是 ${examKeys()[year]?.[number]}，不是 ${item.answers.join('')}`);
    }
    if (item.type === 'fill' && !item.explanation) issues.push(`沒有詳解：${item.title}`);
  }
  // 歷屆試題要收齊，不漏題
  for (const year of new Set(questions.flatMap(item => /^(\d{3}) 年/.exec(item.title)?.[1] ?? []))) {
    const found = new Set(questions.flatMap(item => new RegExp(`^${year} 年第 (\\d+)`).exec(item.title)?.[1] ?? []));
    for (const number of Object.keys(examKeys()[year])) if (!found.has(number)) issues.push(`${year} 年漏了第 ${number} 題`);
    const total = questions.filter(item => item.title.startsWith(`${year} 年`)).reduce((sum, item) => sum + item.points, 0);
    if (total !== 56) issues.push(`${year} 年第貳部分應該是 56 分，這裡 ${total} 分`);
  }
  for (const [number, values] of Object.entries(data.answers)) {
    const item = byNumber(number);
    if (item?.type !== 'fill') { issues.push(`第 ${number} 題不是填答，無法核對`); continue; }
    values.forEach((value, index) => { if (typeof value === 'string' ? item.answers[index]?.[0] !== value : !checkNumber(item.answers[index]?.[0] ?? '', item.tolerance ?? 0, value)) issues.push(`第 ${number} 題第 ${index + 1} 格寫 ${item.answers[index]?.[0]}，重算是 ${value}`); });
  }
  for (const [number, values] of Object.entries(data.mentions)) {
    const written = byNumber(number)?.reference ?? '';
    for (const value of values) if (!written.includes(value)) issues.push(`第 ${number} 題的參考答案沒有重算出來的 ${value}`);
  }
  for (const name of Object.keys(data.figures)) if (!source.includes(`![${name}]`)) issues.push(`圖沒有用到：${name}`);
  if (/\p{Extended_Pictographic}/u.test(source.replace(/[©®™↔]/g, ''))) issues.push('有 emoji');
  issues.push(...checkWording(source));
  return issues;
}

// 完成判定用：原稿通過檢查，而且網站上的就是這份原稿
function checkAuthored(id, record) {
  const page = pages().find(item => pageId(item) === id);
  if (!page) return ['mixed-lessons 沒有這篇的原稿'];
  const issues = checkPage(page, read(page.name), loadData(page));
  if (!issues.length && JSON.stringify(buildRecord(page)) !== JSON.stringify(record)) issues.push('網站上的教材和原稿不同，重跑 tools/build-mixed-lessons.cjs');
  return issues;
}

function main(args) {
  // 站內連結要查得到這一科自己的篇名，先用原稿的標題補進目錄
  const own = pages().map(page => ({ conversationId: pageId(page), project, title: `${page.number}. ${/^# (.+)$/m.exec(read(page.name))?.[1]}` }));
  const lessons = [...catalog().filter(item => item.project !== project), ...own];
  let failed = 0;
  for (const page of pages()) {
    const issues = checkPage(page, read(page.name), loadData(page), lessons);
    failed += issues.length;
    console.log(`${page.name} ${pageId(page).slice(0, 8)}：${issues.length ? `${issues.length} 個問題` : '通過'}`);
    for (const issue of issues) console.log(`  ${issue}`);
  }
  const { notes, issues } = chapterNotes(lessons);
  failed += issues.length;
  console.log(`chapters.md ${Object.keys(notes).length} 章：${issues.length ? `${issues.length} 個問題` : '通過'}`);
  for (const issue of issues) console.log(`  ${issue}`);
  if (failed) { process.exitCode = 1; return; }
  if (args.includes('--check')) return;
  console.log(`已寫入 ${publish(root, { project, projectId, subject, records: pages().map(page => buildRecord(page, lessons)) }).length} 篇`);
  fs.writeFileSync(notesFile, notesSource(notes));
}

module.exports = { catalog, chapterNotes, checkAuthored, checkPage, kinds, loadData, notesSource, pageId, pages, parsePage };
if (require.main === module) {
  try { main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
