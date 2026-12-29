const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { checkAuthored, checkLesson, checkPage, checkReview, checkWording, pageId, pages, parseLesson, readPlan } = require('./build-english-lessons.cjs');
const { readLesson } = require('./apply-original-cards.cjs');
const { checkRelease } = require('./course-quality.cjs');

const root = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, 'english-lessons', name), 'utf8');
const plan = readPlan(read('plan.md'));
const levels = JSON.parse(read('wordlist.json')).words;
const first = read('lesson-01.md');
const check = source => checkLesson(1, plan, source, levels).join('\n');

test('網站上的英文教材和原稿一致，而且通過檢查', () => {
  assert.ok(pages().length);
  for (const page of pages()) {
    const id = pageId(page);
    assert.deepEqual(checkAuthored(id, readLesson(path.join(root, 'course-content', `${id}.js`)).record), []);
    assert.deepEqual(checkRelease(root, { ids: [id] }).issues, []);
  }
});

test('驗收用的字先出現過、沒考到，或題目太多，都會被擋', () => {
  assert.equal(check(first), '');
  assert.match(check(first.replace('## 例題詳解', 'He was reluctant.\n\n## 例題詳解')), /前面已經出現過：reluctant/);
  assert.match(check(first.replace('- 記住\n', '- velvet\n')), /前面已經出現過：velvet/);
  assert.match(checkLesson(1, plan, first, levels, [{ where: '第 1 篇', source: 'A **spacious** hall.' }]).join('\n'), /在第 1 篇出現過：spacious/);
  assert.match(check(first.replace('遷移：', '遷移：fragile、')), /沒考到：fragile/);
  const extra = Array.from({ length: 20 }, () => '? 說出步驟。\n> 放回原句。').join('\n\n');
  assert.match(check(`${first}\n\`\`\`quiz 多的\n${extra}\n\`\`\`\n`), /超過 20 題/);
});

test('同一個字考另一個意思可以，考過的意思不行', () => {
  const quiz = `${first.replace('遷移：', '遷移：address（演說）、')}\n\`\`\`quiz 多義\n? Her opening address was short. address 是什麼意思？\n@ 形容詞\n> 演說\n\`\`\`\n`;
  const past = head => [{ where: '第 1 篇', source: `---\n例字：${head}\n---\nWe must address it.` }];
  const run = (source, earlier = []) => checkLesson(1, plan, source, levels, earlier).join('\n');
  assert.equal(run(quiz, past('address（處理）')), '');
  assert.match(run(quiz, past('address（演說）')), /在第 1 篇出現過：address（演說）/);
  assert.match(run(quiz, past('address')), /檔頭要標出那次的意思/);
  assert.match(run(quiz, [{ where: '第 1 篇', source: 'He gave an **address**（公開演說）.' }]), /在第 1 篇出現過：address（演說）/);
  assert.match(run(quiz.replace('> 演說', '> 地址')), /沒考到這個意思：address（演說）/);
});

test('難字沒註明中文、填空提示洩漏答案，都會被擋', () => {
  assert.match(check(`${first}\nIt was apparent.\n`), /沒有註明中文：apparent/);
  assert.match(check(`${first}\n\`\`\`quiz 填空\n? We must ______ it.\n= confirm\n~ 就是 confirm\n\`\`\`\n`), /提示直接說出答案：confirm/);
});

test('對照表同一列有中文就算註明，沒有中文的列不算', () => {
  assert.equal(check(`${first}\n| 字 | 意思 |\n|---|---|\n| apparent | 明顯的 |\n`), '');
  assert.match(check(`${first}\n| 字 | 例 |\n|---|---|\n| apparent | It is easy. |\n`), /沒有註明中文：apparent/);
});

test('大題篇用沒看過的短文驗收；選項代號不算洩漏答案；縮寫不算表外字', () => {
  const method = first.replace('\n遷移：', '、').replace('## 沒教過的字', '## 沒看過的短文');
  assert.equal(check(method), '');
  assert.match(check(method.replace('## 沒看過的短文', '## 其他')), /沒有「## 沒看過的短文」/);
  assert.match(check(method.replace(/(## 沒看過的短文\n[\s\S]*?)```quiz[\s\S]*?\n```\n/, '$1')), /「## 沒看過的短文」沒有題目/);
  assert.equal(check(`${first}\nI don't, didn’t and won't go.\n\n\`\`\`quiz 填代號\n? He ______ it.\n= B\n~ 看 before 後面的句子\n\`\`\`\n`), '');
});

test('選擇題裡的引文不會顯示，直接擋下', () => {
  const quiz = '```quiz 公告\n? 誰寫的？\n> Dear Tom\n- A\n+ B\n- C\n- D\n```\n';
  assert.throws(() => parseLesson(quiz, 1), /引文放在題組外面/);
  assert.equal(parseLesson(quiz.replace('> Dear Tom\n', ''), 1).quizGroups[0].questions.length, 1);
});

test('短答可以問名詞；連結的網址不算字表外的字；大題篇可以用題目驗收', () => {
  const quiz = '```quiz 字\n? **decision** 是什麼意思？\n@ 其他\n> 決定\n```\n';
  assert.equal(parseLesson(quiz, 1).quizGroups[0].questions[0].placeholder, '寫下中文意思');
  assert.throws(() => parseLesson(quiz.replace('其他', '名詞兒'), 1), /短答要標/);
  assert.doesNotMatch(check(`${first}\n[試題](https://www.zzqx.example/xmfile)\n`), /zzqx|xmfile/);
  assert.match(check(`${first}\n[zzqx](https://example.com)\n`), /字表外的字：zzqx/);
  const eighth = read('lesson-08.md');
  assert.doesNotMatch(checkLesson(8, plan, eighth, levels).join('\n'), /沒有「##/);
  assert.match(checkLesson(8, plan, eighth.replace('## 沒看過的題目', '## 題目'), levels).join('\n'), /沒有「## 沒看過的短文」/);
});

test('練習的題數、每組長度和句子重複，都會被擋', () => {
  const make = (counts, line = index => `She found the small key number ${index}.`) => counts.map((count, group) =>
    `\`\`\`quiz 第 ${group + 1} 組\n${Array.from({ length: count }, (_, index) => `? ${line(group * 10 + index)}\n> 她找到鑰匙。`).join('\n\n')}\n\`\`\``).join('\n\n');
  const run = (source, earlier = []) => checkPage({ kind: 'practice', number: 1 }, plan, source, levels, earlier).join('\n');
  assert.equal(run(make([4, 4, 4])), '');
  assert.match(run(make([4, 4])), /練習 8 題，這篇要 12～20 題/);
  assert.match(run(make([7, 5])), /一組超過 6 題/);
  assert.match(run(make([4, 4, 4]), [{ where: '第 1 篇', source: make([1]) }]), /句子和第 1 篇重複/);
});

test('第 7 篇起難字可以在作答後註明，前面教過的字不必重註；前 6 篇仍要在內文註明', () => {
  const quiz = '```quiz 難字\n? Her reason was quite ______ to all of us.\n- fragile\n- humid\n+ apparent\n- loyal\n! 很明顯：apparent（明顯的）、humid（潮濕的）、loyal（忠誠的）。\n```\n';
  const past = [{ where: '第 1 篇', source: '---\n例字：fragile\n---\nA **fragile** cup.' }];
  const run = (number, source = quiz, earlier = past) => checkPage({ kind: 'practice', number }, plan, source, levels, earlier).filter(issue => /沒有註明中文/.test(issue)).join('\n');
  assert.equal(run(7), '');
  assert.match(run(7, quiz.replace('（忠誠的）', '')), /沒有註明中文：loyal/);
  assert.match(run(7, quiz, []), /沒有註明中文：fragile/);
  assert.match(run(6), /沒有註明中文：apparent/);
});

test('真題的答案和官方公布的不同會被擋', () => {
  const run = (title, answer) => checkPage({ kind: 'practice', number: 13 }, plan, `\`\`\`quiz ${title}\n? 第 36 題：______\n= ${answer}\n~ 看圖。\n\`\`\``, levels).join('\n');
  assert.match(run('114 年第 35～38 題', 'B｜(B)'), /114 年第 36 題的官方答案是 C，不是 B/);
  assert.doesNotMatch(run('114 年第 35～38 題', 'C｜(C)'), /官方答案/);
  assert.match(run('110 年第 35～38 題', 'C'), /沒有 110 年的答案/);
});

test('教材教過的字之後沒有再出現，會列出來', () => {
  const page = (kind, number, source) => ({ kind, number, where: `第 ${number} 篇${kind === 'practice' ? '的練習' : ''}`, source });
  const taught = page('lesson', 1, '---\n例字：fragile\n---\nA **fragile** cup.');
  assert.deepEqual(checkReview([taught, page('practice', 1, 'A cup.')], levels), ['第 1 篇教過的字之後沒有再出現：fragile']);
  assert.deepEqual(checkReview([taught, page('practice', 2, '```quiz 只看字\n? **fragile** 是什麼意思？\n@ 形容詞\n> 易碎的\n```')], levels), []);
});

test('每條用詞規則擋得住壞例、放過好例，而且真的會擋下教材', () => {
  for (const rule of JSON.parse(read('wording.json'))) {
    assert.equal(checkWording(rule.bad).length, 1, rule.bad);
    assert.deepEqual(checkWording(rule.good), [], rule.good);
  }
  assert.match(check(`${first}\n先找零件。\n`), /用詞「零件」/);
});
