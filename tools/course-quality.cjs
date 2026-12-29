'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const marked = require('../marked.umd.js');

const projectRoot = path.join(__dirname, '..');
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const catalogTag = /<script id="course-catalog" type="application\/json">([\s\S]*?)<\/script>/g;
const sha256 = data => createHash('sha256').update(data).digest('hex');
const json = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const clean = text => String(text ?? '').replace(/[*_`]/g, '').trim();
const chapterQuestion = /^(?:第\s*)?([0-9０-９]{1,2}|[一二三四五六七八九十]+)\s*(?:題|[、)｜:：]|[.．](?![0-9０-９]))/u;

function readerRules(root) {
  const reader = fs.readFileSync(path.join(root, 'reader.js'), 'utf8');
  function section(from, to) {
    const start = reader.indexOf(from), end = reader.indexOf(to, start + from.length);
    if (start < 0 || end < 0) throw Error(`無法找到 Reader 解析器：${from}`);
    return reader.slice(start, end);
  }
  const sandbox = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'lesson-legacy-widgets.js'), 'utf8'), sandbox);
  // Reuse the parsers used by the Reader without constructing a document or evaluating lesson files.
  return vm.runInNewContext(section('function normalizeQuizGroups(', '\nfunction asMath(') + '\n' +
    section('const chartMarker =', '\nfunction tableCells(') +
    '\n({ normalizeQuizGroups, normalizeQuestion, markdownBlocks, quizGroupEndIndex, quizLead, widgets: window.LessonLegacyWidgets })', sandbox);
}

const publicFields = {
  record: 'annotationAliases conversationId leadIns messages project projectId questions quizGroups restoredAssets scoreGuide source subject title',
  message: 'id role text',
  group: 'count lead questions scoreFillPerBlank start until',
  legacy: 'answers correctOptions feedback options prompt source title tolerance type visibleCorrectOption visibleFeedback',
  question: 'answers explanation guidance hint kind multiple options paper parts placeholder points prompt reference rubric short source title tolerance trackCompletion type',
  option: 'label value',
  part: 'area blank text',
  area: 'hint', blank: 'hint unit',
  assets: 'chatSubmissionFields nativeQuestions otherImages progressCheckboxes questionHeadings raster rasterFiles svg svgImages svgInline unmatchedChoices unmatchedInputs',
};

function checkLesson(record, requirements = {}, rules = readerRules(projectRoot)) {
  const issues = [];
  const issue = (code, location, details) => issues.push({ code, path: location, ...details });
  function fields(value, type, location = '') {
    if (!value || typeof value !== 'object') return;
    for (const key of Object.keys(value)) if (!publicFields[type].split(' ').includes(key)) issue('public-field', location + key);
  }
  function array(key, value, type, nested = () => {}) {
    if (value === undefined) return;
    if (!Array.isArray(value)) return issue('lesson-schema', key);
    value.forEach((item, index) => {
      const at = `${key}/${index}/`;
      if (!item || typeof item !== 'object') return issue('lesson-schema', at);
      fields(item, type, at);
      nested(item, at);
    });
  }
  fields(record, 'record');
  fields(record.restoredAssets, 'assets', 'restoredAssets/');
  const messages = [], messageIds = new Set();
  array('messages', record.messages, 'message', (message, at) => {
    if (typeof message.id !== 'string' || messageIds.has(message.id) || typeof message.text !== 'string' || !['user','assistant'].includes(message.role)) {
      issue('lesson-schema', at); return;
    }
    messageIds.add(message.id);
    if (message.role !== 'assistant') return;
    const parsed = rules.markdownBlocks(message.text);
    messages.push({ message, blocks: parsed });
    if (parsed.some(block => block.kind === 'code' && !block.language && /^\s*<svg[\s>]/i.test(block.text))) issue('unlabeled-svg', at + 'text');
    if (/\uE200url\b/.test(message.text)) issue('source-link-marker', at + 'text');
  });
  const groups = [];
  array('quizGroups', record.quizGroups, 'group', (group, at) => {
    const [normal] = rules.normalizeQuizGroups([group]);
    const matches = messages.flatMap(({ blocks }) => blocks.filter(b => !['code','rule'].includes(b.kind) && b.text.trim() === group.start?.trim()));
    if (!normal || matches.length !== 1) issue('quiz-anchor', at, { matches: matches.length });
    if (normal) groups.push(normal);
    array(at + 'questions', group.questions, 'question', (q, qAt) => {
      array(qAt + 'options', q.options, 'option');
      array(qAt + 'parts', q.parts, 'part', (part, pAt) => {
        fields(part.area, 'area', pAt + 'area/');
        fields(part.blank, 'blank', pAt + 'blank/');
      });
      // 表格少了分隔列，題卡上會直接露出直線符號
      const written = [q.prompt, q.reference, q.explanation, ...(q.parts ?? []).map(part => part?.text)];
      if (written.some(value => /(?:^|\n[ \t]*\n)\|[^\n]*\|[ \t]*\r?\n\|(?![ \t]*:?-{3})/.test(value ?? ''))) issue('quiz-table', qAt);
      const item = rules.normalizeQuizGroups([{ start: group.start, questions: [q] }])[0]?.questions[0];
      if (!item) issue('question-schema', qAt);
      else if (q.type === 'choice' && (!item.answers.length || item.answers.length !== q.answers.length ||
        (!item.multiple && item.answers.length !== 1) || new Set(item.options.map(o => o.value)).size !== item.options.length) ||
        q.type === 'fill' && item.answers.some(values => !values.length)) issue('question-answer', qAt);
    });
  });
  array('questions', record.questions, 'legacy', (q, at) => {
    q.options?.filter?.(option => typeof option !== 'string').forEach((option, index) => fields(option, 'option', `${at}options/${index}/`));
    const normalized = rules.normalizeQuestion(q);
    if (!normalized) issue('question-schema', at);
    else if (!normalized.answers.length) issue('question-answer', at);
  });
  // 題組範圍少算一段，作答按鈕會漏在題卡後面
  for (const group of groups.filter(item => item.count || item.lead)) {
    for (const message of messages) {
      const start = message.blocks.findIndex(b => !['code','rule'].includes(b.kind) && b.text.trim() === group.start);
      if (start < 0) continue;
      if (rules.quizLead(message.blocks, start, group, groups) !== group.lead) issue('quiz-anchor', group.start, { lead: group.lead });
      const next = message.blocks[rules.quizGroupEndIndex(message.blocks, start, group)]?.text.trim();
      if (group.count && /^\[(?:確認|檢查|查看)答案[^\]]*\]$/.test(next ?? '')) issue('quiz-range', group.start);
    }
  }
  const blocks = messages.flatMap(item => item.blocks);
  const tokens = messages.flatMap(({message}) => marked.lexer(message.text));
  const sections = title => messages.flatMap(({ blocks }) => blocks.flatMap((block, index) => {
    if (block.kind !== 'heading' || clean(block.text) !== title) return [];
    // 有些原頁把習題章放在比下一章更高的層級，「14. 本章學習完成標準」不算習題的一部分
    const end = blocks.findIndex((next, i) => i > index && next.kind === 'heading' && (next.level <= block.level || /^\d+[.．]\s*.*學習(?:完成|成果)/.test(clean(next.text))));
    return [blocks.slice(index, end < 0 ? blocks.length : end)];
  }));
  const outline = requirements.outline;
  if (outline) {
    const section = sections(outline.heading);
    const headingIndex = tokens.findIndex(token => token.type === 'heading' && clean(token.text) === outline.heading);
    const list = tokens.slice(headingIndex + 1).find(token => token.type === 'list' || token.type === 'heading');
    if (section.length !== 1 || !list?.ordered || list.items.length !== outline.items.length || !outline.items.every(([number, title, detail], i) =>
      Number(number) === list.start + i && clean(list.items[i].text).startsWith(title) && clean(list.items[i].text).includes(detail))) issue('outline-structure', outline.heading);
  }
  for (const { title, questions, level, features = [] } of requirements.chapters ?? []) {
    const section = sections(title);
    if (section.length !== 1 || (level && section[0][0].level !== level)) { issue('chapter-structure', title); continue; }
    const sectionBlocks = section[0];
    const numbers = new Set();
    const structured = [];
    for (let i = 0; i < sectionBlocks.length;) {
      const block = sectionBlocks[i];
      const group = !['code','rule'].includes(block.kind) && groups.find(g => g.start === block.text.trim());
      if (group) {
        structured.push(...group.questions);
        i = rules.quizGroupEndIndex(sectionBlocks, i, group);
      } else {
        const n = i > 0 && ['heading','paragraph'].includes(block.kind) && chapterQuestion.exec(clean(block.text))?.[1];
        if (n) numbers.add(n.normalize('NFKC'));
        i++;
      }
    }
    if (numbers.size + structured.length !== questions) issue('chapter-question-count', title,
      { expected: questions, numbered: numbers.size, structured: structured.length });
    for (const feature of features) {
      const count = structured.filter(question => Boolean(question[feature])).length;
      if (count !== questions) issue('chapter-question-feature', title, { feature, expected: questions, actual: count });
    }
  }
  for (const { kind, text, level, columns, items } of requirements.structure ?? []) {
    const found = tokens.some(token => token.type === kind && (
      kind === 'heading' && token.depth === level && clean(token.text) === text ||
      kind === 'table' && JSON.stringify(token.header.map(cell => clean(cell.text))) === JSON.stringify(columns) ||
      kind === 'list' && token.ordered === false && items.every(item => token.items.some(li => clean(li.text) === item))
    ));
    if (!found) issue('source-structure', text ?? columns?.join(' / ') ?? items?.join(' / '));
  }
  const planned = messages.flatMap(({ message, blocks }) => {
    const widgets = rules.widgets.planMessage({ id: record.conversationId }, message, blocks);
    const rendered = [];
    for (let i = 0; i < blocks.length;) {
      const widget = widgets.get(i);
      if (widget) { rendered.push(widget); i += 1 + widget.skippedCount; continue; }
      const block = blocks[i];
      const group = !['code','rule'].includes(block.kind) && groups.find(g => g.start === block.text.trim());
      i = group ? rules.quizGroupEndIndex(blocks, i, group) : i + 1;
    }
    return rendered;
  });
  const specifications = rules.widgets.specifications.filter(spec => spec.lessonId === record.conversationId);
  const widgetTypes = new Set([...(requirements.widgets ?? []), ...specifications.map(spec => spec.type)]);
  for (const type of widgetTypes) {
    // 同型模型可以有好幾個，每一份規格都要剛好綁到一次
    const declared = specifications.filter(spec => spec.type === type);
    const expected = declared.length || 1;
    const bound = planned.filter(widget => widget.spec.type === type);
    const actual = new Set(bound.map(widget => widget.spec)).size;
    if (bound.length !== expected || actual !== expected) issue('widget-binding', declared[0]?.title ?? type, { expected, actual: bound.length, specs: actual });
  }
  const links = new Set();
  marked.walkTokens(tokens, token => {
    if (token.type === 'link') links.add(token.href);
  });
  for (const url of requirements.links ?? []) if (!links.has(url)) issue('source-link', url);
  for (const [name, expected] of Object.entries(requirements.blocks ?? {})) {
    const count = blocks.filter(b => b.kind === name || (b.kind === 'code' && b.language === name)).length;
    if (count !== expected) issue('source-structure-count', name, { expected, actual: count });
  }
  return issues;
}

function checkCoverage(inventory, rows, candidate) {
  const issues = [], sourceKeys = new Set(inventory.map(item => item.key)), seen = new Set();
  for (const row of rows) {
    const add = code => issues.push({ code, path: row.key });
    if (seen.has(row.key) || !sourceKeys.has(row.key)) { add('source-inventory'); continue; }
    seen.add(row.key);
    if (row.classification === 'pending') add('source-pending');
    else if (typeof row.proof !== 'string' || !row.proof.trim()) add('source-proof');
    else if (['restored','duplicate-mapped'].includes(row.classification)) {
      const target = typeof row.target === 'string' && row.target.replace(/^\//, '').split('/').reduce((value, part) => {
        const key = part.replace(/~1/g, '/').replace(/~0/g, '~');
        return value != null && Object.hasOwn(value, key) ? value[key] : undefined;
      }, candidate);
      if (target === undefined || target === null || target === false || target === '') add('source-target');
    } else if (row.classification !== 'decorative-excluded' || row.target) add('source-inventory');
  }
  for (const key of sourceKeys) if (!seen.has(key)) issues.push({ code:'source-unmapped', path:key });
  return issues;
}

function sourceInventory(capture) {
  if (!Array.isArray(capture.messages) || !capture.messages.some(m => m.role === 'assistant' && m.blocks?.length)) {
    throw Error('來源擷取缺少助手區塊，無法建立對帳清冊');
  }
  return capture.messages.filter(m => m.role === 'assistant').flatMap(message => {
    if (!Array.isArray(message.blocks)) throw Error('來源擷取缺少區塊陣列');
    return message.blocks.flatMap((block, index) => ['asset','control'].flatMap(kind => {
      const items = block[kind + 's'];
      if (!Array.isArray(items)) throw Error(`來源擷取缺少清冊：${message.id}/${index}/${kind}`);
      return items.map((_, n) => ({ key:`${message.id}:${index}:${kind}:${n}`, kind }));
    }));
  }).concat((capture.supplementalControls ?? []).map((_, index) => ({ key:`supplement:control:${index}`, kind:'control' })));
}

function stageAudit(root, id, run) {
  if (!uuid.test(id) || !/^[a-z0-9][a-z0-9-]{0,47}$/.test(run ?? '')) throw Error('stage 缺少有效的對帳來源 run');
  const workspace = fs.realpathSync(root);
  let dir = workspace;
  for (const name of ['.course-batch','imports',id,run]) {
    dir = path.join(dir, name);
    if (!fs.existsSync(dir) || !fs.lstatSync(dir).isDirectory()) throw Error('找不到隔離對帳目錄');
  }
  function read(name) {
    const file = path.join(dir, name);
    if (!fs.existsSync(file) || !fs.lstatSync(file).isFile()) throw Error(`找不到對帳檔案：${name}`);
    return file;
  }
  const source = fs.readFileSync(read('source-capture.json'), 'utf8');
  const capture = JSON.parse(source.replace(/^\uFEFF/, ''));
  const evidence = json(read('reconciliation.json'));
  if (!Array.isArray(evidence.rows) || capture.conversationId !== id || capture.branch !== evidence.branch ||
    evidence.sourceHash !== sha256(source) || typeof evidence.artifact !== 'string' || !/^[\w.-]+\.js$/.test(evidence.artifact)) {
    throw Error('對帳來源、分支或版本不符');
  }
  const artifact = read(evidence.artifact);
  const { record } = readLesson(artifact);
  if (record.conversationId !== id || !record.messages?.some(m => m.id === capture.assistantId && m.role === 'assistant')) {
    throw Error('對帳候選對話或來源分支不符');
  }
  const artifactHash = sha256(fs.readFileSync(artifact, 'utf8').replace(/\r\n/g, '\n'));
  if (evidence.artifactHash !== artifactHash) throw Error('對帳候選版本已變');
  const rules = readerRules(root);
  const planned = Object.fromEntries(record.messages.filter(m => m.role === 'assistant').flatMap(message =>
    [...rules.widgets.planMessage({ id }, message, rules.markdownBlocks(message.text)).values()].map(widget => [widget.spec.type, widget.spec])));
  const inventory = sourceInventory(capture);
  const issues = checkCoverage(inventory, evidence.rows, { ...record, widgets: planned });
  issues.push(...checkLesson(record, require('./course-requirements.json')[id], rules));
  return { branch:capture.branch, artifactHash, inventory:inventory.length, issues };
}

function checkPublicFiles(files) {
  return files.map(file => file.replaceAll('\\','/')).filter(file =>
    /(?:^|\/)(?:course-exports|local-handouts|\.course-batch|\.course-local|\.env(?:\.[^/]*)?)(?:\/|$)|(?:^|\/)(?:conversations(?:[-_][^/.]*)?\.json|(?:source-capture|candidate|branch-proof)\.json|\.c2c-.*(?:output|log)\.txt)$|\.(?:log|jsonl|zip|pem|key)$/i.test(file)
  ).map(file => ({ code:'public-file', path:file }));
}

function readLesson(file) {
  const source = fs.readFileSync(file, 'utf8').trim();
  const match = /^document\.currentScript\.lessonRecord = JSON\.parse\((.*)\);$/s.exec(source);
  if (!match) throw Error('教材 JS 格式無效');
  return { payload: JSON.parse(match[1]), record: JSON.parse(JSON.parse(match[1])) };
}

function checkRelease(root, options = {}) {
  const manifest = options.manifest ?? json(path.join(root, 'chatgpt-course-export-manifest.json'));
  const requirements = options.requirements ?? require('./course-requirements.json');
  const publicFiles = options.publicFiles ?? execFileSync('git', ['ls-files','-z'], { cwd: root, encoding:'utf8' }).split('\0').filter(Boolean);
  const issues = checkPublicFiles(publicFiles);
  const tags = [...fs.readFileSync(path.join(root, 'index.html'), 'utf8').matchAll(catalogTag)];
  if (tags.length !== 1) return { lessons:0, issues:[...issues, { code:'catalog-schema', path:'index.html' }] };
  const { conversations } = JSON.parse(tags[0][1]);
  const manifestIds = manifest.projects.filter(project => ['subject', 'authored'].includes(project.kind)).flatMap(project => project.conversationIds), expected = new Set(manifestIds);
  const actual = new Set();
  const selection = options.ids ? new Set(options.ids) : expected;
  const dir = path.join(root, 'course-content');
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(file => file.endsWith('.js')) : [];
  const existing = new Set(files);
  const rules = fs.existsSync(path.join(root, 'reader.js')) ? readerRules(root) : readerRules(projectRoot);
  const emit = (code, id) => issues.push({ code, id });
  let lessons = 0;
  if (expected.size !== manifestIds.length) emit('manifest-duplicate');
  for (const id of expected) if (!uuid.test(id)) emit('manifest-id', id);
  for (const item of conversations) {
    const id = item.conversationId;
    if (actual.has(id)) { emit('catalog-duplicate', id); continue; }
    actual.add(id);
    if (!uuid.test(id) || !expected.has(id)) { emit('catalog-extra', id); continue; }
    if (!existing.has(id + '.js')) { emit('lesson-file-missing', id); continue; }
    const { payload, record } = readLesson(path.join(dir, id + '.js'));
    if (['conversationId','title','project','projectId','subject'].some(key => record[key] !== item[key])) emit('catalog-metadata', id);
    if (sha256(payload).slice(0, 12) !== item.version) emit('catalog-version', id);
    if (!/^[1-9]\d*\. \S/.test(item.title)) emit('title-format', id);
    if (!selection.has(id)) continue;
    lessons++;
    issues.push(...checkLesson(record, requirements[id], rules).map(issue => ({ id, ...issue })));
  }
  for (const id of expected) if (!actual.has(id)) emit('catalog-missing', id);
  for (const id of selection) if (!expected.has(id)) emit('selection-unknown', id);
  for (const file of files) if (!expected.has(file.slice(0, -3))) emit('lesson-file-extra', file);
  return { lessons, issues };
}

if (require.main === module) {
  try {
    const args = process.argv.slice(2);
    const stage = args.length === 3 && args[0] === '--stage';
    if (!stage && args.some(arg => !arg.startsWith('--lesson=') || !uuid.test(arg.slice(9)))) throw Error('用法：node tools/course-quality.cjs [--lesson=對話ID ... | --stage 對話ID run]');
    const result = stage ? stageAudit(projectRoot, args[1], args[2]) : checkRelease(projectRoot, { ids: args.length ? args.map(arg => arg.slice(9)) : undefined });
    console.log(JSON.stringify(result));
    if (result.issues.length) process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { checkCoverage, checkLesson, checkPublicFiles, checkRelease, readLesson, sha256, sourceInventory, stageAudit };
