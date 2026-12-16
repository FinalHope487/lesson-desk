'use strict';
const byId = id => document.getElementById(id);
const code = byId('code'), stdin = byId('stdin'), output = byId('output');
const paint = byId('paint'), lines = byId('lines'), active = byId('active');
const run = byId('run'), stop = byId('stop'), state = byId('state');
const storageKey = 'python-editor:main.py';
let errorLine, runningSource;

function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify([code.value, stdin.value]));
    byId('save').textContent = '已儲存';
  } catch (error) {
    console.error(error);
    byId('save').textContent = '無法儲存，請自行備份';
  }
}

function restore() {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey));
    if (data === null) return;
    if (!Array.isArray(data) || data.length !== 2 || data.some(x => typeof x !== 'string'))
      throw new Error('Invalid editor draft');
    [code.value,stdin.value] = data;
  } catch (error) {
    console.error(error);
    byId('save').textContent = '無法讀取草稿';
  }
}

function highlight(source) {
  const tokens = /(?<comment>#[^\n]*)|(?<str>"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?)|(?<kw>\b(?:if|elif|else|for|while|in|is|not|and|or|break|continue|return|from|import|as|pass)\b)|(?<literal>\b(?:def|True|False|None|int|str|float|list|bool)\b)|(?<num>\b\d+(?:\.\d+)?)|(?<fn>[\p{L}_][\p{L}\d_]*(?=\s*\())|(?<name>[\p{L}_][\p{L}\d_]*)/gu;
  const escape = s => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  // Tokenize the original source so HTML entities are never split by highlighting.
  if (source.length > 100000) return escape(source);
  let html = '', last = 0;
  for (const m of source.matchAll(tokens)) {
    const type = Object.keys(m.groups).find(k => m.groups[k] !== undefined);
    html += escape(source.slice(last,m.index)) + '<span class="'+type+'">'+escape(m[0])+'</span>';
    last = m.index + m[0].length;
  }
  return html + escape(source.slice(last));
}

function sync() {
  paint.scrollTop = lines.scrollTop = code.scrollTop;
  paint.scrollLeft = code.scrollLeft;
  const prefix = code.value.slice(0,code.selectionStart);
  const row = prefix.split('\n').length;
  byId('position').textContent = '行 ' + row + '，欄 ' + (prefix.length - prefix.lastIndexOf('\n'));
  active.classList.toggle('error',!!errorLine);
  active.style.transform = 'translateY('+((errorLine || row)-1)*24+'px) translateY(-'+code.scrollTop+'px)';
}

function render() {
  errorLine = null;
  paint.innerHTML = highlight(code.value) + '\n';
  lines.textContent = Array.from({length:code.value.split('\n').length},(_,i) => i+1).join('\n');
  sync();
}

function insert(text) {
  if (!document.execCommand('insertText',false,text)) {
    code.setRangeText(text,code.selectionStart,code.selectionEnd,'end');
    render();
    save();
  }
}
code.onkeydown = event => {
  if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
  const before = code.value.slice(0,code.selectionStart).split('\n').pop();
  if (event.key === 'Tab' && !event.shiftKey && code.selectionStart === code.selectionEnd) {
    event.preventDefault();
    insert(' '.repeat(4-before.length%4));
  } else if (event.key === 'Enter') {
    event.preventDefault();
    insert('\n' + before.match(/^\s*/)[0] + (/:\s*(#.*)?$/.test(before) ? '    ' : ''));
  }
};
document.addEventListener('keydown', event => {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    if (!event.repeat && !run.disabled) run.click();
  }
  if (event.key === 'Escape' && document.activeElement === code) stdin.focus();
});
code.oninput = () => {render(); save();};
stdin.oninput = save;
document.addEventListener('selectionchange',sync);
code.onkeyup = code.onclick = code.onscroll = sync;
byId('download').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([code.value],{type:'text/plain;charset=utf-8'}));
  a.download = 'main.py';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href),1000);
};
byId('clear').onclick = () => {
  if (!confirm('清除程式碼、輸入和執行結果？')) return;
  if (run.disabled) runner.stop();
  code.value = stdin.value = output.textContent = '';
  state.textContent = '就緒';
  save();
  render();
  code.focus();
};

const runner = createRunner(
  status => {state.textContent = status;},
  (status, text, line) => {
    run.disabled = false;
    stop.hidden = true;
    state.textContent = status;
    output.textContent = text;
    output.classList.toggle('error',status !== '執行完成');
    output.scrollTop = status === '執行完成' ? 0 : output.scrollHeight;
    if (line && code.value === runningSource) {
      errorLine = line;
      code.scrollTop = Math.max(0,(line-2)*24);
      sync();
    }
  }
);
run.onclick = () => {
  errorLine = null;
  sync();
  runningSource = code.value;
  output.textContent = '';
  run.disabled = true;
  stop.hidden = false;
  runner.run(runningSource,stdin.value);
};
stop.onclick = runner.stop;
restore();
render();
