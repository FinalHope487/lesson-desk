const {test} = require('node:test');
const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

test('Python 編輯器', async t => {
  const browser = await chromium.launch({executablePath: process.env.CHROME_PATH, channel: process.env.CHROME_PATH ? undefined : 'chrome'});
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  let downloads = 0;
  page.on('request', r => { if (r.url().includes('/pyodide/')) downloads++; });
  await page.goto(pathToFileURL(require.resolve('../index.html')).href);
  await page.getByRole('link', {name:'Python 編輯器'}).click();
  await page.waitForURL(pathToFileURL(require.resolve('../python/index.html')).href);
  const code = page.locator('#code'), stdin = page.locator('#stdin');
  const state = page.locator('#state'), output = page.locator('#output');
  const start = () => page.locator('#run').click();
  async function run(source, input = '') {
    await code.fill(source);
    await stdin.fill(input);
    await start();
    await page.waitForFunction(() => !document.querySelector('#run').disabled, null, {timeout: 90000});
    return output.textContent();
  }
  await t.test('首次執行才下載，草稿重開後保留', async () => {
    await code.fill('print(input())');
    await stdin.fill('中文');
    await page.reload();
    assert.equal(await code.inputValue(), 'print(input())');
    assert.equal(await stdin.inputValue(), '中文');
    assert.equal(downloads, 0);
    assert.equal(await run('print(input())','中文'), '中文\n');
    assert.ok(downloads);
  });
  for (const [source, input, expected] of [
    ['a,b,c=map(int,input().split())\nprint(a+b+c)','3 5 7','15\n'],
    ['print(repr(input()), repr(input()))','  a  \n\n',"'  a  ' ''\n"],
    ['s=0\nwhile (n:=int(input())):\n    s+=n\nprint(s)','3\n5\n0','8\n'],
    ['a,b=12,8\nwhile b:\n    a,b=b,a%b\nprint(a)','','4\n'],
    ['def f(a):\n    return sorted(a)\nprint(f([3,1]))','','[1, 3]\n'],
    ['print(*range(2,10,3))','','2 5 8\n'],
    ['print("ok",end="")','','ok'],
    ['7/2','',''],
  ]) await t.test(source.split('\n')[0], async () => assert.equal(await run(source,input), expected));
  for (const [source, type, line] of [
    ['if n = 5:\n    print(n)','SyntaxError',1],
    ['if True:\nprint(1)','IndentationError',2],
    ['print(a)','NameError',1],
    ['a=[1]\nprint(a[1])','IndexError',2],
    ['int("3.5")','ValueError',1],
    ['a,b=[1]','ValueError',1],
    ['range(1,5,0)','ValueError',1],
    ['print("1"+2)','TypeError',1],
    ['1%0','ZeroDivisionError',1],
    ['input()\ninput()','EOFError',2],
    ['def f():\n    return 1/0\nf()','ZeroDivisionError',2],
  ]) await t.test(source, async () => {
    const text = await run(source,'1\n');
    assert.match(text,new RegExp(type));
    assert.match(text,new RegExp('第 '+line+' 行'));
  });
  await t.test('限制輸出與執行時間', async () => {
    assert.match(await run('while True: print(1)'), /輸出上限/);
    assert.match(await run('while True: pass'), /逾時/);
  });
  await t.test('手動停止並重新執行', async () => {
    await code.fill('while True: pass');
    await start();
    await page.getByText('執行中',{exact:true}).waitFor();
    await page.locator('#stop').click();
    assert.match(await state.textContent(),/停止/);
    assert.equal(await run('print(42)'), '42\n');
    await page.reload();
    assert.equal(await output.textContent(),'');
  });
  await t.test('輸入更正後重跑，無殘留變數', async () => {
    assert.match(await run('print(max([]))'),/ValueError/);
    assert.equal(await run('a = 5\nprint(input())','a'),'a\n');
    assert.match(await run('print(a)'),/NameError/);
    assert.equal(await run('print(input())','b'),'b\n');
  });
  await t.test('縮排、捲動與清除草稿', async () => {
    await code.fill('if True:');
    await code.press('Enter');
    assert.equal(await code.inputValue(), 'if True:\n    ');
    await code.fill('print(1)\n'.repeat(100));
    await code.press('Control+End');
    await page.waitForFunction(() => document.querySelector('#code').scrollTop > 0);
    await page.waitForFunction(() => ['#lines','#paint'].every(s =>
      document.querySelector(s).scrollTop === document.querySelector('#code').scrollTop),null,{timeout:1500});
    page.once('dialog', dialog => dialog.dismiss());
    await page.click('#clear');
    assert.ok(await code.inputValue());
    page.once('dialog', dialog => dialog.accept());
    await page.click('#clear');
    await page.reload();
    assert.equal(await code.inputValue(),'');
    assert.equal(await stdin.inputValue(),'');
  });
  await t.test('下載失敗可重試', async () => {
    await page.context().route('**/pyodide.js', route => route.abort());
    assert.match(await run('print(1)'),/重新執行/);
    await page.context().unroute('**/pyodide.js');
    assert.equal(await run('print(1)'), '1\n');
  });
  await t.test('窄版與桌面不溢出', async () => {
    for (const width of [320,390,1366]) {
      await page.setViewportSize({width,height:768});
      assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
    }
    assert.deepEqual(errors,[]);
  });
});
