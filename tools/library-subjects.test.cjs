const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

test('必修自然科併入高中自然，選修、數學與國文各自分類', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.goto(pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href);
  const groups = await page.evaluate(() => [...document.querySelectorAll('#library > li > details')].map(subject => ({
    label: subject.querySelector(':scope > summary').textContent.replace(/（\d+）$/, ''),
    projects: [...subject.querySelectorAll(':scope > ul > li > details > summary')]
      .map(summary => summary.textContent.replace(/（\d+）$/, '')),
  })));
  const projects = Object.fromEntries(groups.map(group => [group.label, group.projects]));
  assert.deepEqual(groups.map(group => group.label), ['高中數學', '學測英文', '高中自然', '高中物理', '高中化學', '學測國文']);
  assert.deepEqual([...projects['高中自然']].sort(), ['必修化學', '必修地球科學', '必修物理', '必修生物', '學測混合題'].sort());
  assert.ok([...projects['高中物理'], ...projects['高中化學']].every(name => name.startsWith('選修')));
});
