const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

async function withReader(run) {
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  try {
    const page = await browser.newPage();
    await page.route(/^https?:/, route => route.abort());
    await page.goto(pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href);
    await run(page);
  } finally {
    await browser.close();
  }
}

const open = (page, short) => page.evaluate(async short => {
  const list = JSON.parse(document.getElementById('course-catalog').textContent).conversations;
  await openLesson(library.get(list.find(item => item.conversationId.startsWith(short)).conversationId));
}, short);

test('增廣矩陣的直線畫得出來', () => withReader(async page => {
  await open(page, '6af9590b');
  const widths = await page.evaluate(() => {
    const node = document.createElement('div');
    document.getElementById('body').append(node);
    appendMarkdown(node, String.raw`\[\left[\begin{array}{cc|c}1&2&3\\\hline 4&5&6\end{array}\right]\]`);
    const rows = node.querySelectorAll('mtr');
    const cell = (row, column) => getComputedStyle(rows[row].children[column]);
    return [cell(0, 1).borderRightWidth, cell(1, 1).borderRightWidth, cell(0, 0).borderRightWidth, cell(0, 0).borderBottomWidth];
  });
  assert.deepEqual(widths, ['1px', '1px', '0px', '1px']);
}));

test('自我評量清單上方沒有空白圖框', () => withReader(async page => {
  await open(page, '6b105e39');
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('[data-visualization="selfAssessment"] svg')]
    .map(svg => getComputedStyle(svg).display)), ['none']);
}));

test('長條圖的長條不超出座標軸', () => withReader(async page => {
  for (const short of ['6afd583c', '6afd75aa']) {
    await open(page, short);
    assert.ok(await page.locator('#body .chart-bar').count() > 0, short + ' 沒畫出長條');
    const outside = await page.evaluate(() => [...document.querySelectorAll('#body .chart-plot')].flatMap(plot => {
      const lines = [...plot.querySelectorAll('.chart-grid line')].flatMap(line => [line.y1.baseVal.value, line.y2.baseVal.value]);
      const top = Math.min(...lines), bottom = Math.max(...lines);
      return [...plot.querySelectorAll('.chart-bar')].filter(bar =>
        bar.y.baseVal.value < top - 1 || bar.y.baseVal.value + bar.height.baseVal.value > bottom + 1);
    }).length);
    assert.equal(outside, 0, short);
  }
}));

test('食鹽晶格上下左右相鄰的離子電荷相反', () => withReader(async page => {
  await open(page, '6afd79be');
  const same = await page.evaluate(() => {
    const svg = document.querySelector('[data-visualization="dissolution"] svg');
    const ions = [...svg.querySelectorAll('text')].filter(node => /^[+−]$/.test(node.textContent))
      .map(node => ({ sign: node.textContent, x: node.x.baseVal[0].value, y: node.y.baseVal[0].value }));
    if (ions.length < 36) return '離子太少';
    return ions.filter(a => ions.some(b => a !== b && a.sign === b.sign && Math.abs(a.x - b.x) <= 14 && Math.abs(a.y - b.y) <= 14
      && (Math.abs(a.x - b.x) < 1 || Math.abs(a.y - b.y) < 1))).length;
  });
  assert.equal(same, 0);
}));

test('複利圖的標籤在桌面與手機寬度都不超出畫布', () => withReader(async page => {
  for (const width of [1280, 375, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await open(page, '6b105e39');
    const outside = await page.evaluate(() => {
      const label = [...document.querySelectorAll('#body svg text')].find(node => node.textContent.startsWith('利息部分'));
      const frame = label.ownerSVGElement.getBoundingClientRect(), box = label.getBoundingClientRect();
      return Math.max(frame.left - box.left, box.right - frame.right);
    });
    assert.ok(outside <= 0, width + 'px 超出 ' + outside);
  }
}));

test('填空與申論題卡看得到題幹的已知條件', () => withReader(async page => {
  const missing = await page.evaluate(async () => {
    const list = JSON.parse(document.getElementById('course-catalog').textContent).conversations;
    const squash = text => text.replace(/\s+/g, '');
    const missing = [];
    for (const { conversationId: id } of list) {
      const short = id.slice(0, 8);
      await openLesson(library.get(id));
      const cards = [...document.querySelectorAll('#body .quiz-item')];
      const doc = library.get(id);
      const message = doc.messages.find(item => item.role === 'assistant');
      for (const group of doc.quizGroups) {
        for (const [index, question] of group.questions.entries()) {
          if (!question.parts.length || !question.prompt) continue;
          const expected = squash(appendMarkdown(document.createElement('div'), question.prompt).textContent);
          const title = inline(element('span'), question.title || `第 ${index + 1} 題`).textContent;
          const own = cards.filter(card => card.dataset.title === title && squash(card.textContent).includes(expected));
          const times = own[0] ? squash(own[0].textContent).split(expected).length - 1 : 0;
          if (!own.length || (expected.length > 12 && times !== 1)) missing.push(`${short} ${message.id.slice(0, 4)} ${index} ${question.title} ${times}`);
        }
      }
    }
    return missing;
  });
  assert.deepEqual(missing, []);
}));

test('題卡蓋掉的段落上的註解，內容在重新整理後與備份檔裡都還在', () => withReader(async page => {
  await open(page, '6b12ef1b');
  const key = await page.evaluate(() => {
    const message = library.get(activeId).messages.find(item => item.role === 'assistant');
    const blocks = markdownBlocks(message.text);
    const index = blocks.findIndex(block => block.text.includes('理解檢查 A｜波的基本概念'));
    const print = fingerprint(blocks[index].text);
    const key = `${message.id}:${print}:${blocks.slice(0, index + 1).filter(block => fingerprint(block.text) === print).length}`;
    return key;
  });
  await page.evaluate(key => {
    const doc = library.get(activeId);
    doc.annotations.set(key, { note: '蓋掉段落的舊註記' });
    saveCatalogAnnotations(doc);
  }, key);
  await page.reload();
  await open(page, '6b12ef1b');
  assert.ok(await page.locator('#body').getByText('蓋掉段落的舊註記').count() > 0, '重新整理後看不到註記');
  const [download] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => document.getElementById('save').click())]);
  const stream = await download.createReadStream();
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  assert.ok(Buffer.concat(chunks).toString('utf8').includes('蓋掉段落的舊註記'), '備份檔沒有註記');
}));

test('指定題數的題組一律蓋掉剛好那麼多段，範圍內不重複顯示', () => withReader(async page => {
  const result = await page.evaluate(async () => {
    const list = JSON.parse(document.getElementById('course-catalog').textContent).conversations;
    const wrong = [];
    let seen = 0;
    for (const { conversationId: id } of list) {
      await openLesson(library.get(id));
      const doc = library.get(id);
      for (const message of doc.messages.filter(item => item.role === 'assistant')) {
        const blocks = markdownBlocks(message.text);
        const keys = blocks.map((block, index) => {
          const print = fingerprint(block.text);
          return `${message.id}:${print}:${blocks.slice(0, index + 1).filter(item => fingerprint(item.text) === print).length}`;
        });
        const shown = index => Boolean(document.querySelector(`#body [data-anchor="${keys[index]}"]`));
        for (const group of doc.quizGroups.filter(item => item.count)) {
          const start = blocks.findIndex(block => block.text.trim() === group.start);
          if (start < 0) continue;
          seen++;
          // lead 之前是照常顯示的正文，題卡從 start + lead 起蓋
          const lead = group.lead ?? 0;
          if (lead && !shown(start + lead - 1)) wrong.push(`${id.slice(0, 8)} ${group.start} lead 內的正文沒顯示`);
          for (let index = start + Math.max(1, lead); index < Math.min(blocks.length, start + group.count); index++)
            if (shown(index)) wrong.push(`${id.slice(0, 8)} ${group.start} 範圍內仍顯示第 ${index} 段`);
          // 中途遇到分隔線或章末標題也不提早結束
          if (quizGroupEndIndex(blocks, start, group) !== Math.min(blocks.length, start + group.count))
            wrong.push(`${id.slice(0, 8)} ${group.start} 範圍和 count 不一致`);
        }
      }
    }
    return { seen, wrong };
  });
  assert.ok(result.seen > 0);
  assert.deepEqual(result.wrong, []);
}));

test('波動篇章末題卡蓋掉整份原頁考卷', () => withReader(async page => {
  await open(page, '6b12ef1b');
  const result = await page.evaluate(() => {
    const text = document.getElementById('body').textContent;
    return ['觀念綜合測驗', '[填答欄位', '[作答欄位', '申論題為額外練習，不計入前述百分制測驗'].map(word => text.includes(word));
  });
  assert.deepEqual(result, [false, false, false, true]);
}));

// 站內元件＝原頁是 ChatGPT 內建、沒有原始碼可搬，由 lesson-legacy-widgets.js 自己畫的那些。原頁有程式的由 original-widgets.test.cjs 驗。
test('每篇的站內元件都畫得出來；控制項拉到兩端、選到每個選項都算得出來、畫得進畫布', () => withReader(async page => {
  const result = await page.evaluate(async () => {
    const specs = LessonLegacyWidgets.specifications;
    const wrong = [];
    let moves = 0;
    for (const id of new Set(specs.map(spec => spec.lessonId))) {
      if (!library.has(id)) { wrong.push(`${id} 不在目錄`); continue; }
      await openLesson(library.get(id));
      const figures = [...document.querySelectorAll('#body .legacy-lesson-widget')];
      const expected = specs.filter(spec => spec.lessonId === id).length;
      if (figures.length !== expected) wrong.push(`${id.slice(0, 8)} 應有 ${expected} 個，畫出 ${figures.length} 個`);
      for (const figure of figures) {
        const name = `${id.slice(0, 8)} ${figure.dataset.visualization}`;
        const look = at => {
          moves++;
          const words = [...figure.querySelectorAll('output, svg text')].map(node => node.textContent).join(' ');
          if (!figure.querySelector('output')?.textContent.trim() || /NaN|Infinity|undefined|null/.test(words)) wrong.push(`${name} ${at}：${words.slice(0, 80)}`);
          const svg = figure.querySelector('svg:not([hidden])');
          if (!svg) return;
          const frame = svg.getBoundingClientRect();
          for (const node of svg.querySelectorAll('text, circle, rect')) {
            if (node.closest('defs, clipPath, [clip-path]')) continue;
            const box = node.getBoundingClientRect();
            if (box.width && (box.left < frame.left - 2 || box.right > frame.right + 2 || box.top < frame.top - 2 || box.bottom > frame.bottom + 2)) {
              wrong.push(`${name} ${at}：${node.localName} ${node.textContent.slice(0, 12)} 超出畫布`); break;
            }
          }
        };
        look('初值');
        for (const input of figure.querySelectorAll('input[type=range]')) {
          const first = input.value;
          for (const value of [input.min, input.max, first]) { input.value = value; input.dispatchEvent(new Event('input', { bubbles: true })); look(`${input.getAttribute('aria-label')}＝${value}`); }
        }
        for (const select of figure.querySelectorAll('select')) {
          for (const { value } of [...select.options]) { select.value = value; select.dispatchEvent(new Event('change', { bubbles: true })); look(`選 ${value}`); }
        }
      }
    }
    return { moves, wrong };
  });
  assert.deepEqual(result.wrong, []);
  assert.ok(result.moves > 200, `只操作了 ${result.moves} 次`);
}));

test('站內元件在手機寬度不超出版面', () => withReader(async page => {
  await page.setViewportSize({ width: 320, height: 800 });
  assert.deepEqual(await page.evaluate(async () => {
    const wide = [];
    for (const id of new Set(LessonLegacyWidgets.specifications.map(spec => spec.lessonId))) {
      await openLesson(library.get(id));
      for (const figure of document.querySelectorAll('#body .legacy-lesson-widget')) {
        if (figure.scrollWidth > figure.clientWidth + 1 || figure.getBoundingClientRect().right > innerWidth + 1) wide.push(`${id.slice(0, 8)} ${figure.dataset.visualization}`);
      }
    }
    return wide;
  }), []);
}));

test('重做的 ChatGPT 內建元件：數值依公式計算', () => withReader(async page => {
  const widget = type => page.locator(`#body [data-visualization="${type}"]`).first();
  const slide = (type, value, index = 0) => widget(type).locator('input[type=range]').nth(index).evaluate((node, value) => {
    node.value = value; node.dispatchEvent(new Event('input', { bubbles: true }));
  }, String(value));
  const output = type => widget(type).locator('output').textContent();
  await open(page, '6b10cf6b');
  await slide('functionGraph', 2);
  assert.match(await output('functionGraph'), /所圍面積 ≈ 1\.333/);
  await open(page, '6b12ef1c');
  await widget('molarMass').locator('select').selectOption('Al2S3O12');
  assert.match(await output('molarMass'), /莫耳質量 = 342\.\d+ g\/mol/);
  await open(page, '6b12784a');
  await slide('respiration', 3);
  assert.match(await output('respiration'), /3 個葡萄糖分子 \+ 18 個氧分子 → 18 個二氧化碳分子 \+ 18 個水分子/);
  await open(page, '6b12efad');
  await slide('compass', 0);
  assert.match(await output('compass'), /夾 0°/, 'N 極外側，磁場沿軸向外');
  await open(page, '6b127822');
  for (const kind of ['animal', 'plant']) {
    await widget('cellStructure').locator('select').first().selectOption(kind);
    assert.match(await widget('cellStructure').textContent(), kind === 'plant' ? /植物細胞示意圖/ : /動物細胞示意圖/);
    assert.deepEqual(await widget('cellStructure').locator('svg').evaluate(svg => {
      const shapes = [...svg.querySelectorAll('ellipse, circle, rect, path')];
      const membrane = shapes.filter(node => node.getAttribute('fill') === 'none' && node.localName !== 'path').at(-1);
      const boxes = shapes.slice(shapes.indexOf(membrane) + 1).map(node => ({ node, box: node.getBBox() }));
      const inside = ({ node, box }) => [0, 1, 2, 3, 4, 5, 6, 7].every(step => {
        const turn = step * Math.PI / 4, [x, y] = [box.x + box.width / 2 * (1 + Math.cos(turn)), box.y + box.height / 2 * (1 + Math.sin(turn))];
        return membrane.isPointInFill(new DOMPoint(x, y));
      });
      const mitochondria = boxes.filter(({ node }) => node.localName === 'ellipse' && node.getAttribute('rx') === '24' && node.getAttribute('ry') === '12');
      const folds = boxes.filter(({ node, box }) => node.localName === 'path' && box.width > 40);
      const apart = (a, b) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
      return { mitochondria: mitochondria.length, outside: boxes.filter(item => !inside(item)).length,
        overlapping: mitochondria.filter(one => folds.some(other => !apart(one.box, other.box))).length };
    }), { mitochondria: 2, outside: 0, overlapping: 0 }, `${kind}：胞器要在細胞膜裡，粒線體不能疊在內質網上`);
  }
}));

// 在模型換掉的段落放註解，回傳畫面狀態
const noteOnBlock = (page, startsWith, note) => page.evaluate(([startsWith, note]) => {
  const doc = library.get(activeId);
  const message = doc.messages.find(item => item.role === 'assistant');
  const blocks = markdownBlocks(message.text);
  const index = blocks.findIndex(block => block.text.startsWith(startsWith));
  const print = fingerprint(blocks[index].text);
  const key = `${message.id}:${print}:${blocks.slice(0, index + 1).filter(block => fingerprint(block.text) === print).length}`;
  doc.annotations.set(key, { note });
  render();
  saveCatalogAnnotations(doc);
  return key;
}, [startsWith, note]);

test('註解掛的段落被元件、題卡蓋掉，或改版後已不存在，重新整理後都還看得到、刪得掉', () => withReader(async page => {
  await open(page, '6b12ef1b');
  const keys = await page.evaluate(() => {
    const doc = library.get(activeId);
    const message = doc.messages.find(item => item.role === 'assistant');
    const blocks = markdownBlocks(message.text);
    const keyAt = index => {
      const print = fingerprint(blocks[index].text);
      return `${message.id}:${print}:${blocks.slice(0, index + 1).filter(block => fingerprint(block.text) === print).length}`;
    };
    const hidden = index => !document.querySelector(`#body [data-anchor="${keyAt(index)}"]`);
    const widget = document.querySelector('#body .lesson-original-widget');
    const covered = blocks.map((_, index) => index).filter(index => blocks[index].kind === 'paragraph' && hidden(index));
    const quiz = blocks.findIndex(block => doc.quizGroups.some(group => group.start === block.text.trim()));
    if (!widget || !covered.length || quiz < 0) return null;
    const keys = [keyAt(covered.find(index => index > quiz + 1)), keyAt(quiz), `${message.id}:zzzzzz:1`];
    keys.forEach((key, i) => doc.annotations.set(key, { note: `舊註記${'甲乙丙'[i]}` }));
    saveCatalogAnnotations(doc);
    return keys;
  });
  assert.ok(keys, '這篇應該有元件、題卡和被蓋掉的段落');
  await page.reload();
  await open(page, '6b12ef1b');
  for (const name of ['甲', '乙', '丙']) assert.equal(await page.locator('#body').getByText(`舊註記${name}`).count(), 1, name);
  assert.equal(await page.locator('#body .stray-notes .reading-block').count(), 1);
  assert.match(await page.locator('#body .stray-notes').innerText(), /原段落已改寫的註解.*舊註記丙/s);
  await page.locator('#body .stray-notes .note-edit').click();
  await page.locator('#note').fill('');
  await page.locator('#annotation-form').evaluate(form => form.requestSubmit());
  await page.waitForFunction(() => !document.getElementById('annotation').open);
  assert.equal(await page.locator('#body .stray-notes').isVisible(), false);
  await page.reload();
  await open(page, '6b12ef1b');
  assert.equal(await page.locator('#body').getByText('舊註記丙').count(), 0);
  assert.equal(await page.locator('#body').getByText('舊註記甲').count(), 1);
  // 只為註解露出的原文，清空註解後立刻收起；焦點留在附近的控制項，不掉回頁首
  await page.locator(`#body .reading-block:has([data-anchor="${keys[0]}"]) .note-edit`).click();
  await page.locator('#note').fill('');
  await page.locator('#annotation-form').evaluate(form => form.requestSubmit());
  await page.waitForFunction(() => !document.getElementById('annotation').open);
  assert.equal(await page.locator(`#body [data-anchor="${keys[0]}"]`).count(), 0);
  await page.waitForFunction(() => Boolean(document.activeElement?.closest('#body')), null, { timeout: 5000 });
}));

test('兩個同型模型各自操作與重設，公式內容正確', () => withReader(async page => {
  await open(page, '6b12ec91');
  const both = page.locator('#body [data-visualization="kinematics"]');
  const read = () => both.locator('output').allTextContents();
  const before = await read();
  await both.nth(0).locator('input[type=range]').nth(2).evaluate(node => { node.value = '9'; node.dispatchEvent(new Event('input')); });
  const changed = await read();
  assert.notEqual(changed[0], before[0]);
  assert.equal(changed[1], before[1]);
  await both.nth(0).getByRole('button', { name: /重設/ }).click();
  assert.deepEqual(await read(), before);
  // 公式內容：MathML 的字元依序比對（忽略斜體等字形差異）
  const formulas = short => page.evaluate(() => [...document.querySelectorAll('#body .legacy-lesson-widget math')]
    .map(math => math.textContent.normalize('NFKC').replace(/\s/g, '')));
  assert.deepEqual(await formulas('6b12ec91'), ['v=dt', 'vf=vi+at', 'Δx=vit+12at2', 'h(t)=h0+v0t−12gt2']);
  await open(page, '6b12ed3a');
  assert.deepEqual(await formulas('6b12ed3a'), ['Fg=mg', 'h(t)=h0+v0t−12gt2', 'Fc=mv2r']);
}));

test('位移標題 +5 m 上的舊註記，模型換掉後仍看得到', () => withReader(async page => {
  await open(page, '6b12ec91');
  const key = await noteOnBlock(page, '**+5', '位移的舊註記');
  const row = page.locator(`#body .reading-block:has([data-anchor="${key}"])`);
  assert.match(await row.textContent(), /\+5 m.*位移的舊註記/s);
}));

test('index.html 掛的版本號和檔案內容一致，瀏覽器才會換掉舊快取', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const stamped = [...html.matchAll(/(?:src|href)="([^"?]+)\?v=([0-9a-f]{12})"/g)];
  assert.ok(stamped.some(([, file]) => file === 'reader.js'));
  for (const [, file, version] of stamped) {
    const text = fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replace(/\r\n/g, '\n');
    assert.equal(require('node:crypto').createHash('sha256').update(text).digest('hex').slice(0, 12), version, file);
  }
});

test('主量子數選擇器：方框數與電子容量隨 n 改變，原本攤平的清單不再顯示', () => withReader(async page => {
  await open(page, '6afd5605');
  const widget = page.locator('#body [data-visualization="orbitalShells"]');
  const view = async () => ({ boxes: await widget.locator('svg rect').count(), summary: await widget.locator('output').textContent() });
  assert.deepEqual(await view(), { boxes: 9, summary: 'n = 3：副層 3s、3p、3d；總軌域數 n² = 9；最大電子數 2n² = 18。' });
  await widget.locator('select').selectOption('4');
  assert.deepEqual(await view(), { boxes: 16, summary: 'n = 4：副層 4s、4p、4d、4f；總軌域數 n² = 16；最大電子數 2n² = 32。' });
  await widget.locator('select').selectOption('1');
  assert.deepEqual(await view(), { boxes: 1, summary: 'n = 1：副層 1s；總軌域數 n² = 1；最大電子數 2n² = 2。' });
  await widget.locator('select').selectOption('2');
  assert.deepEqual(await view(), { boxes: 4, summary: 'n = 2：副層 2s、2p；總軌域數 n² = 4；最大電子數 2n² = 8。' });
  await widget.getByRole('button', { name: /重設/ }).click();
  assert.equal((await view()).boxes, 9);
  const text = await page.locator('#body').textContent();
  assert.equal(await page.locator('#body .reading-block').filter({ hasText: /^總軌域數/ }).count(), 0);
  const choice = page.locator('#body .quiz-group').nth(2).locator('input[type=radio]').first();
  await choice.check();
  assert.equal(await choice.isChecked(), true);
  assert.equal(await page.locator('#body .reading-block li').filter({ hasText: /^[1-4]$/ }).count(), 0);
  assert.ok(text.includes('每個方框是一個軌域'));
  assert.ok(text.includes('理解檢查 3'));
}));
