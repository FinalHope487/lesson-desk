const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { catalog, chapterNotes, checkAuthored, checkPage, notesSource, pageId, pages, parsePage } = require('./build-mixed-lessons.cjs');
const { readLesson } = require('./apply-original-cards.cjs');
const { checkRelease } = require('./course-quality.cjs');

const root = path.resolve(__dirname, '..');
const round = { name: 'round-1.md', kind: 'round', number: 1 };
const check = (source, data = {}) => checkPage(round, source, { figures: {}, text: {}, answers: {}, mentions: {}, ...data }, []).join('\n');
const options = '+ 一\n+ 二\n- 三\n- 四\n- 五';
const page = quiz => `# 練習\n\n\`\`\`\`quiz 測試\n${quiz}\n\`\`\`\``;

test('網站上的混合題和原稿一致，而且通過檢查', () => {
  assert.ok(pages().length);
  for (const item of pages()) {
    const id = pageId(item);
    assert.deepEqual(checkAuthored(id, readLesson(path.join(root, 'course-content', `${id}.js`)).record), []);
    assert.deepEqual(checkRelease(root, { ids: [id] }).issues, []);
  }
});

test('配分、選項和詳解不合格會被擋', () => {
  assert.equal(check(page(`? 哪些正確？\n${options}\n# 選擇與填答 2\n! 詳解。`)), '');
  assert.match(check(page(`? 哪些正確？\n${options}\n# 選擇與填答 2`)), /沒有詳解/);
  assert.match(check(page(`? 哪些正確？\n+ 一\n- 二\n# 選擇與填答 2\n! 詳解。`)), /要五個選項/);
  assert.match(check(page('? 說明。\n# 理由與實驗設計 4\n> 答案\n$ 1 要點')), /給分點加起來 1 分，配分是 4 分/);
  assert.match(check(page('? 說明。\n# 看圖 2\n> 答案\n$ 2 要點')), /題型和配分/);
});

test('填答和參考答案要等於重算的數值', () => {
  const fill = page('? 波長多少？\n= 884 ± 25 [nm]\n# 計算與化學式 2\n! 詳解。');
  assert.equal(check(fill, { answers: { 1: [883.9] } }), '');
  assert.match(check(fill, { answers: { 1: [660] } }), /第 1 格寫 884，重算是 660/);
  const essay = page('? 算出溫度。\n# 計算與化學式 2\n> 34 ℃\n$ 2 答案');
  assert.match(check(essay, { mentions: { 1: ['35 ℃'] } }), /沒有重算出來的 35 ℃/);
});

test('歷屆試題的答案要和官方公布的相同，題目不能漏', () => {
  const exam = page('@ 37\n^ CD\n# 選擇與填答 2\n! 思路。').replace('quiz 測試', 'quiz 111 年');
  assert.match(check(exam), /官方答案是 CE，不是 CD/);
  assert.match(check(exam), /111 年漏了第 39 題/);
  assert.match(check(exam), /應該是 56 分，這裡 2 分/);
});

test('圖、算出來的文字和站內連結都要找得到', () => {
  assert.match(check('# 練習\n\n![graph]'), /沒有這張圖：graph/);
  assert.match(check('# 練習\n\n文字', { figures: { graph: '<svg/>' } }), /圖沒有用到：graph/);
  // 參考答案裡的圖也要換上去；夾在句子裡換不了的要擋
  const drawn = answer => page(`? 畫圖。\n* \n# 圖表與作圖 2\n> ${answer}\n$ 2 要點`);
  const figures = { graph: '<svg/>' };
  assert.equal(check(drawn('![graph]'), { figures }), '');
  assert.match(check(drawn('如圖 ![graph]'), { figures }), /圖沒有換上去，記號要自己一行：graph/);
  assert.match(parsePage(round, drawn('![graph]'), { figures, text: {} }, []).quizGroups[0].questions[0].reference, /^```svg\n<svg\/>\n```$/);
  assert.match(check('# 練習\n\n{{value}} [[必修化學 99]]'), /沒有這段文字：value\n目錄沒有這一篇：必修化學 99/);
});

test('章節示範：八章都接得上，網站上的和原稿一致，格式不對會被擋', () => {
  const { notes, issues } = chapterNotes(catalog());
  assert.deepEqual(issues, []);
  assert.equal(Object.keys(notes).length, 8);
  assert.equal(fs.readFileSync(path.join(root, 'exam-notes.js'), 'utf8').replace(/\r\n/g, '\n'), notesSource(notes));
  const chapter = steps => chapterNotes(catalog(), `# 必修物理 8\n- 出處\n\n## 情境\n\n文字\n\n${steps}`, { figures: {}, text: {} }).issues.join('\n');
  assert.equal(chapter('? 說明。\n# 理由與實驗設計 1\n! 作法\n> 答案\n$ 1 要點'), '');
  assert.match(chapter('? 說明。\n# 理由與實驗設計 1\n> 答案\n$ 1 要點'), /沒有作法/);
  assert.match(chapterNotes(catalog(), '# 必修物理 99\n- 出處\n\n## 情境\n\n文字\n\n? 說明。', { figures: {}, text: {} }).issues.join(), /目錄沒有這一章/);
});

test('Reader 依學測規則計分：多選錯一個 1.2 分、錯兩個 0.4 分，全空 0 分；說明題算勾到的給分點', () => {
  const reader = fs.readFileSync(path.join(root, 'reader.js'), 'utf8');
  const source = /function earnedPoints\([\s\S]*?\n\}/.exec(reader)[0];
  const earned = new Function('fillMatches', `${source}; return earnedPoints;`)((value, accepted) => accepted.includes(value));
  const choice = { type: 'choice', multiple: true, points: 2, answers: ['A', 'B'], options: [...'ABCDE'].map(value => ({ value })) };
  const near = (value, expected) => assert.ok(Math.abs(value - expected) < 1e-9, `${value} 應該是 ${expected}`);
  near(earned(choice, ['A', 'B']), 2);
  near(earned(choice, ['A']), 1.2);
  near(earned(choice, ['A', 'C']), 0.4);
  near(earned(choice, ['C', 'D']), 0);
  near(earned(choice, []), 0);
  near(earned({ ...choice, multiple: false, answers: ['A'] }, ['B']), 0);
  near(earned({ type: 'fill', points: 3, answers: [['3'], ['3'], ['3']] }, ['3', '2', '3']), 2);
  near(earned({ type: 'essay', points: 4, rubric: [{ points: 1 }, { points: 1 }, { points: 2 }] }, ['x'], ['0', '2']), 3);
});
