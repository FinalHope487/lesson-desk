// 把 captureCoursePage 的擷取（observations 含 captureGenuiObservations 的結果）轉成匯入候選 JSON。
// 用法：node tools/convert-genui-capture.cjs <擷取 JSON> <設定 JSON> <候選輸出 JSON>
// 回覆裡的版面定義只當資料解析，不執行其中任何程式。需要 Playwright（只用來解析 HTML）。
const fs = require('node:fs');

function requireCondition(ok, message) {
  if (!ok) throw new Error(message);
}

// 只接受字面值與回覆版面的 jsx 呼叫；遇到其他語法就丟錯。
function reader(source, at, constants) {
  let i = at;
  const space = () => { while (/\s/.test(source[i])) i++; };
  const take = token => { space(); if (!source.startsWith(token, i)) return false; i += token.length; return true; };
  const expect = token => requireCondition(take(token), `版面定義第 ${i} 字預期 ${token}`);
  const string = () => {
    const quote = source[i++];
    let value = '';
    while (source[i] !== quote) {
      requireCondition(i < source.length && !(quote === '`' && source.startsWith('${', i)), '字串無法靜態解析');
      if (source[i] !== '\\') { value += source[i++]; continue; }
      const next = source[i + 1];
      if (next === 'u') { value += String.fromCharCode(parseInt(source.slice(i + 2, i + 6), 16)); i += 6; continue; }
      value += { n: '\n', t: '\t', r: '\r' }[next] ?? next;
      i += 2;
    }
    i++;
    return value;
  };
  const skipBalanced = () => {
    space();
    let depth = 0;
    do {
      const c = source[i];
      requireCondition(c !== undefined, '版面屬性未結束');
      if (c === '"' || c === "'" || c === '`') { string(); continue; }
      if ('({['.includes(c)) depth++;
      if (')}]'.includes(c)) depth--;
      i++;
    } while (depth > 0);
  };
  function value() {
    space();
    const c = source[i];
    if (c === '"' || c === "'" || c === '`') return string();
    if (take('[')) {
      const list = [];
      while (!take(']')) { list.push(value()); take(','); }
      return list;
    }
    if (take('{')) {
      const object = {};
      while (!take('}')) {
        space();
        const key = source[i] === '"' || source[i] === "'" ? string() : /^[\w$]+/.exec(source.slice(i, i + 60))?.[0];
        requireCondition(key !== undefined, '物件鍵無法解析');
        if (source.startsWith(key, i)) i += key.length;
        expect(':');
        Object.defineProperty(object, key, { value: value(), enumerable: true, configurable: true, writable: true });
        take(',');
      }
      return object;
    }
    const number = /^-?\d+(?:\.\d+)?/.exec(source.slice(i, i + 40));
    if (number) { i += number[0].length; return Number(number[0]); }
    for (const [word, result] of [['true', true], ['false', false], ['null', null]]) if (take(word)) return result;
    if (take('__dilConstants[')) {
      const key = value();
      expect(']');
      requireCondition(Object.hasOwn(constants, key), '缺少版面常數');
      return constants[key];
    }
    if (take('__dilSafe(()=>(')) {
      const result = value();
      expect(')');
      take(',');
      skipBalancedUntilClose();
      return result;
    }
    if (take('__dil.jsx(')) {
      const tag = take('__dil.Fragment') ? 'fragment' : value();
      expect(',');
      skipBalanced0();
      const children = [];
      while (take(',')) children.push(value());
      expect(')');
      return { tag, children };
    }
    throw new Error(`版面定義第 ${i} 字無法靜態解析：${source.slice(i, i + 40)}`);
  }
  // __dilSafe 的失敗值（null、[]、undefined）略過到呼叫結束。
  function skipBalancedUntilClose() {
    while (!take(')')) {
      if (source[i] === '[' || source[i] === '{' || source[i] === '(') skipBalanced();
      else i++;
      requireCondition(i < source.length, '版面呼叫未結束');
    }
  }
  function skipBalanced0() {
    space();
    if (source[i] === '{') skipBalanced();
    else expect('null');
  }
  return { value };
}

// 所有「const 名稱=__dilSafe(()=>([...字面值」的陣列資料。
function literalArrays(code, constants) {
  const found = {};
  for (const match of code.matchAll(/(?:^|[\n;{])\s*const (\w+)\s*=\s*__dilSafe\(\(\)=>\(\s*(?=\[)/g)) {
    try {
      const data = reader(code, match.index + match[0].length, constants).value();
      if (data.length) found[match[1]] = data;
    } catch {
      // 含運算式的陣列不是題庫或步驟資料。
    }
  }
  return found;
}

const letter = index => String.fromCharCode(65 + index);
const pick = (item, ...keys) => keys.map(key => item?.[key]).find(value => value !== undefined && value !== null);
const fieldList = item => item.fields ?? item.blanks ?? (Array.isArray(item.items) ? item.items : undefined);

// 各篇回覆各自命名欄位，這裡統一成同一種題目結構；認不得的寫法由 question() 丟錯。
function normalize(item) {
  const body = pick(item, 'stem', 'desc', 's');
  const prompt = body ?? pick(item, 'q', 't', 'prompt') ?? '';
  const type = pick(item, 'type', 'kind');
  const fields = fieldList(item)?.map(field => Array.isArray(field) ? { label: field[0], ans: field[1], unit: '' }
    : { label: pick(field, 'label', 'l', 'q') ?? '', ans: pick(field, 'ans', 'a', 'answer', 'v'), unit: pick(field, 'unit', 'u') ?? '', why: pick(field, 'exp', 'why') });
  const options = pick(item, 'opts', 'o', 'options', 'ops');
  const answers = pick(item, 'ans', 'a', 'correct', 'answer');
  const flag = pick(item, 'multi', 'm') ?? { multi: true, single: false, 多選: true, 單選: false }[type];
  return {
    kind: type === 'essay' ? 'essay' : fields ? 'fill' : { 多選: 'multi', 單選: 'single' }[type] ?? type ?? (options ? 'choice' : undefined),
    heading: body === undefined ? item.title : pick(item, 'title', 'q'),
    prompt: body !== undefined && typeof item.prompt === 'string' ? `${prompt}\n\n${item.prompt}` : prompt,
    points: pick(item, 'pts', 'points', 'point', 'p'),
    number: item.n,
    explanation: pick(item, 'why', 'e', 'exp', 'ex') ?? '',
    fields,
    options: options?.map(option => String(Array.isArray(option) ? option[1] : option)),
    values: options?.map(option => Array.isArray(option) ? String(option[0]) : undefined),
    answers: answers === undefined ? undefined : [answers].flat(),
    multiple: Boolean(flag ?? ([answers].flat().length > 1 || /多選/.test(`${item.title ?? ''}${item.q ?? ''}`))),
  };
}

function choiceQuestion(item, title) {
  const answers = (item.answers ?? []).map(answer => {
    if (Number.isInteger(answer)) return answer;
    const byValue = item.values.indexOf(String(answer));
    return byValue >= 0 ? byValue : /^[A-Z]$/.test(answer) ? answer.charCodeAt(0) - 65 : -1;
  });
  requireCondition(item.options && answers.length && answers.every(a => a >= 0 && a < item.options.length),
    `題目正解格式不明：${title}`);
  return {
    type: 'choice', title, prompt: item.prompt, multiple: item.multiple,
    options: item.options.map((label, index) => ({
      value: letter(index), label: `${letter(index)}. ${label.replace(new RegExp(`^[（(]?${letter(index)}[.．、)）]\\s*`), '')}`,
    })),
    answers: answers.map(letter), explanation: item.explanation,
  };
}

// 容差隨最小的非零答案縮小，避免 0.04 接受 0.03；上限 0.011。
const fillTolerance = answers => Math.min(0.011,
  ...answers.flat().map(answer => Math.abs(Number(answer)) * 0.01).filter(limit => limit > 0));

function question(raw, fallbackTitle) {
  const item = normalize(raw);
  const points = item.points ? `（${item.points} 分）` : '';
  const title = item.heading ? `${item.heading}${/\d\s*分/.test(item.heading) ? '' : points}`
    : fallbackTitle ?? `第 ${item.number ?? 1} 題${points}`;
  if (item.kind === 'essay') return { type: 'essay', title, prompt: item.prompt, reference: raw.reference ?? item.explanation };
  if (item.kind === 'fill') {
    requireCondition(item.fields?.length && item.fields.every(f => Number.isFinite(f.ans) || typeof f.ans === 'string' && f.ans),
      `填答格式不明：${title}`);
    return {
      type: 'fill', title, prompt: '',
      parts: [{ text: item.prompt }, ...item.fields.flatMap(f => [{ text: f.label }, { blank: { hint: '', unit: f.unit } }])],
      answers: item.fields.map(f => [String(f.ans)]), tolerance: fillTolerance(item.fields.map(f => f.ans)),
      explanation: [item.explanation, ...item.fields.map(f => f.why)].filter(Boolean).join('\n\n'),
    };
  }
  requireCondition(item.kind === 'choice' || item.kind === 'single' || item.kind === 'multi', `未知題型 ${item.kind}：${title}`);
  return choiceQuestion(item, title);
}

// 是否為題庫（每筆都有題目與可作答的欄位）。
const isQuestionBank = items => items.every(item => item && typeof item === 'object' && !Array.isArray(item) &&
  (pick(item, 'opts', 'o', 'options') || fieldList(item) || pick(item, 'type', 'kind') === 'essay'));

// 在瀏覽器裡執行。去掉原頁上不是教材的介面：朗讀專用文字、引用來源標籤、圖片卡的按鈕與「還有 n 張」數字。
// 內建圖表、教學元件換成佔位段落（⟦圖表n⟧、⟦互動圖n⟧），呼叫端必須把每一個都換成真的內容。
function prepare(root, { slots = true } = {}) {
  const doc = root.ownerDocument;
  const note = text => { const node = doc.createElement('p'); node.setAttribute('data-d-component', 'text'); node.textContent = text; return node; };
  let charts = 0, builtins = 0;
  if (slots) {
    for (const svg of root.querySelectorAll('svg.recharts-surface')) {
      // 換掉含圖與朗讀清單的整個外框，座標軸數字才不會變成正文
      let frame = svg;
      while (frame.parentElement !== root && !frame.parentElement.hasAttribute('data-d-component') && !frame.parentElement.hasAttribute('data-dil-response') && !frame.querySelector('ul.sr-only')) frame = frame.parentElement;
      frame.replaceWith(note(`⟦圖表${charts++}⟧`));
    }
    for (const widget of root.querySelectorAll('[data-client-defined-widget=learning_block]')) widget.replaceWith(note(`⟦互動圖${builtins++}⟧`));
  }
  root.querySelectorAll('.sr-only, [data-d-component=image] button, [data-client-defined-widget=app_block] [role=status]').forEach(node => node.remove());
  // 製作者對自己查核結果的標籤
  root.querySelectorAll('[data-d-component=badge]').forEach(node => { if (/課綱|查核|查證/.test(node.textContent)) node.remove(); });
  const cites = node => node.querySelector('[data-d-component=favicon], [data-d-component=badge], img[src*=favicon]');
  for (const node of root.querySelectorAll('[data-d-component=popover-trigger], [aria-haspopup=dialog], [data-d-component=badge]')) {
    if (cites(node) || node.matches('[data-d-component=badge]') && node.querySelector('[data-d-component=favicon]')) node.remove();
  }
  // 原頁一行一個的小標籤（caption）和「甲 → 乙」的並排標題，轉成文字時不能黏在一起
  for (const row of root.querySelectorAll('[data-d-component=row]')) {
    const parts = [...row.children].filter(node => node.textContent.trim() || node.matches('[data-d-component=icon]'));
    const icons = parts.filter(node => node.matches('svg[data-d-component=icon]')).length;
    const labels = parts.filter(node => !node.matches('svg'));
    if (labels.length < 2 || !['title', 'caption'].some(name => labels.every(node => node.getAttribute('data-d-component') === name))) continue;
    const line = note('');
    labels.forEach((node, i) => {
      if (i) line.append(icons === labels.length - 1 ? ' → ' : '　｜　');
      const part = doc.createElement(node.matches('[data-d-component=title]') ? 'strong' : 'span');
      part.textContent = node.textContent.trim();
      line.append(part);
    });
    row.replaceWith(line);
  }
  for (const label of root.querySelectorAll('[data-d-component=caption]')) {
    const next = label.nextSibling;
    if (label.matches('span') && next?.nodeType === 3 && next.textContent.trim() && !/[\p{P}\p{S}]\s*$/u.test(label.textContent) && !/^\s*[\p{P}\p{S}]/u.test(next.textContent)) label.append('：');
  }
  return { charts, builtins };
}

// 在瀏覽器內走訪回覆 DOM，輸出 Markdown 區塊。
function walk({ html, images, quizzes, stages, proxied, cards = false }) {
  // 原頁的段落內可含區塊元素；改用自訂標籤，避免重新解析時段落被提前關閉。
  const doc = new DOMParser().parseFromString(html.replace(/<(\/?)p(?=[\s>])/g, '<$1x-p'), 'text/html');
  let root = doc.body.querySelector('[data-response-body]') ?? doc.body;
  // 只剝掉外層包裝（其餘兄弟全是空殼）；有並列內容或直接文字就停，避免丟掉兄弟內容。
  const carries = el => el.textContent.trim() !== '' || ['IMG', 'svg'].includes(el.tagName) ||
    el.hasAttribute('data-d-component') || el.querySelector('img, svg, [data-d-component]') !== null;
  for (;;) {
    const filled = [...root.children].filter(carries);
    // 版面元件與標題、段落本身是內容，只有純 div 算外層包裝。
    if (filled.length !== 1 || filled[0].tagName !== 'DIV' || filled[0].hasAttribute('data-d-component') ||
      [...root.childNodes].some(node => node.nodeType === 3 && node.textContent.trim())) break;
    root = filled[0];
  }
  let inCards = false;
  const report = { quizCards: [], models: [], checklists: 0, webImages: 0, diagrams: 0, unmatchedImages: [] };
  const kind = el => el.getAttribute('data-d-component') ?? '';
  const controls = el => ({
    radio: el.querySelectorAll('[data-d-component=radio]').length,
    checkbox: el.querySelectorAll('[data-d-component=checkbox]').length,
    button: el.querySelectorAll('[data-d-component=button]').length,
    slider: el.querySelectorAll('[data-d-component=slider]').length,
    input: el.querySelectorAll('[data-d-component=input], textarea').length,
    segmented: el.querySelectorAll('[data-d-component=segmented-control]').length,
  });
  const skip = el => ['icon', 'favicon', 'loading-block', 'spacer'].includes(kind(el)) ||
    // 引用標籤（網站圖示、「網域+2」）不收；句子裡直接寫出名稱的連結是教材文字
    kind(el) === 'popover-trigger' && (!el.hasAttribute('data-d-inline-text') || el.querySelector('[data-d-component=favicon]') !== null || /\+\d+$|^[\w-]+(?:\.[\w-]+)+$/.test(el.textContent.trim())) ||
    // 網頁引用標籤（網站圖示加網域）不屬於講義內文。
    el.getAttribute('aria-haspopup') === 'dialog' && el.querySelector('[data-d-component=favicon]') !== null ||
    ['SCRIPT', 'STYLE', 'INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) ||
    el.tagName === 'svg' && !el.hasAttribute('data-lesson-diagram') && kind(el) !== 'svg';
  const escapeText = value => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/[*_~`$\[\]]/g, c => `&#${c.charCodeAt(0)};`);
  // 原回覆有些段落直接顯示 **粗體** 記號，轉成粗體。
  const text = value => escapeText(value).replace(/&#42;&#42;(.+?)&#42;&#42;/g, '<strong>$1</strong>');
  const url = value => '<' + value.replace(/[<>\s]/g, c => encodeURIComponent(c)) + '>';
  const tex = el => el.querySelector('annotation[encoding="application/x-tex"]')?.textContent.trim();

  function inline(node) {
    if (node.nodeType === 3) return text(node.textContent.replace(/\s+/g, ' '));
    if (node.nodeType !== 1 || skip(node)) return '';
    if (node.matches('.katex-display, math[display=block]') && tex(node)) return `\\(${tex(node)}\\)`;
    if (node.matches('.katex, math') && tex(node)) return `\\(${tex(node)}\\)`;
    if (node.tagName === 'BUTTON' && kind(node) !== 'pressable') return '';
    if (node.tagName === 'BR') return '<br>';
    if (node.tagName === 'IMG') return picture(node);
    const inner = [...node.childNodes].map(inline).join('');
    if (!inner.trim()) return inner;
    if (['STRONG', 'B'].includes(node.tagName)) return `<strong>${inner}</strong>`;
    if (['EM', 'I'].includes(node.tagName)) return `<em>${inner}</em>`;
    if (node.tagName === 'A' && /^https?:/.test(node.getAttribute('href') ?? '')) return `[${inner}](${url(node.getAttribute('href'))})`;
    if (['SUB', 'SUP'].includes(node.tagName)) return `<${node.tagName.toLowerCase()}>${inner}</${node.tagName.toLowerCase()}>`;
    return ['X-P', 'DIV', 'LI'].includes(node.tagName) ? ` ${inner} ` : inner;
  }
  const line = el => inline(el).replace(/\s+/g, ' ').trim();
  const guard = value => value.replace(/^(\d+)([.)])(\s)/, '$1\\$2$3').replace(/^([-+#>])(\s)/, '\\$1$2');

  function imageEntry(img) {
    const src = img.getAttribute('src') ?? '';
    const bare = src.split('?')[0];
    return Object.values(images).flat().find(item =>
      [item.thumbnail_url, item.content_url].some(value => value?.split('?')[0] === bare));
  }

  function svgBlock(source, width) {
    let svg = source.trim();
    if (!/\sxmlns=/.test(svg.match(/^<svg\b[^>]*>/)?.[0] ?? '')) svg = svg.replace(/^<svg\b/, '<svg xmlns="http://www.w3.org/2000/svg"');
    if (width > 0 && width < 300) {
      svg = svg.replace(/^<svg\b[^>]*>/, tag => tag.replace(/\s(width|height)="[^"]*"/g, '').replace(/^<svg\b/, `<svg width="${width}"`));
    }
    report.diagrams++;
    return '```svg\n' + svg.replace(/\n\s*\n/g, '\n') + '\n```';
  }

  function picture(img) {
    const src = img.getAttribute('src') ?? '';
    if (src.startsWith('data:image/svg+xml')) {
      const source = decodeURIComponent(src.slice(src.indexOf(',') + 1));
      return '\n\n' + svgBlock(source, Number(img.getAttribute('data-lesson-width'))) + '\n\n';
    }
    if (!/^https:/.test(src) || /\/s2\/favicons/.test(src)) return '';
    const item = imageEntry(img);
    if (!item) report.unmatchedImages.push(src);
    report.webImages++;
    const alt = escapeText((img.alt || item?.title || '網頁圖片').replace(/\|/g, '｜')); // 直線會把圖片表格切壞
    const original = item?.original_content_url;
    // 帶簽章參數的網址會過期且含他人金鑰識別；載不到的原圖也改用原頁實際顯示的網址。
    const usable = original && !/[?&](X-Amz-|Signature=|token=|sig=|key=)/i.test(original) && !proxied.includes(original);
    return `![${alt}](${url(usable ? original : src)})`;
  }

  function sourceLink(img) {
    const item = imageEntry(img);
    if (!item?.url) return '';
    return `[${escapeText(new URL(item.url).hostname.replace(/^www\./, ''))}](${url(item.url)})`;
  }

  const webImages = el => [...el.querySelectorAll('img')].filter(img =>
    /^https:/.test(img.getAttribute('src') ?? '') && !/\/s2\/favicons/.test(img.getAttribute('src')));

  function gallery(imgs) {
    const cell = value => value.replace(/\|/g, '\\|');
    const row = values => `| ${values.map(cell).join(' | ')} |`;
    return [row(imgs.map(picture)), row(imgs.map(() => '---')),
      row(imgs.map(img => `圖片來源：${sourceLink(img) || '未取得'}`))].join('\n');
  }

  function table(el) {
    const rows = [...el.querySelectorAll('[data-d-component=table-row], tr')]
      .filter((row, index, all) => !all.some(other => other !== row && other.contains(row)));
    // 公式內的豎線改用 \vert{}：寫成 \| 在 TeX 是雙豎線。公式外照常跳脫。與 jsxMarkdown 的表格同一規則。
    const pipes = value => value.replace(/(\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\])|\|/g,
      (_, math) => math ? math.replace(/(?<!\\)\|/g, '\\vert{}') : '\\|');
    const cells = rows.map(row => [...row.children].map(cell => pipes(line(cell).replace(/\n+/g, '<br>'))));
    if (!cells.length) return '';
    const width = Math.max(...cells.map(row => row.length));
    const format = row => `| ${Array.from({ length: width }, (_, i) => row[i] ?? '').join(' | ')} |`;
    return [format(cells[0]), format(Array(width).fill('---')), ...cells.slice(1).map(format)].join('\n');
  }

  function list(el, depth) {
    return [...el.children].map((item, index) => {
      const nested = [...item.querySelectorAll('ul, ol')];
      const copy = item.cloneNode(true);
      copy.querySelectorAll('ul, ol').forEach(child => child.remove());
      const marker = el.tagName === 'OL' ? `${index + 1}.` : '-';
      return [`${'  '.repeat(depth)}${marker} ${line(copy)}`, ...nested.map(child => list(child, depth + 1))].join('\n');
    }).join('\n');
  }

  const hasBlocks = el => el.querySelector('[data-d-component=text], [data-d-component=title], [data-d-component=table], ' +
    '[data-d-component=list], [data-d-component=box], [data-d-component=row], [data-d-component=math], img, ' +
    'svg[data-lesson-diagram], x-p, h1, h2, h3, h4, ul, ol, table');

  function blocks(el, out) {
    if (skip(el)) return;
    const component = kind(el);
    if (component === 'card' && card(el, out)) return;
    // 並排的多欄內容：每一欄的邊界取自原頁，不靠文字位置猜。Reader 的卡片不能巢狀。
    if (cards && component === 'grid' && !inCards) {
      const columns = [...el.children].map(child => { inCards = true; const part = []; blocks(child, part); inCards = false; return part.filter(Boolean); }).filter(part => part.length);
      if (columns.length > 1) {
        columns.forEach((part, index) => out.push('```' + (index ? 'lesson-card' : 'lesson-cards') + '\n```', ...part));
        out.push('```lesson-cards-end\n```');
      } else out.push(...columns.flat());
      return;
    }
    if (el.hasAttribute('data-lesson-diagram')) {
      const copy = el.cloneNode(true);
      copy.querySelectorAll('[class]').forEach(node => node.removeAttribute('class'));
      copy.removeAttribute('class');
      const width = Number(copy.getAttribute('data-lesson-width'));
      ['data-lesson-diagram', 'data-lesson-width', 'aria-hidden'].forEach(name => copy.removeAttribute(name));
      copy.setAttribute('fill', 'currentColor');
      out.push(svgBlock(copy.outerHTML, width));
      return;
    }
    if (component === 'math') {
      if (tex(el)) out.push(`\\[\n${tex(el)}\n\\]`);
      return;
    }
    if (component === 'table' || el.tagName === 'TABLE') { out.push(table(el)); return; }
    if (['UL', 'OL'].includes(el.tagName)) { out.push(list(el, 0)); return; }
    if (/^H[1-6]$/.test(el.tagName)) {
      let value = line(el);
      if (value.startsWith('<strong>') && value.indexOf('</strong>') === value.length - 9) value = value.slice(8, -9);
      // 互動卡片、格狀排列裡的大字與編號徽章是顯示數值，不是章節標題，不可進章節目錄。
      const text = el.textContent.trim();
      const display = el.closest('[data-lesson-card], [data-d-component=grid]') ||
        el.closest('[data-d-component=row]') && el.closest('[data-d-component=box]') ||
        text.length <= 16 && (text.match(/[一-鿿]/g)?.length ?? 0) <= 1;
      // value 已跳脫並保留公式；大字整段加粗，移除內層重複的粗體標籤。
      out.push(display ? `<strong>${value.replace(/<\/?strong>/g, '')}</strong>` : `${'#'.repeat(Number(el.tagName[1]))} ${value}`);
      return;
    }
    if (el.tagName === 'IMG') {
      const value = picture(el).trim();
      if (value) out.push(value);
      if (sourceLink(el)) out.push(`圖片來源：${sourceLink(el)}`);
      return;
    }
    if (component === 'divider' || el.tagName === 'HR') { out.push('---'); return; }
    if (el.tagName === 'BUTTON' && component !== 'pressable') return;
    if (el.tagName === 'X-P') {
      const value = line(el);
      if (value) out.push(guard(value));
      return;
    }
    const pictures = webImages(el);
    if (pictures.length > 1 && ![...el.textContent.trim()].length) { out.push(gallery(pictures)); return; }
    // 原頁的互動示意圖元件：只呈現目前畫面的圖與說明文字，切換控制不收錄。
    if (el.parentElement === root && el.querySelector('[role=img] svg[data-lesson-diagram]') && el.querySelector('button')) {
      report.models.push({ type: 'diagram', text: el.textContent.trim().slice(0, 60) });
      out.push('> 互動模型：以下為初始畫面，可操作版見原對話。');
      for (const svg of el.querySelectorAll('[role=img] svg[data-lesson-diagram]')) {
        // 小於主圖的是浮動提示框底圖。
        if (Number(svg.getAttribute('data-lesson-width')) >= 300) blocks(svg, out);
      }
      const captions = [...el.querySelectorAll('span')].filter(span =>
        !span.closest('svg, button, [data-input-selector-group]') &&
        !span.parentElement.closest('span')).map(span => span.textContent.trim()).filter(Boolean);
      const joined = [];
      for (const value of new Set(captions)) {
        if (joined.at(-1)?.endsWith('→')) joined.push(`${joined.pop()} ${value}`);
        else joined.push(value);
      }
      out.push(...joined.map(value => text(value)));
      // 切換控制只列出名稱與選項，供讀者知道原頁還有哪些畫面。
      const choices = [...el.querySelectorAll('[data-input-selector-overflow-measure]')].map(measure => {
        const rail = measure.parentElement;
        const name = rail.querySelector('[role=radiogroup]')?.getAttribute('aria-label') ??
          rail.parentElement.parentElement.querySelector('[data-input-selector-variable]')?.textContent.trim();
        const options = [...measure.querySelectorAll('span:not(:has(*))')].map(option => option.textContent.trim()).filter(Boolean);
        return `${name ? `${name}（` : '（'}${options.join('／')}）`;
      });
      if (choices.length) out.push(text(`可切換項目：${choices.join('、')}`));
      return;
    }
    if (!hasBlocks(el)) {
      const value = line(el);
      if (value) out.push(guard(value));
      return;
    }
    for (const node of el.childNodes) {
      if (node.nodeType === 1) blocks(node, out);
      else if (node.nodeType === 3 && node.textContent.trim()) out.push(guard(text(node.textContent.trim())));
    }
  }

  function render(el) {
    const out = [];
    blocks(el, out);
    return out.filter(Boolean).join('\n\n');
  }

  function card(el, out) {
    const count = controls(el);
    if (!Object.values(count).some(Boolean)) return false;
    const content = el.textContent.replace(/\s+/g, '');
    let matched = quizzes.filter(quiz => content.includes(quiz.match));
    // 設定檔明確指定的題卡優先於自動比對。
    if (matched.some(quiz => quiz.explicit)) matched = matched.filter(quiz => quiz.explicit);
    if (matched.length) {
      requireNone(matched.length > 1, `一張題卡對到多組題庫：${matched.map(quiz => quiz.id).join('、')}`);
      const [quiz] = matched;
      // 原卡片以 A1、B1 編號時保留字母，避免各卡都叫第 1 題。
      const record = { id: quiz.id, prefix: content.match(/([A-Z])1[.．]/)?.[1] ?? '', controls: count };
      record.source = sheet(el);
      const essayInput = el.querySelector('textarea');
      if (essayInput && !quiz.hasEssay && !quiz.explicit) {
        let section = essayInput.parentElement;
        while (section !== el && !/第\s*[\d一二三四五六七八九十]+\s*題|申論|問答/.test(section.textContent)) section = section.parentElement;
        if (section === el) record.essayMissing = true;
        else {
          const heading = section.querySelector('[data-d-component=row]');
          record.essayTitle = heading ? [...heading.children].map(child => child.textContent.trim()).filter(Boolean).join('｜') : '申論題';
          heading?.remove();
          record.essayPrompt = render(section);
        }
      }
      const title = el.querySelector('[data-d-component=title]')?.textContent.trim();
      report.quizCards.push(record);
      if (title && record.essayPrompt) out.push(`### ${text(title)}`);
      out.push(`【互動題組 ${report.quizCards.length}】`);
      return true;
    }
    const interactive = count.slider || count.segmented || count.button || count.radio || count.input;
    const copy = el.cloneNode(true);
    if (!interactive && count.checkbox) {
      const labels = [...copy.querySelectorAll('[data-d-component=checkbox]')].map(box => {
        const row = box.closest('label') ?? box.parentElement;
        const value = line(row);
        row.remove();
        return value;
      });
      report.checklists++;
      copy.removeAttribute('data-d-component');
      const rest = render(copy).split('\n\n').filter(part => !/^[\s/\d]*$/.test(part));
      out.push(...rest, labels.map(value => `- ${value}`).join('\n'));
      return true;
    }
    copy.setAttribute('data-lesson-card', '');
    const options = [...copy.querySelectorAll('[data-d-component=segmented-control-option]')]
      .map(node => text(node.textContent.trim())).filter(Boolean);
    copy.querySelectorAll('[data-d-component=segmented-control], [data-d-component=slider], [data-d-component=button]')
      .forEach(node => node.remove());
    copy.removeAttribute('data-d-component');
    report.models.push({ type: Object.keys(count).filter(key => count[key]).join('+'), text: el.textContent.trim().slice(0, 60) });
    out.push('> 互動模型：以下為初始畫面，可操作版見原對話。');
    if (options.length) out.push(`可切換：${options.join('／')}`);
    out.push(render(copy));
    const found = stages.find(list => list[0].every(value => content.includes(value.replace(/\s+/g, ''))));
    if (found) out.push('全部步驟：', found.map(([name, detail], i) => `${i + 1}. <strong>${text(name)}</strong>：${text(detail)}`).join('\n'));
    return true;
  }

  // 輸入框換成 ⟦I⟧、選項列換成 ⟦O⟧，其餘照一般段落轉換。
  function sheet(el) {
    const copy = el.cloneNode(true);
    copy.removeAttribute('data-d-component');
    const paragraph = value => {
      const node = copy.ownerDocument.createElement('x-p');
      node.innerHTML = value;
      return node;
    };
    for (const box of copy.querySelectorAll('[data-d-component=radio], [data-d-component=checkbox]')) {
      let row = box;
      while (row !== copy && !row.textContent.trim()) row = row.parentElement;
      if (row === copy) continue;
      for (const button of row.querySelectorAll('button')) {
        const span = copy.ownerDocument.createElement('span');
        span.append(...button.childNodes);
        button.replaceWith(span);
      }
      row.replaceWith(paragraph(`⟦O⟧ ${row.innerHTML}`));
    }
    for (const input of copy.querySelectorAll('textarea, input:not([type=radio]):not([type=checkbox])')) {
      if (input.closest('[data-d-component=slider]')) continue;
      const holder = input.closest('[data-d-component=input]') ?? input;
      holder.replaceWith(paragraph('⟦I⟧'));
    }
    return render(copy);
  }

  function requireNone(bad, message) {
    if (bad) throw new Error(message);
  }

  const out = [];
  for (const child of root.children) blocks(child, out);
  return { markdown: out.filter(Boolean).join('\n\n'), report };
}

const squash = value => value.replace(/\s+/g, '');
// 比對題卡用的字串：第一題題幹開頭（不含題號）。
const matchKey = item => squash(normalize(item).prompt.split('\n')[0].replace(/^[A-Z]?\d+[.．、]\s*/, '')).slice(0, 40);

// 設定檔的 cards 指定版面程式裡寫死或需合併的題目；patch 以「題庫#序號」覆寫個別題目欄位。
function quizEntries(banks, settings) {
  const patched = (bank, index) => ({ ...banks[bank][index], ...settings.patch?.[`${bank}#${index}`] });
  const used = new Set(settings.ignoreBanks ?? []);
  const explicit = (settings.cards ?? []).map((card, i) => {
    const items = card.questions.flatMap(spec => {
      if (!spec.bank) return [spec];
      requireCondition(banks[spec.bank], `沒有題庫 ${spec.bank}`);
      used.add(spec.bank);
      return spec.index === undefined ? banks[spec.bank].map((_, j) => patched(spec.bank, j)) : [patched(spec.bank, spec.index)];
    });
    return { id: `card${i}`, match: squash(card.match), explicit: true, items, titles: card.titles, dom: items.some(item => item.dom) };
  });
  const automatic = Object.entries(banks).filter(([name, items]) => !used.has(name) && isQuestionBank(items))
    .map(([name, items]) => ({ id: name, match: matchKey(items[0]), items: items.map((_, j) => patched(name, j)) }));
  return [...explicit, ...automatic].map(entry => ({ ...entry, hasEssay: entry.items.some(item => !item.dom && normalize(item).kind === 'essay') }));
}

// 逐步切換元件的資料：[名稱, 說明] 或同義欄位。
function stageLists(banks) {
  return Object.values(banks).filter(items => !isQuestionBank(items)).map(items => items.map(item =>
    Array.isArray(item) ? item : [pick(item, 'name', 't', 'title', 'n'), pick(item, 'detail', 'd', 'desc', 'p')])
    .filter(pair => pair.length === 2 && pair.every(value => typeof value === 'string' && value)))
    .filter(list => list.length > 1);
}

const noReference = '原回覆未附這題的參考答案（原頁是把作答送回 ChatGPT 批改）。';
const plain = value => squash(value.replace(/<\/?(strong|em)>/g, '').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n))
  .replace(/^#+ /gm, '').replace(/\\(?=[.()])/g, ''));

// 依各題起始文字切開題卡內容；題幹、資料表與圖取自原頁，答案取自設定。
function domQuestions(source, specs) {
  const lines = source.split('\n');
  const starts = [];
  let from = 0;
  for (const spec of specs) {
    if (!spec.dom) continue;
    const at = lines.findIndex((value, i) => i >= from && plain(value).includes(squash(spec.dom)));
    requireCondition(at >= 0, `題卡找不到「${spec.dom}」`);
    starts.push({ spec, at });
    from = at + 1;
  }
  const result = new Map();
  starts.forEach(({ spec, at }, index) => {
    let end = starts[index + 1]?.at ?? lines.length;
    if (spec.end) {
      const stop = lines.findIndex((value, i) => i > at && plain(value).includes(squash(spec.end)));
      requireCondition(stop >= 0 && stop <= end, `題卡找不到結束文字「${spec.end}」`);
      end = stop;
    }
    const body = lines.slice(spec.keepFirst ? at : at + 1, end).join('\n').split(/\n{2,}/).map(part => part.trim()).filter(Boolean);
    while (body.length && /^(#+ |---$|[\d\s]+分$)/.test(body.at(-1))) body.pop();
    // 題號旁單獨成段的配分、題型標籤併入標題，不重複顯示。
    while (body.length && /^(\d+\s*分(・.{1,8})?|.{1,8}・\d+\s*分)$/.test(body[0])) body.shift();
    const title = spec.title ?? plain(lines[at]).replace(/^⟦[IO]⟧/, '');
    const raw = lines[at].replace(/^#+ /, '').replace(/<\/?strong>/g, '');
    const heading = spec.title ?? (spec.keepFirst ? title : raw);
    if (spec.type === 'essay') {
      result.set(spec, { type: 'essay', title: heading, prompt: body.filter(part => part !== '⟦I⟧').join('\n\n'), reference: spec.reference || noReference });
    } else if (spec.type === 'choice') {
      const options = body.filter(part => part.startsWith('⟦O⟧')).map(part => part.slice(3).trim());
      const prompt = body.filter(part => !part.startsWith('⟦O⟧') && !/^[A-E][.．]?$/.test(part)).join('\n\n');
      result.set(spec, { ...choiceQuestion(normalize({ q: prompt, opts: options, a: spec.answers, multi: spec.multiple, e: spec.why ?? '' }), heading), title: heading });
    } else {
      const preamble = [];
      const labels = [];
      let pending = [];
      const units = [...(spec.units ?? [])];
      // 緊接在輸入框後的短段落是該欄單位。
      const takeUnit = () => {
        if (labels.length && pending[0]?.length <= 10 && !/^[（(#-]|[？?。：:]$/.test(pending[0])) {
          units[labels.length - 1] ??= pending.shift();
        }
      };
      for (const part of body) {
        if (part !== '⟦I⟧') { pending.push(part); continue; }
        if (pending.length > 1) takeUnit();
        // 輸入框前一段是欄位標籤；第一欄之前的其餘段落是題幹。
        const label = pending.pop() ?? '';
        if (!labels.length) preamble.push(...pending);
        labels.push(labels.length ? [...pending, label].join('\n\n') : label);
        pending = [];
      }
      requireCondition(labels.length === spec.answers.length, `填答欄數 ${labels.length} 與答案數 ${spec.answers.length} 不符：${heading}`);
      // 最後一欄之後的內容併入題幹，避免遺失。
      takeUnit();
      preamble.push(...pending);
      result.set(spec, {
        type: 'fill', title: heading, prompt: '',
        parts: [{ text: preamble.join('\n\n') }, ...labels.flatMap((label, i) => [{ text: label }, { blank: { hint: '', unit: units[i] ?? '' } }])],
        answers: spec.answers.map(answer => [answer].flat().map(String)), tolerance: spec.tolerance ?? fillTolerance(spec.answers),
        explanation: spec.why ?? '',
      });
    }
  });
  return result;
}

// 題庫選擇題的資料表與圖常寫在版面裡：取「前一個作答控制項」到「本題第一個選項」之間的表與圖補進題幹。
function attachMedia(source, questions) {
  const parts = source.split(/\n{2,}/).map(part => part.trim()).filter(Boolean);
  const control = /^⟦[IO]⟧/;
  let cursor = 0;
  for (const q of questions) {
    if (q.type !== 'choice') continue;
    const key = plain(q.prompt.split('\n')[0].replace(/^[A-Z]?\d+[.．、]\s*/, '')).slice(0, 20);
    const stem = parts.findIndex((part, i) => i >= cursor && !control.test(part) && plain(part).includes(key));
    if (stem < 0) continue;
    let start = stem;
    while (start > cursor && !control.test(parts[start - 1])) start--;
    let end = stem + 1;
    while (end < parts.length && !control.test(parts[end])) end++;
    const media = parts.slice(start, end).filter(part => /^(\||```svg|!\[)/.test(part) && !q.prompt.includes(part));
    if (media.length) q.prompt = [q.prompt, ...media].join('\n\n');
    while (end < parts.length && control.test(parts[end])) end++;
    cursor = end;
  }
}

function essayReference(code, constants, marker) {
  const at = code.indexOf(marker);
  return at < 0 ? '' : jsxMarkdown(reader(code, at + marker.length, constants).value()).trim();
}

async function main([captureFile, settingsFile, output]) {
  requireCondition(captureFile && settingsFile && output, '用法：convert-genui-capture.cjs 擷取 設定 輸出');
  const capture = JSON.parse(fs.readFileSync(captureFile, 'utf8'));
  const settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
  const observed = capture.observations.find(item => item.kind === 'genui');
  const assistant = capture.messages.find(item => item.id === capture.assistantId);
  const user = capture.messages.find(item => item.role === 'user');
  requireCondition(observed && assistant && user, '擷取缺少版面定義或訊息');
  const banks = literalArrays(observed.code, observed.constants);
  const quizzes = quizEntries(banks, settings);

  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  let result;
  try {
    const page = await browser.newPage();
    result = await page.evaluate(walk, {
      html: assistant.blocks.map(block => block.html).join(''), images: observed.images,
      quizzes: quizzes.map(({ id, match, explicit, hasEssay, dom }) => ({ id, match, explicit: Boolean(explicit), hasEssay, dom: Boolean(dom) })),
      stages: stageLists(banks), proxied: settings.proxiedImages ?? [],
    });
  } finally {
    await browser.close();
  }

  const { report } = result;
  // 設 GSAT_SHEET 時輸出含佔位符的題卡內容，供撰寫各篇題目定義時查看。
  if (process.env.GSAT_SHEET) fs.writeFileSync(process.env.GSAT_SHEET, report.quizCards.map(card => card.source ?? '').join('\n=====\n'));
  const controlMismatch = [];
  const lostMedia = [];
  const quizGroups = report.quizCards.map((card, index) => {
    const entry = quizzes.find(quiz => quiz.id === card.id);
    const fromDom = entry.dom ? domQuestions(card.source, entry.items) : new Map();
    const questions = entry.items.map((item, i) => {
      if (item.dom) return fromDom.get(item);
      const { number, points } = normalize(item);
      return question(item, entry.titles?.[i] ?? (card.prefix && !points ? `理解檢查 ${card.prefix}${i + 1}`
        : points || entry.explicit || entry.items.length > 1 ? `第 ${number ?? i + 1} 題${points ? `（${points} 分）` : ''}` : '理解檢查'));
    });
    if (card.essayPrompt) {
      const reference = essayReference(observed.code, observed.constants, settings.essayMarker ?? 'showEssay),false))?') ||
        settings.essayReference || '';
      card.essayReference = Boolean(reference);
      questions.push({ type: 'essay', title: card.essayTitle, prompt: card.essayPrompt, reference: reference || noReference });
    }
    attachMedia(card.source, questions);
    // 原卡片的單選鈕、核取方塊數量應與轉出的選項數一致，用來抓單複選判錯。
    const options = multiple => questions.filter(q => q.type === 'choice' && q.multiple === multiple)
      .reduce((sum, q) => sum + q.options.length, 0);
    const inputs = questions.reduce((sum, q) => sum + (q.type === 'fill' ? q.answers.length : q.type === 'essay' ? 1 : 0), 0);
    if (card.controls.radio !== options(false) || card.controls.checkbox !== options(true) || card.controls.input !== inputs) {
      controlMismatch.push(`${card.id}: 原頁 radio=${card.controls.radio} checkbox=${card.controls.checkbox} input=${card.controls.input}｜轉出 ${options(false)}/${options(true)} input=${inputs}`);
    }
    // 題卡裡的資料表與圖必須仍在題組內，避免只取到題庫欄位而漏掉版面裡的資料。
    const media = value => [(value.match(/^\|(?: --- \|)+$/gm) ?? []).length, (value.match(/```svg|!\[/g) ?? []).length];
    const texts = value => typeof value === 'string' ? [value]
      : value && typeof value === 'object' ? Object.values(value).flatMap(texts) : [];
    const [tables, figures] = media(card.source);
    const [keptTables, keptFigures] = media(texts(questions).join('\n'));
    if (keptTables < tables || keptFigures < figures) lostMedia.push(`${card.id}: 表 ${keptTables}/${tables} 圖 ${keptFigures}/${figures}`);
    return { start: `【互動題組 ${index + 1}】`, count: 1, scoreFillPerBlank: true, questions };
  });

  const candidate = {
    conversationId: capture.conversationId,
    title: settings.title,
    projectId: settings.projectId,
    project: settings.project,
    subject: settings.subject,
    source: 'chatgpt-page',
    messages: [
      { id: user.id, role: 'user', text: settings.prompt ?? user.text },
      { id: assistant.id, role: 'assistant', text: result.markdown },
    ],
    quizGroups,
  };
  fs.writeFileSync(output, JSON.stringify(candidate, null, 2) + '\n');
  console.log(JSON.stringify({
    chars: result.markdown.length,
    quiz: report.quizCards.map((card, i) => `${card.id}:${quizGroups[i].questions.map(q => q.type[0]).join('')}`),
    essayReference: report.quizCards.filter(card => card.essayPrompt).map(card => card.essayReference),
    essayMissing: report.quizCards.filter(card => card.essayMissing).map(card => card.id),
    controlMismatch, lostMedia,
    models: report.models.length, checklists: report.checklists, diagrams: report.diagrams,
    webImages: report.webImages, unmatchedImages: report.unmatchedImages.length,
    unusedBanks: quizzes.filter(quiz => !report.quizCards.some(card => card.id === quiz.id)).map(quiz => quiz.id),
  }));
}

function jsxMarkdown(node) {
  if (node === null || node === false) return '';
  if (typeof node !== 'object') return String(node).replace(/</g, '&lt;');
  if (Array.isArray(node)) return node.map(jsxMarkdown).join('');
  const inner = () => node.children.map(jsxMarkdown).join('');
  if (node.tag === 'table') {
    const rows = node.children.flat().filter(row => row?.tag === 'table-row')
      .map(row => `| ${row.children.flat().map(cell => jsxMarkdown(cell).trim().replace(/(\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\])|\|/g,
        (_, math) => math ? math.replace(/(?<!\\)\|/g, '\\vert{}') : '\\|')).join(' | ')} |`);
    const width = node.children[0]?.children.length ?? 0;
    rows.splice(1, 0, `| ${Array(width).fill('---').join(' | ')} |`);
    return `\n\n${rows.join('\n')}\n\n`;
  }
  if (node.tag === 'math') return `\\(${inner()}\\)`;
  if (node.tag === 'bold') return `<strong>${inner()}</strong>`;
  if (node.tag === 'italic') return `<em>${inner()}</em>`;
  if (node.tag === 'list') return `\n\n${node.children.flat().map(item => `- ${jsxMarkdown(item).trim()}`).join('\n')}\n\n`;
  if (['text', 'title', 'caption'].includes(node.tag)) return `${inner()}\n\n`;
  return inner();
}

module.exports = { prepare, literalArrays, question, reader, jsxMarkdown, domQuestions, attachMedia, walk };
if (require.main === module) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
