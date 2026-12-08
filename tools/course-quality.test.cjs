const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');
const root = path.join(__dirname, '..');
const manifest = require('../chatgpt-course-export-manifest.json');
const ids = manifest.projects.find(project => project.name === '選修數學甲 I').conversationIds;
const script = data => `document.currentScript.lessonRecord = JSON.parse(${JSON.stringify(JSON.stringify(data))});\n`;
const chapter = '本章綜合習題';
const quiz = { start: chapter, questions: [{ type: 'choice', title: '第 1 題', prompt: '題幹', options: [{ value: 'A', label: '答案' }], answers: ['A'] }] };

function quality() { return require('./course-quality.cjs'); }

test('編號卡片完整列出序號、標題與說明，單獨兩位數不能單憑外觀判錯', () => {
  const outline = [['01', '甲', '摘要甲'], ['02', '乙', '摘要乙'], ['03', '丙', '摘要丙']];
  const evidence = { outline: { heading: '教學順序', items: outline } };
  const flat = '# 教學順序\n\n' + outline.flat().join('\n\n');
  const list = '# 教學順序\n\n' + outline.map(([, title, detail], index) => `${index + 1}. **${title}** — ${detail}`).join('\n');
  const scan = text => quality().checkLesson({ messages: [{ id: 'm', role: 'assistant', text }] }, evidence).map(issue => issue.code);
  assert.ok(scan(flat).includes('outline-structure'));
  assert.deepEqual(scan(list), []);
  assert.ok(scan(list.replace(/^1\./m, '4.')).includes('outline-structure'));
  assert.deepEqual(scan(list + '\n\n# 其他\n\n01\n\n獨立數值'), []);
});

test('原頁清冊每個項目都須對帳，缺漏、未完成或無效的候選定位不能過關', () => {
  const a = { key: 'm:asset:0', kind: 'asset' };
  const b = { key: 'm:control:0', kind: 'control' };
  const row = { key: a.key, classification: 'restored', target: 'messages/0/text', proof: '原頁圖例' };
  const target = { messages: [{ text: '候選圖' }] };
  const scan = rows => quality().checkCoverage([a, b], rows, target).map(issue => issue.code);
  assert.deepEqual(scan([row]), ['source-unmapped']);
  assert.deepEqual(scan([row, { key: b.key, classification: 'pending' }]), ['source-pending']);
  assert.deepEqual(scan([{ ...row, target: 'messages/1/text' }, { key: b.key, classification: 'decorative-excluded', proof: '宿主頁控制' }]), ['source-target']);
  assert.deepEqual(scan([row, { key: b.key, classification: 'decorative-excluded', proof: '宿主頁控制' }]), []);
});

test('客觀題答案、章節與題目數依來源釘住，申論可明示無答案', () => {
  const text = `## ${chapter}\n\n### 第 1 題\n\n題幹`;
  const evidence = { chapters: [{ title: chapter, questions: 1 }] };
  const scan = (chapterText, group) => quality().checkLesson({ messages: [{ id: 'm', role: 'assistant', text: chapterText }], quizGroups: group ? [group] : [] }, evidence).map(issue => issue.code);
  assert.deepEqual(scan(text, quiz), []);
  assert.ok(scan(text.replace(chapter,'練習'), quiz).includes('chapter-structure'));
  assert.ok(scan(`## ${chapter}`, null).includes('chapter-question-count'));
  const two = `## ${chapter}\n\n### 第 1 題\n\n題幹\n\n### 第 2 題\n\n題幹`;
  const partial = quality().checkLesson({ messages:[{ id:'m',role:'assistant',text:two }],quizGroups:[{ ...quiz,count:5 }] },
    { chapters:[{title:chapter,questions:2}] });
  assert.ok(partial.some(issue => issue.code === 'chapter-question-count'));
  const missingHint = quality().checkLesson({ messages:[{ id:'m',role:'assistant',text }],quizGroups:[quiz] },
    { chapters:[{title:chapter,questions:1,features:['hint']}] });
  assert.ok(missingHint.some(issue => issue.code === 'chapter-question-feature' && issue.feature === 'hint'));
  for (const answers of [undefined, [], ['B']]) assert.ok(scan(text, { ...quiz, questions: [{ ...quiz.questions[0], answers }] }).includes('question-answer'));
  assert.deepEqual(scan(text, { ...quiz, questions: [{ type:'essay', title:'第 1 題', prompt:'題幹', reference:'' }] }), []);
});

test('來源連結有網址才等價且匯出控制碼不進正式正文', () => {
  const url = 'https://example.org/guide';
  const scan = text => quality().checkLesson({ messages: [{ id: 'm', role: 'assistant', text }] }, { links: [url] }).map(issue => issue.code);
  assert.deepEqual(scan(`[課綱](${url})`), []);
  assert.ok(scan('課綱').includes('source-link'));
  assert.ok(scan(`\uE200url\uE202課綱\uE202${url}\uE201`).includes('source-link-marker'));
});

test('沒標語言的 SVG 區塊會顯示成原始碼，要擋下；刻意標成其他語言不算', () => {
  const svg = '<svg viewBox="0 0 1 1"></svg>';
  const scan = language => quality().checkLesson({ messages: [{ id: 'm', role: 'assistant', text: `\`\`\`${language}\n${svg}\n\`\`\`` }] }).map(issue => issue.code);
  assert.deepEqual(scan(''), ['unlabeled-svg']);
  assert.deepEqual(scan('svg'), []);
  assert.deepEqual(scan('xml'), []);
});

test('正式型錄須和 manifest、教材檔與內容版本一致', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'course-quality-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const id = '00000000-0000-4000-8000-000000000001';
  const data = { conversationId: id, title: '1. 課程', project: 'P', projectId: 'P1', subject: '數學', messages: [] };
  const version = require('node:crypto').createHash('sha256').update(JSON.stringify(data)).digest('hex').slice(0,12);
  const entry = { conversationId: id, title: data.title, project: data.project, projectId: data.projectId, subject: data.subject, version };
  const page = entries => fs.writeFileSync(path.join(dir, 'index.html'), `<script id="course-catalog" type="application/json">${JSON.stringify({conversations:entries})}</script>`);
  const file = path.join(dir, 'course-content', `${id}.js`);
  fs.mkdirSync(path.dirname(file));
  fs.writeFileSync(file, script(data));
  const scan = () => quality().checkRelease(dir, { manifest: {projects:[{kind:'subject',conversationIds:[id]}]}, publicFiles: [] }).issues.map(i => i.code);
  page([entry]); assert.deepEqual(scan(), []);
  page([entry,entry]); assert.ok(scan().includes('catalog-duplicate'));
  page([]); assert.ok(scan().includes('catalog-missing'));
  page([{...entry,version:'000000000000'}]); assert.ok(scan().includes('catalog-version'));
  fs.unlinkSync(file); assert.ok(scan().includes('lesson-file-missing'));
});

test('每篇講義名稱開頭固定是「數字. 章節名」', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'course-title-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const id = '00000000-0000-4000-8000-000000000001';
  fs.mkdirSync(path.join(dir, 'course-content'));
  const scan = title => {
    const data = { conversationId: id, title, project: 'P', projectId: 'P1', subject: '數學', messages: [] };
    const version = quality().sha256(JSON.stringify(data)).slice(0, 12);
    fs.writeFileSync(path.join(dir, 'course-content', `${id}.js`), script(data));
    fs.writeFileSync(path.join(dir, 'index.html'), `<script id="course-catalog" type="application/json">${JSON.stringify({ conversations: [{ conversationId: id, title, project: 'P', projectId: 'P1', subject: '數學', version }] })}</script>`);
    return quality().checkRelease(dir, { manifest: { projects: [{ kind: 'subject', conversationIds: [id] }] }, publicFiles: [] }).issues.map(i => i.code);
  };
  for (const title of ['1. 空間概念與空間向量', '12. X 射線']) assert.deepEqual(scan(title), [], title);
  for (const title of ['第一章 物理學', '第 7 章 波動', '空間向量', '1 空間向量', '1.空間向量', '1. ', '01. 空間向量', ' 1. 空間向量', '一. 空間向量'])
    assert.deepEqual(scan(title), ['title-format'], title);
  // 正式型錄全部篇目。
  const catalog = JSON.parse(/<script id="course-catalog" type="application\/json">([\s\S]*?)<\/script>/.exec(fs.readFileSync(path.join(root, 'index.html'), 'utf8'))[1]).conversations;
  assert.deepEqual(catalog.map(item => item.title).filter(title => !/^[1-9]\d*\. \S/.test(title)), []);
});

test('公開清單擋住來源與暫存檔，也擋在教材 schema 以外的欄位', () => {
  const files = ['index.html', 'course-exports/raw.json', '.course-batch/source.json', 'a/data.zip', 'scratch/probe.log', 'local-handouts/index.html'];
  assert.deepEqual(quality().checkPublicFiles(files).map(issue => issue.path), files.slice(1));
  const issues = quality().checkLesson({ messages: [{ id:'m', role:'assistant', text:'內容', rawCapture: {} }] });
  assert.ok(issues.some(issue => issue.code === 'public-field' && issue.path === 'messages/0/rawCapture'));
});

test('正式六篇共用同一套檢查，必須保留原頁必要互動、版型及章節', () => {
  assert.equal(ids.length, 6);
  const r = spawnSync(process.execPath, ['tools/course-quality.cjs', ...ids.map(id => `--lesson=${id}`)], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  assert.equal(JSON.parse(r.stdout).lessons, ids.length);
});

test('用六篇的正式產物注入真實退化，檢查能指出被移除的內容', () => {
  const { checkLesson, readLesson } = quality();
  const requirements = require('./course-requirements.json');
  for (const id of ids) {
    const record = readLesson(path.join(root,'course-content',id+'.js')).record;
    const requirement = requirements[id];
    const alter = edit => {
      const mutated = structuredClone(record);
      const message = mutated.messages.find(m => m.role === 'assistant');
      edit(message, mutated);
      return checkLesson(mutated, requirement).map(issue => issue.code);
    };
    const name = requirement.chapters[0].title;
    assert.ok(alter(m => { m.text = m.text.replaceAll(name, '其他標題'); }).includes('chapter-structure'), id);
    const table = requirement.structure.find(item => item.kind === 'table');
    assert.ok(alter(m => { m.text = m.text.replaceAll(table.columns[0], '其他欄位'); }).includes('source-structure'), id);
    if (requirement.widgets?.length) {
      const issues = alter(m => { m.id = 'not-the-reconciled-message'; });
      assert.equal(issues.filter(code => code === 'widget-binding').length, requirement.widgets.length, id);
    }
    if (requirement.outline) {
      const issues = alter(m => { m.text = m.text.replace(/^\d+\. \*\*(.+?)\*\* — (.+)$/gm, (_,title,detail) => `01\n\n${title}\n\n${detail}`); });
      assert.ok(issues.includes('outline-structure'), id);
    }
    if (requirement.links?.length) assert.ok(alter(m => { m.text = m.text.replaceAll(requirement.links[0], 'https://example.org/'); }).includes('source-link'), id);
  }
});

test('同一篇放兩個同型模型時各自綁定；少綁一個要報', () => {
  const { checkLesson, readLesson } = quality();
  const record = readLesson(path.join(root,'course-content','6b12ec91-3d18-83ee-a8b5-e7509fe65158.js')).record;
  const binding = lesson => checkLesson(lesson).filter(issue => issue.code === 'widget-binding');
  assert.deepEqual(binding(record), []);
  const mutated = structuredClone(record);
  const message = mutated.messages.find(item => item.role === 'assistant');
  message.text = message.text.replace('重新排列，即可得到等加速度運動的速度公式。', '整理後得到速度公式。');
  assert.deepEqual(binding(mutated).map(issue => [issue.expected, issue.actual]), [[2, 1]]);
});
