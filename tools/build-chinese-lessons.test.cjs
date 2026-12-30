const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { checkAuthored, checkLesson, pageId, pageOf, pages, parseLesson } = require('./build-chinese-lessons.cjs');
const { readLesson } = require('./apply-original-cards.cjs');
const { checkRelease } = require('./course-quality.cjs');

const root = path.resolve(__dirname, '..');
const choice = (number, right, { explanation = 'A、B、C、D 的說明。', title = `第 ${number} 題` } = {}) =>
  `@ ${title}\n? 題幹 ${number}\n${['甲', '乙', '丙', '丁'].map((label, index) => `${index === right ? '+' : '-'} ${label}`).join('\n')}\n! ${explanation}\n~ 引導`;
const essay = (stated, answer, limit = 20) => `@ 第 13 題（簡答）\n? 用 ${limit} 字以內回答。\n= **參考寫法（${stated} 字）**\n\n${answer}\n# 提示\n~ 引導`;
const lesson = (questions, last = []) => `# 9. 測試\n\n${['重點整理', '解題步驟', '例題詳解', '易錯處', '複習', '基本練習', '沒看過的短文'].map(name => `## ${name}\n\n內文\n`).join('\n')}
\`\`\`\`quiz 測試\n${[...questions, ...last].join('\n\n')}\n\`\`\`\``;
const twelve = change => Array.from({ length: 12 }, (_, index) => choice(index + 1, index % 4, change?.[index + 1]));
const check = source => checkLesson({ name: 'lesson-09.md', number: 9 }, source).join('\n');

test('網站上的國文教材和原稿一致，而且通過檢查', () => {
  assert.ok(pages().length >= 23);
  assert.equal(new Set(pages().map(pageId)).size, pages().length);
  for (const page of pages()) {
    const id = pageId(page);
    assert.deepEqual(checkAuthored(id, readLesson(path.join(root, 'course-content', `${id}.js`)).record), []);
    assert.deepEqual(checkRelease(root, { ids: [id] }).issues, []);
  }
});

test('第 23 單元的編號不變，學生的作答與註解才接得上', () => {
  const { record } = readLesson(path.join(root, 'course-content', 'e08d06c6-d0b1-5b47-9e88-deade92d0f55.js'));
  assert.equal(pageId({ number: 23 }), record.conversationId);
  assert.equal(record.messages[0].id, '89e74939-2051-a0f0-4ba0-8e44f53470ad');
});

test('一個單元分成幾頁時，每頁有自己的編號', () => {
  assert.deepEqual(['lesson-05.md', 'lesson-20-1.md', 'lesson-20-1.cjs', 'guide.md'].flatMap(pageOf).map(page => page.number), [5, '20-1']);
  assert.equal(checkLesson({ name: 'lesson-20-1.md', number: '20-1' }, lesson(twelve()).replace('# 9. 測試', '# 20. 測試（1）：甲')).join(), '');
  assert.match(checkLesson({ name: 'lesson-20-2.md', number: '20-2' }, lesson(twelve()).replace('# 9. 測試', '# 20. 測試（1）：甲')).join(), /第一行要是「# 20\. 標題（2）」/);
});

test('詳解可以列點、題幹可以引文，不會被當成選項或答案', () => {
  const { quizGroups: [{ questions: [question] }] } = parseLesson('# 9. 測試\n\n````quiz 甲\n@ 第 1 題\n? 閱讀後作答。\n\n> 引文\n+ 對\n- 錯一\n- 錯二\n- 錯三\n! 說明\n\n- B 不對\n~ 引導\n````');
  assert.equal(question.prompt, '閱讀後作答。\n\n> 引文');
  assert.equal(question.options.length, 4);
  assert.equal(question.explanation, '說明\n\n- B 不對');
});

test('題號、詳解、多選標示、答案分布與簡答字數不合格會被擋', () => {
  assert.equal(check(lesson(twelve())), '');
  assert.match(check(lesson(twelve({ 3: { title: '第 5 題' } }))), /題號不接續/);
  assert.match(check(lesson(twelve({ 1: { explanation: '只說明 B 和 C。' } }))), /詳解沒有說明 D/);
  assert.match(check(lesson(twelve({ 1: { title: '第 1 題（多選）' } }))), /多選/);
  assert.match(check(lesson(Array.from({ length: 12 }, (_, index) => choice(index + 1, 0)))), /正解集中在 A/);
  assert.equal(check(lesson(twelve(), [essay(5, '一二三四五')])), '');
  assert.match(check(lesson(twelve(), [essay(6, '一二三四五')])), /實際 5 字，寫 6 字/);
  assert.match(check(lesson(twelve(), [essay(5, '一二三四五', 4)])), /上限 4 字/);
  assert.match(check(`${lesson(twelve())}\n\n  \`\`\`\`quiz 縮排\n${choice(13, 0)}\n\`\`\`\``), /圍欄沒有對上/);
  assert.match(check(`${lesson(twelve())}\n\n\`\`\`quiz 三個\n${choice(13, 0)}\n\`\`\``), /圍欄沒有對上/);
  assert.match(check(lesson(twelve()).replace('\n\n@ 第 7 題', '\n\`\`\`\` \n\n\`\`\`\`quiz 後半\n\n@ 第 7 題')), /圍欄沒有對上/);
  assert.match(check(lesson(twelve(), [`${essay(5, '一二三四五')}\n! 詳解`])), /簡答題不能有「!」/);
  assert.match(check(lesson([`${choice(1, 0)}\n= 答案`])), /選擇題不能有「=」/);
  const long = '一二三\n\n四五';
  assert.equal(check(lesson(twelve(), [essay(5, `${long}\n\n**自己核對**\n\n- 甲`)])), '');
  assert.match(check(lesson(twelve(), [essay(3, `${long}\n\n**自己核對**\n\n- 甲`)])), /實際 5 字，寫 3 字/);
  assert.equal(check(lesson(twelve(), [essay(5, long).replace('用 20 字以內回答', '文長不限')])), '');
  assert.match(check(lesson(twelve()).replace('## 易錯處', '## 其他')), /缺少「## 易錯處」/);
});
