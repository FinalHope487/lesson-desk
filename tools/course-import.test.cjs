const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { createHash } = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const { test } = require('node:test');

const id = '11111111-1111-1111-1111-111111111111';
const assistantId = '22222222-2222-2222-2222-222222222222';
const userId = '33333333-3333-3333-3333-333333333333';
const sourceUrl = 'https://chatgpt.com/c/' + id;
const imageFingerprint = '2:2:' + 'b'.repeat(64);
const capture = {
  conversationId: id, sourceUrl, assistantId, branch: '1',
  observations: [
    { checklistKey: 'q', kind: 'question', sourceNeedle: 'answer' },
    { checklistKey: 'img', kind: 'image', sourceNeedle: 'original.png', pixelHash: imageFingerprint },
  ],
  messages: [
    { id: userId, role: 'user', text: 'question', blocks: [] },
    { id: assistantId, role: 'assistant', text: 'answer', blocks: [{ tex: ['x'], src: 'original.png' }] },
  ],
};

function setup(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'course-import-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  fs.mkdirSync(path.join(base, 'tools'));
  const cli = path.join(base, 'tools', 'course-import.cjs');
  fs.copyFileSync(path.join(__dirname, 'course-import.cjs'), cli);
  const target = path.join(base, '.course-batch', 'imports', id, 'attempt');
  const run = (command, ...args) => spawnSync(process.execPath, [cli, command, id, 'attempt', ...args], { encoding: 'utf8' });
  const write = (file, data) => fs.writeFileSync(file, JSON.stringify(data));
  const readStatus = () => JSON.parse(run('status').stdout);
  return { base, cli, target, run, write, readStatus };
}

function observations(target, replace = value => value) {
  const items = [
    {key:'q', kind:'question', location:'第一章', sourceNeedle:'answer', expected:'answer'},
    {key:'img', kind:'image', location:'第一章', sourceNeedle:'original.png', expected:imageFingerprint},
  ];
  const list = replace({ conversationId:id, branch:'1', assistantId, mode:'new', pending:[], items });
  const data = JSON.stringify(list);
  fs.writeFileSync(path.join(target,'source-checklist.json'),data);
  const rows = list.items.map(item => ({ key: item.key, actual: item.expected }));
  return {checklistHash:createHash('sha256').update(data).digest('hex'), observations:{desktop:rows,narrow:rows}};
}

test('保存來源後可續跑，拒絕覆寫與來源身分不符', t => {
  const { base, run, write, readStatus } = setup(t);
  const source = path.join(base, 'source.json');
  write(source, { ...capture, assistantId: userId });
  assert.equal(run('save', '1', source).status, 1);
  assert.equal(readStatus().stage, 'waiting-source');
  write(source, capture);
  assert.equal(run('save', '2', source).status, 1);
  assert.equal(run('save', '1', source).status, 0);
  const state = readStatus();
  assert.equal(state.stage, 'captured');
  assert.equal(run('save', '1', source).status, 1);
  assert.deepEqual(readStatus(), state);
});

test('候選、建置與瀏覽器證據須依序綁定，拒絕缺項或修改後的候選', t => {
  const { base, target, run, write, readStatus } = setup(t);
  const input = path.join(base, 'input.json');
  write(input, capture);
  assert.equal(run('save', '1', input).status, 0);
  const candidate = path.join(target, 'candidate.json');
  const annotationAliases = [{ from: 'old:anchor:1', to: 'assistant:anchor:1', role: 'assistant', text: 'answer' }];
  const leadIns = [{ text: '前導題' }];
  const lesson = { conversationId: id, messages: capture.messages, annotationAliases, leadIns, title: '教材',
    project: '舊專案', projectId: '舊 ID', subject: '數學' };
  write(candidate, lesson);
  const { branch, sourceHash, candidateHash, stage } = readStatus();
  assert.equal(stage, 'candidate');
  const artifact = 'candidate.js';
  const record = JSON.stringify({ conversationId: id, messages: capture.messages });
  const contents = 'document.currentScript.lessonRecord = JSON.parse(' + JSON.stringify(record) + ');';
  fs.writeFileSync(path.join(target, artifact), contents);
  const artifactHash = createHash('sha256').update(contents).digest('hex');
  const evidence = { branch, sourceHash, candidateHash, artifact, artifactHash, proof: 'local audit exit 0' };
  write(input, evidence);
  assert.match(run('record', 'build', input).stderr, /教材與候選/);
  const builtLesson = { ...lesson, project: '必修物理', projectId: 'g-p-' + 'a'.repeat(32), subject: '物理' };
  // 不只檢查原先列舉的欄位，也拒絕其他教材資料缺失、變更或增加。
  for (const changed of [
    { ...builtLesson, leadIns: undefined },
    { ...builtLesson, leadIns: [{ text: '不同前導題' }] },
    { ...builtLesson, title: '不同標題' },
    { ...builtLesson, extra: true },
  ]) {
    const script = 'document.currentScript.lessonRecord = JSON.parse(' + JSON.stringify(JSON.stringify(changed)) + ');';
    fs.writeFileSync(path.join(target, artifact), script);
    write(input, { ...evidence, artifactHash: createHash('sha256').update(script).digest('hex') });
    assert.match(run('record', 'build', input).stderr, /教材與候選/);
    assert.equal(readStatus().stage, 'candidate');
  }
  const matchingRecord = JSON.stringify(builtLesson);
  const matchingContents = 'document.currentScript.lessonRecord = JSON.parse(' + JSON.stringify(matchingRecord) + ');';
  fs.writeFileSync(path.join(target, artifact), matchingContents);
  evidence.artifactHash = createHash('sha256').update(matchingContents).digest('hex');
  write(input, evidence);
  assert.equal(run('record', 'build', input).status, 0);
  assert.equal(readStatus().stage, 'build');
  const stale = contents.replace('answer', 'stale');
  fs.writeFileSync(path.join(target, artifact), stale);
  write(input, { ...evidence, artifactHash: createHash('sha256').update(stale).digest('hex') });
  assert.match(run('record', 'build', input).stderr, /建置檔或其雜湊/);
  fs.writeFileSync(path.join(target, artifact), matchingContents);
  write(input, evidence);
  assert.equal(readStatus().stage, 'build');
  const checks = { sourceMatch: true, desktop: true, narrow: true, interactions: true, savedWork: true };
  const lessonVersion = 'a'.repeat(64);
  write(input, { ...evidence, lessonVersion, checks, pending: ['缺少題卡回饋'] });
  assert.match(run('record', 'browser', input).stderr, /瀏覽器對帳/);
  for (const invalid of [undefined, '', 'invalid', 'a'.repeat(63), ['a'.repeat(64)]]) {
    write(input, { ...evidence, lessonVersion: invalid, checks, pending: [] });
    assert.match(run('record', 'browser', input).stderr, /lessonVersion/);
    assert.equal(readStatus().stage, 'build');
    assert.equal(fs.existsSync(path.join(target, 'browser.json')), false);
  }
  write(input, { ...evidence, lessonVersion, checks, pending: [] });
  assert.match(run('record','browser',input).stderr,/原頁清單/);
  const browserBase = { ...evidence, lessonVersion, checks, pending: [] };
  const reject = (edit, message) => {
    write(input, { ...browserBase, ...observations(target, edit) });
    assert.match(run('record', 'browser', input).stderr, message);
    assert.equal(readStatus().stage, 'build');
  };
  reject(list => ({ ...list, items: list.items.slice(1) }), /漏列原頁項目：q/);
  reject(list => {
    list.items[1].expected = '2:2:' + 'a'.repeat(64);
    return list;
  }, /預期圖與原頁圖不符/);
  const old = JSON.stringify({ conversationId: id, annotations: { a: '舊註記' }, responses: { b: ['舊作答'] } });
  fs.writeFileSync(path.join(target, 'old-work.json'), old);
  reject(list => ({
    ...list, mode: 'reimport', oldWorkHash: createHash('sha256').update(old).digest('hex'),
    noAnswersReason: '無作答', items: [...list.items, { key: 'note', kind: 'saved-note', location: '第一章', expected: '舊註記' }],
  }), /缺少舊註記或舊作答/);
  const browserEvidence = { ...evidence, ...observations(target), lessonVersion, checks, pending: [] };
  write(input, { ...browserEvidence, observations: {
    ...browserEvidence.observations, narrow: [
      { key: 'q', actual: 'different answer' }, browserEvidence.observations.narrow[1],
    ],
  } });
  assert.match(run('record', 'browser', input).stderr, /narrow.*第一章.*different answer/);
  assert.equal(readStatus().stage, 'build');
  write(input, browserEvidence);
  assert.equal(run('record', 'browser', input).status, 0);
  assert.equal(readStatus().stage, 'browser');
  assert.deepEqual(readStatus().lessonVersions, [lessonVersion]);
  fs.appendFileSync(candidate, '\n');
  assert.match(run('status').stderr, /雜湊/);
  const listing = spawnSync(process.execPath, [path.join(base, 'tools', 'course-import.cjs'), 'status'], { encoding: 'utf8' });
  assert.equal(JSON.parse(listing.stdout)[0].stage, 'blocked');
});

test('Reader 探針在真瀏覽器抓到消失的正文、換錯的圖、串控及作答遺失', {
  skip: process.env.CHROME_PATH ? false : '以 CHROME_PATH 指定已安裝的 Chrome 或 Chromium',
}, t => {
  const { base, write } = setup(t);
  const entry = path.join(base, 'index.html');
  const plan = path.join(base, 'probes.json');
  for (const color of ['red', 'blue']) {
    fs.writeFileSync(path.join(base, color + '.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"><rect width="2" height="2" fill="' + color + '"/></svg>');
  }
  const fixture = ({ bad }) => `<meta charset="utf-8"><script>
    const library = new Map([['lesson', {}]]);
    function openLesson() {}
  </script>
  <p id="after" ${bad ? 'hidden' : ''}>正文仍在</p>
  <img id="figure" src="${bad ? 'blue.svg' : 'red.svg'}">
  <input id="control" type="number" value="0">
  <span id="result">0</span><span id="peer">0</span>
  <textarea id="answer"></textarea>
  <script>
    control.oninput = () => {
      result.innerText = Number(control.value) * 2;
      if (${bad}) peer.innerText = result.innerText;
    };
    answer.oninput = () => localStorage.setItem('answer', answer.value);
    if (!${bad}) answer.value = localStorage.getItem('answer') || '';
  </script>`;
  write(plan, { probes: [
    { key: 'boundary', kind: 'boundary', selector: '#after' },
    { key: 'image', kind: 'image', selector: '#figure' },
    { key: 'model', kind: 'model', selector: '#result', input: { selector: '#control', values: ['1', '2'], peers: ['#peer'] } },
    { key: 'saved', kind: 'saved-answer', selector: '#answer',
      actions: [{ selector: '#answer', fill: '保留這個作答' }, { reload: true }] },
  ] });
  const run = bad => {
    fs.writeFileSync(entry, fixture({ bad }));
    return spawnSync(process.execPath, [path.join(__dirname, 'reader-observations.cjs'), entry, 'lesson', plan],
      { encoding: 'utf8', timeout: 30000 });
  };
  const good = run(false);
  assert.equal(good.status, 0, good.stderr);
  const bad = run(true);
  assert.equal(bad.status, 1, bad.stderr);
  for (const viewport of ['desktop', 'narrow']) {
    const pass = JSON.parse(good.stdout)[viewport];
    const fail = JSON.parse(bad.stdout)[viewport];
    assert.equal(pass[0].actual, '正文仍在');
    assert.match(fail[0].error, /visible/);
    assert.match(pass[1].actual, /^2:2:[a-f0-9]{64}$/);
    assert.notEqual(fail[1].actual, pass[1].actual);
    assert.deepEqual(pass[2].actual, [{ input: '1', output: '2' }, { input: '2', output: '4' }]);
    assert.match(fail[2].error, /changed another model/);
    assert.equal(pass[3].actual, '保留這個作答');
    assert.equal(fail[3].actual, '');
    assert.ok(fs.existsSync(path.join(base, 'reader-' + viewport + '.png')));
  }
});

test('缺少單篇版本的舊瀏覽器證據可讀，且可追加新版驗收而不覆寫', t => {
  const { base, target, run, write, readStatus } = setup(t);
  const input = path.join(base, 'input.json');
  write(input, capture);
  assert.equal(run('save', '1', input).status, 0);
  const lesson = { conversationId: id, messages: capture.messages };
  write(path.join(target, 'candidate.json'), lesson);
  const { branch, sourceHash, candidateHash } = readStatus();
  const artifact = 'candidate.js';
  const contents = 'document.currentScript.lessonRecord = JSON.parse(' + JSON.stringify(JSON.stringify(lesson)) + ');';
  fs.writeFileSync(path.join(target, artifact), contents);
  const artifactHash = createHash('sha256').update(contents).digest('hex');
  const evidence = { branch, sourceHash, candidateHash, artifact, artifactHash, proof: 'local audit exit 0' };
  write(input, evidence);
  assert.equal(run('record', 'build', input).status, 0);
  const checks = { sourceMatch: true, desktop: true, narrow: true, interactions: true, savedWork: true };
  const legacy = { ...evidence, checks, pending: [] };
  const marker = path.join(target, 'browser.json');
  write(marker, legacy);
  const original = fs.readFileSync(marker);
  assert.equal(readStatus().stage, 'browser');
  assert.deepEqual(readStatus().lessonVersions, []);
  write(input, legacy);
  assert.match(run('record', 'browser', input).stderr, /lessonVersion/);
  const lessonVersion = 'b'.repeat(64);
  write(input, { ...legacy, ...observations(target), lessonVersion });
  assert.equal(run('record', 'browser', input).status, 0);
  assert.deepEqual(readStatus().lessonVersions, [lessonVersion]);
  assert.deepEqual(fs.readFileSync(marker), original);
  assert.equal(run('record', 'browser', input).status, 1);
});

test('本機接收器只接受同來源表單，成功後保存並關閉', { timeout: 10000 }, async t => {
  const { cli, target } = setup(t);
  const server = spawn(process.execPath, [cli, 'receive', id, 'attempt', '1']);
  t.after(() => server.kill());
  const closed = once(server, 'close');
  const chunks = [];
  const url = await new Promise((resolve, reject) => {
    server.stdout.on('data', chunk => {
      chunks.push(chunk);
      const text = Buffer.concat(chunks).toString('utf8');
      if (text.includes('\n')) resolve(new URL(text.split('\n')[0].trim()));
    });
    server.once('error', reject);
    server.once('close', code => reject(new Error('接收器提前結束，exit ' + code)));
  });
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal((await fetch(url)).status, 200);
  const body = new URLSearchParams({ capture: JSON.stringify(capture) });
  assert.equal((await fetch(url, { method: 'POST', headers: { Origin: 'https://chatgpt.com' }, body })).status, 403);
  assert.equal((await fetch(url, { method: 'POST', headers: { Origin: url.origin }, body })).status, 201);
  assert.equal((await closed)[0], 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(target, 'source-capture.json'), 'utf8')), capture);
});

test('瀏覽器擷取保留正文外的圖表、控制項與 TeX', {
  timeout: 15000,
  skip: !process.env.CHROME_PATH && '以 CHROME_PATH 指定已安裝的 Chrome 或 Chromium',
}, async t => {
  const { chromium } = require('playwright');
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route(sourceUrl, route => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><html><body>' +
      '<div data-message-author-role="user" data-message-id="' + userId + '">問題</div>' +
      '<div data-message-author-role="assistant" data-message-id="' + assistantId + '">' +
      '<div class="markdown"><p>公式</p><math><semantics><mi>x</mi>' +
      '<annotation encoding="application/x-tex">x</annotation></semantics></math></div>' +
      '<svg width="100" height="100"><circle cx="30" cy="30" r="10"/></svg>' +
      '<input type="range" aria-label="計息頻率" min="1" max="12" value="6"></div>' +
      '<div hidden data-message-author-role="assistant" data-message-id="' + userId + '">隱藏分支</div>' +
      '</body></html>',
  }));
  await page.goto(sourceUrl);
  const script = fs.readFileSync(path.join(__dirname, 'capture-course-page.js'), 'utf8').trim();
  const observation = { block: 1, action: '檢視圖表資料表' };
  const options = { conversationId: id, assistantId, branch: '1', observations: [observation] };
  const result = await page.evaluate(script + '(' + JSON.stringify(options) + ')');
  assert.deepEqual(result.messages.map(message => message.id), [userId, assistantId]);
  assert.deepEqual(result.messages[1].blocks.flatMap(block => block.tex), ['x']);
  assert.deepEqual(result.observations, [observation]);
  assert.equal(result.messages[1].blocks.flatMap(block => block.assets)[0].tag, 'svg');
  assert.equal(result.messages[1].blocks.flatMap(block => block.controls)[0].value, '6');
  await assert.rejects(page.evaluate(script + '(' + JSON.stringify({ ...options, assistantId: userId }) + ')'), /回覆在原頁不可見/);
});

test('新版 ChatGPT 訊息標記擷取 TeX，不混入排版後的 MathML 文字', {
  timeout: 15000,
  skip: !process.env.CHROME_PATH && '以 CHROME_PATH 指定已安裝的 Chrome 或 Chromium',
}, async t => {
  const { chromium } = require('playwright');
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route(sourceUrl, route => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><html><body>' +
      '<div data-chatgpt-search-message-ids="' + userId + '" data-content-search-unit-key="' + id + ':user">' +
      '<div data-user-message-bubble="true">問題</div></div>' +
      '<div data-chatgpt-assistant-response data-chatgpt-search-message-ids="' + assistantId + '">' +
      '<div data-response-body><p>公式 <span class="katex"><span class="katex-mathml"><math><semantics><mi>x</mi>' +
      '<annotation encoding="application/x-tex">x^2</annotation></semantics></math></span>' +
      '<span class="katex-html" aria-hidden="true">x²</span></span></p></div></div>' +
      '</body></html>',
  }));
  await page.goto(sourceUrl);
  const script = fs.readFileSync(path.join(__dirname, 'capture-course-page.js'), 'utf8').trim();
  const options = { conversationId: id, assistantId, branch: '1' };
  const result = await page.evaluate(script + '(' + JSON.stringify(options) + ')');
  assert.deepEqual(result.messages.map(message => message.role), ['user', 'assistant']);
  assert.match(result.messages[1].text, /\\\(x\^2\\\)/);
  assert.doesNotMatch(result.messages[1].text, /x²/);
});
