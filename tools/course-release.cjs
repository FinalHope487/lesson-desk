'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');

const lessonId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const versionHash = /^[a-f0-9]{64}$/;
const readText = file => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');

function auditReportPath(root, version, edition) {
  if (!versionHash.test(version ?? '') || !['local','online'].includes(edition)) throw Error('稽核版本或類型不符');
  return path.join(root, '.course-batch', 'releases', version, `course-browser-audit-${edition}.json`);
}

function writeBatchAudit(root, report) {
  const filename = auditReportPath(root, report.version, report.edition);
  fs.mkdirSync(path.dirname(filename), {recursive:true});
  const temporary = filename + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temporary, JSON.stringify(report, null, 2) + '\n', {flag:'wx'});
    fs.renameSync(temporary, filename);
  } finally {
    fs.rmSync(temporary, {force:true});
  }
  return path.relative(root, filename);
}

function readerAssets(html) {
  const files = ['reader.js', 'reader.css', 'lesson-markdown.js',
    'lesson-visualization.js', 'marked.umd.js', 'katex.min.js'];
  if (html.includes('src="lesson-legacy-widgets.js')) files.push('lesson-legacy-widgets.js');
  return files;
}

function contentVersion(root, page, html, catalog) {
  const files = [page, ...readerAssets(html)];
  for (const item of catalog) {
    if (!lessonId.test(item.conversationId)) throw Error('Invalid lesson ID in release catalog');
    files.push(`course-content/${item.conversationId}.js`);
  }
  const media = path.join(root, 'course-media');
  if (fs.existsSync(media)) {
    for (const name of fs.readdirSync(media, { recursive: true })) {
      if (fs.statSync(path.join(media, name)).isFile()) files.push(`course-media/${name.replaceAll('\\', '/')}`);
    }
  }
  const digest = createHash('sha256');
  for (const name of files.sort()) {
    const file = path.join(root, name);
    const bytes = name.startsWith('course-media/') ? fs.readFileSync(file) : readText(file);
    digest.update(name).update('\0');
    digest.update(createHash('sha256').update(bytes).digest());
  }
  return digest.digest('hex');
}

function releaseEvidence(root) {
  const sites = new Map();
  function readerVersion(siteInfo) {
    if (!siteInfo.readerVersion) {
      const hash = createHash('sha256');
      // 保留入口的呈現結構，只排除其他篇目的目錄資料。
      hash.update(siteInfo.html.replace(/(<script id="course-catalog" type="application\/json">)[\s\S]*?(<\/script>)/, '$1$2')).update('\0');
      for (const name of readerAssets(siteInfo.html)) {
        const file = path.join(siteInfo.directory, name);
        hash.update(name).update('\0');
        hash.update(fs.existsSync(file) ? createHash('sha256').update(readText(file)).digest() : 'missing');
        hash.update('\0');
      }
      siteInfo.readerVersion = hash.digest('hex');
    }
    return siteInfo.readerVersion;
  }
  function site(edition) {
    if (!sites.has(edition)) {
      const directory = edition === 'private' ? path.join(root, 'local-handouts') : root;
      const page = edition === 'private' ? 'library.html' : 'index.html';
      const entry = path.join(directory, page);
      if (!fs.existsSync(entry)) return null;
      const html = readText(entry);
      const data = /<script id="course-catalog" type="application\/json">([\s\S]*?)<\/script>/.exec(html);
      if (!data) return null;
      const { conversations } = JSON.parse(data[1]);
      const catalog = new Map(conversations.map(item => [item.conversationId, item]));
      if (!catalog.size || catalog.size !== conversations.length) throw Error('Empty or duplicate release catalog');
      sites.set(edition, { directory, page, html, catalog });
    }
    return sites.get(edition);
  }
  return {
    importAttempts(id) {
      return require('./course-import.cjs').importAttempts(path.join(root,'.course-batch','imports'),id);
    },
    browserArtifactHash(id, run, lessonVersion) {
      const attempt = this.importAttempts(id).find(item => item.run === run);
      return attempt?.stage === 'browser' && attempt.lessonVersions.includes(lessonVersion) ? attempt.textHash : null;
    },
    stageAudit(id, run) {
      return require('./course-quality.cjs').stageAudit(root, id, run);
    },
    artifactHash(edition, id) {
      if (!lessonId.test(id)) return null;
      const siteInfo = site(edition);
      if (!siteInfo?.catalog.has(id)) return null;
      const file = path.join(siteInfo.directory, 'course-content', id + '.js');
      return fs.existsSync(file) ? createHash('sha256').update(readText(file)).digest('hex') : null;
    },
    lessonVersion(edition, id) {
      if (!lessonId.test(id)) return null;
      const siteInfo = site(edition);
      const item = siteInfo?.catalog.get(id);
      if (!item) return null;
      const file = path.join(siteInfo.directory, 'course-content', id + '.js');
      if (!fs.existsSync(file)) return null;
      const text = readText(file);
      const digest = createHash('sha256').update(readerVersion(siteInfo)).update('\0')
        .update(JSON.stringify(item)).update('\0').update(text);
      for (const name of [...new Set(text.match(/course-media\/[^\s"'`()<>\\?#]+/g))].sort()) {
        const media = path.join(siteInfo.directory, name);
        digest.update('\0').update(name).update('\0')
          .update(fs.existsSync(media) ? createHash('sha256').update(fs.readFileSync(media)).digest() : 'missing');
      }
      return digest.digest('hex');
    },
    release(edition) {
      const siteInfo = site(edition);
      if (!siteInfo) return null;
      const { directory, page, html, catalog } = siteInfo;
      return { ids: [...catalog.keys()], version: contentVersion(directory, page, html, [...catalog.values()]) };
    },
    browserAudit(edition, version) {
      const report = auditReportPath(root, version, edition);
      return fs.existsSync(report) ? JSON.parse(fs.readFileSync(report, 'utf8')) : null;
    },
    offlineMatches() {
      const release = site('pages');
      const offline = path.join(root, 'course-library.html');
      return fs.existsSync(offline) && readText(offline) === release?.html;
    }
  };
}

module.exports = { auditReportPath, contentVersion, releaseEvidence, versionHash, writeBatchAudit };
