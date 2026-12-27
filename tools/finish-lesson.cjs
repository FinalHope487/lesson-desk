// 宣稱一篇講義完成前要跑的唯一指令：更新版本號、同步離線版、和原頁逐項比對，全過才登記到 reports/source-parity.json。
// 用法：node tools/finish-lesson.cjs [<對話ID前8碼>…] [--fresh]
// 不帶篇目就比對全部。任何一篇沒過會列出缺漏並以非零結束，那篇的舊登記也會拿掉。
// --fresh：剛匯入、還沒有手改的篇目，先依原頁重建文字、補回題目、嵌回元件，再比對。
//   已經手改過的篇目不要加：重建會蓋掉只寫在教材檔裡的修正。
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { readLesson } = require('./apply-original-cards.cjs');

const stamp = text => createHash('sha256').update(text).digest('hex').slice(0, 12);

// 入口頁的版本號跟著檔案內容走。少改一個，瀏覽器就會繼續用快取的舊檔。
function syncVersions(root) {
  const page = path.join(root, 'index.html');
  const before = fs.readFileSync(page, 'utf8');
  const changed = [];
  let html = before.replace(/((?:src|href)=")([^":?]+\.(?:js|css))\?v=([0-9a-f]{12})"/g, (whole, head, name, old) => {
    const file = path.join(root, name);
    if (!fs.existsSync(file)) return whole;
    const next = stamp(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'));
    if (next !== old) changed.push(name);
    return `${head}${name}?v=${next}"`;
  });
  html = html.replace(/(<script id="course-catalog" type="application\/json">)([\s\S]*?)(<\/script>)/, (whole, open, json, close) => {
    const catalog = JSON.parse(json);
    for (const item of catalog.conversations) {
      const next = stamp(JSON.stringify(readLesson(path.join(root, 'course-content', `${item.conversationId}.js`)).record));
      if (next !== item.version) { changed.push(item.conversationId); item.version = next; }
    }
    return open + JSON.stringify(catalog).replace(/</g, '\\u003c') + close;
  });
  if (html !== before) fs.writeFileSync(page, html);
  return changed;
}

// 比對與重建都讀 original-pages；新匯入的擷取還在匯入目錄，先複製一份過來。已有的不覆寫。
function adoptCapture(root, id) {
  const target = path.join(root, '.course-batch', 'original-pages', `${id}.json`);
  if (fs.existsSync(target)) return target;
  const imports = path.join(root, '.course-batch', 'imports', id);
  const found = (fs.existsSync(imports) ? fs.readdirSync(imports) : [])
    .map(run => path.join(imports, run, 'source-capture.json')).filter(file => fs.existsSync(file))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
  if (!found) throw new Error(`${id} 沒有原頁擷取，無法判定完成；先照 docs/course-import.md 擷取原頁`);
  const capture = JSON.parse(fs.readFileSync(found, 'utf8'));
  const reply = capture.messages?.find(message => message.id === capture.assistantId);
  if (!reply?.blocks?.length) throw new Error(`${id} 的擷取沒有回覆內容：${found}`);
  // 有互動區卻沒有元件程式的擷取，之後一定嵌不回來：要求重新擷取，不要先匯入再補
  const controls = /data-d-component="(?:slider|segmented-control|radio|checkbox|input|textarea)"/.test(reply.blocks.map(block => block.html).join(''));
  if (controls && !capture.observations?.some(item => item.kind === 'genui' && item.code)) {
    throw new Error(`${id} 的原頁有互動元件，擷取裡卻沒有元件程式；用 tools/capture-genui-observations.js 重新擷取`);
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(found, target, fs.constants.COPYFILE_EXCL);
  return target;
}

function main(args) {
  const root = path.resolve(__dirname, '..');
  const shorts = args.filter(arg => !arg.startsWith('--'));
  const run = (script, ...rest) => {
    const { status } = spawnSync(process.execPath, [path.join(root, script), ...rest], { cwd: root, stdio: 'inherit' });
    return status === 0;
  };
  const must = (...command) => { if (!run(...command)) throw new Error(`${command[0]} 沒有成功，停在這裡`); };
  const names = fs.readdirSync(path.join(root, 'course-content')).filter(name => name.endsWith('.js')).map(name => name.slice(0, -3));
  const ids = shorts.map(short => {
    const hits = names.filter(name => name.startsWith(short));
    if (hits.length !== 1) throw new Error(`${short} 對到 ${hits.length} 篇教材`);
    return hits[0];
  });
  const authored = id => readLesson(path.join(root, 'course-content', `${id}.js`)).record.source === 'authored';
  if (args.includes('--fresh') && ids.some(authored)) throw new Error('自寫教材沒有原頁可重建，改原稿後跑 tools/build-english-lessons.cjs');
  for (const id of ids) if (!authored(id)) adoptCapture(root, id);
  if (args.includes('--fresh')) {
    if (!ids.length) throw new Error('--fresh 要指名篇目：它會重寫教材');
    must('tools/rebuild-lesson.cjs', ...shorts, '--write');
    must('tools/original-quiz.cjs', ...shorts, '--write');
    must('tools/build-original-widgets.cjs', ...shorts);
  }
  const changed = syncVersions(root);
  if (changed.length) console.log(`更新版本號 ${changed.length} 處`);
  must('build-course-library.js', '--sync-local');
  if (!run('tools/source-parity.cjs', '--record', ...ids.map(id => `--lesson=${id}`))) process.exitCode = 1;
}

module.exports = { syncVersions, adoptCapture };
if (require.main === module) {
  try { main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
