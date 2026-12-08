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
    return ['觀念綜合測驗', '[填答欄位', '[作答欄位', '本章公式與範圍的最終說明'].map(word => text.includes(word));
  });
  assert.deepEqual(result, [false, false, false, true]);
}));

const physicsModels = {
  '6b12eb86': ['powerOfTen', 'unitConverter', 'atomZoom', 'selfAssessment'],
  '6b12ebe1': ['particleStates', 'atom', 'inverseSquare', 'fieldDirection', 'elasticity', 'selfAssessment'],
  '6b12ec91': ['pathDisplacement', 'averageSpeed', 'instantVelocity', 'kinematics', 'kinematics', 'freeFall', 'motionGraphs', 'selfAssessment'],
  '6b12ecc9': ['forcePair', 'planetWeight', 'normalForce', 'friction', 'springForce'],
  '6b12ed3a': ['ellipse', 'orbitPeriod', 'gravityRatio', 'weight', 'altitudeGravity', 'freeFall', 'centripetal', 'selfAssessment']
};

test('物理第 1–5 章的原頁模型畫得出來，佔位字消失', () => withReader(async page => {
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
  // 對話框關閉後焦點才移回，等它到位；真的掉回頁首會逾時失敗
  await page.waitForFunction(() => Boolean(document.activeElement?.closest('#body')), null, { timeout: 5000 });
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
    '6b12ebe1': ['粒子間距', '由上面的關係可以理解', '範例：萬有引力', '若放入負試驗電荷', '原子之間並不存在真正的彈簧', '本章最核心的理解'],
    '6b12ec91': ['速率與速度', '平均速率是純量', '縮短測量時間區間', '這個公式的物理意義就是', '公式包含兩個部分', '若取向上為正方向', '運動實驗與科學推論', '本章最重要的知識架構'],
    '6b12ecc9': ['合力並不是額外出現的一個力', '正向力（Normal Force）', '正向力不一定等於重量', '靜摩擦力與動摩擦力比較', '虎克定律的適用限制'],
    '6b12ed3a': ['圖中的幾何名詞', '比較兩顆行星的公轉週期', '距離增加時，引力會快速減弱', '其中：', '典型例題', '在地表附近', '選修銜接', '本章最重要的並不是記住']
  };
  for (const [short, texts] of Object.entries(after)) {
    await open(page, short);
    const body = await page.evaluate(() => document.getElementById('body').textContent);
    assert.deepEqual(texts.filter(text => !body.includes(text)), [], short);
  }
}));

test('物理第 3–5 章模型的數值符合原頁公式', () => withReader(async page => {
  const widget = (type, nth = 0) => page.locator(`#body [data-visualization="${type}"]`).nth(nth);
  const output = type => widget(type).locator('output').textContent();
  const slide = (type, index, value) => widget(type).locator('input[type=range]').nth(index).evaluate((node, value) => {
    node.value = value; node.dispatchEvent(new Event('input'));
  }, String(value));
  const check = async (type, ...patterns) => {
    const text = await output(type);
    for (const pattern of patterns) assert.match(text, pattern, `${type}：${text}`);
  };
  await open(page, '6b12ec91');
  await check('pathDisplacement', /路徑長 11 m/, /位移 \+5 m/);
  await slide('pathDisplacement', 1, 8);
  await check('pathDisplacement', /路徑長 16 m/, /位移 0 m/);
  await check('averageSpeed', /10\.00 m\/s/);
  await check('instantVelocity', /平均速度 7\.00 m\/s/, /瞬時速度 4\.00 m\/s/);
  await slide('instantVelocity', 0, 0.1);
  await check('instantVelocity', /平均速度 4\.10 m\/s/);
  await check('motionGraphs', /位置 15 m/, /速度 8 m\/s/, /加速度 2 m\/s²/);

  await open(page, '6b12ecc9');
  await check('forcePair', /合力 \+6 N/, /向右/);
  await check('planetWeight', /地球重量 58\.8 N/, /月球重量 9\.72 N/);
  await check('normalForce', /正向力 30 N/);
  await check('friction', /摩擦力 8 N/, /水平合力 0 N/, /保持靜止/);
  await slide('friction', 0, 20);
  await check('friction', /摩擦力 10 N/, /水平合力 10 N/, /向右加速/);
  await check('springForce', /大小 5 N/, /帶方向 -5 N/);

  await open(page, '6b12ed3a');
  await check('ellipse', /PF₁ = 1\.34a/, /PF₂ = 0\.66a/, /總和 2\.00a/);
  await check('orbitPeriod', /8\.00 年/);
  await check('gravityRatio', /0\.2500 倍/);
  // 原頁折線圖匯出成只留一位有效數字的清單（2 倍距離寫成 0.3），要畫回曲線
  assert.equal((await page.locator('#body').textContent()).includes('引力倍率 F/F₀ 0.3'), false);
  assert.equal(await widget('gravityRatio').locator('svg polyline').count(), 1);
  await check('weight', /50 N/);
  await check('altitudeGravity', /25\.00%/, /2\.50 m\/s²/);
}));

test('滑桿改動後，模型周圍不留寫死的初值算式，圖和摘要一致', () => withReader(async page => {
  const widget = type => page.locator(`#body [data-visualization="${type}"]`);
  const slide = (type, index, value) => widget(type).locator('input[type=range]').nth(index).evaluate((node, value) => {
    node.value = value; node.dispatchEvent(new Event('input'));
  }, String(value));
  await open(page, '6b12ecc9');
  const force = await page.locator('#body').textContent();
  assert.equal(force.includes('20+10'), false, '正向力模型下方還留著固定算式');
  assert.match(force, /正向力不一定等於重量/);

  await open(page, '6b12ec91');
  assert.match(await widget('motionGraphs').textContent(), /初位置設定為 0 m/);

  await open(page, '6b12ed3a');
  // 縱軸第一個刻度是 r = r₀ 時的倍率；點的高度換算回倍率要等於摘要
  const plotted = () => widget('gravityRatio').locator('svg').evaluate(svg => {
    const top = Number([...svg.querySelectorAll('text')].find(node => node.getAttribute('x') === '24').textContent);
    const point = [...svg.querySelectorAll('circle')].at(-1);
    return (290 - Number(point.getAttribute('cy'))) / 120 * top;
  });
  await slide('gravityRatio', 0, 4);
  await slide('gravityRatio', 1, 4);
  assert.match(await widget('gravityRatio').locator('output').textContent(), /4\.0000 倍/);
  assert.equal(Number((await plotted()).toFixed(4)), 4);
  // 引力很小也要看得到方向箭頭（兩支，各一個三角形）
  await slide('gravityRatio', 0, 0.5);
  await slide('gravityRatio', 1, 0.5);
  await slide('gravityRatio', 2, 5);
  assert.equal(await widget('gravityRatio').locator('svg polygon').count(), 2);
}));

test('模型換掉的段落裡原有的公式與常數，模型上看得到', () => withReader(async page => {
  const widgets = type => page.locator(`#body [data-visualization="${type}"]`);
  const hasFormula = async (type, nth = 0) => assert.equal(await widgets(type).nth(nth).locator('math').count() > 0, true, `${type} ${nth} 沒有公式`);
  await open(page, '6b12ec91');
  await hasFormula('averageSpeed');
  await hasFormula('kinematics', 0);
  await hasFormula('kinematics', 1);
  await hasFormula('freeFall');
  assert.match(await widgets('freeFall').textContent(), /g = 9\.8 m\/s²/);
  await open(page, '6b12ecc9');
  assert.match(await widgets('planetWeight').textContent(), /9\.8 m\/s².*1\.62 m\/s²/);
  await open(page, '6b12ed3a');
  for (const type of ['weight', 'freeFall', 'centripetal']) await hasFormula(type);
  // 橢圓最圓時，P 點與標籤仍在畫布內
  await widgets('ellipse').locator('input[type=range]').nth(0).evaluate(node => { node.value = '0.1'; node.dispatchEvent(new Event('input')); });
  await widgets('ellipse').locator('input[type=range]').nth(1).evaluate(node => { node.value = '90'; node.dispatchEvent(new Event('input')); });
  assert.deepEqual(await widgets('ellipse').locator('svg').evaluate(svg => {
    const frame = svg.getBoundingClientRect();
    return [...svg.querySelectorAll('circle, text')].filter(node => node.getBoundingClientRect().top < frame.top - 0.5).map(node => node.tagName + ' ' + node.textContent + ' ' + (frame.top - node.getBoundingClientRect().top).toFixed(1));
  }), []);
}));

test('模型的代入算式隨滑桿改變，彈簧圖有刻度與單位', () => withReader(async page => {
  const widget = type => page.locator(`#body [data-visualization="${type}"]`);
  const check = async (type, values, expected) => {
    for (const [index, value] of values.entries()) await widget(type).locator('input[type=range]').nth(index).evaluate((node, value) => {
      node.value = value; node.dispatchEvent(new Event('input'));
    }, String(value));
    const text = await widget(type).locator('output').textContent();
    assert.equal(text.includes(expected), true, `${type}：${text}`);
  };
  await open(page, '6b12ec91');
  await check('pathDisplacement', [], '算式：路徑長 8 + 3，位移 8 − 3。');
  await check('pathDisplacement', [6, 2], '算式：路徑長 6 + 2，位移 6 − 2。');
  await check('instantVelocity', [1], '算式：(9.00 − 4) / 1.0。');
  await open(page, '6b12ecc9');
  await check('forcePair', [7, 9], '算式：7 − 9。');
  await check('springForce', [300, -10], '算式：−300 × (-0.1 m)。');
  const labels = await widget('springForce').locator('svg text').allTextContents();
  for (const label of ['Fₛ (N)', 'x (cm)', '30', '-30', '10', '-10']) assert.equal(labels.includes(label), true, label);
  await open(page, '6b12ed3a');
  await check('gravityRatio', [2, 3, 2], '算式：2 × 3 / 2²。');
  await check('altitudeGravity', [2], '算式：10 / 3.0² m/s²。');
}));

test('重量箭頭隨質量變長，引力模擬器可回到基準狀態', () => withReader(async page => {
  const widget = type => page.locator(`#body [data-visualization="${type}"]`);
  await open(page, '6b12ecc9');
  const lengths = () => widget('planetWeight').locator('svg line').evaluateAll(lines =>
    lines.map(line => Number(line.getAttribute('y2')) - Number(line.getAttribute('y1'))));
  const [earth, moon] = await lengths();
  await widget('planetWeight').locator('input[type=range]').evaluate(node => { node.value = '20'; node.dispatchEvent(new Event('input')); });
  const [heavyEarth, heavyMoon] = await lengths();
  assert.equal(heavyEarth > earth && heavyMoon > moon && heavyEarth > heavyMoon, true, `${earth},${moon} → ${heavyEarth},${heavyMoon}`);

  await open(page, '6b12ed3a');
  await widget('gravityRatio').getByRole('button', { name: '恢復基準狀態' }).click();
  assert.match(await widget('gravityRatio').locator('output').textContent(), /1\.0000 倍/);
}));

test('第 3–5 章模型拉到滑桿兩端與臨界值都算得出來、畫得進畫布', () => withReader(async page => {
  for (const [short, types] of Object.entries(physicsModels).slice(2)) {
    await open(page, short);
    const problems = await page.evaluate(types => {
      const bad = [];
      for (const figure of document.querySelectorAll('#body .legacy-lesson-widget')) {
        const type = figure.dataset.visualization;
        if (!types.includes(type) || type === 'selfAssessment') continue;
        const sliders = [...figure.querySelectorAll('input[type=range]')];
        // 每支滑桿取最小、最大、中間，全部組合
        let combos = [[]];
        for (const slider of sliders) {
          const values = [slider.min, slider.max, String((Number(slider.min) + Number(slider.max)) / 2)];
          combos = combos.flatMap(combo => values.map(value => [...combo, value]));
        }
        for (const combo of combos) {
          combo.forEach((value, index) => { sliders[index].value = value; sliders[index].dispatchEvent(new Event('input')); });
          const text = figure.querySelector('output').textContent;
          const svg = figure.querySelector('svg');
          const markup = svg.innerHTML;
          if (/NaN|Infinity|undefined|(^|[^\d.])-0(\.0+)?(?![\d.])/.test(text) || /NaN|Infinity|undefined/.test(markup)) bad.push(`${type} ${combo}：${text}`);
          // 離地高度圖的虛線圓本來就超出畫布並裁掉
          if (svg.hasAttribute('hidden') || type === 'altitudeGravity') continue;
          const frame = svg.getBoundingClientRect();
          const out = [...svg.querySelectorAll('text, circle, rect, line, polygon')].filter(node => {
            const box = node.getBoundingClientRect();
            return box.left < frame.left - 1 || box.right > frame.right + 1 || box.top < frame.top - 1 || box.bottom > frame.bottom + 1;
          });
          if (out.length) bad.push(`${type} ${combo} 超出：${out.map(node => node.tagName + ' ' + node.textContent).slice(0, 3)}`);
        }
      }
      return bad.slice(0, 12);
    }, types);
    assert.deepEqual(problems, [], short);
  }
  await open(page, '6b12ecc9');
  await page.locator('#body [data-visualization="friction"] input[type=range]').evaluate(node => { node.value = '15'; node.dispatchEvent(new Event('input')); });
  assert.match(await page.locator('#body [data-visualization="friction"] output').textContent(), /摩擦力 15 N；水平合力 0 N。達最大靜摩擦力/);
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
