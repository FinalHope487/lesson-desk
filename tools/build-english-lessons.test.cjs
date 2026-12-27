const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { checkAuthored, checkLesson, checkWording, lessonId, readPlan } = require('./build-english-lessons.cjs');
const { readLesson } = require('./apply-original-cards.cjs');
const { checkRelease } = require('./course-quality.cjs');

const root = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, 'english-lessons', name), 'utf8');
const plan = readPlan(read('plan.md'));
const levels = JSON.parse(read('wordlist.json')).words;
const first = read('lesson-01.md');
const check = source => checkLesson(1, plan, source, levels).join('\n');

test('網站上的英文教材和原稿一致，而且通過檢查', () => {
  const files = fs.readdirSync(path.join(root, 'english-lessons')).filter(item => /^lesson-\d{2}\.md$/.test(item));
  assert.ok(files.length);
  for (const name of files) {
    const id = lessonId(Number(name.slice(7, 9)));
    assert.deepEqual(checkAuthored(id, readLesson(path.join(root, 'course-content', `${id}.js`)).record), []);
    assert.deepEqual(checkRelease(root, { ids: [id] }).issues, []);
  }
});

test('驗收用的字先出現過、沒考到，或題目太多，都會被擋', () => {
  assert.equal(check(first), '');
  assert.match(check(first.replace('## 看我想一次', 'He was reluctant.\n\n## 看我想一次')), /前面已經出現過：reluctant/);
  assert.match(check(first.replace('- 記住\n', '- velvet\n')), /前面已經出現過：velvet/);
  assert.match(checkLesson(1, plan, first, levels, ['A **spacious** hall.']).join('\n'), /在第 1 篇出現過：spacious/);
  assert.match(check(first.replace('遷移：', '遷移：fragile、')), /沒考到：fragile/);
  const extra = Array.from({ length: 20 }, () => '? 說出步驟。\n> 放回原句。').join('\n\n');
  assert.match(check(`${first}\n\`\`\`quiz 多的\n${extra}\n\`\`\`\n`), /超過 20 題/);
});

test('同一個字考另一個意思可以，考過的意思不行', () => {
  const quiz = `${first.replace('遷移：', '遷移：address（演說）、')}\n\`\`\`quiz 多義\n? Her opening address was short. address 是什麼意思？\n@ 形容詞\n> 演說\n\`\`\`\n`;
  const past = head => [`---\n例字：${head}\n---\nWe must address it.`];
  const run = (source, earlier = []) => checkLesson(1, plan, source, levels, earlier).join('\n');
  assert.equal(run(quiz, past('address（處理）')), '');
  assert.match(run(quiz, past('address（演說）')), /在第 1 篇出現過：address（演說）/);
  assert.match(run(quiz, past('address')), /檔頭要標出那次的意思/);
  assert.match(run(quiz, ['He gave an **address**（公開演說）.']), /在第 1 篇出現過：address（演說）/);
  assert.match(run(quiz.replace('> 演說', '> 地址')), /沒考到這個意思：address（演說）/);
});

test('難字沒註明中文、填空提示洩漏答案，都會被擋', () => {
  assert.match(check(`${first}\nIt was apparent.\n`), /沒有註明中文：apparent/);
  assert.match(check(`${first}\n\`\`\`quiz 填空\n? We must ______ it.\n= confirm\n~ 就是 confirm\n\`\`\`\n`), /提示直接說出答案：confirm/);
});

test('每條用詞規則擋得住壞例、放過好例，而且真的會擋下教材', () => {
  for (const rule of JSON.parse(read('wording.json'))) {
    assert.equal(checkWording(rule.bad).length, 1, rule.bad);
    assert.deepEqual(checkWording(rule.good), [], rule.good);
  }
  assert.match(check(`${first}\n先找零件。\n`), /用詞「零件」/);
});
