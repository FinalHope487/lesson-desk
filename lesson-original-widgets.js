// 原頁互動元件的通用播放器。原頁程式在這裡只是字串，只在沒有同源權限、不能連網的框裡執行。
(global => {
  "use strict";

  // 這個函式不在本頁執行：整段轉成字串放進框裡。只能用框內自己的全域物件。
  function frameRuntime(pick) {
    const store = new Map();
    const report = window.__report = { errors: [], unknown: {} };
    const maths = new Map();
    let root;
    let queued = false;
    let hook = 0;
    let path = "";
    let nextMath = 0;

    let loaded = false;
    let told = false;
    const note = error => {
      if (report.errors.length < 50) report.errors.push(String(error));
      // 壞掉說一次就夠：持續丟錯的元件不能一直洗本頁
      if (loaded && !told) {
        told = true;
        parent.postMessage({ widget: "broken" }, "*");
      }
    };
    addEventListener("error", event => note(event.message));
    window.__dilSafe = (evaluate, fallback) => {
      try { return evaluate(); } catch (error) { note(error); return fallback; }
    };
    window.__dil = { Fragment: "#fragment", jsx: (type, props, ...children) => ({ type, props: props || {}, children }) };
    window.Cite = "cite-ref";
    window.AsyncImage = "async-image";
    window.AsyncImageGroup = "async-image";
    window.Link = "link-ref";
    window.Entity = "entity-ref";
    // 原頁用來把作答交回 ChatGPT 的呼叫，網站上沒有對象
    window.GenUI = new Proxy({}, { get: () => () => {} });
    window.DIL = {
      useState(initial, options) {
        const key = options && options.key !== undefined ? options.key : `${path}#${hook++}`;
        if (!store.has(key)) store.set(key, typeof initial === "function" ? initial() : initial);
        return [store.get(key), value => {
          store.set(key, typeof value === "function" ? value(store.get(key)) : value);
          schedule();
        }];
      },
      useMemo: make => make(),
      useConstants: () => window.__constants,
      useAppData: select => select({}),
      render(vnode) { root = vnode; update(); },
    };

    function schedule() {
      if (queued) return;
      queued = true;
      queueMicrotask(() => { queued = false; update(); });
    }

    const kidsOf = vnode => vnode.children.length ? vnode.children : (vnode.props.children === undefined ? [] : [vnode.props.children]);

    // 把元件函式與片段攤開成一串頂層元素；路徑只看原始位置，條件沒成立的位置照樣佔號
    function entries(value, at, out) {
      if (value === null || value === undefined || typeof value === "boolean") return out;
      if (Array.isArray(value)) value.forEach((item, i) => entries(item, `${at}.${i}`, out));
      else if (value.type === "#fragment") kidsOf(value).forEach((item, i) => entries(item, `${at}.${i}`, out));
      else if (typeof value.type === "function") entries(call(value, at), `${at}>`, out);
      else out.push({ at, value });
      return out;
    }

    function call(vnode, at) {
      const saved = [path, hook];
      path = `${at}:${vnode.props.key || ""}`;
      hook = 0;
      const out = vnode.type(vnode.props);
      [path, hook] = saved;
      return out;
    }

    const h = (tag, attrs, children, extra) => ({ tag, attrs: attrs || {}, children: children || [], ...extra });
    const size = value => typeof value === "number" ? `${value * 4}px` : value;
    const colors = { secondary: "#526078", default: "#15243a", success: "#166534", danger: "#b91c1c", warning: "#92400e", info: "#2449a5" };
    const surfaces = { surface: "#fff", "surface-secondary": "#f5f6f8", "surface-tertiary": "#eaeef4", "surface-elevated": "#fff" };
    const kebab = name => name.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`);
    const svgKeep = new Set(["viewBox", "preserveAspectRatio", "gradientUnits", "markerWidth", "markerHeight", "markerUnits", "refX", "refY", "patternUnits", "patternContentUnits", "patternTransform", "gradientTransform", "clipPathUnits", "textLength", "lengthAdjust"]);
    const svgTags = new Set(["path", "rect", "circle", "ellipse", "line", "g", "defs", "linearGradient", "radialGradient", "stop", "polygon", "polyline", "marker", "clipPath", "mask", "pattern", "text"]);

    function style(props) {
      const css = {};
      if (props.gap !== undefined) css.gap = size(props.gap);
      if (props.padding !== undefined) css.padding = size(props.padding);
      if (props.radius) css.borderRadius = { sm: "4px", md: "8px", lg: "12px", xl: "16px", "2xl": "20px", full: "999px" }[props.radius] || size(props.radius);
      if (props.border) css.border = "1px solid #d9e0ea";
      if (props.background) css.background = surfaces[props.background] || props.background;
      if (props.flex !== undefined) { css.flex = props.flex; css.minWidth = "0"; }
      if (props.width !== undefined) css.width = size(props.width);
      if (props.height !== undefined) css.height = size(props.height);
      if (props.align) css.alignItems = { start: "flex-start", end: "flex-end" }[props.align] || props.align;
      if (props.justify) css.justifyContent = { start: "flex-start", end: "flex-end", between: "space-between" }[props.justify] || props.justify;
      if (props.color) css.color = colors[props.color] || props.color;
      if (props.textAlign) css.textAlign = props.textAlign;
      if (props.weight) css.fontWeight = { medium: 500, semibold: 600, bold: 700, normal: 400 }[props.weight] || props.weight;
      if (props.clip) css.overflow = "hidden";
      if (props.minWidth !== undefined) css.minWidth = size(props.minWidth);
      if (props.maxWidth !== undefined) css.maxWidth = size(props.maxWidth);
      if (props.direction) css.flexDirection = props.direction === "row" ? "row" : "column";
      if (props.preserveWhitespace) css.whiteSpace = "pre-wrap";
      if (props.tabularNums) css.fontVariantNumeric = "tabular-nums";
      return css;
    }

    // 展開成只剩 HTML／SVG／公式的節點
    function expand(value, context, at) {
      if (value === null || value === undefined || typeof value === "boolean") return [];
      if (typeof value === "string" || typeof value === "number") return [{ text: String(value) }];
      if (Array.isArray(value)) return value.flatMap((item, i) => expand(item, context, `${at}.${i}`));
      if (!value.type) return [];
      const { type, props } = value;
      if (typeof type === "function") return expand(call(value, at), context, `${at}>`);
      const kids = kidsOf(value);
      const inner = ctx => expand(kids, ctx || context, `${at}/`);
      const svg = tag => {
        const attrs = {};
        for (const [name, item] of Object.entries(props)) {
          if (name === "key" || name === "children" || item === undefined || item === null || typeof item === "function" || /^on/i.test(name)) continue;
          attrs[svgKeep.has(name) ? name : kebab(name)] = String(item);
        }
        return h(tag, attrs, inner({ ...context, svg: true }), { ns: "svg" });
      };
      if (type === "#fragment") return inner();
      if (type === "svg") {
        const node = svg("svg");
        // 擷取不完整的圖是空的：不留一塊空白
        if (!node.children.some(child => child.tag && child.tag !== "defs")) return [];
        node.style = { width: "100%", maxWidth: `${Math.max(Number(props.width) || 0, 480)}px`, height: "auto", display: "block", margin: "0 auto" };
        delete node.attrs.width;
        delete node.attrs.height;
        return [node];
      }
      if (context.svg && svgTags.has(type)) return [svg(type)];
      const box = (tag, css, attrs, extra) => h(tag, attrs, inner(), { style: { ...css, ...style(props) }, ...extra });
      const column = { display: "flex", flexDirection: "column", gap: "10px" };
      const label = () => kids.length ? inner() : [{ text: props.label || "" }];
      switch (type) {
        case "title": return [box({ lg: "h3", xl: "h2", "2xl": "h2" }[props.size] || "h4", {})];
        case "text": return [box(props.inline ? "span" : "div", { sm: { fontSize: ".9em" }, xs: { fontSize: ".82em" } }[props.size] || {})];
        case "bold": return [box("strong", {})];
        case "italic": return [box("em", {})];
        case "code": return [box("code", {})];
        case "caption": return [box("div", { color: "#526078", fontSize: ".85em" })];
        case "label": return [box("div", { fontWeight: 600, fontSize: ".92em" })];
        case "badge": return [box("span", { border: "1px solid #d9e0ea", borderRadius: "999px", padding: "2px 10px", fontSize: ".85em" })];
        case "blockquote": return [box("blockquote", {})];
        case "divider": return [h("hr")];
        case "spacer": return [h("span", {}, [], { style: { flex: "1" } })];
        case "box": case "col": case "form": return [box("div", props.size ? { ...column, width: size(props.size), height: size(props.size) } : column)];
        case "card": return [box("div", { ...column, border: "1px solid #d9e0ea", borderRadius: "12px", padding: "16px", background: "#fff" })];
        case "row": return [box("div", { display: "flex", flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: "10px" })];
        case "grid": return [box("div", {}, {}, { class: `grid c${Number(props.columns) || 2}` })];
        case "grid-item": return [box("div", { minWidth: "0" })];
        case "table": return [h("div", {}, [h("table", {}, inner())], { class: "scroll" })];
        case "table-row": return [box("tr", {})];
        case "table-cell": return [box(props.header ? "th" : "td", props.align ? { textAlign: props.align } : {}, props.colSpan ? { colspan: String(props.colSpan) } : {})];
        case "list": return [box(props.marker === "number" || props.marker === "decimal" ? "ol" : "ul", {})];
        case "list-item": return [box("li", {})];
        // 只畫帶有意思的圖示，裝飾圖示省略
        case "icon": return [{ text: { "arrow-right": "→", "arrow-down": "↓", "arrow-up": "↑", "arrow-left": "←", "move-horizontal": "↔",
          "chevron-right": "›", "chevron-left": "‹", "chevron-up": "▴", "chevron-down": "▾", "rotate-ccw": "↺", "refresh-cw": "↻",
          "check-circle": "✓", "x-circle": "✗", "alert-circle": "!", "minus-circle": "−", "minus": "−", "plus": "+", "circle-check": "✓" }[props.name] || "" }];
        case "math": {
          const tex = String(props.value ?? "");
          return [h(props.block ? "div" : "span", {}, [], { class: "math", math: { tex, block: !!props.block } })];
        }
        case "cite-ref": return [];
        // 框裡不能連出去，連結只留文字
        case "link-ref": return inner();
        case "entity-ref": return kids.length ? inner() : [{ text: String(props.name || props.value || "") }];
        case "async-image": return [h("div", {}, [{ text: "原頁此處的圖片未收錄。" }], { class: "missing" })];
        case "__chatgptClientDefinedWidget": {
          const app = (window.__apps || {})[props.invocationId];
          if (!app) return [h("div", {}, [{ text: "原頁此處的內容未收錄。" }], { class: "missing" })];
          const bind = Object.fromEntries(Object.entries(props.bind || {}).filter(([, item]) => item.__appBlockBindEntry !== "callback").map(([name, item]) => [name, item.value]));
          return [h("iframe", { title: app.title, srcdoc: appHtml(app.html) }, [], { class: "app", bind })];
        }
        // 可按的區塊：用按鈕本身，鍵盤才操作得到
        case "pressable":
          return [h("button", { type: "button", ...(props.label ? { "aria-label": props.label } : {}) }, inner(), { class: "press", style: style(props), on: { click: () => props.onClick && props.onClick() } })];
        case "button":
          return [h("button", { type: "button" }, label(), {
            class: `btn ${props.variant === "outline" || props.variant === "ghost" ? "outline" : ""} ${props.block ? "wide" : ""}`,
            dom: { disabled: !!props.disabled }, on: { click: () => props.onClick && props.onClick() },
          })];
        case "slider":
          return [h("div", {}, [
            h("input", { type: "range", min: String(props.min), max: String(props.max), step: String(props.step ?? 1), "aria-label": props.label || "調整數值" }, [], {
              dom: { value: String(props.value) }, on: { input: e => props.onChange && props.onChange(Number(e.target.value)) },
            }),
            h("div", {}, (props.marks || []).map(mark => h("span", {}, [{ text: String(mark.label ?? mark.value) }])), { class: "marks" }),
          ], { class: "slider" })];
        case "input":
          return [h("input", { type: "text", inputmode: props.inputType === "number" ? "decimal" : "text", placeholder: props.placeholder || "", "aria-label": props.placeholder || "輸入" }, [], {
            dom: { value: String(props.value ?? "") }, on: { input: e => props.onChange && props.onChange(e.target.value) },
          })];
        case "textarea":
          return [h("textarea", { rows: String(props.rows || 4), placeholder: props.placeholder || "", "aria-label": props.placeholder || "輸入" }, [], {
            dom: { value: String(props.value ?? "") }, on: { input: e => props.onChange && props.onChange(e.target.value) },
          })];
        case "checkbox":
          return [h("label", {}, [
            h("input", { type: "checkbox" }, [], { dom: { checked: !!props.checked }, on: { change: e => props.onChange && props.onChange(e.target.checked) } }),
            h("span", {}, label()),
          ], { class: "choice" })];
        case "radio-group":
          return [h("div", { role: "radiogroup" }, inner({ ...context, group: { name: at, value: props.value, change: props.onChange } }), {
            style: { display: "flex", flexDirection: props.direction === "row" ? "row" : "column", flexWrap: "wrap", gap: "6px" },
          })];
        case "radio": {
          const group = context.group || {};
          return [h("label", {}, [
            h("input", { type: "radio", name: group.name || at }, [], { dom: { checked: group.value === props.value }, on: { change: () => group.change && group.change(props.value) } }),
            h("span", {}, label()),
          ], { class: "choice" })];
        }
        case "select":
          return [h("select", { "aria-label": props.label || "選擇" }, (props.options || []).map(option => h("option", { value: String(option.value) }, [{ text: option.label }])), {
            dom: { value: String(props.value) }, on: { change: e => props.onChange && props.onChange(e.target.value) },
          })];
        case "segmented-control":
          return [h("div", { role: "group" }, (props.options || []).map(option => h("button", { type: "button", "aria-pressed": String(option.value === props.value) }, [{ text: option.label }], {
            class: `btn ${option.value === props.value ? "" : "outline"}`, on: { click: () => props.onChange(option.value) },
          })), { class: "segmented" })];
        // 只畫 x 是數值的折線；其他圖型照樣回報不認得
        case "chart":
          if ((props.series || []).every(item => item.type === "line") &&
              (props.data || []).every(row => Number.isFinite(row[props.xAxis && props.xAxis.dataKey]))) return lineChart(props);
        // falls through
        default:
          report.unknown[type] = (report.unknown[type] || 0) + 1;
          return [box("div", {})];
      }
    }

    // 折線圖：線型和顏色一起分，不只靠顏色辨認
    const lines = [["#2449a5", "none"], ["#b45309", "6 4"], ["#166534", "2 3"], ["#7e22ce", "9 3 2 3"]];
    function lineChart(props) {
      const data = props.data || [];
      const series = props.series || [];
      const key = props.xAxis && props.xAxis.dataKey;
      const xs = data.map(row => row[key]);
      const ys = data.flatMap(row => series.map(item => row[item.dataKey])).filter(value => Number.isFinite(value));
      if (!ys.length) return [];
      const domain = (props.yAxis && props.yAxis.domain) || [];
      const low = Number.isFinite(domain[0]) ? domain[0] : Math.min(...ys);
      const high = Number.isFinite(domain[1]) ? domain[1] : Math.max(...ys);
      const first = Math.min(...xs);
      const last = Math.max(...xs);
      const [width, height, left, bottom] = [360, Number(props.height) || 280, 44, 24];
      const x = value => left + (value - first) / (last - first || 1) * (width - left - 16);
      const y = value => height - bottom - (value - low) / (high - low || 1) * (height - bottom - 10);
      const el = (tag, attrs, children) => h(tag, attrs, children, { ns: "svg" });
      const label = (at, value, anchor) => el("text", { ...at, "text-anchor": anchor, "font-size": "14", fill: "#526078" }, [{ text: String(Number(value.toFixed(2))) }]);
      const ticks = [0, 0.25, 0.5, 0.75, 1];
      const grid = ticks.flatMap(t => {
        const value = low + t * (high - low);
        const across = first + t * (last - first);
        return [
          el("line", { x1: String(left), x2: String(width - 16), y1: String(y(value)), y2: String(y(value)), stroke: "#d9e0ea" }),
          label({ x: String(left - 6), y: String(y(value) + 4) }, value, "end"),
          label({ x: String(x(across)), y: String(height - 6) }, across, "middle"),
        ];
      });
      const plotted = series.map((item, i) => el("polyline", {
        fill: "none", stroke: lines[i % lines.length][0], "stroke-width": "2", "stroke-dasharray": lines[i % lines.length][1],
        points: data.map((row, j) => Number.isFinite(row[item.dataKey]) ? `${x(xs[j]).toFixed(1)},${y(row[item.dataKey]).toFixed(1)}` : "").filter(Boolean).join(" "),
      }));
      const names = series.map((item, i) => h("span", {}, [
        el("svg", { width: "28", height: "8", "aria-hidden": "true" }, [el("line", { x1: "0", x2: "28", y1: "4", y2: "4", stroke: lines[i % lines.length][0], "stroke-width": "2", "stroke-dasharray": lines[i % lines.length][1] })]),
        { text: ` ${item.label || item.dataKey}` },
      ]));
      return [
        h("svg", { viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": series.map(item => item.label || item.dataKey).join("、") }, [...grid, ...plotted],
          { ns: "svg", style: { width: "100%", maxWidth: "420px", height: "auto", display: "block", margin: "0 auto" } }),
        h("div", {}, names, { class: "marks" }),
      ];
    }

    // 原頁的小程式另放一層框：變數名稱才不會互撞。目前數值用訊息傳進去，框不必重新載入
    const appStart = (() => {
      const effects = [];
      globalThis.__bindings = {};
      globalThis.__effect = run => { effects.push(run); run(); };
      // canvas 上的字改不到樣式：畫的當下對比不到 4.5 就換成黑或白，動畫下一格就跟上主題
      const canvas = CanvasRenderingContext2D.prototype;
      const fillText = canvas.fillText;
      canvas.fillText = function (...args) {
        const color = this.fillStyle;
        const hex = typeof color === "string" && /^#(..)(..)(..)$/.exec(color);
        if (hex) {
          const text = light(hex.slice(1).map(v => parseInt(v, 16))), back = light(dark() ? [23, 31, 46] : [255, 255, 255]);
          if ((Math.max(text, back) + 0.05) / (Math.min(text, back) + 0.05) < 4.5) this.fillStyle = dark() ? "#fff" : "#000";
        }
        fillText.apply(this, args);
        this.fillStyle = color;
      };
      addEventListener("message", event => {
        if (event.source !== parent) return;
        if (event.data?.app === "theme") document.documentElement.dataset.theme = event.data.dark ? "dark" : "light";
        else if (event.data?.app === "bind") {
          Object.assign(globalThis.__bindings, event.data.values);
          effects.forEach(run => run());
        } else return;
        legible("#root *");
      });
      addEventListener("error", event => parent.postMessage({ app: "error", message: event.message }, "*"));
      addEventListener("load", () => {
        legible("#root *");
        const send = () => parent.postMessage({ app: "height", height: document.getElementById("root").getBoundingClientRect().height }, "*");
        new ResizeObserver(send).observe(document.getElementById("root"));
        send();
      });
    }).toString();
    const appHtml = html => `<!doctype html><meta charset="utf-8"><style>:root{--viz-text:#15243a;--viz-muted:#526078;--viz-card:#fff;--viz-series-1:#2449a5;--viz-series-2:#b45309;--viz-series-3:#166534;--viz-series-4:#7e22ce}` +
      `:root[data-theme=dark]{color-scheme:dark;--viz-text:#e7edf8;--viz-muted:#aab7cd;--viz-card:#171f2e;--viz-series-1:#a9c1ff;--viz-series-2:#ffa56b;--viz-series-3:#5fd9bb;--viz-series-4:#d9a6ff}` +
      `body{margin:0;font:16px/1.6 system-ui,"Microsoft JhengHei",sans-serif;color:var(--viz-text)}button{min-height:44px;min-width:44px;font:inherit;cursor:pointer}</style><script>const dark=${dark};const channels=${channels};const light=${light};const over=${over};${backdrop};${undoLegible};${legible};(${appStart})()</` + `script><div id="root">${html}</div>`;
    const bindApp = dom => dom.contentWindow && dom.contentWindow.postMessage({ app: "bind", values: dom.__bind }, "*");
    addEventListener("message", event => {
      const app = event.data?.app && [...document.querySelectorAll("iframe.app")].find(item => item.contentWindow === event.source);
      if (!app) return;
      if (event.data.app === "error") note(event.data.message);
      if (event.data.app === "height" && Number.isFinite(event.data.height)) {
        app.style.height = `${Math.min(Math.ceil(event.data.height), 2000)}px`;
        sendTheme(app);
        bindApp(app);
      }
    });

    const signature = node => node.text !== undefined ? "#text" : `${node.ns || ""}:${node.tag}:${node.class ? node.class.split(" ")[0] : ""}:${node.attrs.type || ""}`;

    function drawMath(dom, math) {
      const key = `${math.block}${math.tex}`;
      if (dom.__math === key) return;
      dom.__math = key;
      const id = ++nextMath;
      maths.set(id, { dom, key });
      parent.postMessage({ widget: "math", id, tex: math.tex, block: math.block }, "*");
    }

    addEventListener("message", event => {
      if (event.source !== parent || event.data?.widget !== "math") return;
      const wanted = maths.get(event.data.id);
      maths.delete(event.data.id);
      if (wanted && wanted.dom.__math === wanted.key) {
        wanted.dom.innerHTML = event.data.html;
        sendHeight();
      }
    });

    // 原頁元件的顏色是照淺色底寫死的。暗色時在寫進畫面這一步依用途換色，元件自己的狀態不受影響
    const dark = () => document.documentElement.dataset.theme === "dark";
    function shade(color, role) {
      let parts;
      const hex = /^#([0-9a-f]{3,8})$/i.exec(color);
      if (hex) {
        const digits = hex[1].length < 6 ? [...hex[1]].map(c => c + c).join("") : hex[1];
        parts = [0, 2, 4, 6].map(i => i < digits.length ? parseInt(digits.slice(i, i + 2), 16) : 255);
      } else if (color === "white" || color === "black") parts = color === "white" ? [255, 255, 255, 255] : [0, 0, 0, 255];
      else {
        const list = color.match(/[\d.]+/g);
        if (!list || list.length < 3) return color;
        parts = [...list.slice(0, 3).map(Number), Math.round(Number(list[3] ?? 1) * 255)];
      }
      const [r, g, b] = parts.map(v => v / 255);
      const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
      let l = (max + min) / 2;
      let sat = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
      const hue = !d ? 0 : 60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4);
      // 字與線條：深的調亮，原本就淺的（色塊上的白字）不動。底色：淺的壓深，深色小圖形調成中間調
      if (role === "text") { if (l >= 0.75) return color; l = Math.max(0.72, 1 - l * 0.6); }
      else if (role === "border") { if (l < 0.6) return color; l = 0.32; sat *= 0.5; }
      // 白與灰白的卡片底換成網站的深色紙色（#171f2e 的色相），不用中性灰
      else if (l > 0.72 && d < 0.08) return `hsl(219 33% ${(13.5 + (1 - l) * 50).toFixed(1)}% / ${(parts[3] / 255).toFixed(3)})`;
      else if (l > 0.72) { l = 0.13 + (1 - l) * 0.5; sat *= 0.6; }
      else if (l < 0.35) l = 0.55;
      else return color;
      return `hsl(${hue.toFixed(0)} ${(sat * 100).toFixed(0)}% ${(l * 100).toFixed(0)}% / ${(parts[3] / 255).toFixed(3)})`;
    }
    const tone = (value, role) => dark() && typeof value === "string"
      ? value.replace(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|\b(?:white|black)\b/gi, color => shade(color, role)) : value;
    const roleOf = (name, tag) => /^(?:color)$/.test(name) || /^(?:fill|stroke)$/.test(name) && /^(?:text|tspan)$/.test(tag) ? "text"
      : name === "stroke" ? "text" : /^border/.test(name) ? "border" : /^(?:background|backgroundColor|fill|stop-color)$/.test(name) ? "back" : null;
    const toned = (values, tag) => Object.fromEntries(Object.entries(values).map(([name, value]) => {
      const role = roleOf(name, tag);
      return [name, role ? tone(value, role) : value];
    }));

    // 寫死的橘、青、藍字和色塊上的白字，有些對比不到 4.5：只把不到的改成黑或白
    const channels = value => (value.match(/[\d.]+/g) || []).map(Number);
    const light = color => color.slice(0, 3).map(v => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
      .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
    const over = (top, under, alpha) => under.map((v, i) => top[i] * alpha + v * (1 - alpha));
    function backdrop(node) {
      const layers = [];
      for (; node; node = node.parentElement) {
        const color = channels(getComputedStyle(node).backgroundColor);
        if (color.length >= 3 && color[3] !== 0) layers.push(color);
        if (color.length === 3) break;
      }
      // 內嵌小程式的框是透明的，底下是外框的紙色
      return layers.reverse().reduce((under, color) => over(color, under, color[3] ?? 1), dark() ? [23, 31, 46] : [255, 255, 255]);
    }
    // 撤銷上次的對比修正。元件自己後來改過顏色的，就留它的新顏色
    function undoLegible(node) {
      if (!node.__fixed) return;
      const { property, own, set } = node.__fixed;
      if (node.style[property] === set) node.style[property] = own;
      delete node.__fixed;
    }
    function legible(selector) {
      for (const node of document.querySelectorAll(selector)) {
        if (![...node.childNodes].some(child => child.nodeType === 3 && child.nodeValue.trim())) continue;
        if (node.closest("math,.math,button:disabled,option")) continue;
        const svg = node.namespaceURI === "http://www.w3.org/2000/svg";
        const property = svg ? "fill" : "color";
        // 先還原上次改的，顏色或主題變了才不會沿用舊答案
        undoLegible(node);
        const text = channels(getComputedStyle(node)[property]);
        if (text.length < 3) continue;
        let under = backdrop(svg ? node.closest("svg").parentElement : node);
        if (svg) {
          const box = node.getBoundingClientRect(), x = box.left + box.width / 2, y = box.top + box.height / 2;
          // 畫在字前面、蓋住字中心的色塊就是它的底色
          for (const shape of node.closest("svg").querySelectorAll("rect,circle,ellipse,polygon,path")) {
            if (shape.closest("defs,marker") || !(shape.compareDocumentPosition(node) & 4)) continue;
            // 用實際填色範圍判斷：斜的岩層外接矩形會蓋到隔壁的字
            const matrix = shape.getScreenCTM();
            if (!matrix || !shape.isPointInFill(new DOMPoint(x, y).matrixTransform(matrix.inverse()))) continue;
            const style = getComputedStyle(shape);
            // 紋理填色讀不出顏色：用紋理裡墊底的那塊
            const ref = /url\("?(#[^")]+)/.exec(style.fill);
            const base = ref && shape.closest("svg").querySelector(`${ref[1]} rect`);
            const color = ref && !base ? [] : channels(base ? getComputedStyle(base).fill : style.fill);
            if (color.length >= 3) under = over(color, under, (color[3] ?? 1) * style.fillOpacity * style.opacity);
          }
        }
        const back = light(under);
        const shown = light(over(text, under, text[3] ?? 1));
        if ((Math.max(shown, back) + 0.05) / (Math.min(shown, back) + 0.05) >= 4.5) continue;
        const own = node.style[property];
        node.style[property] = (back + 0.05) / 0.05 >= 1.05 / (back + 0.05) ? "#000" : "#fff";
        node.__fixed = { property, own, set: node.style[property] };
      }
    }

    // 夜空、暗室這類圖：第一個色塊鋪滿整張圖而且是深色，整張照原色畫
    function darkStage(node) {
      const rect = node.tag === "svg" && node.children.find(child => child.tag === "rect");
      const [, , width, height] = String(rect && node.attrs.viewBox || "").split(/[\s,]+/);
      const hex = rect && /^#(..)(..)(..)$/.exec(rect.attrs.fill);
      return Boolean(hex && width && Number(rect.attrs.width) >= width && Number(rect.attrs.height) >= height &&
        light(hex.slice(1).map(v => parseInt(v, 16))) < 0.05);
    }

    // 只改有變的地方，拖滑桿時焦點才不會掉。keep：在深色底的圖裡，不換色
    function patch(parentNode, nodes, keep = false) {
      const paint = keep ? values => values : toned;
      nodes.forEach((node, i) => {
        let dom = parentNode.childNodes[i];
        const sig = signature(node);
        if (!dom || dom.__sig !== sig) {
          const fresh = node.text !== undefined ? document.createTextNode("") : node.ns ? document.createElementNS("http://www.w3.org/2000/svg", node.tag) : document.createElement(node.tag);
          fresh.__sig = sig;
          if (dom) parentNode.replaceChild(fresh, dom); else parentNode.append(fresh);
          dom = fresh;
        }
        if (node.text !== undefined) {
          if (dom.nodeValue !== node.text) dom.nodeValue = node.text;
          return;
        }
        // 小程式的框高是它自己回報的，重畫不能清掉
        for (const name of dom.getAttributeNames()) if (!(name in node.attrs) && !(node.bind && name === "style")) dom.removeAttribute(name);
        for (const [name, value] of Object.entries(paint(node.attrs, node.tag))) if (dom.getAttribute(name) !== value) dom.setAttribute(name, value);
        if (node.class) dom.setAttribute("class", node.class);
        undoLegible(dom);
        Object.assign(dom.style, paint(node.style || {}, node.tag));
        if (node.on) {
          if (!dom.__on) for (const name of Object.keys(node.on)) dom.addEventListener(name, event => dom.__on[name](event));
          dom.__on = node.on;
        }
        if (node.math) return drawMath(dom, node.math);
        if (node.bind) { dom.__bind = node.bind; bindApp(dom); }
        patch(dom, node.children, keep || darkStage(node));
        for (const [name, value] of Object.entries(node.dom || {})) if (dom[name] !== value) dom[name] = value;
      });
      while (parentNode.childNodes.length > nodes.length) parentNode.lastChild.remove();
    }

    function update() {
      const wanted = new Set(pick || []);
      const all = entries(root, "", []);
      patch(document.getElementById("app"), all.filter(entry => wanted.has(entry.at)).flatMap(entry => expand(entry.value, {}, entry.at)));
      legible("#app *");
    }

    // 本頁切換主題：重畫一次換色，不重新載入框。小程式的框再轉一手
    const sendTheme = target => target.contentWindow && target.contentWindow.postMessage({ app: "theme", dark: dark() }, "*");
    addEventListener("message", event => {
      // 主題沒變就不重畫
      if (event.source !== parent || event.data?.widget !== "theme" || event.data.dark === dark()) return;
      document.documentElement.dataset.theme = event.data.dark ? "dark" : "light";
      // 先告訴小程式新主題，update 送出的資料會讓它用新顏色重畫
      for (const app of document.querySelectorAll("iframe.app")) sendTheme(app);
      update();
    });

    // 產生資料用：每個頂層元素各畫一次，回報文字與用到的控制項
    window.__describe = () => entries(root, "", []).map(entry => {
      const holder = document.createElement("div");
      const nodes = expand(entry.value, {}, entry.at);
      patch(holder, nodes);
      const strings = [];
      const walk = node => {
        if (node.text !== undefined) strings.push(node.text);
        else if (node.math) strings.push(node.math.tex);
        else if (node.tag === "iframe") strings.push(node.attrs.title);
        // 選單先寫目前選到的項目，才對得上教材裡「欄位名稱＋目前值」的靜態文字
        else [...node.children].sort((a, b) => node.tag === "select" ? (b.attrs.value === node.dom.value) - (a.attrs.value === node.dom.value) : 0).forEach(walk);
      };
      nodes.forEach(walk);
      const kinds = [["slider", "input[type=range]"], ["button", "button"], ["checkbox", "input[type=checkbox]"], ["radio", "input[type=radio]"],
        ["input", "input[type=text]"], ["textarea", "textarea"], ["select", "select"], ["figure", "svg"], ["missing", ".missing"], ["table", "table"], ["app", "iframe"]]
        .filter(([, selector]) => holder.querySelector(selector)).map(([kind]) => kind);
      const shapes = holder.querySelectorAll("svg path, svg rect, svg circle, svg ellipse, svg line, svg polygon, svg polyline").length;
      return { at: entry.at, kinds, shapes, text: strings.join(" ") };
    });

    // 畫面外的框不繪製，ResizeObserver 可能不觸發：載入完與公式畫上時各同步量一次
    const measure = () => document.getElementById("app").getBoundingClientRect().height;
    const sendHeight = () => { if (innerWidth) parent.postMessage({ widget: "height", height: measure() }, "*"); };
    // Chrome 把框放在另一個行程，剛載入時寬度可能還是 0：字會擠成一直排，量到的高度是好幾倍，外面就捲到錯的位置。
    // 等有寬度才回報；一直沒有（整頁被藏起來）最多等 2 秒
    const ready = waited => {
      if (!innerWidth && waited < 2000) return setTimeout(ready, 20, waited + 20);
      loaded = true;
      parent.postMessage({ widget: "ready", height: innerWidth ? measure() : 0,
        ok: !report.errors.length && !!document.getElementById("app").childElementCount }, "*");
    };
    addEventListener("load", () => ready(0));
    new ResizeObserver(sendHeight).observe(document.getElementById("app"));
  }

  const css = `html{color-scheme:light;--ink:#15243a;--muted:#526078;--line:#d9e0ea;--paper:#fff;--accent:#2449a5;--on-accent:#fff;--focus:#3a62c8}
html[data-theme=dark]{color-scheme:dark;--ink:#e7edf8;--muted:#aab7cd;--line:#34445d;--paper:#171f2e;--accent:#a9c1ff;--on-accent:#111b30;--focus:#9dbaff}
svg{color:var(--ink)}html[data-theme=dark] svg{fill:currentColor}body{margin:0;font:16px/1.75 system-ui,"Microsoft JhengHei",sans-serif;color:var(--ink);background:var(--paper);overflow-wrap:anywhere}
#app{display:flex;flex-direction:column;gap:12px;padding:12px}
h2,h3,h4{margin:4px 0 0;line-height:1.4}ul,ol{margin:0}hr{border:0;border-top:1px solid var(--line);width:100%}
.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%}th,td{border:1px solid var(--line);padding:6px 10px;text-align:left}
.grid{display:grid;gap:12px;grid-template-columns:repeat(2,minmax(0,1fr))}.grid.c1{grid-template-columns:1fr}.grid.c3{grid-template-columns:repeat(3,minmax(0,1fr))}
.grid.c4{grid-template-columns:repeat(4,minmax(0,1fr))}@media(max-width:520px){.grid.grid{grid-template-columns:1fr}}
.btn{font:inherit;min-height:44px;padding:6px 16px;border-radius:9px;border:1px solid var(--accent);background:var(--accent);color:var(--on-accent);cursor:pointer;align-self:flex-start}
.btn.outline{background:var(--paper);color:var(--accent)}.btn.wide{align-self:stretch}.btn:disabled{opacity:.45;cursor:default}
:focus-visible{outline:3px solid var(--focus);outline-offset:2px}.segmented{display:flex;flex-wrap:wrap;gap:6px}
input[type=range]{width:100%;min-height:44px}select{min-height:44px}.marks{display:flex;justify-content:space-between;gap:8px;font-size:.85em;color:var(--muted)}input[type=text],textarea,select{color:var(--ink);background:var(--paper);font:inherit;padding:8px;border:1px solid var(--line);border-radius:8px;box-sizing:border-box;max-width:100%}
.choice{display:flex;gap:8px;align-items:flex-start;cursor:pointer;padding:8px 0;min-height:44px;box-sizing:border-box}.choice input{width:18px;height:18px;margin-top:5px;flex:none}
.press{font:inherit;color:inherit;background:none;border:0;padding:4px;min-width:24px;min-height:24px;cursor:pointer;text-align:inherit;display:inline-flex;flex-direction:column;align-items:center;justify-content:center}
.missing{border:1px dashed var(--line);color:var(--muted);border-radius:8px;padding:8px;font-size:.9em}.math{overflow-x:auto;overflow-y:hidden}iframe.app{width:100%;border:0;display:block}`;

  const inline = text => text.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--");
  const ownSafe = /^function __dilSafe\(evaluate,failureValue\)\{try\{return evaluate\(\)\}catch\{return failureValue\}\}/;

  function frameHtml(record, pick, theme) {
    return `<!doctype html><html lang="zh-Hant"${theme === "dark" ? ' data-theme="dark"' : ""}><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body><div id="app"></div>
<script>(${inline(frameRuntime.toString())})(${inline(JSON.stringify(pick))});window.__constants=${inline(JSON.stringify(record.constants))};window.__apps=${inline(JSON.stringify(record.apps ?? {}))};</script>
<script>${inline(record.code.replace(ownSafe, ""))}</script></body></html>`;
  }

  const currentTheme = () => global.document.documentElement.dataset.theme;
  const tellTheme = frame => frame.contentWindow?.postMessage({ widget: "theme", dark: currentTheme() === "dark" }, "*");
  if (global.document && global.MutationObserver) {
    new global.MutationObserver(() => global.document.querySelectorAll(".lesson-original-widget iframe").forEach(tellTheme))
      .observe(global.document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  }

  // 框內的 CSP 擋不住框自己換頁；子框能導到哪裡由本頁的 frame-src 決定（srcdoc 不受影響）
  if (global.document) {
    const policy = global.document.createElement("meta");
    policy.httpEquiv = "Content-Security-Policy";
    policy.content = "frame-src 'none'";
    global.document.head.append(policy);
  }

  // original：元件跑不起來時要放回去的原文節點，需要時才產生
  function create(record, slot, original) {
    const figure = document.createElement("figure");
    figure.className = "lesson-original-widget";
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts");
    frame.title = slot.title;
    frame.srcdoc = frameHtml(record, slot.pick, currentTheme());
    figure.append(frame);
    figure.settled = new Promise(resolve => {
      figure.finish = ok => {
        if (figure.dataset.state) return;
        global.clearTimeout(timer);
        figure.dataset.state = ok ? "ready" : "failed";
        // 框已經被換掉（切到別篇、重畫）就不用管：它收不到訊息，逾時不代表元件壞了
        if (!ok && figure.isConnected) {
          console.error("原頁元件沒畫出來", slot.title);
          figure.replaceChildren(...original());
        }
        resolve();
      };
    });
    const timer = global.setTimeout(() => figure.finish(false), 10000);
    return figure;
  }

  // 框只能做四件事：要一段 TeX 的 MathML、回報高度、回報有沒有畫出來、回報用到一半出錯
  global.addEventListener?.("message", event => {
    const data = event.data;
    if (!data || !["math", "height", "ready", "broken"].includes(data.widget)) return;
    const frame = [...global.document.querySelectorAll(".lesson-original-widget iframe")].find(item => item.contentWindow === event.source);
    if (!frame) return;
    if (data.widget === "broken") return frame.closest(".lesson-original-widget").broken?.();
    if (data.widget !== "math") {
      if (Number.isFinite(data.height) && data.height > 0) frame.style.height = `${Math.min(Math.ceil(data.height), 20000)}px`;
      if (data.widget === "ready") {
        tellTheme(frame);
        frame.closest(".lesson-original-widget").finish(data.ok === true);
      }
      return;
    }
    if (typeof data.tex !== "string" || data.tex.length > 4000) return;
    event.source.postMessage({ widget: "math", id: data.id,
      html: global.katex.renderToString(data.tex, { displayMode: data.block === true, output: "mathml", throwOnError: false }) }, "*");
  });

  // 回傳「從第幾段開始插入元件」。位置用段落指紋認；任何一段對不上就整個不插，原文照常顯示
  function plan(record, message, blocks, fingerprint) {
    const slots = new Map();
    if (!record || message.id !== record.messageId) return slots;
    const counts = new Map();
    const keys = blocks.map(block => {
      const print = fingerprint(block.text);
      counts.set(print, (counts.get(print) ?? 0) + 1);
      return `${print}:${counts.get(print)}`;
    });
    for (const slot of record.slots) {
      const index = slot.after === null ? 0 : keys.indexOf(slot.after) + 1;
      if (slot.after !== null && index === 0 || slot.replace.some((key, i) => keys[index + i] !== key)) {
        console.error("原頁元件找不到位置", slot.title);
        continue;
      }
      slots.set(index, slot);
    }
    return slots;
  }

  global.LessonOriginalWidgets = Object.freeze({ frameHtml, create, plan });
})(globalThis);
