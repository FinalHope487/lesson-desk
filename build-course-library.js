const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');

const root = __dirname;
const localDirectory = path.join(root, '.course-local');
const localTemplate = path.join(localDirectory, 'index.template.html');
const output = path.join(localDirectory, 'course-library-export.html');
const releasePage = path.join(root, 'index.html');
// 公開站與本機私有站各自的輸入與輸出位置；私有站完全不碰根目錄的發布檔與報告。
const privateRoot = path.join(root, 'local-handouts');
const publicSite = {
  manifest: path.join(root, 'chatgpt-course-export-manifest.json'),
  exports: path.join(root, 'course-exports'),
  mediaRoot: root,
  reportDir: path.join(root, 'reports'),
  keepsLegacyMedia: true,
  syncsLocalPage: true
};
const privateSite = {
  manifest: path.join(privateRoot, 'chatgpt-course-export-manifest.json'),
  exports: path.join(privateRoot, 'course-exports'),
  mediaRoot: privateRoot,
  reportDir: path.join(privateRoot, 'reports'),
  keepsLegacyMedia: false,
  syncsLocalPage: false
};
const catalogMarker = '<!-- course-catalog -->';
const catalogScript = /<script id="course-catalog" type="application\/json">[\s\S]*?<\/script>/g;
const readerAsset = /((?:href|src)=")(?:github-pages-release\/)?(reader\.css|(?:katex\.min|marked\.umd|lesson-markdown|lesson-visualization|lesson-legacy-widgets|lesson-original-widgets|course-widgets\/index|exam-notes|reader)\.js)(\?[^"]*)?"/g;
const exportEntry = /^(?:[\w.-]+\/)*(?:conversations(?:[-_]\d+)?\.json|conversations\/\d+\.json)$/i;
const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

function tar(args, maxBuffer) {
  const result = spawnSync('tar.exe', args, { encoding: 'utf8', maxBuffer, windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`無法讀取 ZIP（tar 結束碼 ${result.status}）`);
  return result.stdout;
}

function loadManifest(site = publicSite) {
  const manifest = JSON.parse(fs.readFileSync(site.manifest, 'utf8'));
  const targets = new Map();
  for (const project of manifest.projects) {
    // authored：本站自己寫的教材（english-lessons/），科目直接寫在清單裡
    if (!['subject', 'authored'].includes(project.kind)) continue;
    const subject = project.subject ?? project.name.match(/^(?:選修|必修)(物理|化學|生物|地球科學)/)?.[1] ?? '數學';
    for (const id of project.conversationIds) {
      if (!idPattern.test(id) || targets.has(id.toLowerCase())) throw new Error('對話清單的 ID 無效或重複');
      if (!/^[^<>:"/\\|?*\x00-\x1f]+$/u.test(project.name) || /[. ]$/.test(project.name) || !/^g-p-[a-f0-9]{32}$/i.test(project.projectId)) {
        throw new Error('專案名稱或 ID 無效');
      }
      targets.set(id.toLowerCase(), { project: project.name, projectId: project.projectId, subject });
    }
  }
  return targets;
}

function collect(zip, entries, targets) {
  const matched = new Map();
  for (const entry of entries) {
    const data = JSON.parse(tar(['-xOf', zip, '--', entry], 256 * 1024 * 1024).replace(/^\uFEFF/, ''));
    const records = Array.isArray(data) ? data : data?.conversations;
    if (!Array.isArray(records)) throw new Error('ZIP 內的對話 JSON 格式不符');
    for (const record of records) {
      const id = record?.conversationId ?? record?.conversation_id ?? record?.id;
      if (typeof id !== 'string' || !targets.has(id.toLowerCase())) continue;
      const key = id.toLowerCase();
      const previous = matched.get(key);
      if (!previous || (record.update_time ?? 0) > (previous.update_time ?? 0)) matched.set(key, record);
    }
  }
  return matched;
}

function atomicWrite(file, data) {
  const temp = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(temp, data, { encoding: 'utf8', flag: 'wx' });
    fs.renameSync(temp, file);
  } finally {
    if (fs.existsSync(temp)) fs.rmSync(temp);
  }
}

function syncLocal() {
  atomicWrite(path.join(root, 'course-library.html'), fs.readFileSync(releasePage, 'utf8'));
}

function requireIsolatedCandidate() {
  const current = fs.realpathSync(process.cwd());
  const builder = fs.realpathSync(root);
  if (current !== builder || path.basename(path.dirname(builder)) !== '.course-batch') {
    throw new Error('請在 .course-batch 內各自的隔離候選目錄執行，避免覆寫正式或其他工作副本');
  }
}

function build(zip) {
  const entries = tar(['-tf', zip], 16 * 1024 * 1024).split(/\r?\n/).filter(name => exportEntry.test(name));
  if (!entries.length) return false;
  if (new Set(entries).size !== entries.length) throw new Error('ZIP 包含重複的對話資料檔');
  const targets = loadManifest();
  const matches = collect(zip, entries, targets);
  if (!matches.size) throw new Error('這份 ZIP 沒有符合清單的對話');
  publish(targets, matches);
  return true;
}

function readPublished(file, id) {
  const match = /^document\.currentScript\.lessonRecord = JSON\.parse\((.*)\);$/s.exec(fs.readFileSync(file, 'utf8').trim());
  let data, record;
  try {
    data = JSON.parse(match[1]);
    record = JSON.parse(data);
  } catch {
    throw new Error(`現行教材檔無法讀取：${id}`);
  }
  if (record?.conversationId !== id) throw new Error(`現行教材檔的對話 ID 不一致：${id}`);
  return { data, record };
}

function listedLessons(page) {
  let conversations;
  try {
    conversations = JSON.parse(page.match(catalogScript)[0].replace(/^<script[^>]*>|<\/script>$/g, '')).conversations;
  } catch {}
  if (!Array.isArray(conversations)) throw new Error('發布頁的舊目錄無法讀取');
  return conversations.map(entry => String(entry.conversationId).toLowerCase());
}

function publish(targets, matches = new Map(), page = output, site = publicSite, updates = new Set()) {
  const isRelease = page === releasePage;
  const pageDirectory = path.dirname(page);
  // 私有站和發布頁共用同一份頁面，Reader 改版時不會落後；連到上層檔案的路徑另外改寫。
  const usesReleasePage = isRelease || site === privateSite;
  let template = fs.readFileSync(usesReleasePage ? releasePage : localTemplate, 'utf8');
  if (site === privateSite) template = template.replace(/href="(?=(?:python\/|favicon\.svg))/g, 'href="../');
  if (usesReleasePage && [...template.matchAll(catalogScript)].length !== 1) {
    throw new Error('發布頁找不到唯一的課程目錄');
  }
  const source = usesReleasePage ? template.replace(catalogScript, catalogMarker) : template;
  if (source.split(catalogMarker).length !== 2) throw new Error('找不到唯一的課程資料插入點');
  const assetVersions = new Map();
  for (const [, , name, query] of source.matchAll(readerAsset)) {
    const data = fs.readFileSync(path.join(root, name));
    if (!isRelease) {
      fs.mkdirSync(path.dirname(path.join(pageDirectory, name)), { recursive: true });
      atomicWrite(path.join(pageDirectory, name), data);
    }
    const version = /^(?:katex\.min|marked\.umd)\.js$/.test(name)
      ? query ?? ''
      : '?v=' + createHash('sha256').update(data).digest('hex').slice(0, 12);
    assetVersions.set(name, version);
  }
  const directory = site.exports;
  const conversations = [];
  const missing = [];
  // 發布版的真相是已提交的 course-content/：後續加工只寫在那裡，匯出檔只用來加新篇目或指名更新。
  const kept = new Map();
  const keptDiffering = [];
  for (const id of updates) if (!targets.has(id)) throw new Error(`要更新的篇目不在清單：${id}`);
  // 舊目錄列過的篇目就是已發布：檔案不見時不能當成新篇目，用舊匯出檔補回去。
  for (const id of isRelease ? listedLessons(template) : []) {
    if (targets.has(id) && !updates.has(id) && !fs.existsSync(path.join(pageDirectory, 'course-content', `${id}.js`))) {
      throw new Error(`舊目錄引用的教材檔不見了：${id}（要用匯出檔重生請加 --update=${id}）`);
    }
  }
  for (const [id, project] of targets) {
    const folder = path.join(directory, project.subject, `${project.project} [${project.projectId}]`);
    const file = path.join(folder, `${id}.json`);
    const legacy = path.join(directory, `${id}.json`);
    const existing = fs.existsSync(file) ? file : fs.existsSync(legacy) ? legacy : undefined;
    const record = matches.get(id) ?? (existing && JSON.parse(fs.readFileSync(existing, 'utf8')));
    const published = path.join(pageDirectory, 'course-content', `${id}.js`);
    if (isRelease && !updates.has(id) && fs.existsSync(published)) {
      const current = readPublished(published, id);
      const conflicts = ['project', 'projectId', 'subject'].filter(key => current.record[key] !== project[key]);
      if (conflicts.length) throw new Error(`現行教材與清單的分類不一致：${id}（${conflicts.join('、')}）`);
      kept.set(id, current.data);
      conversations.push(current.record);
      if (record && !isDeepStrictEqual({ ...record, ...project, conversationId: id }, current.record)) keptDiffering.push(id);
      continue;
    }
    if (!record) {
      if (updates.has(id)) throw new Error(`要更新的篇目沒有匯出檔：${id}`);
      missing.push(id);
      continue;
    }
    const recordId = record.conversationId ?? record.conversation_id ?? record.id;
    if (typeof recordId !== 'string' || recordId.toLowerCase() !== id) throw new Error('匯出檔與清單的對話 ID 不一致');
    const conversation = { ...record, ...project, conversationId: id };
    if (matches.has(id) || existing === legacy) {
      fs.mkdirSync(folder, { recursive: true });
      atomicWrite(file, JSON.stringify(conversation));
    }
    conversations.push(conversation);
  }
  const projects = [...new Map([...targets.values()].map(project => [project.projectId, project])).values()];
  // 所有圖片先檢查完再寫檔；保留的教材也要檢查發布位置上的圖片。
  const copies = [];
  for (const { conversationId, restoredAssets } of conversations) {
    for (const media of restoredAssets?.rasterFiles ?? []) {
      if (!/^course-media\/[a-f0-9-]{36}\/\d+\.(?:jpg|png|webp|gif)$/i.test(media)
          || media.split('/')[1] !== conversationId) throw new Error('教材圖片路徑無效');
      const saved = path.join(localDirectory, 'before-migration', media);
      const destination = path.join(pageDirectory, media);
      const original = kept.has(conversationId) ? destination
        : site.keepsLegacyMedia && !isRelease && fs.existsSync(saved) ? saved : path.join(site.mediaRoot, media);
      if (!fs.existsSync(original)) throw new Error(`找不到教材圖片：${media}`);
      if (original !== destination) copies.push([original, destination]);
    }
  }
  for (const [original, destination] of copies) {
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(original, destination);
  }
  // 原頁元件資料和教材放在同一個站台底下
  if (!isRelease) for (const id of targets.keys()) {
    const widgets = path.join(root, 'course-widgets', `${id}.js`);
    if (!fs.existsSync(widgets)) continue;
    fs.mkdirSync(path.join(pageDirectory, 'course-widgets'), { recursive: true });
    fs.copyFileSync(widgets, path.join(pageDirectory, 'course-widgets', `${id}.js`));
  }
  const content = path.join(pageDirectory, 'course-content');
  fs.mkdirSync(content, { recursive: true });
  const entries = conversations.map(conversation => {
    const { conversationId, project, projectId, subject } = conversation;
    const title = typeof conversation.title === 'string' && conversation.title.trim()
      ? conversation.title : '未命名教材';
    const entry = data => ({ conversationId, title, project, projectId, subject,
      version: createHash('sha256').update(data).digest('hex').slice(0, 12) });
    if (kept.has(conversationId)) return entry(kept.get(conversationId));
    const data = JSON.stringify(conversation);
    // A classic script also works when the library is opened as a file:// page.
    const script = `document.currentScript.lessonRecord = JSON.parse(${JSON.stringify(data)});\n`;
    const file = path.join(content, `${conversationId}.js`);
    if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== script) atomicWrite(file, script);
    return entry(data);
  });
  const safeJson = JSON.stringify({ expected: targets.size, projects, conversations: entries, deferred: true })
    .replace(/</g, '\\u003c');
  atomicWrite(page, source
    .replace(/^\s*<script defer src="sample\.js"><\/script>\r?\n/m, '\n')
    .replace(readerAsset, (_, prefix, name) => prefix + name + assetVersions.get(name) + '"')
    .replace(catalogMarker, () => `<script id="course-catalog" type="application/json">${safeJson}</script>`));
  const report = { expected: targets.size, matched: conversations.length, missing,
    ...(isRelease && { kept: kept.size, keptDiffering }) };
  const reportDir = site.reportDir;
  fs.mkdirSync(reportDir, { recursive: true });
  atomicWrite(path.join(reportDir, 'course-library-report.json'), JSON.stringify(report, null, 2) + '\n');
  if (site.syncsLocalPage) syncLocal();
  if (isRelease) console.log(`保留現有教材 ${kept.size} 篇，其中 ${keptDiffering.length} 篇與匯出檔不同；要用匯出檔更新請加 --update=<對話ID>。`);
  console.log(`已整理 ${conversations.length}／${targets.size} 篇。缺少 ${missing.length} 篇，詳見 ${path.relative(root, path.join(reportDir, 'course-library-report.json'))}。`);
}

function watch(folder) {
  const scanned = new Map();
  const stability = new Map();
  let newestBuilt = -Infinity;
  let latestFolderError;
  function scan() {
    let files;
    try {
      files = fs.readdirSync(folder, { withFileTypes: true }).filter(entry => entry.isFile() && /\.zip$/i.test(entry.name));
      latestFolderError = undefined;
    } catch (error) {
      if (latestFolderError !== error.code) console.error(`無法檢查下載資料夾（${error.code ?? error.name}）`);
      latestFolderError = error.code;
      return;
    }
    const candidates = [];
    for (const file of files) {
      const zip = path.join(folder, file.name);
      let info;
      try {
        info = fs.statSync(zip);
      } catch (error) {
        console.error(`無法取得 ZIP 狀態（${error.code ?? error.name}）`);
        continue;
      }
      const signature = `${info.size}:${info.mtimeMs}`;
      if (stability.get(zip) === signature && scanned.get(zip) !== signature && info.mtimeMs >= newestBuilt) {
        candidates.push({ zip, signature, modified: info.mtimeMs });
      }
      stability.set(zip, signature);
    }
    candidates.sort((a, b) => b.modified - a.modified);
    for (const candidate of candidates) {
      scanned.set(candidate.zip, candidate.signature);
      try {
        if (build(candidate.zip)) {
          newestBuilt = candidate.modified;
          break;
        }
      } catch (error) {
        console.error(`略過無法匯入的 ZIP（${error.code ?? error.name}）`);
      }
    }
  }
  console.log('等待下載完成的 ChatGPT ZIP，每 15 秒檢查一次。');
  scan();
  setInterval(scan, 15_000);
}

try {
  const [mode, customFolder] = process.argv.slice(2);
  if (mode === '--watch') watch(path.resolve(customFolder ?? path.join(os.homedir(), 'Downloads')));
  else if (mode === '--local') publish(loadManifest());
  else if (mode === '--sync-local') syncLocal();
  else if (mode === '--private') publish(loadManifest(privateSite), new Map(), path.join(privateRoot, 'library.html'), privateSite);
  else if (mode === '--pages') {
    requireIsolatedCandidate();
    const updates = new Set(process.argv.slice(3).map(argument => {
      const id = argument.startsWith('--update=') ? argument.slice('--update='.length) : '';
      if (!idPattern.test(id)) throw new Error('--pages 只接受 --update=<對話ID>');
      return id.toLowerCase();
    }));
    publish(loadManifest(), new Map(), releasePage, publicSite, updates);
  }
  else if (!mode || !build(path.resolve(mode))) throw new Error('請提供 ChatGPT 匯出 ZIP，或使用 --watch');
} catch (error) {
  console.error(error instanceof SyntaxError ? '無法解析匯出資料 JSON' : error.message);
  process.exitCode = 1;
}
