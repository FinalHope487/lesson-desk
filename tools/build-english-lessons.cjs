// 把 english-lessons/ 的 lesson-*.md（教材）和 practice-*.md（練習）做成網站教材，並檢查驗收用的字、題目與用字範圍。
// 用法：node tools/build-english-lessons.cjs [--check]
//   不帶參數：檢查全過才寫 course-content/、清單與 index.html 的目錄。
//   --check：只檢查，不寫檔。
// 這些教材沒有 ChatGPT 原頁可比對，完成判定（tools/source-parity.cjs）改用這裡的 checkLesson。
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { wrap } = require('./apply-original-cards.cjs');

const root = path.resolve(__dirname, '..');
const project = '學測英文';
const subject = '英文';
const sha256 = text => createHash('sha256').update(text).digest('hex');
const projectId = `g-p-${sha256('lesson-desk/english').slice(0, 32)}`;
// 篇目 ID 只由篇次決定：改內容不會換 ID，學生存在瀏覽器的作答與註解才接得上
const uuid = name => sha256(name).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*$/, '$1-$2-$3-$4-$5');
const pageId = ({ kind, number }) => uuid(`lesson-desk/english/${kind}-${number}`);
const lessonId = number => pageId({ kind: 'lesson', number });

const irregular = { arose: 'arise', arisen: 'arise', hypotheses: 'hypothesis', phenomena: 'phenomenon', criteria: 'criterion', bore: 'bear',
  borne: 'bear', bred: 'breed', fled: 'flee', sank: 'sink', sunk: 'sink', shrank: 'shrink', shrunk: 'shrink', wove: 'weave', woven: 'weave',
  overcame: 'overcome', struck: 'strike', drew: 'draw', drawn: 'draw', ran: 'run', spun: 'spin', dealt: 'deal', led: 'lead', misled: 'mislead', held: 'hold',
  kept: 'keep', left: 'leave', felt: 'feel', found: 'find', grew: 'grow', grown: 'grow', knew: 'know', known: 'know', made: 'make', said: 'say',
  saw: 'see', seen: 'see', took: 'take', taken: 'take', thought: 'think', told: 'tell', went: 'go', gone: 'go', wrote: 'write', written: 'write',
  began: 'begin', begun: 'begin', gave: 'give', given: 'give', got: 'get', came: 'come', did: 'do', done: 'do', had: 'have', has: 'have',
  was: 'be', were: 'be', been: 'be', is: 'be', are: 'be', bought: 'buy', brought: 'bring', built: 'build', caught: 'catch', chose: 'choose',
  chosen: 'choose', lost: 'lose', meant: 'mean', met: 'meet', paid: 'pay', sent: 'send', sold: 'sell', slept: 'sleep', spent: 'spend',
  stood: 'stand', taught: 'teach', won: 'win', worn: 'wear', wore: 'wear', fell: 'fall', fallen: 'fall', broken: 'break', spoke: 'speak',
  spoken: 'speak', ate: 'eat', eaten: 'eat', drove: 'drive', driven: 'drive', rose: 'rise', risen: 'rise', shown: 'show', heard: 'hear', hid: 'hide', hidden: 'hide', broke: 'break',
  became: 'become', children: 'child', people: 'person', men: 'man', women: 'woman', better: 'good', best: 'good', worse: 'bad', worst: 'bad',
  less: 'little', least: 'little', more: 'much', most: 'much',
  threw: 'throw', thrown: 'throw', flew: 'fly', flown: 'fly', drank: 'drink', drunk: 'drink', sang: 'sing', sung: 'sing', swam: 'swim',
  swum: 'swim', woke: 'wake', woken: 'wake', froze: 'freeze', frozen: 'freeze', stole: 'steal', stolen: 'steal', fought: 'fight',
  sought: 'seek', shot: 'shoot', shook: 'shake', shaken: 'shake', sat: 'sit', lay: 'lie', lain: 'lie', laid: 'lay', lit: 'light',
  bit: 'bite', bitten: 'bite', tore: 'tear', torn: 'tear', blew: 'blow', blown: 'blow', forgot: 'forget', forgotten: 'forget',
  forgave: 'forgive', forgiven: 'forgive', understood: 'understand', misunderstood: 'misunderstand', mistook: 'mistake', mistaken: 'mistake',
  rode: 'ride', ridden: 'ride', rang: 'ring', rung: 'ring', stuck: 'stick', hung: 'hang', dug: 'dig', swept: 'sweep', wept: 'weep',
  bent: 'bend', lent: 'lend', fed: 'feed', slid: 'slide', shone: 'shine', sprang: 'spring', swung: 'swing', withdrew: 'withdraw',
  feet: 'foot', teeth: 'tooth', mice: 'mouse', lives: 'life', wives: 'wife', leaves: 'leaf', knives: 'knife', shelves: 'shelf',
  thieves: 'thief' };

// 字表把代名詞的變化、數字、國名放在附錄或括號裡，這裡補上；詞性縮寫不是單字
const basics = new Set(`our ours your yours my mine his her hers him their theirs them its cannot could would should might
  two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen
  twenty thirty forty fifty sixty seventy eighty ninety hundred thousand million billion one first second third
  everywhere anywhere nowhere myself yourself himself herself itself ourselves themselves
  adj adv prep conj pron v-ing english chinese french german japanese korean spanish american british european asian african
  monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december
  taiwan japan china korea france germany spain italy england britain america africa asia europe australia canada india`.split(/\s+/));

// 一個字形可能對到的原形；字表或選字裡有哪個就是哪個
function lemmas(form, again = true) {
  const word = form.toLowerCase();
  const found = [word, ...(irregular[word] ? [irregular[word]] : [])];
  for (const [end, replace] of [['ies', 'y'], ['ied', 'y'], ['ier', 'y'], ['iest', 'y'], ['ily', 'y'], ['es', ''], ['es', 'e'], ['s', ''], ['ed', ''],
    ['ed', 'e'], ['ing', ''], ['ing', 'e'], ['er', ''], ['er', 'e'], ['est', ''], ['est', 'e'], ['ly', ''], ['ly', 'le'], ['ally', '']]) {
    if (!word.endsWith(end) || word.length - end.length < 2) continue;
    const stem = word.slice(0, -end.length);
    found.push(stem + replace);
    if (!replace && /^(?:ed|ing|er|est)$/.test(end) && /([a-z])\1$/.test(stem)) found.push(stem.slice(0, -1));
  }
  return again ? [...new Set(found.flatMap(word => [word, ...lemmas(word, false)]))] : found;
}
const english = text => text.replace(/\]\([^)]*\)/g, ']').replace(/\*\*/g, '').replace(/`[^`]*`/g, ' ').replace(/\/[^/\n]*[ˈəɪɛʌɔɑʊæɝɚ][^/\n]*\//g, ' ').match(/[A-Za-z]+(?:-[A-Za-z]+)*/g) ?? [];

// 大綱表格的一列：| 階段 | 1. 標題 | 天數 | 目標 |
function readPlan(text) {
  return new Map([...text.matchAll(/^\|[^|\n]*\| (\d+)\. ([^|\n]+?) \| (\d+) \|/gm)].map(([, number, title, days]) => [Number(number), { title: `${number}. ${title}`, days: Number(days) }]));
}

function parseQuestion(text, title) {
  const question = { options: [], blanks: [] };
  let field;
  const add = (name, value) => { question[name] = question[name] === undefined ? value : `${question[name]}\n${value}`; field = name; };
  for (const line of text.split('\n')) {
    const [, mark, rest] = /^([?+\-=>*!~@])(?: (.*))?$/.exec(line) ?? [];
    const value = rest ?? '';
    if (mark === '?') add('prompt', value);
    else if (mark === '>') add('reference', value);
    else if (mark === '!') add('explanation', value);
    else if (mark === '~') add('guidance', value);
    else if (mark === '*') question.write = true;
    else if (mark === '@') question.short = value.trim();
    else if (mark === '=') question.blanks.push(value.split('｜').map(item => item.trim()));
    else if (mark) question.options.push({ right: mark === '+', label: value });
    else if (field) question[field] += `\n${line}`;
    else throw new Error(`題組「${title}」看不懂這一行：${line}`);
  }
  if (!question.prompt) throw new Error(`題組「${title}」有題目沒有題幹`);
  const { prompt, reference, explanation, guidance } = question;
  // 用 > 寫的引文在這裡會被當成參考答案，選擇題和填空題不顯示它，引文就不見了
  if (reference !== undefined && (question.options.length || question.blanks.length)) throw new Error(`題組「${title}」的選擇題和填空題不能有 > 開頭的行，引文放在題組外面：${prompt}`);
  const notes = { ...(explanation && { explanation }), ...(guidance && { guidance }) };
  if (question.options.length) {
    const options = question.options.map((option, index) => ({ value: 'ABCD'[index], label: `${'ABCD'[index]}. ${option.label}` }));
    const answers = question.options.flatMap((option, index) => option.right ? ['ABCD'[index]] : []);
    if (options.length !== 4 || answers.length !== 1) throw new Error(`題組「${title}」的選擇題要四個選項、一個正解：${prompt}`);
    return { type: 'choice', prompt, options, multiple: false, answers, ...notes };
  }
  if (question.blanks.length) {
    if (prompt.split('______').length !== question.blanks.length + 1) throw new Error(`題組「${title}」的空格數和答案數不同：${prompt}`);
    // 句子整句顯示，作答格放在下面：格子插進句中會把句子拆成好幾行，讀不順
    const parts = [{ text: prompt }, ...question.blanks.map((_, index) => ({ blank: { hint: question.blanks.length > 1 ? `第 ${index + 1} 格` : '', unit: '' } }))];
    return { type: 'fill', prompt: '', parts, answers: question.blanks, ...notes };
  }
  if (!reference) throw new Error(`題組「${title}」有題目沒有答案：${prompt}`);
  if (question.short) {
    if (!['形容詞', '動詞', '其他', '句子'].includes(question.short)) throw new Error(`題組「${title}」的短答要標形容詞、動詞、其他或句子：${prompt}`);
    return { type: 'essay', short: question.short, prompt, reference, ...notes, placeholder: question.short === '句子' ? '用中文寫大意' : '寫下中文意思' };
  }
  return question.write ? { type: 'essay', prompt, reference } : { type: 'reveal', prompt, reference };
}

function parseLesson(source, number) {
  const [, head = '', body] = /^(?:---\n([\s\S]*?)\n---\n)?([\s\S]*)$/.exec(source.replace(/\r\n/g, '\n').replace(/\(([A-J])\) (?=\S)/g, '($1)\u00a0'));
  const list = name => new RegExp(`^${name}：(.+)$`, 'm').exec(head)?.[1].split('、').map(word => word.trim().toLowerCase()) ?? [];
  // 一字多義：`address（演說）` 指這個字的這個意思，沒標意思就是整個字
  const entries = name => list(name).map(item => { const [, word, sense = ''] = /^([^（]*)(?:（(.*)）)?$/.exec(item) ?? [, item]; return { word: word.trim(), sense: sense.trim() }; });
  const samples = entries('例字'), transfer = entries('遷移');
  const quizGroups = [];
  const text = body.replace(/^```quiz (.+)\n([\s\S]*?)\n```$/gm, (whole, title, content) => {
    const start = `［題組 ${number}-${quizGroups.length + 1}｜${title}］`;
    const questions = content.trim().split(/\n[ \t]*\n(?=\? )/).map(item => parseQuestion(item, title));
    questions.forEach((question, index) => { question.title = questions.length > 1 ? `${title} ${index + 1}` : title; });
    // 整組都是「看答案」的題目沒有分數可算
    const scored = questions.some(item => ['choice', 'fill'].includes(item.type));
    quizGroups.push({ start, count: 1, ...(scored && { scoreFillPerBlank: true }), questions });
    return start;
  // 音標裡的重音記號前面會被瀏覽器斷行，用不可見的連字符號黏住
  }).replace(/\/[^/\s]*[ˈˌəɪɛʌɔɑʊæɝɚ][^/\s]*\//g, sound => sound.replace(/(?=[ˈˌ])/g, '\u2060')).trim();
  return { samples: samples.map(item => item.word), transfer: transfer.map(item => item.word), entries: { samples, transfer }, extra: list('外加'), names: list('人名'),
    // 題組的圍欄先拿掉，不然整段題目會被當成反引號裡的片段略過
    body: body.replace(/^```.*$/gm, ''), text, quizGroups };
}

// 用詞規則：user 說怪的詞才列，每條附壞例與好例，由測試驗證規則本身
const wording = JSON.parse(fs.readFileSync(path.join(root, 'english-lessons', 'wording.json'), 'utf8')).map(rule => ({ ...rule, pattern: new RegExp(rule.pattern, 'gu') }));
function checkWording(text) {
  return text.split('\n').flatMap(line => wording.flatMap(rule => [...line.matchAll(rule.pattern)]
    .map(match => `用詞「${match[0]}」改成${rule.use}：${line.trim().slice(0, 40)}`)));
}

// 驗收同一個字的另一個意思：字可以出現過，這個意思不行。
// 程式只比對寫出來的中文，「處理」和「應付」會當成兩個意思，近義的重複要靠審稿。
function checkSense(word, sense, lesson, before, past, questions) {
  const issues = [];
  const glossed = text => new RegExp(`\\b${word}\\**（[^）]*${sense.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(text);
  const check = (entries, text, where) => {
    const same = entries.filter(item => item.word === word);
    if (same.some(item => item.sense === sense) || glossed(text)) issues.push(`驗收用的意思${where}出現過：${word}（${sense}）`);
    else if (same.some(item => !item.sense)) issues.push(`${word} ${where}也用過，檔頭要標出那次的意思`);
  };
  check(lesson.entries.samples, before, '前面已經');
  for (const item of past) check([...item.entries.samples, ...item.entries.transfer], item.body, `在${item.where}`);
  const asks = questions.some(item => new RegExp(`\\b${word}`, 'i').test([item.prompt, ...(item.parts ?? []).map(part => part.text ?? '')].join(' '))
    && [item.reference, item.explanation, ...(item.options ?? []).map(option => option.label)].join('\n').includes(sense));
  if (!asks) issues.push(`沒考到這個意思：${word}（${sense}）`);
  return issues;
}

// 歷屆試題的選擇題答案（大考中心公布），題組標題以「114 年」這種年份開頭就要對得上
const examKeys = JSON.parse(fs.readFileSync(path.join(root, 'english-lessons', 'exam-keys.json'), 'utf8'));
function checkExam(quizGroups) {
  return quizGroups.flatMap(group => group.questions).filter(item => item.type === 'fill').flatMap(item => {
    const year = /^(\d{3}) 年/.exec(item.title)?.[1], number = /第 (\d+) 題/.exec(item.parts[0].text)?.[1], answer = item.answers[0][0];
    if (!year || !number) return [];
    if (!examKeys[year]) return [`exam-keys.json 沒有 ${year} 年的答案`];
    return examKeys[year][number] && examKeys[year][number] !== answer ? [`${year} 年第 ${number} 題的官方答案是 ${examKeys[year][number]}，不是 ${answer}`] : [];
  });
}

// earlier：網站上排在這一頁前面的頁，依序是 { where: '第 1 篇', source }
function checkLesson(number, plan, source, levels, earlier = []) { return checkPage({ kind: 'lesson', number }, plan, source, levels, earlier); }

function checkPage({ kind, number }, plan, source, levels, earlier = []) {
  const issues = [];
  if (!plan.has(number)) return [`plan.md 沒有第 ${number} 篇`];
  let lesson;
  try { lesson = parseLesson(source, number); } catch (error) { return [error.message]; }
  const past = earlier.map(item => ({ ...parseLesson(item.source, 0), where: item.where }));
  const questions = lesson.quizGroups.flatMap(group => group.questions);
  const asked = questions.map(item => [item.prompt, ...(item.parts ?? []).map(part => part.text ?? ''), ...(item.answers ?? []).flat(),
    ...(item.options ?? []).map(option => option.label.slice(3)), item.reference ?? ''].join('\n')).join('\n');
  const notes = questions.map(item => [item.explanation, item.guidance].join('\n')).join('\n');
  const formsOf = text => new Set(english(text).flatMap(lemmas));
  const tested = formsOf(asked), used = formsOf(lesson.body);
  issues.push(...checkExam(lesson.quizGroups));
  // 練習是分組做的，一組太長就沒有可以停下來的地方；量不夠則 user 得自己另外找題目
  if (kind === 'practice') {
    const days = Math.min(plan.get(number).days, 2);
    if (questions.length < 12 * days || questions.length > 20 * days) issues.push(`練習 ${questions.length} 題，這篇要 ${12 * days}～${20 * days} 題`);
    for (const group of lesson.quizGroups) if (group.questions.length > 6) issues.push(`一組超過 6 題：${group.start}`);
  }
  // 教的是方法：驗收要用前面沒出現過的字，學生才不能靠記憶答對。教大題做法的篇沒有遷移的字，改用沒看過的短文
  const heading = lesson.transfer.length ? '沒教過的字' : /^## 沒看過的題目$/m.test(lesson.body) ? '沒看過的題目' : '沒看過的短文';
  const [before, after] = kind === 'lesson' ? lesson.body.split(new RegExp(`^## ${heading}$`, 'm')) : [lesson.body, ''];
  if (after === undefined) issues.push(`沒有「## ${heading}」這一段`);
  else if (kind === 'lesson' && !lesson.text.split(`## ${heading}`)[1].includes('［題組 ')) issues.push(`「## ${heading}」沒有題目`);
  const seen = formsOf(before);
  for (const { word, sense } of lesson.entries.transfer) {
    if (!tested.has(word)) issues.push(`沒考到：${word}`);
    if (sense) { issues.push(...checkSense(word, sense, lesson, before, past, questions)); continue; }
    if (seen.has(word)) issues.push(`驗收用的字前面已經出現過：${word}`);
    const taught = past.find(item => formsOf(item.body).has(word));
    if (taught) issues.push(`驗收用的字在${taught.where}出現過：${word}`);
  }
  for (const word of lesson.samples) if (!used.has(word)) issues.push(`例字沒有用到：${word}`);
  // 新手讀得完的量；要放寬先改 writing-guide.md 的負擔上限
  if (kind === 'lesson' && questions.length > 20) issues.push(`題目 ${questions.length} 題，超過 20 題`);
  // 同一句再考一次只測得出記不記得答案，要換新句子
  const sentences = page => page.quizGroups.flatMap(group => group.questions).map(item => [item.prompt, ...(item.parts ?? []).map(part => part.text ?? '')].join('\n').split('\n')
    .find(line => english(line).length >= 5)?.replace(/\*\*/g, '').trim()).filter(Boolean);
  for (const page of past) {
    const used = new Set(sentences(page));
    for (const line of sentences(lesson)) if (used.has(line)) issues.push(`句子和${page.where}重複：${line.slice(0, 40)}`);
  }
  // 第 7 篇起用考試難度的文章：難字先不提示，作答後在詳解或生字題註明；前面教過的字不必重註
  const exam = number >= 7;
  const taught = exam ? past.flatMap(item => [...item.samples, ...item.transfer]) : [];
  const allowed = new Set([...lesson.samples, ...lesson.transfer, ...lesson.extra, ...lesson.names, ...taught, ...basics]);
  // 字首字尾片段寫在反引號裡，不算單字；縮寫斷開的尾巴也不算
  const outside = new Set(english([lesson.text, asked, notes].join('\n').replace(/n['’]t\b/g, ' ').replace(/['’](?:s|re|ve|ll|d|m)\b/g, ' '))
    .filter(word => word.length > 2 && !/^[A-Z]{2,}$/.test(word))
    .filter(word => !lemmas(word).some(item => levels[item] || allowed.has(item))
      && !word.split('-').every(piece => lemmas(piece).some(item => levels[item]))).map(word => word.toLowerCase()));
  for (const word of outside) issues.push(`字表外的字：${word}`);
  const glossary = exam ? `${lesson.text}\n${asked}\n${notes}` : lesson.text;
  // 對照表同一列另一格就有中文，等於已經註明
  const rows = glossary.split('\n').filter(line => /^\|.*\|$/.test(line) && line.split('|').some(cell => /\p{Script=Han}/u.test(cell)));
  const glossed = new Set([...[...glossary.matchAll(/([A-Za-z-]+)\**（/g)].map(match => match[1]), ...english(rows.join('\n'))].flatMap(word => lemmas(word)));
  const hard = new Set(english([lesson.text, asked].join('\n')).filter(word => {
    const known = lemmas(word).filter(item => levels[item] || allowed.has(item));
    return known.length && !known.some(item => levels[item] < 4 || allowed.has(item) || glossed.has(item));
  }).map(word => word.toLowerCase()));
  for (const word of hard) issues.push(`第 4 級以上的字沒有註明中文：${word}`);
  for (const word of lesson.extra) if (!glossed.has(word)) issues.push(`外加的字沒有在內文註明中文：${word}`);
  const choices = questions.filter(item => item.type === 'choice');
  for (const letter of 'ABCD') {
    const count = choices.filter(item => item.answers[0] === letter).length;
    if (choices.length >= 8 && count > choices.length * 0.4) issues.push(`選擇題正解集中在 ${letter}：${count}／${choices.length}`);
  }
  for (const item of choices) {
    if (new Set(item.options.map(option => option.label.slice(3))).size < 4) issues.push(`選項重複：${item.prompt.slice(0, 40)}`);
    if (!item.explanation) issues.push(`選擇題沒有詳解：${item.prompt.slice(0, 40)}`);
  }
  for (const item of questions) if (item.type === 'fill') {
    if (!item.guidance) issues.push(`填空沒有提示：${item.parts[0].text?.slice(0, 40)}`);
    // 答案是選項代號時，提示裡出現同一個字母不算洩漏
    for (const answer of item.answers.flat()) if (answer.length > 1 && item.guidance?.toLowerCase().includes(answer.toLowerCase())) issues.push(`提示直接說出答案：${answer}`);
  }
  if (/\p{Extended_Pictographic}/u.test(source)) issues.push('有 emoji');
  issues.push(...checkWording(`${plan.get(number).title}\n${lesson.body}`));
  return issues;
}

// 教材教過的字（字表第 3 級以上），之後的頁要再出現，不然學生只見過一次。最後兩篇之後沒有頁可以放，不查
function checkReview(sources, levels) {
  const parsed = sources.map(item => ({ ...item, lesson: parseLesson(item.source, item.number) }));
  const forms = parsed.map(({ lesson }) => new Set(english([lesson.body, JSON.stringify(lesson.quizGroups)].join('\n')).flatMap(lemmas)));
  return parsed.flatMap((page, index) => page.kind !== 'lesson' || page.number > 13 ? [] : [...page.lesson.samples, ...page.lesson.transfer]
    .filter(word => levels[word] >= 3 && !forms.slice(index + 1).some(set => set.has(word)))
    .map(word => `${page.where}教過的字之後沒有再出現：${word}`));
}

const read = name => fs.readFileSync(path.join(root, 'english-lessons', name), 'utf8');
// 網站上的順序：每篇教材後面接它的練習
const pages = () => fs.readdirSync(path.join(root, 'english-lessons')).flatMap(name => {
  const [, kind, digits] = /^(lesson|practice)-(\d{2})\.md$/.exec(name) ?? [];
  return kind ? [{ name, kind, number: Number(digits), where: `第 ${Number(digits)} 篇${kind === 'practice' ? '的練習' : ''}` }] : [];
}).sort((a, b) => a.number - b.number || a.kind.localeCompare(b.kind));
const earlierThan = page => pages().filter(item => item.number < page.number || (item.number === page.number && item.kind < page.kind))
  .map(item => ({ where: item.where, source: read(item.name) }));

function buildRecord(page, plan) {
  const { text, quizGroups } = parseLesson(read(page.name), page.number);
  return { conversationId: pageId(page), project, title: page.kind === 'practice' ? `${page.number}. 練習` : plan.get(page.number).title,
    messages: [{ id: uuid(`lesson-desk/english/${page.kind}-${page.number}/text`), role: 'assistant', text }], subject, projectId, source: 'authored', quizGroups };
}

// 完成判定用：原稿通過檢查，而且網站上的就是這份原稿
function checkAuthored(id, record) {
  const page = pages().find(item => pageId(item) === id);
  if (!page) return ['english-lessons 沒有這篇的原稿'];
  const plan = readPlan(read('plan.md'));
  const issues = checkPage(page, plan, read(page.name), JSON.parse(read('wordlist.json')).words, earlierThan(page));
  if (!issues.length && JSON.stringify(buildRecord(page, plan)) !== JSON.stringify(record)) issues.push('網站上的教材和原稿不同，重跑 tools/build-english-lessons.cjs');
  return issues;
}

function publish(plan) {
  const records = pages().map(page => buildRecord(page, plan));
  for (const record of records) fs.writeFileSync(path.join(root, 'course-content', `${record.conversationId}.js`), wrap(record, '\n'));
  const manifestFile = path.join(root, 'chatgpt-course-export-manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  const entry = { name: project, projectId, kind: 'authored', subject, conversationIds: records.map(record => record.conversationId) };
  const at = manifest.projects.findIndex(item => item.projectId === projectId);
  if (at < 0) manifest.projects.push(entry); else manifest.projects[at] = entry;
  fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + '\n');
  const page = path.join(root, 'index.html');
  const html = fs.readFileSync(page, 'utf8');
  fs.writeFileSync(page, html.replace(/(<script id="course-catalog" type="application\/json">)([\s\S]*?)(<\/script>)/, (whole, open, json, close) => {
    const catalog = JSON.parse(json);
    catalog.projects = [...catalog.projects.filter(item => item.projectId !== projectId), { project, projectId, subject }];
    catalog.conversations = [...catalog.conversations.filter(item => item.projectId !== projectId), ...records.map(record => ({
      conversationId: record.conversationId, title: record.title, project, projectId, subject, version: sha256(JSON.stringify(record)).slice(0, 12) }))];
    catalog.expected = catalog.conversations.length;
    return open + JSON.stringify(catalog).replace(/</g, '\\u003c') + close;
  }));
  return records;
}

function main(args) {
  const plan = readPlan(read('plan.md'));
  const levels = JSON.parse(read('wordlist.json')).words;
  let failed = 0;
  for (const page of pages()) {
    const issues = checkPage(page, plan, read(page.name), levels, earlierThan(page));
    failed += issues.length;
    console.log(`${page.where} ${pageId(page).slice(0, 8)}：${issues.length ? `${issues.length} 個問題` : '通過'}`);
    for (const issue of issues) console.log(`  ${issue}`);
  }
  const review = checkReview(pages().map(page => ({ ...page, source: read(page.name) })), levels);
  failed += review.length;
  for (const issue of review) console.log(issue);
  if (failed) { process.exitCode = 1; return; }
  if (!args.includes('--check')) console.log(`已寫入 ${publish(plan).length} 篇`);
}

module.exports = { checkAuthored, checkLesson, checkPage, checkReview, checkWording, lemmas, lessonId, pages, pageId, parseLesson, readPlan };
if (require.main === module) {
  try { main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
