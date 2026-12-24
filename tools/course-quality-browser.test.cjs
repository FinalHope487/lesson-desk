const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { test } = require('node:test');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const manifest = require('../chatgpt-course-export-manifest.json');
const requirements = require('./course-requirements.json');
const units = manifest.projects.find(project => project.name === '選修數學甲 I').conversationIds;

test('六篇教材從正式 Reader 開啟，驗證桌面、窄版、章末標題和必要互動', async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  const failures = [];
  const directory = process.env.COURSE_SCREENSHOT_DIR;
  if (directory) fs.mkdirSync(directory, { recursive: true });
  try {
    for (const width of [1240, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      await page.goto(pathToFileURL(path.join(__dirname,'..','index.html')).href);
      for (const [index,id] of units.entries()) {
        const expected = requirements[id];
        const chapter = expected.chapters[0];
        await page.evaluate(async id => openLesson(library.get(id)), id);
        const body = page.locator('#body');
        const names = body.getByRole('heading', { name: chapter.title, exact: true });
        const nameCount = await names.count();
        if (nameCount !== 1) failures.push(`U${index+1}/${width} 章末標題 ${nameCount}/1`);
        if (nameCount === 1) {
          const count = await names.evaluate(node => {
            const ownForm = node.closest('form.quiz-group');
            if (ownForm) return ownForm.querySelectorAll('.quiz-item').length;
            let n = 0;
            for (let row = node.closest('.reading-block')?.nextElementSibling; row; row = row.nextElementSibling) {
              const block = row.querySelector('.block-content > :is(h2,h3,h4,p)');
              const question = /^第\s*\d+\s*題/.test(block?.textContent ?? '');
              if (block && block.tagName !== 'P' && !question && block.tagName <= node.tagName) break;
              n += row.querySelectorAll('.quiz-item').length + Number(question);
            }
            return n;
          });
          if (count !== chapter.questions) failures.push(`U${index+1}/${width} 章末題 ${count}/${chapter.questions}`);
        }
        const figures = body.locator('.legacy-lesson-widget');
        const figureCount = await figures.count();
        const widgetCount = await page.evaluate(() => LessonLegacyWidgets.specifications.filter(spec => spec.lessonId === activeId).length);
        if (figureCount !== widgetCount) failures.push(`U${index+1}/${width} 互動 ${figureCount}/${widgetCount}`);
        for (const figure of await figures.all()) {
          const control = figure.locator('input:enabled,select:enabled').first();
          if (!await control.count() || !await control.isVisible()) {
            failures.push(`U${index+1}/${width} 互動缺少可操作控制`);
            continue;
          }
          const result = () => figure.evaluate(el => [el.innerText, ...[...el.querySelectorAll('svg [d],svg [cx],svg [points]')]
            .map(node => ['d','cx','cy','points'].map(name => node.getAttribute(name)).join('/'))].join('\n'));
          const before = await result();
          const type = await control.evaluate(el => el.tagName === 'SELECT' ? 'select' : el.type);
          if (type === 'select') {
            const option = await control.evaluate(el => [...el.options].find(o => !o.disabled && o.value !== el.value)?.value);
            await control.selectOption(option);
          } else if (type === 'checkbox') await control.setChecked(!await control.isChecked());
          else if (type === 'number' || type === 'text') {
            await control.fill(String(Number(await control.inputValue()) + 0.5));
            await control.press('Tab');
          } else await control.press('ArrowRight');
          if (before === await result()) failures.push(`U${index+1}/${width} ${await figure.locator('figcaption').first().textContent()} 操作後內容與圖形皆未更新`);
        }
        if (expected.outline) {
          const outline = body.locator('ol').filter({ hasText: expected.outline.items[0][1] });
          const rows = await outline.locator('li').count();
          const count = expected.outline.items.length;
          if (rows !== count) failures.push(`U${index+1}/${width} 教學順序 ${rows}/${count} 列`);
          if (directory && rows === count) await outline.screenshot({ path: path.join(directory, `U${index+1}-outline-${width}.png`) });
        }
        if (directory && nameCount === 1) {
          await names.scrollIntoViewIfNeeded();
          await page.screenshot({ path: path.join(directory, `U${index+1}-chapter-${width}.png`) });
        }
      }
      await page.close();
    }
  } finally { await browser.close(); }
  assert.deepEqual(failures, []);
});
