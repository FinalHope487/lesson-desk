const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');

const root = path.resolve(__dirname, '../.course-batch/imports');
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const runName = /^[a-z0-9][a-z0-9-]{0,47}$/;
const sha256 = /^[a-f0-9]{64}$/;
const formLimit = 24 * 1024 * 1024;
const gates = ['build', 'browser'];
// 呈現版本改變後補登的瀏覽器紀錄；原紀錄保留。
const laterBrowser = /^browser-[a-f0-9]{64}\.json$/;
const browserChecks = ['sourceMatch', 'desktop', 'narrow', 'interactions', 'savedWork'];

function requireCondition(ok, message) {
  if (!ok) throw new Error(message);
}

function jsonFile(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}

function directory(dir) {
  const workspace = fs.realpathSync(path.resolve(__dirname, '..'));
  let current = workspace;
  for (const segment of path.relative(path.resolve(__dirname, '..'), dir).split(path.sep)) {
    current = path.join(current, segment);
    try {
      fs.mkdirSync(current);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    requireCondition(fs.lstatSync(current).isDirectory(), '私有目錄不可經由連結指向別處');
  }
  return dir;
}

function saveNew(file, value) {
  const temporary = path.join(path.dirname(file), randomUUID() + '.tmp');
  try {
    fs.writeFileSync(temporary, JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    fs.linkSync(temporary, file);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}

function hash(file) {
  requireCondition(fs.lstatSync(file).isFile(), '證據必須是一般檔案');
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function captureFile(dir) {
  return path.join(dir, 'source-capture.json');
}

function validateCapture(data, id, branch) {
  const url = new URL(data.sourceUrl);
  const messages = data.messages;
  requireCondition(data.conversationId === id && data.branch === branch &&
    url.origin === 'https://chatgpt.com' && !url.username && !url.password && !url.search && !url.hash &&
    url.pathname.replace(/\/$/, '').endsWith('/c/' + id) &&
    typeof branch === 'string' && (uuid.test(branch) || /^[1-9][0-9]*$/.test(branch)) &&
    uuid.test(data.assistantId) && (!uuid.test(branch) || branch === data.assistantId) &&
    Array.isArray(messages) && messages.every(item => item && uuid.test(item.id) && ['user', 'assistant'].includes(item.role) &&
      typeof item.text === 'string' && Array.isArray(item.blocks)) &&
    messages.some(item => item.role === 'user') &&
    messages.some(item => item.role === 'assistant' && item.id === data.assistantId && item.blocks.length) &&
    new Set(messages.map(item => item.id)).size === messages.length &&
    Array.isArray(data.observations), '原頁身分、分支或訊息資料不符');
}

function receive(dir, id, branch) {
  const destination = captureFile(dir);
  requireCondition(!fs.existsSync(destination), '已有原頁擷取，請沿用或另開匯入紀錄');
  const host = '127.0.0.1';
  const route = '/' + randomUUID();
  const respond = (response, status, body) => {
    response.writeHead(status, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; form-action 'self'; frame-ancestors 'none'",
    });
    response.end('<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><title>講義原頁擷取</title>' + body);
  };
  const server = http.createServer(async (request, response) => {
    const authority = host + ':' + server.address().port;
    if (request.url !== route || request.headers.host !== authority) return respond(response, 404, '找不到接收頁');
    if (request.method === 'GET') {
      return respond(response, 200, '<form method="post"><label>擷取資料<textarea name="capture" required></textarea></label><button>保存</button></form>');
    }
    const mediaType = request.headers['content-type']?.split(';')[0].trim().toLowerCase();
    if (request.method !== 'POST' || request.headers.origin !== 'http://' + authority ||
      mediaType !== 'application/x-www-form-urlencoded') {
      return respond(response, 403, '來源或提交格式不符');
    }
    try {
      let length = 0;
      const chunks = [];
      for await (const chunk of request) {
        length += chunk.length;
        if (length > formLimit) throw new Error('表單超過 24 MiB');
        chunks.push(chunk);
      }
      const fields = new URLSearchParams(Buffer.concat(chunks).toString('utf8')).getAll('capture');
      requireCondition(fields.length === 1, '缺少唯一擷取欄位');
      const data = JSON.parse(fields[0]);
      validateCapture(data, id, branch);
      saveNew(destination, data);
      console.log(JSON.stringify({ saved: destination, sha256: hash(destination) }));
      respond(response, 201, '已保存原頁擷取');
      server.close();
    } catch (error) {
      console.error(error.code ?? error.message);
      if (!response.destroyed) respond(response, 400, '未保存原頁擷取');
    }
  });
  server.requestTimeout = 60000;
  server.on('error', reportError);
  server.listen(0, host, () => console.log('http://' + host + ':' + server.address().port + route));
}

function candidateState(dir, id) {
  const source = captureFile(dir);
  const candidate = path.join(dir, 'candidate.json');
  if (!fs.existsSync(source)) return { stage: 'waiting-source' };
  const sourceHash = hash(source);
  const capture = jsonFile(source);
  validateCapture(capture, id, capture.branch);
  if (!fs.existsSync(candidate)) return { stage: 'captured', branch: capture.branch, sourceHash };
  const candidateHash = hash(candidate);
  const data = jsonFile(candidate);
  requireCondition(data.conversationId === id && Array.isArray(data.messages) &&
    data.messages.some(item => item.role === 'assistant' && typeof item.text === 'string'),
    '候選 JSON 與對話 ID 不符');
  return { stage: 'candidate', branch: capture.branch, sourceHash, candidateHash };
}

function verifyEvidence(dir, gate, evidence, state) {
  requireCondition(evidence.branch === state.branch && evidence.sourceHash === state.sourceHash &&
    evidence.candidateHash === state.candidateHash && typeof evidence.proof === 'string' && evidence.proof.trim(),
    '證據分支、雜湊或執行結果不符');
  requireCondition(typeof evidence.artifact === 'string' && /^[a-zA-Z0-9._-]+\.js$/.test(evidence.artifact) &&
    sha256.test(evidence.artifactHash),
    '建置檔或其雜湊不符');
  const artifact = path.join(dir, evidence.artifact);
  requireCondition(hash(artifact) === evidence.artifactHash, '建置檔或其雜湊不符');
  const script = fs.readFileSync(artifact, 'utf8').trim();
  const serialized = script.match(/^document\.currentScript\.lessonRecord = JSON\.parse\((.*)\);$/);
  requireCondition(serialized, '檔案不是講義建置器輸出的教材 JS');
  const built = JSON.parse(JSON.parse(serialized[1]));
  const candidate = jsonFile(path.join(dir, 'candidate.json'));
  // Builder 以 manifest 覆寫專案與科目欄位，其餘教材資料必須完整一致。
  const { project: builtProject, projectId: builtProjectId, subject: builtSubject, ...builtLesson } = built;
  const { project: candidateProject, projectId: candidateProjectId, subject: candidateSubject, ...candidateLesson } = candidate;
  requireCondition(isDeepStrictEqual(builtLesson, candidateLesson), '建置教材與候選正文或資產資料不符');
  if (gate === 'browser') {
    requireCondition(evidence.artifactHash === state.artifactHash && Array.isArray(evidence.pending) &&
      evidence.pending.length === 0 && browserChecks.every(check => evidence.checks?.[check] === true),
      '瀏覽器對帳仍缺必要證據');
  }
}

function status(dir, id) {
  const state = candidateState(dir, id);
  for (const [index, gate] of gates.entries()) {
    const marker = path.join(dir, gate + '.json');
    if (!fs.existsSync(marker)) continue;
    requireCondition(state.stage === (index === 0 ? 'candidate' : 'build'), '重匯階段不連續');
    const evidence = jsonFile(marker);
    verifyEvidence(dir, gate, evidence, state);
    state.stage = gate;
    state.artifactHash = evidence.artifactHash;
    // 批次對帳以 LF 換行的內容算雜湊，供兩邊比對同一候選。
    state.textHash = createHash('sha256')
      .update(fs.readFileSync(path.join(dir, evidence.artifact), 'utf8').replace(/\r\n/g, '\n')).digest('hex');
  }
  if (state.stage === 'browser') {
    state.lessonVersions = ['browser.json', ...fs.readdirSync(dir).filter(name => laterBrowser.test(name))].map(name => {
      const evidence = jsonFile(path.join(dir, name));
      verifyEvidence(dir, 'browser', evidence, state);
      return evidence.lessonVersion;
    }).filter(Boolean);
  }
  return state;
}

function importAttempts(imports, id) {
  requireCondition(!id || uuid.test(id), '匯入對話 ID 不符');
  if (!fs.existsSync(imports)) return [];
  requireCondition(path.relative(imports, fs.realpathSync(imports)) === '', '私有目錄不可經由連結指向別處');
  return fs.readdirSync(imports, {withFileTypes:true}).filter(entry => entry.isDirectory() && uuid.test(entry.name) && (!id || entry.name===id))
    .flatMap(({name}) => {
      const directory=path.join(imports,name);
      return fs.readdirSync(directory,{withFileTypes:true}).filter(entry => entry.isDirectory() && runName.test(entry.name))
        .map(({name:run}) => {
          const attempt=path.join(directory,run);
          const startedAt=fs.statSync(attempt).birthtimeMs;
          try { return {id:name,run,startedAt,...status(attempt,name)}; }
          catch(error) { return {id:name,run,startedAt,stage:'blocked',error:error.code??error.message}; }
        });
    });
}

function reportError(error) {
  console.error(error.code ?? error.message);
  process.exitCode = 1;
}

function main([command, id, run, argument, input, ...extra]) {
  if (command === 'status' && !id) {
    console.log(JSON.stringify(importAttempts(root)));
    return;
  }
  requireCondition(uuid.test(id ?? '') && runName.test(run ?? '') && !extra.length,
    '用法：course-import.cjs status [對話 UUID 嘗試名稱] | receive 對話 UUID 嘗試名稱 分支 | save 對話 UUID 嘗試名稱 分支 路徑 | record 對話 UUID 嘗試名稱 build|browser 證據路徑');
  const target = path.join(root, id, run);
  if (['receive', 'save'].includes(command)) {
    requireCondition(command === 'receive' ? !input : Boolean(input), '接收或存檔參數不符');
    requireCondition(typeof argument === 'string' && (uuid.test(argument) || /^[1-9][0-9]*$/.test(argument)),
      '分支須為原始回覆 UUID 或正整數序號');
    const dir = directory(target);
    if (command === 'receive') return receive(dir, id, argument);
    const data = jsonFile(input);
    validateCapture(data, id, argument);
    saveNew(captureFile(dir), data);
    console.log(JSON.stringify(status(dir, id)));
    return;
  }
  requireCondition(fs.existsSync(target) && path.relative(target, fs.realpathSync(target)) === '', '找不到私有匯入紀錄');
  const state = status(target, id);
  if (command === 'record') {
    const evidence = jsonFile(input);
    if (argument === 'browser') {
      requireCondition(typeof evidence.lessonVersion === 'string' && sha256.test(evidence.lessonVersion),
        '瀏覽器證據須包含有效的 lessonVersion SHA-256');
    }
    const later = argument === 'browser' && state.stage === 'browser' &&
      !state.lessonVersions.includes(evidence.lessonVersion);
    requireCondition(later || gates.includes(argument) && state.stage === (argument === 'build' ? 'candidate' : 'build'),
      '重匯階段不符或紀錄已存在');
    verifyEvidence(target, argument, evidence, state);
    saveNew(path.join(target, later ? `browser-${evidence.lessonVersion}.json` : argument + '.json'), evidence);
    console.log(JSON.stringify(status(target, id)));
    return;
  }
  requireCondition(command === 'status' && !argument && !input, '未知的匯入命令');
  console.log(JSON.stringify(state));
}

module.exports={importAttempts};
if (require.main===module) {
  try { main(process.argv.slice(2)); }
  catch (error) { reportError(error); }
}
