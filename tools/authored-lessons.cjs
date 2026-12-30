// 本站自寫教材（學測英文、學測混合題、學測國文）共用的部分：編號、題目行首記號、寫進網站、完成判定的分派。
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { wrap } = require('./apply-original-cards.cjs');

const sha256 = text => createHash('sha256').update(text).digest('hex');
// 篇目 ID 由固定的名稱算出來：改內容不會換 ID，學生存在瀏覽器的作答與註解才接得上
const uuid = name => sha256(name).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*$/, '$1-$2-$3-$4-$5');
const projectIdOf = name => `g-p-${sha256(`lesson-desk/${name}`).slice(0, 32)}`;

// 一題的行首記號。沒有記號的行接在上一段後面；答案、旗標和標籤怎麼用由各科的產生程式決定
const sections = { '?': 'prompt', '>': 'reference', '!': 'explanation', '~': 'guidance' };
function readMarks(text, title) {
  const question = { options: [], answers: [], flags: [], tags: {} };
  let field;
  for (const line of text.split('\n')) {
    const [, mark, rest] = /^([?+\-=>*!~@#$^])(?: (.*))?$/.exec(line) ?? [];
    const value = rest ?? '';
    if (sections[mark]) {
      field = sections[mark];
      question[field] = question[field] === undefined ? value : `${question[field]}\n${value}`;
    } else if (mark === '-' || mark === '+') question.options.push({ right: mark === '+', label: value });
    else if (mark === '=') question.answers.push(value);
    else if (mark === '*') question.flags.push(mark);
    else if (mark) (question.tags[mark] ??= []).push(value.trim());
    else if (field) question[field] += `\n${line}`;
    else throw new Error(`題組「${title}」看不懂這一行：${line}`);
  }
  return question;
}

// 寫教材檔、清單與 index.html 的目錄；同一個專案整批換掉，其他專案不動
function publish(root, { project, projectId, subject, records }) {
  for (const record of records) fs.writeFileSync(path.join(root, 'course-content', `${record.conversationId}.js`), wrap(record, '\n'));
  const manifestFile = path.join(root, 'chatgpt-course-export-manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  const entry = { name: project, projectId, kind: 'authored', subject, conversationIds: records.map(record => record.conversationId) };
  const at = manifest.projects.findIndex(item => item.projectId === projectId);
  if (at < 0) manifest.projects.push(entry); else manifest.projects[at] = entry;
  fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + '\n');
  const page = path.join(root, 'index.html');
  const html = fs.readFileSync(page, 'utf8');
  fs.writeFileSync(page, html.replace(/(<script id="course-catalog" type="application\/json">)([\s\S]*?)(<\/script>)/, (whole, open, json, close) => {
    const catalog = JSON.parse(json);
    const put = (list, items) => {
      const first = list.findIndex(item => item.projectId === projectId);
      const rest = list.filter(item => item.projectId !== projectId);
      rest.splice(first < 0 ? rest.length : first, 0, ...items);
      return rest;
    };
    catalog.projects = put(catalog.projects, [{ project, projectId, subject }]);
    catalog.conversations = put(catalog.conversations, records.map(record => ({
      conversationId: record.conversationId, title: record.title, project, projectId, subject, version: sha256(JSON.stringify(record)).slice(0, 12) })));
    catalog.expected = catalog.conversations.length;
    return open + JSON.stringify(catalog).replace(/</g, '\\u003c') + close;
  }));
  return records;
}

// 完成判定用：交給寫這一科的產生程式檢查原稿，並確認網站上的就是這份原稿
const builders = { 學測英文: './build-english-lessons.cjs', 學測混合題: './build-mixed-lessons.cjs', '學測國文（國綜）': './build-chinese-lessons.cjs', '學測國文（國寫）': './build-chinese-lessons.cjs' };
function checkAuthored(id, record) {
  return builders[record.project] ? require(builders[record.project]).checkAuthored(id, record) : [`沒有負責「${record.project}」的產生程式`];
}

module.exports = { checkAuthored, projectIdOf, publish, readMarks, uuid };
