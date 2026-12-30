const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

// 寫死淺色的原頁元件：白卡、深色字、次要字、按鈕和自己的圖
const code = `DIL.render(__dil.jsx(() => {
  const [count, setCount] = DIL.useState(0);
  return __dil.jsx("card", {},
    __dil.jsx("text", { color: "default" }, "目前次數：" + count),
    __dil.jsx("caption", {}, "次要說明"),
    __dil.jsx("text", { color: "#d97706" }, "橘色強調字"),
    __dil.jsx("button", { onClick: () => setCount(count + 1) }, "加一"),
    __dil.jsx("button", { variant: "outline" }, "重設"),
    __dil.jsx("svg", { viewBox: "0 0 100 40" },
      __dil.jsx("rect", { x: "0", y: "0", width: "100", height: "40", fill: "#f8fafc", stroke: "#cbd5e1" }),
      __dil.jsx("text", { x: "10", y: "25", fill: "#334155" }, "圖中文字")),
    __dil.jsx("svg", { viewBox: "0 0 100 40" },
      __dil.jsx("defs", {}, __dil.jsx("pattern", { id: "rock", width: "10", height: "10", patternUnits: "userSpaceOnUse" },
        __dil.jsx("rect", { width: "10", height: "10", fill: "#9ca3af" }))),
      __dil.jsx("rect", { x: "0", y: "0", width: "100", height: "40", fill: "url(#rock)" }),
      // 外接矩形蓋到字、實際填色沒蓋到的三角形不算底色
      __dil.jsx("polygon", { points: "0,40 100,40 100,0", fill: "#e2e8f0" }),
      __dil.jsx("text", { id: "layer", x: "10", y: "25", fill: "#334155" }, "紋理上的字")));
}, {}));`;

// 框內每段文字和它背後底色的對比
const measure = () => {
  const rgb = value => value.match(/[\d.]+/g).map(Number);
  const light = ([r, g, b]) => [r, g, b].map(v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
    .reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
  const back = node => {
    for (; node; node = node.parentElement) {
      const color = rgb(getComputedStyle(node).backgroundColor);
      if (color[3] !== 0) return color;
    }
  };
  const ratio = (a, b) => (Math.max(light(a), light(b)) + .05) / (Math.min(light(a), light(b)) + .05);
  const texts = [...document.querySelectorAll('#app div, #app button')].filter(node => [...node.childNodes].some(child => child.nodeType === 3 && child.nodeValue.trim()));
  const svg = ratio(rgb(getComputedStyle(document.querySelector('#app svg text')).fill), rgb(getComputedStyle(document.querySelector('#app svg rect')).fill));
  // 紋理色塊的底色是紋理裡那塊 rect
  const layer = ratio(rgb(getComputedStyle([...document.querySelectorAll('#app svg text')].at(-1)).fill), [156, 163, 175]);
  return { page: light(back(document.body)), lowest: Math.min(svg, layer, ...texts.map(node => ratio(rgb(getComputedStyle(node).color), back(node)))),
    card: rgb(getComputedStyle(document.querySelector('#app > div')).backgroundColor), text: document.querySelector('#app').textContent };
};

test('原頁元件跟著網站主題換色，切換時不重新載入、操作狀態保留', async t => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  t.after(() => browser.close());
  const page = await browser.newPage({ colorScheme: 'light' });
  await page.route(/^https?:/, route => route.abort());
  await page.goto(pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href);
  await page.evaluate(code => {
    const figure = LessonOriginalWidgets.create({ code, constants: {} }, { title: '測試元件', pick: ['>'], replace: [] }, () => []);
    document.body.prepend(figure);
  }, code);
  await page.waitForSelector('.lesson-original-widget[data-state="ready"]');
  const frame = await (await page.$('.lesson-original-widget iframe')).contentFrame();
  await frame.getByRole('button', { name: '加一' }).click();
  await frame.evaluate(() => { window.kept = true; });
  const before = await frame.evaluate(measure);
  assert.ok(before.page > .8 && before.lowest >= 4.5, JSON.stringify(before));

  for (const dark of [true, false, true]) {
    await page.evaluate(dark => { document.documentElement.dataset.theme = dark ? 'dark' : 'light'; }, dark);
    await frame.waitForFunction(dark => document.documentElement.dataset.theme === (dark ? 'dark' : 'light'), dark, { timeout: 3000 });
    const shown = await frame.evaluate(measure);
    assert.ok(dark ? shown.page < .1 : shown.page > .8, JSON.stringify(shown));
    assert.ok(shown.lowest >= 4.5, JSON.stringify(shown));
    // 白卡換成網站的紙色（深色是藍黑），不是中性灰
    (dark ? [23, 31, 46] : [255, 255, 255]).forEach((v, i) => assert.ok(Math.abs(shown.card[i] - v) <= 3, JSON.stringify(shown.card)));
    assert.match(shown.text, /目前次數：1/);
    assert.equal(await frame.evaluate(() => window.kept), true, '框沒有重新載入');
  }
  assert.equal(await page.getAttribute('.lesson-original-widget iframe', 'sandbox'), 'allow-scripts');
});

test('暗色時新載入的元件一開始就是暗色', async t => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  t.after(() => browser.close());
  const page = await browser.newPage({ colorScheme: 'dark' });
  await page.route(/^https?:/, route => route.abort());
  await page.goto(pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href);
  await page.evaluate(code => document.body.prepend(LessonOriginalWidgets.create({ code, constants: {} }, { title: '測試元件', pick: ['>'], replace: [] }, () => [])), code);
  await page.waitForSelector('.lesson-original-widget[data-state="ready"]');
  const shown = await (await (await page.$('.lesson-original-widget iframe')).contentFrame()).evaluate(measure);
  assert.ok(shown.page < .1 && shown.lowest >= 4.5, JSON.stringify(shown));
});

// 內嵌小程式是框裡的另一個框：寫死的淺字在兩種底色上也要看得清楚
test('內嵌小程式裡寫死顏色的字，深淺主題都看得清楚', async t => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  t.after(() => browser.close());
  const page = await browser.newPage({ colorScheme: 'light' });
  await page.route(/^https?:/, route => route.abort());
  await page.goto(pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href);
  await page.evaluate(() => {
    const app = { title: '小程式', html: '<span style="color:#e49a32">磁場</span> <span style="color:#64748b">說明</span><canvas width="60" height="30"></canvas>' +
      '<script>(function draw() { const g = document.querySelector("canvas").getContext("2d"); g.clearRect(0, 0, 60, 30); g.font = "28px sans-serif"; g.fillStyle = "#f59e0b"; g.fillText("\u2588\u2588", 0, 26); requestAnimationFrame(draw); })()</' + 'script>' };
    const code = 'DIL.render(__dil.jsx("__chatgptClientDefinedWidget", { invocationId: "a" }));';
    document.body.prepend(LessonOriginalWidgets.create({ code, constants: {}, apps: { a: app } }, { title: '測試元件', pick: [''], replace: [] }, () => []));
  });
  await page.waitForSelector('.lesson-original-widget[data-state="ready"]');
  const outer = await (await page.$('.lesson-original-widget iframe')).contentFrame();
  const app = await (await outer.waitForSelector('iframe.app')).contentFrame();
  for (const [theme, paper] of [['light', [255, 255, 255]], ['dark', [23, 31, 46]], ['light', [255, 255, 255]]]) {
    await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
    await app.waitForFunction(theme => (document.documentElement.dataset.theme || 'light') === theme, theme, { timeout: 3000 });
    const lowest = await app.evaluate(paper => {
      const light = rgb => rgb.map(v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
      return Math.min(...[...document.querySelectorAll('#root span')].map(node => {
        const text = light(getComputedStyle(node).color.match(/[\d.]+/g).slice(0, 3).map(Number));
        return (Math.max(text, light(paper)) + .05) / (Math.min(text, light(paper)) + .05);
      }));
    }, paper);
    assert.ok(lowest >= 4.5, `${theme} ${lowest}`);
    // canvas 上畫的字量不到樣式，直接取畫出來的點
    await app.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    const [r, g, b] = await app.evaluate(() => [...document.querySelector('canvas').getContext('2d').getImageData(8, 16, 1, 1).data]);
    const luminance = rgb => rgb.map(v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
    const [hi, lo] = [luminance([r, g, b]), luminance(paper)].sort((x, y) => y - x);
    assert.ok((hi + .05) / (lo + .05) >= 4.5, `${theme} canvas ${[r, g, b]}`);
  }
});

// 夜空、暗室這類圖本來就畫在深色底上：換色會讓底變亮、星星變暗
test('原本就是深色底的圖，深色主題照原色顯示', async t => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  t.after(() => browser.close());
  const page = await browser.newPage({ colorScheme: 'light' });
  await page.route(/^https?:/, route => route.abort());
  await page.goto(pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href);
  await page.evaluate(() => {
    const code = `DIL.render(__dil.jsx("svg", { viewBox: "0 0 320 116" },
      __dil.jsx("rect", { width: "320", height: "116", rx: "8", fill: "#111827" }),
      __dil.jsx("g", {}, __dil.jsx("circle", { cx: "80", cy: "47", r: "17", fill: "#fef3c7" })),
      __dil.jsx("path", { d: "M0 0 L9 9", stroke: "#1d4ed8" }),
      __dil.jsx("text", { x: "80", y: "88", fill: "#e5eaf1" }, "A 星")));`;
    document.body.prepend(LessonOriginalWidgets.create({ code, constants: {} }, { title: '測試元件', pick: [''], replace: [] }, () => []));
  });
  await page.waitForSelector('.lesson-original-widget[data-state="ready"]');
  const frame = await (await page.$('.lesson-original-widget iframe')).contentFrame();
  const colors = () => frame.evaluate(() => ['rect', 'circle', 'text'].map(tag => getComputedStyle(document.querySelector(`#app ${tag}`)).fill)
    .concat(getComputedStyle(document.querySelector('#app path')).stroke));
  const before = await colors();
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await frame.waitForFunction(() => document.documentElement.dataset.theme === 'dark', null, { timeout: 3000 });
  assert.deepEqual(await colors(), before);
});

test('調整過對比後，元件自己換色或切換主題，都用新的顏色', async t => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  t.after(() => browser.close());
  const page = await browser.newPage({ colorScheme: 'light' });
  await page.route(/^https?:/, route => route.abort());
  await page.goto(pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href);
  const add = async () => {
    await page.evaluate(() => {
      const code = `DIL.render(__dil.jsx(() => {
        const [at, setAt] = DIL.useState(0);
        return __dil.jsx("card", {}, __dil.jsx("text", { color: ["#f59e0b", "#166534", "#b91c1c"][at] }, "狀態"),
          __dil.jsx("button", { onClick: () => setAt((at + 1) % 3) }, "換"));
      }, {}));`;
      document.body.prepend(LessonOriginalWidgets.create({ code, constants: {} }, { title: '測試元件', pick: ['>'], replace: [] }, () => []));
    });
    await page.waitForSelector('.lesson-original-widget[data-state="ready"]');
    return (await page.$('.lesson-original-widget iframe')).contentFrame();
  };
  const color = frame => frame.evaluate(() => getComputedStyle([...document.querySelectorAll('#app *')].find(node => node.childNodes.length === 1 && node.textContent === '狀態')).color);
  const theme = async (frame, name) => {
    await page.evaluate(name => { document.documentElement.dataset.theme = name; }, name);
    await frame.waitForFunction(name => (document.documentElement.dataset.theme || 'light') === name, name, { timeout: 3000 });
  };
  const frame = await add();
  const light = await color(frame);
  await theme(frame, 'dark');
  const dark = await color(frame);
  await theme(frame, 'light');
  assert.equal(await color(frame), light);
  await frame.getByRole('button', { name: '換' }).click();
  assert.equal(await color(frame), 'rgb(22, 101, 52)');
  await frame.getByRole('button', { name: '換' }).click();
  assert.equal(await color(frame), 'rgb(185, 28, 28)');
  // 切換過來的顏色和一開始就是深色時一樣
  await page.evaluate(() => { document.querySelector('.lesson-original-widget').remove(); document.documentElement.dataset.theme = 'dark'; });
  assert.equal(await color(await add()), dark);
});

test('切換主題後內嵌小程式不縮框；畫在 path 色塊上的字也看得清楚', async t => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  t.after(() => browser.close());
  const page = await browser.newPage({ colorScheme: 'light' });
  await page.route(/^https?:/, route => route.abort());
  await page.goto(pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href);
  await page.evaluate(() => {
    const app = { title: '小程式', html: '<div style="height:320px">內容</div><canvas width="40" height="20"></canvas><script>const paint = () => { const g = document.querySelector("canvas").getContext("2d"); g.clearRect(0, 0, 40, 20); g.fillStyle = "#334155"; g.font = "24px sans-serif"; g.fillText("\u2588\u2588", 0, 20); }; __effect(paint);</' + 'script>' };
    const code = `DIL.render(__dil.jsx("card", {}, __dil.jsx("__chatgptClientDefinedWidget", { invocationId: "a" }),
      __dil.jsx("svg", { viewBox: "0 0 100 40" }, __dil.jsx("path", { d: "M0 0 H100 V40 H0 Z", fill: "#87966a" }), __dil.jsx("text", { x: "10", y: "25", fill: "#1d4ed8" }, "冷高壓"))));`;
    document.body.prepend(LessonOriginalWidgets.create({ code, constants: {}, apps: { a: app } }, { title: '測試元件', pick: [''], replace: [] }, () => []));
  });
  await page.waitForSelector('.lesson-original-widget[data-state="ready"]');
  const outer = await (await page.$('.lesson-original-widget iframe')).contentFrame();
  const height = () => outer.evaluate(() => document.querySelector('iframe.app').getBoundingClientRect().height);
  await outer.waitForFunction(() => document.querySelector('iframe.app').getBoundingClientRect().height > 300, null, { timeout: 3000 });
  const app = await (await outer.waitForSelector('iframe.app')).contentFrame();
  for (const theme of ['dark', 'light', 'dark']) {
    await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
    await app.waitForFunction(theme => (document.documentElement.dataset.theme || 'light') === theme, theme, { timeout: 3000 });
    await page.waitForTimeout(200);
    assert.ok(await height() > 300, `${theme} ${await height()}`);
    // 不會自己重畫的 canvas 也跟著換
    const pixel = await app.evaluate(() => [...document.querySelector('canvas').getContext('2d').getImageData(6, 12, 1, 1).data].slice(0, 3));
    assert.equal(pixel[0] > 200, theme === 'dark', `${theme} ${pixel}`);
    const ratio = await outer.evaluate(() => {
      const light = rgb => rgb.map(v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
      const [a, b] = ['text', 'path'].map(tag => light(getComputedStyle(document.querySelector(`#app svg ${tag}`)).fill.match(/[\d.]+/g).slice(0, 3).map(Number)));
      return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
    });
    assert.ok(ratio >= 4.5, `${theme} ${ratio}`);
  }
});

test('加減按鈕看得到「−」「＋」', async t => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  await page.goto(pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href);
  await page.waitForSelector('#library li', { state: 'attached' });
  await page.evaluate(() => openLesson([...library.values()].find(item => item.id.startsWith('6b12ef1c'))));
  await assert.doesNotReject(async () => {
    for (let tries = 0; tries < 40; tries++) {
      for (const frame of page.frames().slice(1)) {
        const names = await frame.evaluate(() => [...document.querySelectorAll('button')].map(button => button.textContent.trim())).catch(() => []);
        if (names.filter(name => name === '−').length >= 2 && names.filter(name => name === '+').length >= 2) return;
      }
      await page.waitForTimeout(250);
    }
    throw new Error('找不到加減按鈕的符號');
  });
});
