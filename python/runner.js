// Blob worker also supports opening the editor directly from disk.
function pythonWorker() {
  const root = 'https://cdn.jsdelivr.net/pyodide/v0.27.7/full/';
  let py;
  self.onmessage = async ({data: {source, input}}) => {
    try {
      if (!py) {
        importScripts(root + 'pyodide.js');
        py = await loadPyodide({indexURL: root});
        py.runPython(`
def _execute(source, stdin):
    import sys, io, traceback, builtins, json
    class Output(io.StringIO):
        def write(self, s):
            if self.tell() + len(s) > 65536:
                raise OutputLimit()
            return super().write(s)
    class OutputLimit(Exception):
        pass
    streams = sys.stdin, sys.stdout, sys.stderr
    sys.stdin = io.StringIO(stdin)
    sys.stdout = sys.stderr = out = Output()
    result = {}
    try:
        env = {"__name__": "__main__", "__builtins__": vars(builtins).copy()}
        exec(compile(source, "main.py", "exec"), env)
    except BaseException as e:
        frames = [f for f in traceback.extract_tb(e.__traceback__) if f.filename == "main.py"]
        line = getattr(e, "lineno", None) or (frames[-1].lineno if frames else None)
        result.update(kind=type(e).__name__, line=line, detail=str(e)[:500])
    finally:
        sys.stdin, sys.stdout, sys.stderr = streams
    result["text"] = out.getvalue()
    return json.dumps(result)
`);
      }
      self.postMessage({running:true});
      const execute = py.globals.get('_execute');
      try {
        self.postMessage(JSON.parse(execute(source, input)));
      } finally {
        execute.destroy();
      }
    } catch (error) {
      console.error(error);
      self.postMessage({failed:true});
    }
  };
}

function explain(kind, detail) {
  if (kind === 'ValueError') {
    if (detail.includes('unpack')) return '資料個數和要接收的變數個數不同。';
    if (detail.includes('invalid literal')) return '無法轉換為整數，請檢查空行、空格或非整數內容。';
    if (detail.includes('range()')) return '請檢查 range 的步長，步長不能為 0。';
    if (/max\(|min\(/.test(detail)) return '請檢查串列是否為空。';
  }
  return ({
    SyntaxError:'請檢查符號、括號、引號與冒號。',
    IndentationError:'請檢查這一行和上一行的縮排。',
    TabError:'縮排混用了 Tab 和空格，請統一使用空格。',
    NameError:'找不到這個名稱，請檢查拼字與賦值順序。',
    UnboundLocalError:'區域變數在賦值前就被使用了。',
    TypeError:'資料型別或參數不符，請檢查運算和函數呼叫。',
    IndexError:'索引超出範圍，請檢查資料長度與迴圈邊界。',
    ZeroDivisionError:'除數不能為 0，請檢查除法或取餘數的運算。',
    ValueError:'資料值不符合要求，請檢查輸入與參數。',
    AttributeError:'這個物件沒有指定的屬性或方法，請檢查型別和拼字。',
    EOFError:'輸入已用完，請在輸入區補足行數後重跑。',
    OverflowError:'數值過大，請縮小運算範圍。',
    MemoryError:'記憶體不足，請縮小資料量。',
    OutputLimit:'已達輸出上限，請檢查迴圈或減少輸出。',
  })[kind] || '請檢查程式與輸入後重試。';
}

function createRunner(onStatus, onFinish) {
  let worker, timer;
  function reset(message, status = '已停止') {
    clearTimeout(timer);
    worker?.terminate();
    worker = null;
    onFinish(status, message);
  }
  function run(source, input) {
    onStatus('載入中');
    const failed = () => reset('Python 無法啟動或執行，請檢查網路後重新執行。', '執行失敗');
    timer = setTimeout(failed, 60000);
    try {
      if (!worker) {
        const url = URL.createObjectURL(new Blob(['(', pythonWorker.toString(), ')()'], {type:'text/javascript'}));
        try { worker = new Worker(url); }
        finally { URL.revokeObjectURL(url); }
      }
      const current = worker;
      worker.onerror = e => {
        console.error(e.message);
        if (worker === current) failed();
      };
      worker.onmessage = ({data}) => {
        if (worker !== current) return;
        clearTimeout(timer);
        if (data.failed) return failed();
        if (data.running) {
          onStatus('執行中');
          timer = setTimeout(() => reset('執行逾時，請檢查迴圈的停止條件。', '執行逾時'), 5000);
          return;
        }
        const {text, kind, line, detail} = data;
        if (!kind) return onFinish('執行完成', text);
        const position = line ? '第 ' + line + ' 行 · ' : '';
        const info = position + kind + '  ' + explain(kind,detail);
        onFinish('執行錯誤', text + (text && !text.endsWith('\n') ? '\n' : '') +
          info + (detail ? '\n' + detail : ''), line);
      };
      worker.postMessage({source,input});
    } catch (error) {
      console.error(error);
      failed();
    }
  }
  return {run, stop: () => reset('已停止')};
}
