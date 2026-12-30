// 完成判準本身的測試。前半用手寫的頁面結構驗每條規則抓得到、也不誤報；最後一項確認目錄裡每篇教材都有現在這個版本的通過紀錄。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { audit, compare, settle, readReviewed, contentVersion, readRecord, glued, isQuiz, isModel, changedQuestions } = require('./source-parity.cjs');
const { syncVersions, adoptCapture } = require('./finish-lesson.cjs');
const { readLesson, wrap } = require('./apply-original-cards.cjs');

const root = path.resolve(__dirname, '..');
const text = (value, extra = {}) => ({ y: 'text', text: value, area: 'body', ...extra });
const region = extra => ({ y: 'region', text: '', kinds: [], options: [], checks: [], buttons: [], heads: [], client: false, ...extra });
const page = (items, groups = []) => ({ items, groups });
const rules = (source, shown, frames) => compare(page(source), page(shown), frames).map(item => item.rule).sort();

const intro = text('光合作用把光能轉換成化學能');
const law = text('總能量在轉換前後維持不變');

test('原頁和畫面相同就沒有差異；少一段、多一段、順序顛倒各自被抓到', () => {
  const end = text('呼吸作用分解有機物並釋出能量');
  assert.deepEqual(rules([intro, law, end], [intro, law, end]), []);
  assert.deepEqual(rules([intro, law, end], [intro, end]), ['lost-text']);
  assert.deepEqual(rules([intro, law], [intro, law, text('這一段原頁從來沒有寫過')]), ['extra-text']);
  assert.ok(rules([intro, law, end], [end, intro, law]).includes('moved'));
});

test('表格被拆成文字、圖不見、圖片少一張都不算完成', () => {
  const table = { y: 'table', cells: ['系列', '終點', '來曼', 'n＝1'], area: 'body' };
  assert.deepEqual(rules([intro, table], [intro, table]), []);
  assert.ok(rules([intro, table], [intro, ...table.cells.map(cell => text(cell))]).includes('table-as-text'));
  const figure = { y: 'figure', labels: ['甲', '乙'], shapes: 6, width: 300, area: 'body' };
  assert.deepEqual(rules([intro, figure], [intro]), ['lost-figure']);
  assert.deepEqual(rules([intro, { y: 'image', src: 'a', area: 'body' }], [intro]), ['lost-image']);
});

test('題目要在能作答的題卡裡，只剩正文文字或整題不見都算缺', () => {
  const quiz = region({ text: '理解檢查 何者正確？ 確認答案', kinds: ['radio'], buttons: ['確認答案'],
    options: [{ kind: 'radio-group', options: ['A. 電子放出光子', 'B. 電子吸收光子'] }] });
  const card = [text('何者正確？', { area: 'quiz' }), text('A. 電子放出光子', { area: 'quiz' }), text('B. 電子吸收光子', { area: 'quiz' })];
  assert.deepEqual(rules([intro, quiz], [intro, ...card]), []);
  assert.deepEqual(rules([intro, quiz], [intro]), ['lost-question']);
});

test('選項是一顆顆按鈕的題目也是題目；用滑桿和切換鈕操作的是模型', () => {
  assert.equal(isQuiz(region({ text: '最可能的單體是？', buttons: ['A. CH₃–CH₃', 'B. CH₂=CH–CH₃'] })), true);
  const compound = region({ text: '名目年利率 一年計息次數', kinds: ['slider'], options: [{ kind: 'radio-group', options: ['1 次', '12 次'] }] });
  assert.equal(isQuiz(compound), false);
  assert.equal(isModel(compound), true);
});

test('原頁有可操作的模型，畫面上沒有可操作的元件就是缺模型', () => {
  const model = region({ text: '調整角度 觀察力的分解', kinds: ['slider'], heads: ['力的分解'] });
  assert.deepEqual(rules([intro, model], [intro]), ['lost-model']);
  const frame = { items: [text('力的分解', { area: 'widget' }), { y: 'control', area: 'widget' }] };
  assert.deepEqual(rules([intro, model], [intro], [frame]), []);
});

test('題目同時留在正文與題卡、同一段出現兩次、兩段黏在一起都抓得到', () => {
  const stem = text('一定量的理想氣體從 300 K 加熱到 600 K');
  assert.ok(rules([intro, stem], [intro, stem, { ...stem, area: 'quiz' }]).includes('question-twice'));
  assert.ok(rules([intro, law], [intro, law, law]).includes('repeated-text'));
  assert.equal(glued('水平合力平衡水平方向無加速度', ['水平合力平衡', '水平方向無加速度']), true);
  assert.equal(glued('水平合力平衡：水平方向無加速度', ['水平合力平衡', '水平方向無加速度']), false);
});

test('網站做不到的承諾和不會動的成績面板，原頁有也不能留', () => {
  for (const value of ['— / 40', '0 / 8', '0%', '已掌握 0 / 10 項', '未批改 / 50', '尚未完成', '本章測驗成績', '[檢查答案]',
    '完成後把答案貼上來，我會逐題指出錯誤', '按下「提交並批改」後才會顯示分數', '申論題由後續對話依評分規準批改']) {
    assert.deepEqual(rules([intro, text(value)], [intro, text(value)]), ['dead-ui'], value);
    assert.deepEqual(rules([intro, text(value)], [intro]), [], `${value} 拿掉不算缺`);
  }
  assert.deepEqual(rules([intro, text('反應尚未完成時，濃度仍會改變')], [intro, text('反應尚未完成時，濃度仍會改變')]), []);
});

test('登記過的差異才放行；沒有理由的登記、已經用不到的登記都算錯', () => {
  const findings = [{ rule: 'lost-text', text: '圖中長條僅供視覺比較' }];
  assert.equal(settle(findings).open.length, 1);
  assert.deepEqual(settle(findings, [{ rule: 'lost-text', text: '圖中長條', reason: '改成表格' }]), { open: [], stale: [] });
  assert.equal(settle([], [{ rule: 'lost-text', text: '圖中長條', reason: '改成表格' }]).stale.length, 1);
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'parity-')), 'reviewed.json');
  fs.writeFileSync(file, JSON.stringify({ x: { items: [{ rule: 'lost-text', text: '圖', reason: ' ' }] } }));
  assert.throws(() => readReviewed(file), /理由/);
});

test('入口頁的版本號跟著教材與程式內容更新，內容沒變就不寫檔', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'versions-'));
  const id = '00000000-0000-0000-0000-000000000001';
  fs.mkdirSync(path.join(dir, 'course-content'));
  const lesson = title => fs.writeFileSync(path.join(dir, 'course-content', `${id}.js`),
    `document.currentScript.lessonRecord = JSON.parse(${JSON.stringify(JSON.stringify({ conversationId: id, title, messages: [] }))});\n`);
  lesson('甲');
  fs.writeFileSync(path.join(dir, 'reader.js'), 'one');
  fs.writeFileSync(path.join(dir, 'index.html'), `<script src="reader.js?v=000000000000"></script><script src="katex.min.js?v=0.16.11"></script>
<script id="course-catalog" type="application/json">{"conversations":[{"conversationId":"${id}","version":"x"}]}</script>`);
  assert.deepEqual(syncVersions(dir), ['reader.js', id]);
  assert.deepEqual(syncVersions(dir), []);
  assert.match(fs.readFileSync(path.join(dir, 'index.html'), 'utf8'), /katex\.min\.js\?v=0\.16\.11/);
  lesson('乙');
  assert.deepEqual(syncVersions(dir), [id]);
});

test('沒有原頁擷取、或擷取缺了元件程式，就不能宣稱完成', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capture-'));
  const id = '00000000-0000-0000-0000-000000000002';
  assert.throws(() => adoptCapture(dir, id), /沒有原頁擷取/);
  const run = path.join(dir, '.course-batch', 'imports', id, 'first');
  fs.mkdirSync(run, { recursive: true });
  const save = observations => fs.writeFileSync(path.join(run, 'source-capture.json'), JSON.stringify({ assistantId: 'a', observations,
    messages: [{ id: 'a', role: 'assistant', blocks: [{ html: '<div data-d-component="slider"></div>' }] }] }));
  save([]);
  assert.throws(() => adoptCapture(dir, id), /沒有元件程式/);
  save([{ kind: 'genui', code: 'x' }]);
  assert.equal(adoptCapture(dir, id), path.join(dir, '.course-batch', 'original-pages', `${id}.json`));
});

// 只比教材與元件檔，所以沒有私有擷取檔的電腦也查得了
test('粗體被公式或連結切斷時接回來，正常的粗體不動', () => {
  const { joinBold } = require('./rebuild-lesson.cjs');
  assert.equal(joinBold('**為什麼一整圈是 **\\(2\\pi\\)** 弧度？**'), '**為什麼一整圈是 \\(2\\pi\\) 弧度？**');
  assert.equal(joinBold('### **2. 週期 **\\(T\\)'), '### **2. 週期 \\(T\\)**');
  assert.equal(joinBold('\\(f(x)\\)** 不是 **\\(f\\)** 乘以 **\\(x\\)**。**'), '**\\(f(x)\\) 不是 \\(f\\) 乘以 \\(x\\)。**');
  assert.equal(joinBold('**圖****甲**'), '**圖甲**');
  assert.equal(joinBold('- **頻率 **\\(f\\)：每秒振動的次數。\n- **波長**：距離。'), '- **頻率 \\(f\\)**：每秒振動的次數。\n- **波長**：距離。');
  for (const same of ['**定義**：\\(x\\) 與 **\\(y\\)** 的和', '沒有粗體 2 ** 3', '**甲**和**乙**']) assert.equal(joinBold(same), same);
});

test('段落改寫後，前導題和舊註解一起跟到新位置', () => {
  const { followAnchors } = require('./apply-original-cards.cjs');
  const record = { leadIns: { 'm:old:1': { question: '題' }, 'm:keep:1': { answer: '答' } } };
  followAnchors(record, [{ from: 'm:old:1', to: 'm:new:1', role: 'assistant', previous: '**舊**', text: '舊' }]);
  assert.deepEqual(record.leadIns, { 'm:new:1': { question: '題' }, 'm:keep:1': { answer: '答' } });
  assert.equal(record.annotationAliases[0].to, 'm:new:1');
  // 再改一次：中間那一版也要留著，看過它的學生註解才跟得到
  followAnchors(record, [{ from: 'm:new:1', to: 'm:newer:1', role: 'assistant', previous: '新', text: '更新' }]);
  assert.deepEqual(record.annotationAliases, [{ from: 'm:old:1', to: 'm:newer:1', role: 'assistant', previous: '**舊**', text: '更新',
    also: [{ from: 'm:new:1', previous: '新' }] }]);
  // 舊資料有指向自己的別名：同一個位置記兩次會整筆被 Reader 拒收
  const self = { annotationAliases: [{ from: 'm:a:1', to: 'm:a:1', role: 'assistant', previous: 'A', text: 'A' }] };
  followAnchors(self, [{ from: 'm:a:1', to: 'm:b:1', role: 'assistant', previous: 'A', text: 'B' }]);
  assert.deepEqual(self.annotationAliases, [{ from: 'm:a:1', to: 'm:b:1', role: 'assistant', previous: 'A', text: 'B' }]);
  // 改回舊版再改：同一個位置只留最新一次，否則整筆被拒收；改回最早版時，別名改由中間版指回來
  const chain = (...texts) => {
    const record = {};
    for (let i = 1; i < texts.length; i++) followAnchors(record, [{ from: `m:${texts[i - 1]}:1`, to: `m:${texts[i]}:1`, role: 'assistant', previous: texts[i - 1], text: texts[i] }]);
    return record.annotationAliases.map(alias => [[alias, ...(alias.also ?? [])].map(step => step.previous).join(''), alias.text]);
  };
  assert.deepEqual(chain('a', 'b', 'c', 'b', 'd'), [['acb', 'd']]);
  assert.deepEqual(chain('a', 'b', 'a'), [['b', 'a']]);
  assert.deepEqual(chain('a', 'b', 'a', 'c'), [['ba', 'c']]);
});

test('題目要照原頁寫：濃縮題幹、改寫選項、公式重複貼上都抓得到；編號與補上的常數不算', () => {
  const source = '（1）某車以 \\(\\mathrm{72\\ km/h}\\) 的速率行駛 5 秒，求移動距離。 A. 函數的平均值為 \\(3\\) B. 若 \\(a\\ne0\\)，則一定成立';
  const check = question => changedQuestions([{ questions: [{ title: '第 1 題', type: 'choice', ...question }] }], source).length;
  const options = [{ value: 'A', label: 'A. 函數的平均值為 \\(3\\)' }, { value: 'B', label: 'B. 若 \\(a\\ne0\\)，則一定成立' }];
  assert.equal(check({ prompt: '1. 某車以 \\(72\\text{ km/h}\\) 的速率行駛 5 秒，求移動距離。\n\n取 g=10 m/s²。', options }), 0);
  assert.equal(check({ prompt: '依上方敘述作答。', options }), 0);
  assert.equal(check({ prompt: '車速 72 km/h、行駛 5 秒，距離為何？', options }), 1);
  assert.equal(check({ prompt: '', options: [options[0], { value: 'B', label: 'B. 不管條件如何都成立' }] }), 1);
  assert.equal(check({ prompt: '', options: [{ value: 'A', label: 'A. 函數的平均值為 3 3' }] }), 1);
});

test('故意弄壞正式教材，判準每一種都抓得到', async t => {
  const captures = path.join(root, '.course-batch', 'original-pages');
  if (!fs.existsSync(captures)) return t.skip('這台電腦沒有私有的原頁擷取');
  const site = fs.mkdtempSync(path.join(os.tmpdir(), 'parity-mutation-'));
  t.after(() => fs.rmSync(site, { recursive: true, force: true }));
  for (const name of fs.readdirSync(root).filter(item => /\.(?:js|css|html)$/.test(item) && item !== 'course-library.html')) fs.copyFileSync(path.join(root, name), path.join(site, name));
  // 不用 fs.cpSync：Windows 上路徑含中文時 Node 會整個崩潰
  for (const folder of ['course-content', 'course-widgets']) {
    fs.mkdirSync(path.join(site, folder));
    for (const name of fs.readdirSync(path.join(root, folder))) fs.copyFileSync(path.join(root, folder, name), path.join(site, folder, name));
  }
  const rotation = '6af8b721-b69c-83e8-ad56-94fd9ee5bd96', reaction = fs.readdirSync(path.join(root, 'course-widgets')).find(name => name.startsWith('6b12fe12')).slice(0, -3);
  for (const [, name] of fs.readFileSync(path.join(root, 'course-content', `${rotation}.js`), 'utf8').matchAll(/(course-media\/[\w./-]+)/g)) {
    fs.mkdirSync(path.dirname(path.join(site, name)), { recursive: true });
    fs.copyFileSync(path.join(root, name), path.join(site, name));
  }
  const damage = (id, change) => {
    const file = path.join(site, 'course-content', `${id}.js`);
    const { record, eol } = readLesson(path.join(root, 'course-content', `${id}.js`));
    change(record, record.messages.find(message => message.role === 'assistant'));
    fs.writeFileSync(file, wrap(record, eol));
  };
  const rules = async id => {
    const [result] = await audit({ lessons: [id], captures, entry: path.join(site, 'index.html') });
    assert.equal(result.error, undefined);
    return result.open.map(finding => finding.rule);
  };
  damage(rotation, () => {});
  assert.deepEqual(await rules(rotation), [], '沒弄壞時要通過');
  damage(rotation, record => { record.leadIns = Object.fromEntries(Object.entries(record.leadIns).map(([, value], i) => [`gone:${i}:1`, value])); });
  assert.ok((await rules(rotation)).includes('lost-lead-in'), '前導題掛不上');
  damage(rotation, record => { record.quizGroups[0].start = '不存在的起點'; });
  assert.ok((await rules(rotation)).includes('lost-group'), '題卡不見');
  damage(rotation, (_, message) => { message.text = message.text.replace('**\\(\\tau=rF\\) 只適用', '\\(\\tau=rF\\)** 只適用'); });
  assert.ok((await rules(rotation)).includes('raw-markup'), '露出星號');
  damage(rotation, (_, message) => { message.text = message.text.replace('這是上一節公式最重要的結果。', ''); });
  assert.ok((await rules(rotation)).includes('lost-text'), '少一句正文');
  const cube = record => record.quizGroups.flatMap(group => group.questions).find(question => question.title === '第四題｜表面積計算');
  damage(reaction, record => { cube(record).prompt = '邊長 6 cm 的正立方體切成 216 個小立方體，計算表面積。'; });
  assert.deepEqual(await rules(reaction), ['changed-question'], '題幹被濃縮');
  damage(reaction, record => { cube(record).answers[1] = ['1926']; });
  assert.deepEqual(await rules(reaction), ['wrong-answer'], '正解抄錯（1296 → 1926）');
  damage(reaction, () => {});
  fs.rmSync(path.join(site, 'course-widgets', `${reaction}.js`));
  fs.writeFileSync(path.join(site, 'course-widgets', 'index.js'), 'globalThis.lessonWidgetIndex = {};\n');
  assert.ok((await rules(reaction)).includes('lost-model'), '互動元件不見');
});

test('目錄裡每篇教材都有現在這個版本的比對通過紀錄', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const { conversations } = JSON.parse(/<script id="course-catalog" type="application\/json">([\s\S]*?)<\/script>/.exec(html)[1]);
  const record = readRecord(root);
  const missing = conversations.filter(item => record[item.conversationId]?.content !== contentVersion(root, item.conversationId));
  assert.deepEqual(missing.map(item => `${item.conversationId.slice(0, 8)} ${item.title}`), [],
    '這些教材改過之後還沒有重新比對。執行 node tools/finish-lesson.cjs <前8碼>…');
  assert.deepEqual(Object.keys(record).filter(id => !conversations.some(item => item.conversationId === id)), []);
});

test('網站把原頁並排列排成一排時，每張卡要逐字對得上原頁的列或欄', () => {
  const { compare } = require('./source-parity.cjs');
  const original = { items: [], groups: [], rows: ['高莖75%', '矮莖25%'] };
  const rules = groups => compare(original, { items: [], groups, questions: [] }, []).map(item => item.rule);
  assert.deepEqual(rules([['高莖 75%', '矮莖 25%']]), []);
  assert.deepEqual(rules([['高莖 75%', '矮莖 30%']]), ['wrong-cards']);
});
