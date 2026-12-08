const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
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

test('題組起點與被蓋掉的段落若有註解，註解仍看得到', () => withReader(async page => {
  await open(page, '6b12ef1b');
  const result = await page.evaluate(async () => {
    const list = JSON.parse(document.getElementById('course-catalog').textContent).conversations;
    const doc = library.get(list.find(item => item.conversationId.startsWith('6b12ef1b')).conversationId);
    const message = doc.messages.find(item => item.role === 'assistant');
    const blocks = markdownBlocks(message.text);
    const start = blocks.findIndex(block => doc.quizGroups.some(group => group.start === block.text.trim()));
    // 理解檢查的起點不是章末標題，起點與下一段平常都不顯示
    const inner = blocks.findIndex(block => block.text.includes('理解檢查 A｜波的基本概念'));
    const keys = [inner, inner + 1, start + 1].map(index => {
      const print = fingerprint(blocks[index].text);
      return `${message.id}:${print}:${blocks.slice(0, index + 1).filter(block => fingerprint(block.text) === print).length}`;
    });
    const shown = () => keys.map(key => Boolean(document.querySelector(`[data-anchor="${key}"] , [data-anchor="${key}"] ~ *`)));
    const before = shown();
    keys.forEach(key => doc.annotations.set(key, { note: '我的舊註記' }));
    render();
    return [before, shown()];
  });
  assert.deepEqual(result, [[false, false, false], [true, true, true]]);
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
          for (let index = start + 1; index < Math.min(blocks.length, start + group.count); index++)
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
    return ['觀念綜合測驗', '[填答欄位', '[作答欄位', '本章公式與範圍的最終說明'].map(word => text.includes(word));
  });
  assert.deepEqual(result, [false, false, false, true]);
}));

const physicsModels = {
  '6b12eb86': ['powerOfTen', 'unitConverter', 'atomZoom', 'selfAssessment'],
  '6b12ebe1': ['particleStates', 'atom', 'inverseSquare', 'fieldDirection', 'elasticity', 'selfAssessment']
};

test('物理第 1、2 章的原頁模型畫得出來，佔位字消失', () => withReader(async page => {
  for (const [short, types] of Object.entries(physicsModels)) {
    await open(page, short);
    const result = await page.evaluate(() => ({
      types: [...document.querySelectorAll('#body .legacy-lesson-widget')].map(node => node.dataset.visualization),
      blank: [...document.querySelectorAll('#body .legacy-lesson-widget svg:not([hidden])')].filter(svg => !svg.childElementCount).length,
      left: document.getElementById('body').textContent.match(/\[(?:滑桿|按鈕|填答欄位)[^\]]*\]|[☐☑]/g) ?? []
    }));
    assert.deepEqual(result, { types, blank: 0, left: [] }, short);
  }
}));

test('物理第 1、2 章模型的操作結果符合原頁公式', () => withReader(async page => {
  const widget = type => page.locator(`#body [data-visualization="${type}"]`);
  const output = type => widget(type).locator('output').textContent();
  const slide = (type, value) => widget(type).locator('input[type=range]').evaluate((node, value) => {
    node.value = value; node.dispatchEvent(new Event('input'));
  }, String(value));
  await open(page, '6b12eb86');
  assert.match(await output('powerOfTen'), /0\.001/);
  await slide('powerOfTen', 3);
  assert.match(await output('powerOfTen'), /1,000/);
  assert.match(await output('unitConverter'), /1 km = 1,000 m/);
  await widget('unitConverter').locator('select').first().selectOption('density');
  assert.match(await output('unitConverter'), /1 kg\/m³ = 0\.001 g\/cm³/);
  await widget('unitConverter').getByRole('button', { name: /重設/ }).click();
  assert.match(await output('unitConverter'), /1 km = 1,000 m/);
  assert.match(await output('atomZoom'), /100 m.*1 mm/);
  await slide('atomZoom', -1);
  assert.match(await output('atomZoom'), /0\.1 m.*0\.001 mm/);
  assert.equal(await output('selfAssessment'), '0 / 10');
  await widget('selfAssessment').locator('input[type=checkbox]').first().check();
  assert.equal(await output('selfAssessment'), '1 / 10');

  await open(page, '6b12ebe1');
  assert.equal(await output('selfAssessment'), '0 / 9');
  await slide('inverseSquare', 2);
  assert.match(await output('inverseSquare'), /25\.00%/);
  await widget('fieldDirection').locator('select').selectOption('negative');
  assert.match(await output('fieldDirection'), /向內/);
  await slide('elasticity', -2);
  assert.match(await output('elasticity'), /^壓縮/);
  assert.match(await output('atom'), /淨電荷 \+0/);
  assert.equal(await widget('particleStates').locator('svg .particle').count() > 20, true);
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

test('模型換掉的段落有註解時只顯示那一段原文，第一段也一樣', () => withReader(async page => {
  for (const [short, startsWith, note] of [['6b12eb86', '\\(10^{-3}', '第一段的註記'], ['6b12ebe1', '☐ 能判斷電場方向', '清單上的舊註記']]) {
    await open(page, short);
    const key = await noteOnBlock(page, startsWith, note);
    const view = await page.evaluate(([key, note]) => ({
      note: document.getElementById('body').textContent.includes(note),
      original: Boolean(document.querySelector(`#body [data-anchor="${key}"]:not(.legacy-lesson-widget)`)),
      onWidget: Boolean(document.querySelector(`#body .legacy-lesson-widget[data-anchor="${key}"]`)),
      others: (document.getElementById('body').textContent.match(/[☐☑]/g) ?? []).length
    }), [key, note]);
    assert.deepEqual(view, { note: true, original: true, onWidget: false, others: startsWith.startsWith('☐') ? 1 : 0 }, short);
  }
}));

test('舊錨點別名指到模型換掉的段落時，註解仍搬得過來並看得到', () => withReader(async page => {
  await open(page, '6b12eb86');
  const found = await page.evaluate(() => {
    const doc = library.get(activeId);
    const message = doc.messages.find(item => item.role === 'assistant');
    const blocks = markdownBlocks(message.text);
    const start = blocks.findIndex(block => block.text === '**互動單位換算練習**');
    for (const [key, alias] of doc.annotationAliases) {
      if (!blocks.slice(start + 1, start + 6).some(block => block.text === alias.text)) continue;
      doc.annotations.set(alias.from, { note: '別名舊註記' });
      saveCatalogAnnotations(doc);
      return key;
    }
  });
  assert.ok(found, '這段範圍應該有既有的錨點別名');
  await page.reload();
  await open(page, '6b12eb86');
  assert.ok(await page.locator('#body').getByText('別名舊註記').count() > 0);
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#save').evaluate(button => button.click())]);
  const chunks = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk);
  assert.equal(JSON.parse(Buffer.concat(chunks).toString('utf8')).annotations[found].note, '別名舊註記');
  // 清空註解後，只為它露出的原文要立刻收起來
  const row = page.locator(`#body .reading-block:has([data-anchor="${found}"])`);
  await row.locator('.note-edit').click();
  await page.locator('#note').fill('');
  await page.locator('#annotation-form').evaluate(form => form.requestSubmit());
  assert.equal(await page.locator(`#body [data-anchor="${found}"]`).count(), 0);
  // 焦點留在附近的控制項，不掉回頁首；重新整理後註解不復活
  await page.waitForFunction(() => !document.getElementById('annotation').open);
  assert.equal(await page.evaluate(() => Boolean(document.activeElement?.closest('#body'))), true);
  assert.equal(await page.locator('#body .legacy-lesson-widget[data-anchor]').count(), 0);
  await page.reload();
  await open(page, '6b12eb86');
  assert.equal(await page.locator('#body').getByText('別名舊註記').count(), 0);
}));

test('單位換算的小數值不被截掉', () => withReader(async page => {
  await open(page, '6b12eb86');
  const widget = page.locator('#body [data-visualization="unitConverter"]');
  const selects = widget.locator('select');
  await selects.nth(1).selectOption('nm');
  await widget.locator('input[type=number]').fill('15');
  assert.match(await widget.locator('output').textContent(), /15 nm = 0\.000000015 m/);
  await selects.nth(1).selectOption('km');
  await widget.locator('input[type=number]').fill('1e308');
  assert.match(await widget.locator('output').textContent(), /超出可表示範圍/);
  await selects.nth(1).selectOption('fm');
  await selects.nth(2).selectOption('km');
  await widget.locator('input[type=number]').fill('1e-308');
  assert.match(await widget.locator('output').textContent(), /超出可表示範圍/);
}));

test('物理模型在手機寬度不超出版面，暫停勾選停住粒子', () => withReader(async page => {
  for (const width of [375, 320]) {
    await page.setViewportSize({ width, height: 800 });
    for (const short of Object.keys(physicsModels)) {
      await open(page, short);
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#body .legacy-lesson-widget')]
        .filter(figure => figure.scrollWidth > figure.clientWidth + 1 || figure.getBoundingClientRect().right > innerWidth + 1)
        .map(figure => figure.dataset.visualization)), [], `${short} ${width}`);
    }
  }
  await open(page, '6b12ebe1');
  const state = () => page.evaluate(() => getComputedStyle(document.querySelector('#body .particle')).animationPlayState);
  assert.equal(await state(), 'running');
  await page.evaluate(() => { window.kept = document.querySelector('#body .particle'); });
  await page.locator('#body [data-visualization="particleStates"] input[type=checkbox]').check();
  assert.equal(await state(), 'paused');
  // 動畫任何時刻粒子都留在自己的容器裡
  assert.equal(await page.evaluate(() => {
    const svg = document.querySelector('#body [data-visualization="particleStates"] svg');
    const frames = [...svg.querySelectorAll('rect')].map(rect => rect.getBoundingClientRect());
    return [...svg.querySelectorAll('.particle')].filter(particle => {
      const column = Number(particle.getAttribute('class').match(/particle-(\d)/)[1]);
      const [animation] = particle.getAnimations();
      const duration = animation.effect.getTiming().duration;
      return Array.from({ length: 24 }, (_, step) => step / 24).some(at => {
        animation.currentTime = duration * (at + 10);
        const box = particle.getBoundingClientRect(), frame = frames[column];
        return box.left < frame.left - .5 || box.right > frame.right + .5 || box.top < frame.top - .5 || box.bottom > frame.bottom + .5;
      });
    }).length;
  }), 0);
  // 暫停要停在當下位置，所以不能重畫粒子
  assert.equal(await page.evaluate(() => window.kept === document.querySelector('#body .particle')), true);
}));

test('模型只換掉佔位內容，緊接在後的正文都還在', () => withReader(async page => {
  const after = {
    '6b12eb86': ['每向右移動一格', '理解檢查二', '假設直徑比固定', '本章的核心並不是'],
    '6b12ebe1': ['粒子間距', '由上面的關係可以理解', '範例：萬有引力', '若放入負試驗電荷', '原子之間並不存在真正的彈簧', '本章最核心的理解']
  };
  for (const [short, texts] of Object.entries(after)) {
    await open(page, short);
    const body = await page.evaluate(() => document.getElementById('body').textContent);
    assert.deepEqual(texts.filter(text => !body.includes(text)), [], short);
  }
}));
