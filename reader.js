"use strict";

const $ = id => document.getElementById(id);
const readerAssets = new URL(".", document.currentScript.src);
const library = new Map();
const sourceLabel = { user: "原始提問", assistant: "教材回覆" };
const catalogGroupState = new Map();
const catalogProjects = [];
const courseSubjects = new Map([["數學", "高中數學"], ["英文", "學測英文"], ["自然", "高中自然"], ["物理", "高中物理"], ["化學", "高中化學"], ["生物", "高中生物"], ["地球科學", "高中地球科學"], ["國文", "學測國文"]]);
const conversationIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
let activeId;
let requestedLesson;
let annotationBlock;
let revealedBlock;
let figureUrls = [];

function setupTheme() {
  const storageKey = "lesson-desk-theme";
  const system = window.matchMedia("(prefers-color-scheme: dark)");
  const root = document.documentElement;
  const toggle = $("theme-toggle");
  let preference;
  try {
    const saved = window.localStorage.getItem(storageKey);
    if (saved === "light" || saved === "dark") preference = saved;
  } catch (error) {
    console.warn("無法讀取講義桌主題偏好", error);
  }

  function applyTheme() {
    const theme = preference ?? (system.matches ? "dark" : "light");
    root.dataset.theme = theme;
    toggle.setAttribute("aria-pressed", String(theme === "dark"));
    $("theme-color").content = window.getComputedStyle(root).getPropertyValue("--page").trim();
  }

  toggle.addEventListener("click", () => {
    preference = root.dataset.theme === "dark" ? "light" : "dark";
    applyTheme();
    try {
      window.localStorage.setItem(storageKey, preference);
    } catch (error) {
      console.warn("無法保存講義桌主題偏好", error);
    }
  });
  system.addEventListener("change", applyTheme);
  applyTheme();
  toggle.hidden = false;
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

// 側欄標題：短編號（「1.」「1-4」「一、」）拆成獨立欄，換行時文字對齊在編號後。
// 長前綴（「第 3 題｜」）不拆，免得窄欄再少一截寬度。textContent 與原標題相同。
const navNumber = /^(\d{1,2}(?:-\d{1,2})*\.?\s|[一二三四五六七八九十]+、)(?=\S)/;
const navWords = typeof Intl.Segmenter === "function" ? new Intl.Segmenter("zh-Hant", { granularity: "word" }) : undefined;
// 中文預設逐字可斷；切成詞後只在詞與詞之間放 <wbr>，CSS 用 keep-all 讓詞內不斷。
function navText(text) {
  const node = element("span", undefined, "nav-text");
  if (!navWords) return node.append(text), node;
  for (const { segment, index } of navWords.segment(text)) {
    if (index) node.append(document.createElement("wbr"));
    node.append(segment);
  }
  return node;
}
function navLabel(node, text) {
  const match = text.match(navNumber);
  if (match) node.append(element("span", match[1], match[1].endsWith("、") ? "nav-num is-cjk" : "nav-num"));
  node.append(navText(match ? text.slice(match[1].length) : text));
  return node;
}

function fingerprint(text) {
  let hash = 2166136261;
  for (const char of text) hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
  return (hash >>> 0).toString(36);
}

function messageText(message) {
  const content = message.content ?? message.text;
  if (typeof content === "string") return content;
  const parts = Array.isArray(content) ? content : content?.parts ?? [];
  if (!Array.isArray(parts)) return "";
  return parts.map(part => typeof part === "string" ? part
    : typeof part?.text === "string" ? part.text : "［原始訊息含媒體或附件］").join("\n\n");
}

function exportedMessages(data) {
  if (Array.isArray(data.messages)) return data.messages;
  if (Array.isArray(data.turns)) return data.turns.flatMap(turn => turn?.items ?? []).map(item => ({
    ...item, role: item?.type === "userMessage" ? "user" : item?.type === "agentMessage" ? "assistant" : ""
  }));
  if (!data.mapping || typeof data.mapping !== "object") return [];
  const mapping = data.mapping;
  const path = [];
  const visited = new Set();
  let id = data.current_node;
  if (!Object.hasOwn(mapping, id)) {
    const nodes = Object.entries(mapping);
    id = nodes.reduce((latest, entry) =>
      (entry[1]?.message?.create_time ?? -1) >= (latest?.[1]?.message?.create_time ?? -1) ? entry : latest, null)?.[0];
  }
  while (typeof id === "string" && Object.hasOwn(mapping, id) && !visited.has(id)) {
    visited.add(id);
    const node = mapping[id];
    if (node?.message && !node.message.metadata?.is_visually_hidden_from_conversation) path.push(node.message);
    id = node?.parent;
  }
  return path.reverse();
}

function normalize(data, fileName) {
  if (!data || typeof data !== "object") throw new Error("這個檔案沒有可閱讀的內容。");
  let messages;
  if (typeof data.turn?.assistantMarkdownPrefix === "string") {
    let markdown = data.turn.assistantMarkdownPrefix;
    if (typeof data.turn.visibleTailMarkdown === "string") {
      markdown = markdown.replace(/\n\n已完成\s*\/\s*$/, "") + "\n\n" + data.turn.visibleTailMarkdown;
    }
    messages = [
      { role: "user", text: data.turn.userPrompt, id: data.turn.userMessageId },
      { role: "assistant", text: markdown, id: data.turn.assistantMessageId }
    ].filter(item => typeof item.text === "string" && item.text.trim());
  } else {
    messages = exportedMessages(data).filter(Boolean).map((message, i) => ({
      id: typeof message.id === "string" ? message.id : `message-${i}`,
      role: message.role ?? message.author?.role,
      text: messageText(message)
    })).filter(message => Object.hasOwn(sourceLabel, message.role) && message.text.trim());
  }
  if (!messages.length && typeof data.markdown === "string" && data.markdown.trim()) {
    messages = [{ id: "document", role: "assistant", text: data.markdown }];
  }
  if (!messages.length) throw new Error("這個檔案沒有可閱讀的內容。");
  const firstAnswer = messages.find(message => message.role === "assistant");
  const heading = firstAnswer?.text.match(/^#\s+(.+)$/m)?.[1];
  const title = typeof data.title === "string" && data.title.trim() ? data.title : heading || fileName;
  const id = data.conversationId ?? data.conversation_id ?? data.id;
  const answers = normalizeResponses(data.responses);
  const annotationAliases = normalizeAnnotationAliases(data.annotationAliases);
  const annotationAliasConflicts = normalizeAnnotationAliasConflicts(data.annotationAliasConflicts);
  const annotations = new Map(Object.entries(data.annotations ?? {}).filter(([, entry]) =>
    entry && typeof entry === "object").map(([key, entry]) => [key, {
      note: typeof entry.note === "string" ? entry.note : "",
      guide: typeof entry.guide === "string" ? entry.guide : "",
      side: entry.side === "left" ? "left" : "right"
    }]).filter(([, entry]) => entry.note || entry.guide));
  const leadIns = new Map();
  for (const [key, entry] of Object.entries(data.leadIns ?? {})) {
    if (!entry || typeof entry !== "object") continue;
    const question = typeof entry.question === "string" ? entry.question.trim() : "";
    const hint = typeof entry.hint === "string" ? entry.hint.trim() : "";
    const answer = typeof entry.answer === "string" ? entry.answer.trim() : "";
    if (question || answer) leadIns.set(key, { question, hint, answer });
  }
  return {
    id: typeof id === "string" && id ? id : `local-${fingerprint(title + messages.map(message => message.text).join("\n"))}`,
    title,
    project: typeof data.project === "string" ? data.project : "",
    projectId: typeof data.projectId === "string" ? data.projectId : undefined,
    subject: typeof data.subject === "string" ? data.subject : undefined,
    sourceUrl: typeof data.sourceUrl === "string" && /^https?:\/\//i.test(data.sourceUrl) ? data.sourceUrl : "",
    messages,
    annotationAliases,
    annotationAliasConflicts,
    questions: (Array.isArray(data.questions) ? data.questions : []).map(normalizeQuestion).filter(Boolean),
    annotations,
    leadIns,
    quizGroups: normalizeQuizGroups(data.quizGroups),
    scoreGuide: new Map(Object.entries(data.scoreGuide ?? {}).filter(([, id]) => typeof id === "string")),
    savedAnnotations: new Map(annotations),
    savedAnnotationAliasConflicts: new Set(annotationAliasConflicts),
    savedAnswers: new Map(answers),
    dirty: false,
    answers,
    scroll: 0
  };
}

function normalizeResponses(raw) {
  if (raw === undefined) return new Map();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    console.warn("忽略格式不正確的作答資料");
    return new Map();
  }
  const responses = new Map();
  let invalid = 0;
  for (const [key, values] of Object.entries(raw)) {
    if (!Array.isArray(values) || !values.every(value => typeof value === "string")) {
      invalid++;
      continue;
    }
    if (!values.some(value => value.trim())) continue;
    const numericKey = Number(key);
    responses.set(/^(?:0|[1-9]\d*)$/.test(key) && Number.isSafeInteger(numericKey) ? numericKey : key, values);
  }
  if (invalid) console.warn(`忽略 ${invalid} 筆格式不正確的作答資料`);
  return responses;
}

function parseAnnotationAnchor(key) {
  const match = /^(.+):([0-9a-z]+):([1-9]\d*)$/.exec(key);
  if (!match) return null;
  const occurrence = Number(match[3]);
  if (!Number.isSafeInteger(occurrence)) return null;
  return { messageId: match[1], fingerprint: match[2], occurrence };
}

function normalizeAnnotationAliases(raw) {
  if (raw === undefined) return new Map();
  if (!Array.isArray(raw) || raw.length > 2000) {
    console.warn("忽略格式不正確的註記錨點別名");
    return new Map();
  }
  const candidates = raw.filter(alias => alias && typeof alias.from === "string" && alias.from.length <= 512 &&
    typeof alias.to === "string" && alias.to.length <= 512 && alias.from !== alias.to &&
    Object.hasOwn(sourceLabel, alias.role) && typeof alias.text === "string" && alias.text.trim() && alias.text.length <= 30000)
    // previous：教材改寫前的區塊文字；沒有代表文字沒變、只是位置換了
    .map(alias => ({ from: alias.from, to: alias.to, role: alias.role, text: alias.text,
      ...(typeof alias.previous === "string" && alias.previous.length <= 30000 && { previous: alias.previous }),
      // also：最早版與現行版之間的版本，由舊到新
      ...(Array.isArray(alias.also) && { also: alias.also.slice(-100).filter(step => step &&
        typeof step.from === "string" && step.from.length <= 512 && step.from !== alias.to &&
        typeof step.previous === "string" && step.previous.length <= 30000 &&
        parseAnnotationAnchor(step.from)?.occurrence === 1 && parseAnnotationAnchor(step.from).fingerprint === fingerprint(step.previous))
        .map(step => ({ from: step.from, previous: step.previous })) }) }))
    .filter(alias => {
      const from = parseAnnotationAnchor(alias.from);
      const to = parseAnnotationAnchor(alias.to);
      const print = fingerprint(alias.text);
      return from?.occurrence === 1 && to?.occurrence === 1 &&
        from.fingerprint === fingerprint(alias.previous ?? alias.text) && to.fingerprint === print;
    });
  const fromCounts = new Map();
  const toCounts = new Map();
  const alsoCounts = new Map();
  for (const alias of candidates) {
    fromCounts.set(alias.from, (fromCounts.get(alias.from) ?? 0) + 1);
    for (const { from } of alias.also ?? []) alsoCounts.set(from, (alsoCounts.get(from) ?? 0) + 1);
    toCounts.set(alias.to, (toCounts.get(alias.to) ?? 0) + 1);
  }
  const aliases = new Map();
  let rejected = raw.length - candidates.length;
  for (const alias of candidates) {
    if (fromCounts.get(alias.from) !== 1 || toCounts.get(alias.to) !== 1) {
      rejected++;
      continue;
    }
    // 中間版和別段共用時只捨棄那一個位置，不連累整筆
    if (alias.also) alias.also = alias.also.filter(({ from }) => !fromCounts.has(from) && alsoCounts.get(from) === 1);
    aliases.set(alias.to, alias);
  }
  if (rejected) console.warn(`忽略 ${rejected} 筆格式不正確或有歧義的註記錨點別名`);
  return aliases;
}

function normalizeAnnotationAliasConflicts(raw) {
  if (raw === undefined) return new Set();
  if (!Array.isArray(raw) || raw.length > 2000) {
    console.warn("忽略格式不正確的註記錨點衝突記錄");
    return new Set();
  }
  const conflicts = new Set(raw.filter(key => typeof key === "string" && key.length <= 512 &&
    parseAnnotationAnchor(key)?.occurrence === 1));
  if (conflicts.size !== raw.length) console.warn("忽略格式不正確或不再使用的註記錨點衝突記錄");
  return conflicts;
}

// 題組：資料只提供結構，正解、詳解、引導與參考答案可留空，之後再手動補上。
function normalizeQuizGroups(raw) {
  const text = value => typeof value === "string" ? value.trim() : "";
  return (Array.isArray(raw) ? raw : []).map(group => {
    if (!group || !text(group.start) || !Array.isArray(group.questions)) return null;
    const questions = group.questions.map(question => {
      if (!question || !["choice", "essay", "fill", "reveal"].includes(question.type)) return null;
      // points（配分）、kind（題型，頁尾統計用）只有學測混合題使用
      const mixed = { points: Number.isFinite(question.points) && question.points > 0 ? question.points : 0, kind: text(question.kind) };
      // parts：題幹中穿插文字、填空格（blank）與作答區（area）時使用，依序渲染。
      const parts = (Array.isArray(question.parts) ? question.parts : []).map(part => {
        if (part?.blank) return { blank: { hint: text(part.blank.hint), unit: text(part.blank.unit) } };
        if (part?.area) return { area: { hint: text(part.area.hint) } };
        return text(part?.text) ? { text: text(part.text) } : null;
      }).filter(Boolean);
      if (question.type === "fill") {
        if (!parts.some(part => part.blank)) return null;
        const blanks = parts.filter(part => part.blank).length;
        // 每個空格可接受多個等價答案：answers[i] 為字串或字串陣列，留空表示尚未設定。
        const answers = Array.from({ length: blanks }, (_, i) => {
          const value = Array.isArray(question.answers) ? question.answers[i] : "";
          return (Array.isArray(value) ? value : [value]).map(text).filter(Boolean);
        });
        return { type: "fill", title: text(question.title), prompt: text(question.prompt), options: [], multiple: false,
          answers, parts, explanation: text(question.explanation), guidance: text(question.guidance), hint: text(question.hint),
          trackCompletion: question.trackCompletion === true,
          tolerance: Number.isFinite(question.tolerance) && question.tolerance > 0 ? question.tolerance : 0,
          reference: "", placeholder: "", ...mixed };
      }
      if (!text(question.prompt) && !parts.length) return null;
      const rawAnswers = (Array.isArray(question.answers) ? question.answers : []).map(text).filter(Boolean);
      const options = question.type === "choice" && Array.isArray(question.options)
        ? question.options.filter(option => option && text(option.label) && text(option.value))
          .map(option => {
            let value = text(option.value);
            if (value === "on") {
              const letter = text(option.label).match(/^\s*([A-E])[.．、)）]\s*/)?.[1];
              if (letter) {
                const answer = rawAnswers.find(candidate => candidate.toLowerCase() === letter.toLowerCase());
                value = answer ?? letter;
              }
            }
            return { value, label: text(option.label) };
          }) : [];
      if (question.type === "choice" && !options.length) return null;
      if (question.type === "essay" && !text(question.prompt) && !parts.some(part => part.text)) return null;
      if (question.type === "reveal" && (!text(question.prompt) || !text(question.reference))) return null;
      const answers = rawAnswers.filter(answer => options.some(option => option.value === answer));
      return {
        type: question.type, title: text(question.title), prompt: text(question.prompt), options,
        multiple: question.multiple === true, answers, parts, explanation: text(question.explanation),
        guidance: text(question.guidance), hint: text(question.hint), reference: text(question.reference), placeholder: text(question.placeholder),
        trackCompletion: question.trackCompletion === true, short: question.type === "essay" ? text(question.short) : "",
        // rubric：學生對照參考答案自己勾的給分點；paper：作圖題，畫在紙上，不放作答格
        ...mixed, paper: question.type === "essay" && question.paper === true,
        rubric: question.type !== "essay" ? [] : (Array.isArray(question.rubric) ? question.rubric : [])
          .filter(item => item && text(item.text) && Number.isFinite(item.points) && item.points > 0)
          .map(item => ({ text: text(item.text), points: item.points }))
      };
    }).filter(Boolean);
    // start：被取代範圍的第一個區塊文字；until（選填）：不被取代的第一個區塊開頭，用於沒有分隔線的題組；
    // count（選填）：被取代的區塊總數（含 start），給了就以它為準。
    // lead（選填）：起點之後要照正文顯示、題卡延後出現的區塊數；作答存檔鍵仍跟著 start。
    const count = Number.isInteger(group.count) && group.count > 0 ? group.count : 0;
    const lead = Number.isInteger(group.lead) && group.lead > 0 ? group.lead : 0;
    return questions.length ? { start: text(group.start), until: text(group.until), count, lead,
      scoreFillPerBlank: group.scoreFillPerBlank === true, questions } : null;
  }).filter(Boolean);
}

function normalizeQuestion(question) {
  if (!question || typeof question.prompt !== "string" || !question.prompt.trim()) return null;
  if (!["single-choice", "multiple-choice", "fill-in"].includes(question.type)) return null;
  const options = Array.isArray(question.options) ? question.options.map((option, index) => {
    const label = typeof option === "string" ? option : option?.label;
    if (typeof label !== "string" || !label.trim()) return null;
    const value = typeof option?.value === "string" ? option.value : label.match(/^([A-Z])\.\s/)?.[1] ?? String(index + 1);
    return { label, value };
  }).filter(Boolean).filter((option, index, all) => all.findIndex(item => item.value === option.value) === index) : [];
  if (question.type !== "fill-in" && !options.length) return null;
  const rawAnswers = question.answers ?? question.correctOptions ?? question.visibleCorrectOption;
  const answers = (Array.isArray(rawAnswers) ? rawAnswers : [rawAnswers])
    .filter(answer => typeof answer === "string" || (typeof answer === "number" && Number.isFinite(answer)))
    .map(answer => String(answer).trim()).filter(Boolean);
  const validAnswers = question.type === "fill-in" ? answers : answers.filter(answer => options.some(option => option.value === answer));
  return {
    type: question.type, title: typeof question.title === "string" ? question.title : "", prompt: question.prompt,
    options, answers: validAnswers.length === answers.length &&
      (question.type !== "single-choice" || new Set(validAnswers).size === 1) ? [...new Set(validAnswers)] : [],
    feedback: typeof (question.feedback ?? question.visibleFeedback) === "string" ? question.feedback ?? question.visibleFeedback : "",
    tolerance: typeof question.tolerance === "number" && question.tolerance >= 0 ? question.tolerance : 0
  };
}

function asMath(tex, block = false) {
  const wrapper = element(block ? "div" : "span", undefined, block ? "formula block" : "formula");
  // 匯出殘留的 <escape> 外殼：只留裡面的字，否則整串標籤會顯示在畫面上
  const source = tex.replace(/<escape>([\s\S]*?)<\/escape>/g, "$1").trim();
  // \text{…} 是純文字，整段當一個記號；\mathrm{…} 內仍是數學（H_2O、m/s^2），所以拆開逐一解析。
  const tokens = source.match(/\\(?:begin|end)\{[a-zA-Z*]+\}|\\text\{[^{}]*\}|\\[a-zA-Z]+|\\.|[^\s]/gu) ?? [];
  const symbols = { "\\Delta": "Δ", "\\theta": "θ", "\\alpha": "α", "\\beta": "β", "\\pi": "π",
    "\\cdot": "·", "\\times": "×", "\\pm": "±", "\\ge": "≥", "\\le": "≤", "\\approx": "≈",
    "\\neq": "≠", "\\circ": "°", "\\infty": "∞", "\\parallel": "∥", "\\perp": "⊥",
    "\\lvert": "|", "\\rvert": "|", "\\vert": "|", "\\|": "‖", "\\Vert": "‖",
    "\\lVert": "‖", "\\rVert": "‖", "\\{": "{", "\\}": "}", "\\rightarrow": "→" };
  const spaces = { "\\,": ".17em", "\\;": ".28em", "\\:": ".22em", "\\ ": ".25em",
    "\\!": "0", "\\quad": "1em", "\\qquad": "2em" };
  let position = 0;
  let upright = false;
  const math = (tag, text) => {
    const node = document.createElementNS("http://www.w3.org/1998/Math/MathML", tag);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const wrap = (tag, ...children) => {
    const node = math(tag);
    node.append(...children);
    return node;
  };
  function group(depth = 0, stop = () => false) {
    if (depth > 25) throw new Error("TeX nesting exceeded");
    const row = math("mrow");
    while (position < tokens.length && tokens[position] !== "}" && !stop(tokens[position])) {
      let base;
      if (/^\d$/.test(tokens[position])) {
        let number = tokens[position++];
        while (/^\d$/.test(tokens[position] ?? "") ||
          (tokens[position] === "." && /^\d$/.test(tokens[position + 1] ?? ""))) number += tokens[position++];
        base = math("mn", number);
      } else base = atom(depth);
      let sub;
      let sup;
      // P' 的撇號是上標（′），之後的 _A 才是下標，與 TeX 一致。
      let primes = 0;
      while (tokens[position] === "'") { position++; primes++; }
      if (primes) sup = math("mo", "′".repeat(primes));
      while (tokens[position] === "_" || tokens[position] === "^") {
        const marker = tokens[position++];
        const value = atom(depth);
        if (marker === "_") sub = value;
        else sup = value;
      }
      if (sub && sup) base = wrap("msubsup", base, sub, sup);
      else if (sub) base = wrap("msub", base, sub);
      else if (sup) base = wrap("msup", base, sup);
      row.append(base);
    }
    return row;
  }
  function operator(symbol, stretchy = false) {
    const node = math("mo", symbol);
    node.setAttribute("stretchy", String(stretchy));
    return node;
  }
  function environment(name, depth) {
    if (!["aligned", "align", "align*", "gathered", "cases"].includes(name)) {
      throw new Error("Unsupported TeX environment");
    }
    const closing = "\\end{" + name + "}";
    const boundary = token => token === "&" || token === "\\\\" || token === closing;
    const table = math("mtable");
    table.classList.add("math-lines", "math-" + name.replace("*", ""));
    if (name.startsWith("align")) table.setAttribute("columnalign", "right left");
    else if (name === "cases") table.setAttribute("columnalign", "left left");
    let row = math("mtr");
    for (;;) {
      row.append(wrap("mtd", group(depth + 1, boundary)));
      const next = tokens[position++];
      if (next === "&") continue;
      if (next === closing) {
        if (row.children.length > 1 || row.children[0].textContent || !table.children.length) table.append(row);
        break;
      }
      if (next !== "\\\\") throw new Error("Unclosed TeX environment");
      // \\[3pt]：換行後的列距參數，不是內容。
      const close = tokens[position] === "[" ? tokens.indexOf("]", position) : -1;
      if (close > 0 && /^-?[\d.]+(?:pt|em|ex|mm|cm|in|bp)$/.test(tokens.slice(position + 1, close).join(""))) position = close + 1;
      table.append(row);
      row = math("mtr");
    }
    return name === "cases" ? wrap("mrow", operator("{", true), table) : table;
  }
  function atom(depth) {
    if (depth > 25) throw new Error("TeX nesting exceeded");
    const token = tokens[position++];
    if (token?.startsWith("\\begin{")) return environment(token.slice(7, -1), depth);
    const literal = token?.match(/^\\text\{([^{}]*)\}$/);
    if (literal) return math("mtext", literal[1]);
    if (token === "{") {
      const row = group(depth + 1);
      if (tokens[position++] !== "}") throw new Error("Unclosed TeX group");
      return row;
    }
    if (token === "\\frac" || token === "\\dfrac" || token === "\\tfrac") {
      return wrap("mfrac", atom(depth + 1), atom(depth + 1));
    }
    if (token === "\\sqrt") {
      if (tokens[position] !== "[") return wrap("msqrt", atom(depth + 1));
      // \sqrt[n]{x}：方括號裡是根指數，MathML 的 mroot 先放被開方數、再放指數。
      position++;
      const index = group(depth + 1, closing => closing === "]");
      if (tokens[position++] !== "]") throw new Error("Unclosed root index");
      return wrap("mroot", atom(depth + 1), index);
    }
    if (token === "\\mathrm") {
      if (tokens[position++] !== "{") throw new Error("Expected TeX group after \\mathrm");
      const outer = upright;
      upright = true;
      try {
        const row = group(depth + 1);
        if (tokens[position++] !== "}") throw new Error("Unclosed TeX group");
        return row;
      } finally {
        upright = outer;
      }
    }
    if (["\\vec", "\\overrightarrow", "\\bar", "\\overline", "\\hat"].includes(token)) {
      const isBar = token === "\\bar" || token === "\\overline";
      const accent = token === "\\hat" ? "ˆ" : isBar ? "¯" : "→";
      const mark = wrap("mover", atom(depth + 1), operator(accent, token === "\\overline" || token === "\\overrightarrow"));
      mark.setAttribute("accent", "true");
      return mark;
    }
    if (token === "\\boxed") {
      const box = wrap("mrow", atom(depth + 1));
      box.classList.add("math-box");
      return box;
    }
    if (token === "\\text") {
      if (tokens[position++] !== "{") throw new Error("Expected TeX text group");
      const text = [];
      while (position < tokens.length && tokens[position] !== "}") text.push(tokens[position++]);
      if (tokens[position++] !== "}") throw new Error("Unclosed TeX text group");
      return math("mtext", text.join(""));
    }
    if (token === "\\left" || token === "\\right" || token === "\\middle") {
      const delimiter = tokens[position++];
      if (delimiter === ".") return math("mspace");
      if (Object.hasOwn(symbols, delimiter) || /^[()[\]|]$/.test(delimiter)) return operator(symbols[delimiter] ?? delimiter, true);
      throw new Error("Unsupported TeX delimiter");
    }
    if (Object.hasOwn(spaces, token)) {
      const space = math("mspace");
      space.setAttribute("width", spaces[token]);
      return space;
    }
    if (/^\\(?:sin|cos|tan|log|ln|lim|exp)$/.test(token)) return math("mi", token.slice(1));
    if (Object.hasOwn(symbols, token)) return operator(symbols[token]);
    if (!token || token.startsWith("\\") || "{}_^&".includes(token)) throw new Error("Unsupported TeX token: " + (token ?? "(end)"));
    if (/^[0-9]/.test(token)) return math("mn", token);
    if (/^[a-zA-Z]$/.test(token)) {
      const letter = math("mi", token);
      if (upright) letter.setAttribute("mathvariant", "normal");
      return letter;
    }
    return operator(token === "-" ? "−" : token);
  }
  try {
    const root = wrap("math", group());
    if (position !== tokens.length) throw new Error("Unexpected TeX closing token");
    root.setAttribute("display", block ? "block" : "inline");
    wrapper.append(root);
    wrapper.classList.add("typeset");
  } catch (error) {
    wrapper.replaceChildren();
    wrapper.classList.remove("typeset");
    LessonMarkdown.renderWithKatex(wrapper, source, block, error);
  }
  return wrapper;
}

// 行內 \[…\]：含 TeX 指令或運算符才是公式，否則（[Ar]、[A]、[↑↓]）只是被跳脫的方括號。
const bracketMath = /\\[a-zA-Z]|[\^_=<>+]|\d\s*[-*/]\s*\d|\([^)]*\)\s*\(/;

function inline(parent, raw) {
  if (typeof LessonMarkdown === "undefined") return legacyInline(parent, raw);
  return LessonMarkdown.render(parent, raw, { inline: true, renderMath: appendMarkdownMath });
}

function appendMarkdownMath(parent, raw, display) {
  if (raw.startsWith("$$")) parent.append(asMath(raw.slice(2, -2), true));
  else if (raw.startsWith("\\[")) parent.append(asMath(raw.slice(2, -2), display));
  else if (raw.startsWith("\\(")) parent.append(asMath(raw.slice(2, -2)));
  else legacyInline(parent, raw);
}

function legacyInline(parent, raw) {
  // 匯出時殘留的引用標記與輸入元件說明，都不是教材內容。
  const text = raw.replace(/\uE200cite\uE202[^\uE201]*\uE201/g, "")
    .replace(LessonMarkdown.entityMark, LessonMarkdown.entityName)
    .replace(/（無法取得目前的值。）/g, "").replace(/\s*\\?\(目前的選取項目無法使用。\)/g, "");
  const pattern = /\\\(([^\\()\n]{1,40})\)|\\\(([\s\S]+?)\\\)|\\\[([^\n]+?)\\\]|(?<![\\$])\$([^$\n]+)\$(?!\$)|\*\*([^*]+)\*\*|`([^`\n]+)`|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|\\([.\\*#|$])/g;
  let end = 0;
  for (const match of text.matchAll(pattern)) {
    parent.append(text.slice(end, match.index));
    if (match[1]) parent.append(`(${match[1]})`);
    else if (match[3]) parent.append(bracketMath.test(match[3]) ? asMath(match[3]) : `[${match[3].trim()}]`);
    else if (match[2] || match[4]) parent.append(asMath(match[2] ?? match[4]));
    else if (match[5]) {
      const strong = element("strong");
      legacyInline(strong, match[5]);
      parent.append(strong);
    } else if (match[6]) parent.append(element("code", match[6]));
    else if (match[7]) {
      const link = element("a", match[7]);
      link.href = match[8];
      parent.append(link);
    } else parent.append(match[9]);
    end = match.index + match[0].length;
  }
  parent.append(text.slice(end));
  return parent;
}

// ChatGPT 匯出的圖表元件：私用區字元包住的 JSON（開頭 U+E200 + genui + U+E202）。
const chartMarker = String.fromCharCode(0xE200) + "genui" + String.fromCharCode(0xE202);

function markdownBlocks(raw) {
  const lines = raw.replace(/\r\n?/g, "\n").split("\n");
  const blocks = [];
  const special = /^(?:#{1,6}\s|```|~~~|\\\[|\$\$|(?:[-*+]|\d+[.)])\s|>\s?|\|)/;
  const sectionBoundary = /^(?:[一二三四五六七八九十百]+、|第[一二三四五六七八九十]+部分[｜|：:]|本章(?:最後|最重要|公式|完成)|完成本章)/;
  for (let index = 0; index < lines.length;) {
    const startLine = index;
    const firstBlock = blocks.length;
    const line = lines[index++].trim();
    if (!line.trim()) continue;
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    const fence = line.match(/^(`{3,}|~{3,})\s*(\S*)/);
    const list = line.match(/^([-*+]|\d+[.)])\s+(.*)/);
    if (heading) blocks.push({ kind: "heading", level: heading[1].length, text: heading[2] });
    else if (fence) {
      const content = [];
      while (index < lines.length && !lines[index].startsWith(fence[1])) content.push(lines[index++]);
      if (index < lines.length) index++;
      blocks.push({ kind: "code", language: fence[2].toLowerCase(), text: content.join("\n") });
    } else if (line.startsWith("\\[") || line.startsWith("$$")) {
      const closing = line.startsWith("$$") ? "$$" : "\\]";
      const parts = [line.slice(2)];
      let end = index;
      while (!parts.at(-1).includes(closing) && end < lines.length &&
        !/^#{1,6}\s/.test(lines[end].trim())) parts.push(lines[end++]);
      const last = parts.at(-1);
      const closeAt = last.indexOf(closing);
      if (closeAt < 0) {
        blocks.push({ kind: "paragraph", text: line });
      } else {
        const trailingText = last.slice(closeAt + closing.length).trim();
        parts[parts.length - 1] = last.slice(0, closeAt);
        blocks.push({ kind: "math", text: parts.join("\n") });
        if (trailingText) blocks.push({ kind: "paragraph", text: trailingText, trailingMathText: true });
        index = end;
      }
    } else if (line.startsWith(chartMarker)) blocks.push({ kind: "chart", text: line });
    else if (/^([-*_])(?:\s*\1){2,}$/.test(line)) blocks.push({ kind: "rule", text: line });
    else if (line.startsWith("|") && /^\s*\|?\s*:?-{3,}/.test(lines[index] ?? "")) {
      const rows = [line];
      index++;
      while (lines[index]?.startsWith("|")) rows.push(lines[index++]);
      blocks.push({ kind: "table", rows, text: rows.join("\n") });
    } else if (list) {
      const items = [list[2]];
      const ordered = /^\d/.test(list[1]);
      const matcher = ordered ? /^\s*\d+[.)]\s+(.*)/ : /^\s*[-*+]\s+(.*)/;
      let next;
      while ((next = lines[index]?.match(matcher))) {
        items.push(next[1]);
        index++;
      }
      blocks.push({ kind: "list", items, ordered, text: items.join("\n") });
    } else if (line.startsWith(">")) {
      const quotes = [line.replace(/^>\s?/, "")];
      while (lines[index]?.startsWith(">")) quotes.push(lines[index++].replace(/^>\s?/, ""));
      blocks.push({ kind: "quote", text: quotes.join("\n") });
    } else {
      let text = line;
      while (lines[index]?.trim() && !special.test(lines[index].trimStart()) &&
        !sectionBoundary.test(lines[index].trimStart()) &&
        !lines[index].trimStart().startsWith(chartMarker) &&
        !/^([-*_])(?:\s*\1){2,}$/.test(lines[index].trim())) text += "\n" + lines[index++];
      blocks.push({ kind: "paragraph", text });
    }
    for (const block of blocks.slice(firstBlock)) {
      block.startLine = block.kind === "paragraph" && blocks.length - firstBlock > 1 ? index - 1 : startLine;
      block.endLine = index;
    }
  }
  return blocks;
}

function startsQuizGroupUntil(block, until) {
  const text = typeof block?.text === "string" ? block.text.trim() : "";
  const target = typeof until === "string" ? until.trim() : "";
  if (!text || !target) return false;
  const unnumberedTarget = target.replace(/^\d+[.)]\s*/, "");
  return text.startsWith(target) || unnumberedTarget !== target && text.startsWith(unnumberedTarget);
}

function quizGroupStopIndex(blocks, start, group) {
  if (group.count) return Math.min(blocks.length, start + group.count);
  const boundary = blocks.findIndex((block, index) => index > start && group.until &&
    startsQuizGroupUntil(block, group.until));
  if (group.questions.length === 1) {
    const submit = blocks.findIndex((block, index) => index > start &&
      /(?:提交(?:多選)?答案|確認答案|檢查答案|查看答案並解析)/.test(block.text ?? ""));
    if (submit > start && (boundary < 0 || submit < boundary)) return submit + 1;
  }
  return boundary < 0 ? blocks.length : boundary;
}

const chapterExerciseHeading = /(?:章末|本章).*(?:習題|試題|練習|測驗|題組)|(?:綜合|總複習)(?:習題|試題|練習|測驗|題組)/;

// lead 只在題卡仍落在本組範圍內、那一段不是卡片標記、中間沒有別組起點時有效；否則題卡照舊放在起點
function quizLead(blocks, start, group, quizGroups) {
  const at = start + (group.lead ?? 0);
  const usable = at > start && at < quizGroupEndIndex(blocks, start, group) && !/^lesson-card/.test(blocks[at].language ?? "")
    && !blocks.slice(start + 1, at + 1).some(block => quizGroups.some(item => item.start === block.text.trim()));
  return usable ? group.lead : 0;
}

function quizGroupEndIndex(blocks, start, group) {
  const stop = quizGroupStopIndex(blocks, start, group);
  if (group.count) return stop;
  let next = start + 1;
  while (next < stop && blocks[next].kind !== "rule" &&
      !(blocks[next].kind === "heading" && (chapterExerciseHeading.test(blocks[next].text) || blocks[next].level < blocks[start].level)) &&
      !(group.until && startsQuizGroupUntil(blocks[next], group.until))) next++;
  return next;
}

function ensureEssayAnswerArea(question) {
  if (question.type !== "essay") return question.parts;
  const parts = question.parts.some(part => part.text)
    ? question.parts
    : [...(question.prompt ? [{ text: question.prompt }] : []), ...question.parts];
  if (parts.some(part => part.area)) return parts;
  return [...parts, { area: { hint: question.placeholder || "在這裡寫下你的作答" } }];
}

function tableCells(row) {
  const text = row.replace(/^\||(?<!\\)\|\s*$/g, "");
  const cells = [];
  let start = 0;
  for (const match of text.matchAll(/\\\([\s\S]*?\\\)|(?<!\\)\$[^$\n]+\$|\\\||\|/g)) {
    if (match[0] !== "|") continue;
    cells.push(text.slice(start, match.index).trim());
    start = match.index + 1;
  }
  cells.push(text.slice(start).trim());
  return cells;
}

// ---- 圖表：匯出檔內的圖表元件只留下 JSON，這裡用 SVG 重畫（折線、散佈、長條）。----
function svgNode(tag, attributes = {}, text) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  if (text !== undefined) node.textContent = text;
  return node;
}

// 刻度取 1、2、5 × 10^n，讓座標軸上的數字好讀。
function chartTicks(low, high, target = 6) {
  const rough = (high > low ? high - low : 1) / target;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map(multiple => multiple * power).find(candidate => candidate >= rough * (1 - 1e-9));
  const ticks = [];
  for (let n = Math.ceil(low / step - 1e-9); n * step <= high + step * 1e-9; n++) ticks.push(+(n * step).toPrecision(12));
  return { ticks, step };
}

function chartDomain(low, high, fixedLow, fixedHigh) {
  if (!(high > low)) high = low + 1;
  const { step } = chartTicks(low, high);
  if (!fixedLow) low = Math.floor(low / step + 1e-9) * step;
  if (!fixedHigh) high = Math.ceil(high / step - 1e-9) * step;
  return { low, high, ticks: chartTicks(low, high).ticks };
}

const chartNumber = value => String(+value.toPrecision(10)).replace("-", "−");
const chartDataNumber = value => String(value).replace("-", "−");

function chartMarkerShape(index, x, y, r) {
  const n = value => +value.toFixed(2);
  switch (index % 4) {
    case 0: return svgNode("circle", { cx: n(x), cy: n(y), r });
    case 1: return svgNode("rect", { x: n(x - r), y: n(y - r), width: 2 * r, height: 2 * r });
    case 2: return svgNode("path", { d: `M${n(x)} ${n(y - r * 1.3)}L${n(x + r * 1.3)} ${n(y)}L${n(x)} ${n(y + r * 1.3)}L${n(x - r * 1.3)} ${n(y)}Z` });
    default: return svgNode("path", { d: `M${n(x)} ${n(y - r * 1.25)}L${n(x + r * 1.15)} ${n(y + r)}L${n(x - r * 1.15)} ${n(y + r)}Z` });
  }
}

function chartSpec(text) {
  const raw = text.trim();
  if (!raw.startsWith(chartMarker) || raw.charCodeAt(raw.length - 1) !== 0xE201) throw new Error("圖表標記不完整");
  const content = JSON.parse(raw.slice(chartMarker.length, -1))?.charts_widget_v2?.content;
  if (!content || !["line", "scatter", "bar"].includes(content.chartType) || typeof content.xKey !== "string" ||
      !Array.isArray(content.series) || !content.series.length || !Array.isArray(content.data) || !content.data.length) {
    throw new Error("不支援的圖表資料");
  }
  return content;
}

function chartFigure(text) {
  const figure = element("figure", undefined, "chart");
  try {
    drawChart(figure, chartSpec(text));
  } catch (error) {
    console.warn("無法繪製圖表", error.message);
    figure.replaceChildren(element("figcaption", "這張圖表的資料無法顯示。"));
  }
  return figure;
}

function chartPngBlob(svg, figure) {
  const width = svg.viewBox.baseVal.width;
  const height = svg.viewBox.baseVal.height;
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) {
    return Promise.reject(new Error("圖表尺寸無效"));
  }

  const clone = svg.cloneNode(true);
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("width", String(width));
  clone.setAttribute("height", String(height));
  clone.removeAttribute("hidden");
  clone.style.setProperty("display", "block");
  const background = getComputedStyle(figure).backgroundColor;

  const sourceNodes = [svg, ...svg.querySelectorAll("*")];
  const targetNodes = [clone, ...clone.querySelectorAll("*")];
  const styleProperties = ["fill", "stroke", "stroke-width", "stroke-dasharray", "stroke-linecap", "stroke-linejoin",
    "font-family", "font-size", "font-weight", "font-style", "text-anchor", "opacity", "fill-opacity", "stroke-opacity"];
  sourceNodes.forEach((source, index) => {
    const style = getComputedStyle(source);
    for (const property of styleProperties) {
      const value = style.getPropertyValue(property);
      if (value) targetNodes[index].style.setProperty(property, value);
    }
    if (index > 0 && source.hasAttribute("hidden")) targetNodes[index].style.setProperty("display", "none");
  });
  const backdrop = svgNode("rect", { x: 0, y: 0, width, height, fill: background });
  clone.insertBefore(backdrop, clone.firstChild);

  const source = new Blob([new XMLSerializer().serializeToString(clone)], { type: "image/svg+xml;charset=utf-8" });
  const sourceUrl = URL.createObjectURL(source);
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      try {
        const output = document.createElement("canvas");
        output.width = width;
        output.height = height;
        const context = output.getContext("2d");
        if (!context) throw new Error("無法建立圖像畫布");
        context.drawImage(image, 0, 0, width, height);
        output.toBlob(blob => {
          URL.revokeObjectURL(sourceUrl);
          if (blob) resolve(blob);
          else reject(new Error("瀏覽器無法產生 PNG"));
        }, "image/png");
      } catch (error) {
        URL.revokeObjectURL(sourceUrl);
        reject(error);
      }
    };
    image.onerror = () => {
      URL.revokeObjectURL(sourceUrl);
      reject(new Error("無法讀取圖表影像"));
    };
    image.src = sourceUrl;
  });
}

function chartTableText(table) {
  return [...table.rows].map(row => [...row.cells].map(cell => cell.textContent.trim()).join("\t")).join("\n");
}

function svgNeedsDarkSurface(source) {
  const root = source.match(/<svg\b[^>]*>/i)?.[0] ?? "";
  if (!root || !/\bcurrentColor\b/i.test(source)) return false;
  const style = root.match(/\bstyle\s*=\s*(["'])(.*?)\1/i)?.[2] ?? "";
  const color = style.match(/\bcolor\s*:\s*rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/i);
  if (!color) return false;
  const luminance = color.slice(1).map(value => {
    const channel = Number(value) / 255;
    return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
  }).reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0);
  return 1.05 / (luminance + .05) < 4.5;
}

function drawChart(figure, spec) {
  const kind = spec.chartType;
  const meta = spec.meta ?? {};
  const rows = spec.data.filter(row => row && typeof row === "object");
  const series = spec.series.filter(item => item && typeof item.dataKey === "string")
    .map(item => ({ key: item.dataKey, label: String(item.label ?? item.dataKey) }));
  const suffix = typeof spec.valueSuffix === "string" ? spec.valueSuffix : "";
  const xLabel = typeof spec.xAxisLabel === "string" ? spec.xAxisLabel : "";
  const yLabel = typeof spec.yAxisLabel === "string" ? spec.yAxisLabel : "";
  const number = (row, key) => typeof row[key] === "number" || (typeof row[key] === "string" && row[key].trim()) ? Number(row[key]) : NaN;
  const xs = rows.map(row => row[spec.xKey]);
  const numericX = kind !== "bar" && spec.xAxisScale !== "category" && xs.every(x => x !== "" && x !== null && Number.isFinite(Number(x)));
  const ys = series.flatMap(item => rows.map(row => number(row, item.key))).filter(Number.isFinite);
  if (!rows.length || !series.length || !ys.length) throw new Error("沒有可繪製的數值");

  const width = 520, height = 330;
  const margin = { top: 16, right: 22, bottom: xLabel ? 62 : 42, left: yLabel ? 76 : 56 };
  const plot = { x: margin.left, y: margin.top, w: width - margin.left - margin.right, h: height - margin.top - margin.bottom };
  const yRange = { low: Math.min(...ys), high: Math.max(...ys) };
  if (kind === "bar") { yRange.low = Math.min(yRange.low, 0); yRange.high = Math.max(yRange.high, 0); }
  // 指定的界線蓋不住資料時改用自動範圍，否則長條與點會畫到座標軸外
  const fixedLow = typeof spec.yAxisMin === "number" && spec.yAxisMin <= Math.min(...ys);
  const fixedHigh = typeof spec.yAxisMax === "number" && spec.yAxisMax >= Math.max(...ys);
  if (fixedLow) yRange.low = spec.yAxisMin;
  if (fixedHigh) yRange.high = spec.yAxisMax;
  const yAxis = chartDomain(yRange.low, yRange.high, fixedLow, fixedHigh);
  const xValues = numericX ? xs.map(Number) : [];
  const xAxis = numericX ? chartDomain(Math.min(...xValues), Math.max(...xValues), false, false) : undefined;
  const px = numericX ? (index => plot.x + (xValues[index] - xAxis.low) / (xAxis.high - xAxis.low) * plot.w)
    : (index => plot.x + (index + .5) / rows.length * plot.w);
  const py = value => plot.y + plot.h - (value - yAxis.low) / (yAxis.high - yAxis.low) * plot.h;
  const n = value => +value.toFixed(2);

  const canvas = svgNode("svg", { viewBox: `0 0 ${width} ${height}`, role: "img" });
  canvas.classList.add("chart-plot");
  const title = meta.title || series.map(item => item.label).join("、");
  canvas.setAttribute("aria-label", [title, meta.description].filter(Boolean).join("：") || "圖表");
  canvas.append(svgNode("title", {}, title));
  const grid = svgNode("g", { class: "chart-grid" });
  const labels = svgNode("g", { class: "chart-labels" });
  for (const tick of yAxis.ticks) {
    const y = n(py(tick));
    grid.append(svgNode("line", { x1: plot.x, x2: plot.x + plot.w, y1: y, y2: y, class: tick === 0 ? "chart-axis" : "" }));
    labels.append(svgNode("text", { x: plot.x - 8, y: n(y + 4.5), "text-anchor": "end" }, chartNumber(tick)));
  }
  if (numericX) {
    for (const tick of xAxis.ticks) {
      const x = n(plot.x + (tick - xAxis.low) / (xAxis.high - xAxis.low) * plot.w);
      grid.append(svgNode("line", { x1: x, x2: x, y1: plot.y, y2: plot.y + plot.h, class: tick === 0 ? "chart-axis" : "" }));
      labels.append(svgNode("text", { x, y: plot.y + plot.h + 19, "text-anchor": "middle" }, chartNumber(tick)));
    }
  } else {
    const crowded = Math.max(...xs.map(x => String(x).length)) * 13 * rows.length > plot.w;
    rows.forEach((row, index) => labels.append(svgNode("text", {
      x: n(px(index)), y: plot.y + plot.h + 19, "text-anchor": "middle", class: crowded ? "small" : ""
    }, String(xs[index]))));
  }
  grid.append(svgNode("line", { x1: plot.x, x2: plot.x, y1: plot.y, y2: plot.y + plot.h, class: "chart-axis" }),
    svgNode("line", { x1: plot.x, x2: plot.x + plot.w, y1: plot.y + plot.h, y2: plot.y + plot.h, class: "chart-axis" }));
  if (xLabel) labels.append(svgNode("text", { x: plot.x + plot.w / 2, y: height - 10, "text-anchor": "middle", class: "chart-title" }, xLabel));
  if (yLabel) {
    labels.append(svgNode("text", {
      transform: `translate(16 ${n(plot.y + plot.h / 2)}) rotate(-90)`, "text-anchor": "middle", class: "chart-title"
    }, yLabel));
  }
  canvas.append(grid);

  const marks = svgNode("g", { class: "chart-marks" });
  const describe = (item, index, value) => `${item.label}｜${String(xs[index])}：${chartDataNumber(value)}${suffix}`;
  series.forEach((item, seriesIndex) => {
    const colour = `s${seriesIndex % 4}`;
    const seriesMarks = svgNode("g", { class: `chart-series ${colour}` });
    if (kind === "bar") {
      const band = plot.w / rows.length;
      const group = band * .68;
      const bar = group / series.length;
      const base = py(Math.min(Math.max(0, yAxis.low), yAxis.high));
      rows.forEach((row, index) => {
        const value = number(row, item.key);
        if (!Number.isFinite(value)) return;
        const top = py(value);
        const rect = svgNode("rect", {
          x: n(px(index) - group / 2 + seriesIndex * bar), y: n(Math.min(top, base)), width: n(bar - 2),
          height: n(Math.max(1, Math.abs(base - top))), class: "chart-bar"
        });
        rect.append(svgNode("title", {}, describe(item, index, value)));
        seriesMarks.append(rect);
        seriesMarks.append(svgNode("text", {
          x: n(px(index) - group / 2 + seriesIndex * bar + (bar - 2) / 2), y: n(value >= 0 ? top - 5 : top + 14),
          "text-anchor": "middle", class: "chart-value"
        }, chartNumber(value) + suffix));
      });
      marks.append(seriesMarks);
      return;
    }
    if (kind === "line") {
      let path = "";
      let pen = false;
      rows.forEach((row, index) => {
        const value = number(row, item.key);
        if (!Number.isFinite(value)) { pen = false; return; }
        path += `${pen ? "L" : "M"}${n(px(index))} ${n(py(value))}`;
        pen = true;
      });
      if (path) seriesMarks.append(svgNode("path", { d: path, class: "chart-line" }));
    }
    rows.forEach((row, index) => {
      const value = number(row, item.key);
      if (!Number.isFinite(value) || (kind === "line" && rows.length > 24)) return;
      const dot = chartMarkerShape(seriesIndex, px(index), py(value), kind === "scatter" ? 5 : 3.4);
      dot.setAttribute("class", "chart-dot");
      dot.append(svgNode("title", {}, describe(item, index, value)));
      seriesMarks.append(dot);
    });
    marks.append(seriesMarks);
  });
  canvas.append(marks, labels);

  const caption = element("figcaption");
  if (meta.title) caption.append(element("strong", meta.title, "chart-name"));
  if (meta.description) caption.append(element("span", meta.description, "chart-description"));
  if (caption.childNodes.length) figure.append(caption);
  figure.dataset.mode = "chart";

  const status = element("span", undefined, "chart-status");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  const viewToggle = element("button", "以表格形式查看", "chart-view-toggle");
  viewToggle.type = "button";
  const download = element("button", "下載為圖像", "chart-download");
  download.type = "button";
  const toolbar = element("div", undefined, "chart-toolbar");
  toolbar.append(viewToggle, download, status);
  figure.append(toolbar, canvas);

  const legend = element("ul", undefined, "chart-legend");
  series.forEach((item, seriesIndex) => {
    const key = svgNode("svg", { viewBox: "0 0 26 14", width: 26, height: 14, "aria-hidden": "true", class: `chart-key s${seriesIndex % 4}` });
    if (kind === "bar") key.append(svgNode("rect", { x: 6, y: 2, width: 14, height: 10, class: "chart-bar" }));
    else {
      if (kind === "line") key.append(svgNode("path", { d: "M1 7H25", class: "chart-line" }));
      const dot = chartMarkerShape(seriesIndex, 13, 7, 3.6);
      dot.setAttribute("class", "chart-dot");
      key.append(dot);
    }
    const entry = element("li");
    const toggle = element("button", undefined, "chart-series-toggle");
    toggle.type = "button";
    toggle.setAttribute("aria-pressed", "true");
    toggle.setAttribute("aria-label", `${item.label} 系列`);
    toggle.append(key, element("span", item.label));
    const marksForSeries = marks.children[seriesIndex];
    toggle.addEventListener("click", () => {
      const visible = toggle.getAttribute("aria-pressed") !== "true";
      toggle.setAttribute("aria-pressed", String(visible));
      marksForSeries.toggleAttribute("hidden", !visible);
    });
    entry.append(toggle);
    legend.append(entry);
  });
  figure.append(legend);
  if (meta.footer) figure.append(element("p", meta.footer, "chart-footer"));

  const details = element("details", undefined, "chart-data");
  details.append(element("summary", "查看資料表"));
  const copy = element("button", "複製資料表", "chart-copy");
  copy.type = "button";
  details.append(copy);
  const table = element("table");
  const head = table.createTHead().insertRow();
  for (const text of [xLabel || "x", ...series.map(item => item.label)]) head.append(element("th", text));
  const body = table.createTBody();
  rows.forEach((row, index) => {
    const line = body.insertRow();
    line.insertCell().textContent = String(xs[index]);
    for (const item of series) {
      const value = number(row, item.key);
      line.insertCell().textContent = Number.isFinite(value) ? chartDataNumber(value) + suffix : "—";
    }
  });
  const wrap = element("div", undefined, "table-wrap");
  wrap.append(table);
  details.append(wrap);
  figure.append(details);

  const setMode = mode => {
    const tableMode = mode === "table";
    figure.dataset.mode = tableMode ? "table" : "chart";
    canvas.toggleAttribute("hidden", tableMode);
    legend.hidden = tableMode;
    details.open = tableMode;
    viewToggle.textContent = tableMode ? "以圖表形式查看" : "以表格形式查看";
  };
  viewToggle.addEventListener("click", () => setMode(figure.dataset.mode === "chart" ? "table" : "chart"));
  download.addEventListener("click", async () => {
    download.disabled = true;
    status.textContent = "正在產生圖片…";
    try {
      const image = await chartPngBlob(canvas, figure);
      const url = URL.createObjectURL(image);
      const link = element("a");
      const safeTitle = String(meta.title || `chart-${kind}`).replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").trim().slice(0, 80) || `chart-${kind}`;
      link.href = url;
      link.download = `${safeTitle}.png`;
      link.hidden = true;
      document.body.append(link);
      try {
        link.click();
      } finally {
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      status.textContent = "圖表圖片已下載。";
    } catch (error) {
      console.warn("無法下載圖表影像", error);
      status.textContent = "圖表下載失敗，請再試一次。";
    } finally {
      download.disabled = false;
    }
  });
  copy.addEventListener("click", async () => {
    try {
      if (typeof navigator.clipboard?.writeText !== "function") {
        status.textContent = "這個瀏覽器不支援複製，請改用表格檢視。";
        return;
      }
      await navigator.clipboard.writeText(chartTableText(table));
      status.textContent = "圖表資料表已複製。";
    } catch (error) {
      console.warn("無法複製圖表資料表", error);
      status.textContent = "資料表複製失敗，請再試一次。";
    }
  });
}

function markdownPresentation(raw, blocks, isBoundary) {
  return typeof LessonMarkdown === "undefined" ? new Map() : LessonMarkdown.plan(raw, blocks,
    block => block.trailingMathText || isBoundary?.(block));
}

function appendMarkdown(parent, raw, fragment = false) {
  const blocks = markdownBlocks(raw);
  const presentation = markdownPresentation(raw, blocks);
  if (fragment && blocks.length === 1 && blocks[0].kind === "paragraph") {
    return LessonMarkdown.render(parent, raw, { fragment: true, renderMath: appendMarkdownMath });
  }
  for (const [index, block] of blocks.entries()) {
    const display = presentation.get(index);
    if (!display?.continuation) parent.append(blockElement(block, display));
  }
  return parent;
}

function svgImageSource(source) {
  return source.replace(/^(\s*<svg\b[^>]*)(>)/i, (tag, opening, close) =>
    /\bxmlns\s*=/.test(opening) ? tag : `${opening} xmlns="http://www.w3.org/2000/svg"${close}`);
}

function blockElement(block, display) {
  if (display?.source && !(block.kind === "rule" && /^[-*_\s]+$/.test(display.source))) {
    const container = element("div");
    LessonMarkdown.render(container, display.source, { renderMath: appendMarkdownMath, references: display.references });
    if (container.childElementCount === 1 && container.textContent.trim() === container.firstElementChild.textContent.trim()) {
      return container.firstElementChild;
    }
    if (!container.childElementCount && !container.textContent.trim()) container.hidden = true;
    return container;
  }
  if (block.kind === "chart") return chartFigure(block.text);
  if (block.kind === "heading") return inline(element(`h${Math.max(2, block.level)}`), block.text);
  if (block.kind === "math") return asMath(block.text, true);
  if (block.kind === "rule") return element("hr");
  if (block.kind === "code") {
    if (block.language === "lesson-image") {
      const figure = element("figure");
      try {
        const { src, alt } = JSON.parse(block.text);
        if (typeof src !== "string" || !/^course-media\/[a-f0-9-]{36}\/\d+\.(?:jpg|png|webp|gif)$/i.test(src) ||
            typeof alt !== "string" || !alt.trim()) throw new Error("教材圖片格式不符");
        const image = element("img");
        image.alt = alt;
        image.loading = "lazy";
        image.addEventListener("error", () => figure.replaceChildren(element("figcaption", `無法載入圖片：${alt}`)));
        image.src = new URL(src, readerAssets).href;
        figure.append(image);
      } catch (error) {
        console.warn("無法讀取教材圖片", error.message);
        figure.append(element("figcaption", "無法讀取教材圖片。"));
      }
      return figure;
    }
    if (block.language === "svg" && /^\s*<svg[\s>]/i.test(block.text)) {
      const interactiveTriangle = globalThis.LessonVisualization?.renderInteractiveTriangle(block.text);
      if (interactiveTriangle) return interactiveTriangle;
      const figure = element("figure");
      const image = element("img");
      image.alt = "教材插圖";
      image.loading = "lazy";
      if (svgNeedsDarkSurface(block.text)) image.classList.add("diagram-dark-surface");
      image.src = URL.createObjectURL(new Blob([svgImageSource(block.text)], { type: "image/svg+xml" }));
      figureUrls.push(image.src);
      figure.append(image);
      return figure;
    }
    const pre = element("pre");
    pre.append(element("code", block.text));
    return pre;
  }
  if (block.kind === "table") {
    const wrap = element("div", undefined, "table-wrap");
    const table = element("table");
    const head = table.createTHead();
    const body = table.createTBody();
    block.rows.forEach((row, index) => {
      const tr = (index === 0 ? head : body).insertRow();
      tableCells(row).forEach(value => {
        const cell = element(index === 0 ? "th" : "td");
        if (!index) cell.scope = "col";
        tr.append(inline(cell, value.trim()));
      });
    });
    wrap.append(table);
    return wrap;
  }
  if (block.kind === "list") {
    const list = element(block.ordered ? "ol" : "ul");
    for (const item of block.items) list.append(inline(element("li"), item));
    return list;
  }
  return inline(element(block.kind === "quote" ? "blockquote" : "p"), block.text);
}

function judge(question, values) {
  if (!values.length) return { text: "請先作答。", state: "incorrect" };
  if (!question.answers.length) return { text: "已記下作答。這題沒有提供正解。", state: "" };
  let correct;
  if (question.type === "fill-in") {
    const normalize = value => value.normalize("NFKC").trim().toLocaleLowerCase("zh-TW").replace(/−/g, "-");
    const input = normalize(values[0]);
    const numeric = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/i;
    correct = question.answers.some(answer => {
      const expected = normalize(answer);
      return input === expected || (numeric.test(input) && numeric.test(expected)
        && Number.isFinite(Number(input)) && Number.isFinite(Number(expected))
        && Math.abs(Number(input) - Number(expected)) <= question.tolerance);
    });
  } else {
    correct = values.length === question.answers.length && values.every(value => question.answers.includes(value));
  }
  return correct ? { text: ["答對了。", question.feedback].filter(Boolean).join(" "), state: "correct" }
    : { text: "答案還不完全正確，可以再試一次。", state: "incorrect" };
}

function quiz(question, doc, key) {
  const form = element("form", undefined, "quiz");
  form.noValidate = true;
  const fieldset = element("fieldset");
  const promptBlocks = markdownBlocks(question.prompt);
  if (promptBlocks.length === 1 && promptBlocks[0].kind === "paragraph" && !question.prompt.includes("\n")) {
    fieldset.append(inline(element("legend"), question.prompt));
  } else {
    fieldset.append(element("legend", question.title || "作答"));
    appendMarkdown(fieldset, question.prompt);
  }
  doc.answerable?.add(key);
  const remembered = doc.answers.get(key);
  const feedback = element("div", undefined, "quiz-status");
  feedback.setAttribute("role", "status");
  const show = result => {
    feedback.textContent = "";
    if (result.state === "correct" && question.feedback) {
      feedback.append(element("p", "答對了。"));
      appendMarkdown(feedback, question.feedback);
    } else inline(feedback, result.text);
    feedback.className = ["quiz-status", result.state].filter(Boolean).join(" ");
  };
  if (question.type === "fill-in") {
    const label = element("label", "填入答案");
    const input = element("input");
    input.name = "answer";
    input.type = "text";
    input.autocomplete = "off";
    input.value = remembered?.[0] ?? "";
    label.append(input);
    fieldset.append(label);
  } else {
    for (const option of question.options) {
      const label = element("label", undefined, "option");
      const input = element("input");
      input.type = question.type === "multiple-choice" ? "checkbox" : "radio";
      input.name = "answer";
      input.value = option.value;
      input.checked = remembered?.includes(option.value) ?? false;
      label.append(input, appendMarkdown(element("div"), option.label, true));
      fieldset.append(label);
    }
  }
  const submit = element("button", question.answers.length ? "檢查答案" : "記下作答", "primary");
  submit.type = "submit";
  form.append(fieldset, submit, feedback);
  const answered = () => new FormData(form).getAll("answer").map(value => value.trim()).filter(Boolean);
  const edited = () => {
    updateAnswer(doc, key, answered());
    feedback.textContent = "";
    feedback.className = "quiz-status";
  };
  form.addEventListener("input", edited);
  form.addEventListener("change", edited);
  form.addEventListener("submit", event => {
    event.preventDefault();
    const values = answered();
    updateAnswer(doc, key, values);
    if (!values.length) fieldset.querySelector("input")?.focus();
    show(judge(question, values));
  });
  return form;
}

function renderAnnotation(view, annotation) {
  for (const bubble of view.bubbles) bubble.remove();
  view.bubbles = [];
  // 觸控裝置顯示文字標籤（reader.css 的 pointer: coarse），電腦只顯示圖示
  view.trigger.replaceChildren(annotation ? "✎" : "＋", element("span", "註解", "annotation-trigger-label"));
  const action = annotation ? "編輯段落註解" : "加入段落註解";
  view.trigger.title = action;
  view.trigger.setAttribute("aria-label", `${action}：${view.preview}`);
  const text = annotationText(annotation);
  if (!text) {
    // 只為了顯示註解才露出的段落，最後一則註解刪掉就收起來
    const row = view.content.parentElement;
    if (row?.isConnected && view.content.querySelector("[data-only-with-note]")) row.remove();
    return;
  }
  const details = element("details", undefined, "annotation-copy annotation-note");
  details.open = true;
  details.append(element("summary", "我的註解"), appendMarkdown(element("div"), text));
  const edit = element("button", "編輯註解", "note-edit");
  edit.type = "button";
  edit.addEventListener("click", () => editAnnotation(view, edit));
  details.append(edit);
  view.content.insertAdjacentElement("afterend", details);
  view.bubbles.push(details);
}

// 舊存檔可能另有「引導問題」：不再分欄，併在註解前面顯示，編輯後存成一則註解
function annotationText(annotation) {
  return [annotation?.guide, annotation?.note].filter(Boolean).join("\n\n");
}

function leadInDisclosure(label, text, className) {
  const details = element("details", undefined, className);
  details.append(element("summary", label), appendMarkdown(element("div"), text));
  return details;
}

function renderLeadIn(row, { question, hint, answer }) {
  if (question) {
    const bubble = element("section", undefined, "annotation-copy is-guide lead-in");
    bubble.setAttribute("aria-label", "前導題");
    bubble.append(element("p", "前導題", "lead-in-label"), appendMarkdown(element("div"), question));
    if (hint) bubble.append(leadInDisclosure("查看提示", hint, "lead-in-hint"));
    row.prepend(bubble);
  }
  if (answer) row.append(leadInDisclosure("查看前導題解答", answer, "annotation-copy lead-in-answer"));
}

// 短答不判對錯，只提醒看得準的寫法；詞性由題目給。意思寫得對不對，由學生自己和參考答案比。
function answerTips(value, wordClass) {
  const written = value.trim();
  if (!written) return [];
  if (!/\p{Script=Han}/u.test(written)) return ["用中文寫寫看，才知道自己是不是真的懂。"];
  const meanings = written.split(/[、，,；;／/\n]/).map(item => item.replace(/[\s。.!！?？「」]+$/u, "")).filter(Boolean);
  if (wordClass === "形容詞" && meanings.some(item => !item.endsWith("的"))) return ["這個字在句子裡是形容詞，中文意思通常會加「的」。"];
  if (wordClass === "動詞" && meanings.some(item => item.endsWith("的"))) return ["這個字在句子裡是動詞，中文意思通常不加「的」。"];
  return [];
}

function feedbackPanel(state, title, text) {
  const box = element("div", undefined, "annotation-copy lead-in-answer quiz-feedback");
  box.append(element("p", title, ["quiz-feedback-title", state].filter(Boolean).join(" ")));
  if (text) box.append(appendMarkdown(element("div"), text));
  return box;
}

// 題組外觀沿用前導題卡片；整組一次提交，不記住作答，重新整理即重來。
// 填空比對：去空白、全形轉半形、忽略大小寫；數值題可指定絕對誤差。
function normalizeFill(value) {
  const plain = String(value).replace(/[！-～]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[\s,，]/g, "").replace(/[−–—]/g, "-").toLowerCase();
  return plain;
}
function fillMatches(value, accepted, tolerance) {
  const got = normalizeFill(value);
  if (!got) return false;
  const gotNumber = Number(got);
  return accepted.some(answer => {
    const want = normalizeFill(answer);
    if (got === want) return true;
    const wantNumber = Number(want);
    if (!Number.isFinite(gotNumber) || !Number.isFinite(wantNumber)) return false;
    const difference = Math.abs(gotNumber - wantNumber);
    if (!tolerance) return difference === 0;
    const roundingError = Number.EPSILON * Math.max(1, Math.abs(gotNumber), Math.abs(wantNumber));
    return difference <= tolerance + roundingError;
  });
}

// 依配分算一題的得分。多選題照大考中心：n 個選項錯 k 個得 (n−2k)/n，最低 0 分，全部沒選也是 0 分。
// 說明、計算、作圖題的分數是學生對照給分點自己勾的（ticked 是勾到的項次）。
function earnedPoints(question, values, ticked = []) {
  if (question.type === "essay") {
    return question.rubric.reduce((sum, item, index) => sum + (ticked.includes(String(index)) ? item.points : 0), 0);
  }
  if (question.type === "fill") {
    return question.points * values.filter((value, index) => fillMatches(value, question.answers[index], question.tolerance)).length / question.answers.length;
  }
  if (!values.length) return 0;
  const wrong = question.options.filter(option => values.includes(option.value) !== question.answers.includes(option.value)).length;
  if (!question.multiple) return wrong ? 0 : question.points;
  return Math.max(0, question.points * (question.options.length - 2 * wrong) / question.options.length);
}
const pointText = value => String(+value.toFixed(1));

// 給分點：寫到的才勾，勾選結果和作答一起保存
function rubricList(question, name, doc, key, onChange) {
  const field = element("fieldset", undefined, "quiz-rubric");
  field.append(element("legend", "對照給分點，寫到的才勾"));
  const ticked = new Set(doc.answers.get(key) ?? []);
  question.rubric.forEach((item, index) => {
    const row = element("label", undefined, "option");
    const input = element("input");
    input.type = "checkbox";
    input.checked = ticked.has(String(index));
    input.setAttribute("aria-label", `${name} 給分點 ${index + 1}`);
    input.addEventListener("change", () => {
      if (input.checked) ticked.add(String(index)); else ticked.delete(String(index));
      updateAnswer(doc, key, [...ticked]);
      onChange();
    });
    row.append(input, appendMarkdown(element("div"), `${item.text}（${pointText(item.points)} 分）`, true));
    field.append(row);
  });
  return field;
}

// 頁尾的各題型得分：只算已送出的題組，得分比例最低的題型排在最前面
function scoreSummary(doc) {
  const totals = new Map();
  for (const { gradedKey, questions } of doc.scored) {
    if (!doc.answers.has(gradedKey)) continue;
    for (const { question, key } of questions) {
      const total = totals.get(question.kind) ?? { got: 0, full: 0 };
      total.got += earnedPoints(question, doc.answers.get(key) ?? [], doc.answers.get(`${key}:rubric`));
      total.full += question.points;
      totals.set(question.kind, total);
    }
  }
  return [...totals].filter(([kind]) => kind).sort(([, a], [, b]) => a.got / a.full - b.got / b.full);
}

// 八個必修章節後面的「怎麼考成混合題」，資料在 exam-notes.js。
// 放在 #body 外面：匯入教材的正文、註解和原頁比對都不受影響
function renderExamNote(doc, headings) {
  const section = $("exam-note");
  const note = window.lessonExamNotes?.[doc?.id];
  section.replaceChildren();
  section.hidden = !note;
  if (!note) return;
  const title = element("h2", "這一章怎麼考成混合題");
  title.id = "exam-note-title";
  headings.push({ id: title.id, text: title.textContent, level: 2 });
  section.append(title, element("p", "考過的題組："));
  appendMarkdown(section, note.seen);
  section.append(element("h3", `示範：${note.title}`));
  appendMarkdown(section, note.scene);
  const card = element("div", undefined, "annotation-copy is-guide lead-in quiz-group");
  card.append(element("p", "先自己想一次，再看作法。不計分。", "lead-in-label"));
  for (const step of note.steps) {
    const item = element("section", undefined, "quiz-item");
    item.append(element("h4", step.title));
    appendMarkdown(item, step.prompt);
    const answer = element("details", undefined, "annotation-copy lead-in-answer quiz-feedback");
    answer.append(element("summary", "作法與答案"));
    appendMarkdown(answer, `**作法：** ${step.method}\n\n**答案：** ${step.answer}\n\n**給分點：**\n\n${step.rubric.map(text => `- ${text}`).join("\n")}`);
    item.append(answer);
    card.append(item);
  }
  section.append(card);
}

function renderScoreSummary(doc) {
  const section = $("score-summary");
  if (!section) return;
  const rows = scoreSummary(doc);
  section.hidden = !rows.length;
  section.replaceChildren();
  if (!rows.length) return;
  const link = kind => {
    const lesson = library.get(doc.scoreGuide.get(kind));
    return lesson ? `[${lesson.title}](#lesson=${lesson.id})` : "";
  };
  section.append(element("h2", "各題型得分"));
  appendMarkdown(section, ["| 題型 | 得分 | 對應的方法 |", "|---|---|---|",
    ...rows.map(([kind, { got, full }]) => `| ${kind} | ${pointText(got)} / ${pointText(full)} | ${link(kind)} |`)].join("\n"));
}

// 題組答案留在教材作答資料，隨「下載我的筆記與作答」一起匯出。
// intro：單題題組緊接在已列入習題的題名之後時，沿用那個題名，不再加「第 1 題」
function quizGroup(group, doc, anchorKey, exercises, intro) {
  const kinds = new Set(group.questions.map(question => question.type));
  const short = group.questions.every(question => question.short);
  const label = short ? "短答題" : kinds.size > 1 || kinds.has("reveal") ? "題組" : kinds.has("essay") ? "申論題" : kinds.has("fill") ? "填空題" : "選擇題";
  const pointed = group.questions.some(question => question.points);
  const gradedKey = `graded:${anchorKey}`;
  const form = element("form", undefined, "annotation-copy is-guide lead-in quiz-group");
  form.noValidate = true;
  form.setAttribute("aria-label", label);
  form.append(element("p", label, "lead-in-label"));
  const items = group.questions.map((question, index) => {
    const responseKey = `group:${anchorKey}:${index}`;
    const remembered = doc.answers.get(responseKey) ?? [];
    const item = element("section", undefined, "quiz-item");
    const titleText = inline(element("span"), question.title || `第 ${index + 1} 題`).textContent;
    item.dataset.title = titleText;
    const title = intro ? undefined : inline(element("h3"), question.title || `第 ${index + 1} 題`);
    if (title) {
      title.id = `exercise-item-${exercises.length + 1}`;
      exercises.push({ id: title.id, text: titleText, untitled: !question.title });
      item.append(title);
    }
    const name = intro?.text ?? titleText;
    let field;
    const inputs = [];
    const label = `${name} 作答`;
    const prompt = element("div", undefined, "quiz-prompt");
    const hint = question.hint ? element("details", undefined, "annotation-copy quiz-hint") : null;
    if (hint) hint.append(element("summary", "查看提示"),
      appendMarkdown(element("div", undefined, "quiz-prompt"), question.hint));
    if (question.type === "reveal") {
      item.append(appendMarkdown(prompt, question.prompt));
      if (hint) item.append(hint);
      const answer = element("details", undefined, "annotation-copy lead-in-answer quiz-feedback");
      answer.append(element("summary", "查看答案與解析"),
        appendMarkdown(element("div", undefined, "quiz-prompt"), question.reference));
      item.append(answer);
      form.append(item);
      return null;
    }
    doc.answerable?.add(responseKey);
    const parts = question.paper ? [] : ensureEssayAnswerArea(question);
    if (question.paper) {
      appendMarkdown(prompt, question.prompt);
      item.append(prompt);
      field = prompt;
    } else if (parts.length) {
      // 題幹的已知條件只寫在 prompt、版面裡沒有時，要先畫出來
      const squash = text => text.replace(/\s+/g, "");
      if (question.prompt && !squash(parts.map(part => part.text ?? "").join("")).includes(squash(question.prompt))) {
        appendMarkdown(prompt, question.prompt);
      }
      // 文字、填空格與作答區依原順序穿插
      let blank = 0;
      let areaNumber = 0;
      const areaCount = parts.filter(part => part.area).length;
      for (const part of parts) {
        if (part.text) appendMarkdown(prompt, part.text);
        else if (part.blank) {
          const row = element("p", undefined, "quiz-blank");
          const input = element("input");
          input.type = "text";
          input.autocomplete = "off";
          input.placeholder = part.blank.hint || "填入答案";
          input.value = remembered[inputs.length] ?? "";
          input.setAttribute("aria-label", `${label}（第 ${++blank} 格）`);
          inputs.push(input);
          row.append(input);
          if (part.blank.unit) row.append(inline(element("span"), part.blank.unit));
          prompt.append(row);
        } else if (part.area) {
          const area = element("textarea");
          area.rows = question.short ? 1 : 5;
          area.classList.toggle("quiz-short", Boolean(question.short));
          area.placeholder = part.area.hint || "在這裡寫下你的作答";
          area.value = remembered[inputs.length] ?? "";
          area.setAttribute("aria-label", areaCount > 1 ? `${label}（第 ${++areaNumber} 小題）` : label);
          inputs.push(area);
          prompt.append(area);
        }
      }
      item.append(prompt);
      field = prompt;
    } else {
      appendMarkdown(prompt, question.prompt);
      item.append(prompt);
      if (question.type === "essay") {
        field = element("textarea");
        field.rows = 6;
        field.value = remembered[0] ?? "";
        field.setAttribute("aria-label", label);
        field.placeholder = question.placeholder || "在這裡寫下你的作答";
        inputs.push(field);
        item.append(field);
      } else {
        field = element("fieldset");
        field.setAttribute("aria-labelledby", title?.id ?? intro.id);
        // 歷屆試題只填代號，選項排成一列
        if (pointed && question.options.every(option => option.label.length === 1)) field.className = "quiz-codes";
        for (const option of question.options) {
          const row = element("label", undefined, "option");
          const input = element("input");
          input.type = question.multiple ? "checkbox" : "radio";
          input.name = `answer-${index}`;
          input.value = option.value;
          input.checked = remembered.includes(option.value);
          row.append(input, appendMarkdown(element("div"), option.label, true));
          field.append(row);
        }
        item.append(field);
      }
    }
    if (hint) item.append(hint);
    if (question.type === "essay" && question.trackCompletion) {
      const completionKey = `${responseKey}:completed`;
      const completion = element("label", undefined, "option quiz-completion");
      const checkbox = element("input");
      checkbox.type = "checkbox";
      checkbox.checked = (doc.answers.get(completionKey) ?? []).includes("done");
      checkbox.setAttribute("aria-label", `${name} 已完成`);
      checkbox.addEventListener("change", () => updateAnswer(doc, completionKey, checkbox.checked ? ["done"] : []));
      completion.append(checkbox, element("span", "已完成"));
      item.append(completion);
    }
    if (question.type === "essay" && question.guidance) {
      const guided = element("details", undefined, "annotation-copy quiz-hint quiz-guidance");
      guided.append(element("summary", "開始這題的引導式解題"),
        appendMarkdown(element("div", undefined, "quiz-prompt"), question.guidance));
      item.append(guided);
    }
    const slot = element("div", undefined, "quiz-slot");
    slot.setAttribute("aria-live", "polite");
    item.append(slot);
    form.append(item);
    return { question, field, inputs, slot, responseKey, node: item };
  }).filter(Boolean);
  if (!items.length) return form;
  const submit = element("button", short ? "看參考答案" : "提交", "primary");
  submit.type = "submit";
  const responseValues = ({ question, field, inputs }) => question.type === "choice"
    ? [...field.querySelectorAll("input:checked")].map(input => input.value) : inputs.map(input => input.value);
  const hasResponse = item => responseValues(item).some(value => value.trim());
  const syncSubmitState = () => {
    for (const item of items) updateAnswer(doc, item.responseKey, responseValues(item));
    submit.disabled = !items.some(item => item.question.paper || hasResponse(item));
  };
  syncSubmitState();
  const score = element("p", undefined, "quiz-score");
  score.setAttribute("role", "status");
  if (pointed) doc.scored?.push({ gradedKey, questions: items.map(({ question, responseKey }) => ({ question, key: responseKey })) });
  const showPoints = () => {
    const got = items.reduce((sum, item) => sum + earnedPoints(item.question, responseValues(item), doc.answers.get(`${item.responseKey}:rubric`)), 0);
    const full = items.reduce((sum, { question }) => sum + question.points, 0);
    score.textContent = `本組得分：${pointText(got)} / ${pointText(full)} 分`;
    renderScoreSummary(doc);
  };
  if (pointed && doc.answers.has(gradedKey)) showPoints();
  const actions = element("div", undefined, "quiz-actions");
  actions.append(submit, score);
  form.append(actions);
  // 改了答案，該題舊的判分與本組得分就不再成立
  const edited = event => {
    syncSubmitState();
    if (event.target.closest(".quiz-completion")) return;
    if (event.target.closest(".quiz-rubric")) return;
    items.find(item => item.node.contains(event.target))?.slot.replaceChildren();
    score.textContent = "";
    if (pointed) {
      updateAnswer(doc, gradedKey, []);
      renderScoreSummary(doc);
    }
  };
  form.addEventListener("input", edited);
  form.addEventListener("change", edited);
  form.addEventListener("submit", event => {
    event.preventDefault();
    syncSubmitState();
    let graded = 0, correct = 0, keyed = 0;
    if (pointed) updateAnswer(doc, gradedKey, ["done"]);
    for (const { question, field, inputs, slot, responseKey, node } of items) {
      let panel;
      if (question.rubric?.length) {
        panel = element("details", undefined, "annotation-copy lead-in-answer quiz-feedback");
        panel.append(element("summary", "參考答案與給分點"),
          appendMarkdown(element("div", undefined, "quiz-prompt"), [question.reference, question.explanation].filter(Boolean).join("\n\n")),
          rubricList(question, node.dataset.title, doc, `${responseKey}:rubric`, showPoints));
        // 還沒寫就先收著，免得只想對前面幾題時看到答案
        panel.open = inputs.some(input => input.value.trim());
      } else if (question.type === "essay") {
        if (inputs.some(input => input.value.trim())) {
          if (question.reference) {
            panel = element("details", undefined, "annotation-copy lead-in-answer quiz-feedback");
            panel.append(element("summary", "參考答案"),
              appendMarkdown(element("div", undefined, "quiz-prompt"), [question.reference, question.short && question.explanation].filter(Boolean).join("\n\n")));
            panel.open = Boolean(question.short);
          } else panel = feedbackPanel("", "這題沒有參考答案。");
        }
      } else if (question.type === "fill") {
        if (!question.answers.some(accepted => !accepted.length)) keyed += group.scoreFillPerBlank ? inputs.length : 1;
        const filled = inputs.filter(input => input.value.trim()).length;
        if (!filled) panel = feedbackPanel("", "尚未作答。");
        else if (question.answers.some(accepted => !accepted.length)) panel = feedbackPanel("", "已送出。這題沒有提供正解，無法判分。");
        else {
          const matches = inputs.filter((input, i) => fillMatches(input.value, question.answers[i], question.tolerance)).length;
          const right = matches === inputs.length;
          graded += group.scoreFillPerBlank ? filled : 1;
          correct += group.scoreFillPerBlank ? matches : Number(right);
          panel = right ? feedbackPanel("correct", "答對了", question.explanation)
            : pointed ? feedbackPanel("incorrect", `正解：${question.parts.filter(part => part.blank)
              .map((part, i) => [question.answers[i][0], part.blank.unit].filter(Boolean).join(" ")).join("、")}`, question.explanation)
            : feedbackPanel("incorrect", group.scoreFillPerBlank ? `答對 ${matches} / ${inputs.length} 格` : "再想一想",
              question.guidance || "答案還不完全正確，可以修改後重新提交。");
        }
      } else {
        if (question.answers.length) keyed++;
        const values = [...field.querySelectorAll("input:checked")].map(input => input.value);
        if (!values.length) panel = feedbackPanel("", "尚未作答。");
        else if (!question.answers.length) panel = feedbackPanel("", "已送出。這題沒有提供正解，無法判分。");
        else {
          graded++;
          const right = values.length === question.answers.length && values.every(value => question.answers.includes(value));
          if (right) correct++;
          panel = right ? feedbackPanel("correct", "答對了", question.explanation)
            // 混合題照改考卷的方式：送出就給正解，頁尾的得分才反映第一次的作答
            : pointed ? feedbackPanel("incorrect", `正解：${question.answers.join("")}，這題得 ${pointText(earnedPoints(question, values))} 分`, question.explanation)
            : feedbackPanel("incorrect", "再想一想", question.guidance || "答案還不完全正確，可以修改後重新提交。");
        }
      }
      const tips = question.short ? answerTips(inputs[0].value, question.short) : [];
      slot.replaceChildren(...tips.map(tip => feedbackPanel("", tip)), ...(panel ? [panel] : []));
    }
    if (pointed) showPoints();
    else score.textContent = graded ? `本組得分：${correct} / ${keyed}` : keyed ? "尚未作答。" : "";
  });
  return form;
}

function annotatableBlock(node, block, key, annotation) {
  const row = element("div", undefined, "reading-block");
  const content = element("div", undefined, "block-content");
  const trigger = element("button", undefined, "annotation-trigger");
  trigger.type = "button";
  trigger.setAttribute("aria-haspopup", "dialog");
  const text = node.tagName === "FIGURE" ? "教材插圖" : block.text;
  const preview = text.replace(/\s+/g, " ").trim().slice(0, 48) || "此段落";
  const view = { key, text, preview, content, trigger, bubbles: [] };
  trigger.addEventListener("click", () => editAnnotation(view, trigger));
  content.append(node, trigger);
  row.append(content);
  renderAnnotation(view, annotation);
  return row;
}

const exerciseName = /^(?:第\s*[0-9０-９一二三四五六七八九十百]+\s*[題题]|(?:習題|理解檢查|自我檢核|練習題|練習|測驗|question|exercise|problem|quiz)\s*[#＃]?\s*[0-9０-９一二三四五六七八九十百]+)/i;
const exerciseSection = /(?:習題|練習題|理解檢查|自我檢核|測驗|exercises|practice questions)/i;

const widgetLostButton = /^\[(?:確認答案|檢查答案|查看答案與解析|確認答案並繼續)[^\]]*\]$/;
const widgetSubmit = /^\[(?:提交|送出|批改|顯示全部|查看)[^\]]*\]$/;
const widgetButton = /^\[(?:重設|重新|上一題|下一題|檢查|確認)[^\]]*\]$/;
const widgetProgress = /(?:已作答|已填寫|已提交|已檢查|題正確|作答進度|已完成作答|已完成檢查)/;
// 單行、沒有題目轉成互動卡片時才會殘留的 UI 文字；回傳 "lost"（選項遺失的選擇題按鈕）、"set"（整組題目的提交鈕）、"chrome"（其他）或空字串
function widgetLeftover(source) {
  const text = source.replace(/\s*[（(]無法取得目前的值。[)）]/g, "").trim();
  if (text.includes("\n")) return "";
  if (text === "目前的選取項目無法使用。") return "chrome";
  // 對話裡「請把答案回覆給我、我會批改」的句子：搬到講義桌後題目可以直接作答，這句話已經沒有對象
  if (text.length <= 200 && /我會(?:依|根據|先判斷)你的|可一次回覆所有理解檢查|可以先回覆.{0,8}理解檢查的答案/.test(text)) return "chrome";
  // 「說明文字 ＋ 按鈕」同一行的殘影，例如「空白答案會視為未答…。 [提交並批改]」
  if (/^.{1,50}?\s*\[(?:提交|送出|批改|顯示全部|查看|重設|重新)[^\]]*\]$/.test(text)) return "chrome";
  if (widgetLostButton.test(text)) return "lost";
  if (widgetSubmit.test(text)) return "set";
  if (widgetButton.test(text)) return "chrome";
  if (text.length <= 40 && (widgetProgress.test(text) && /[/／]|^\**[^\s*]{2,12}\**$/.test(text) || text === "作答區")) return "chrome";
  return "";
}

function indexAnnotationAnchors(messages) {
  const byKey = new Map();
  const paragraphCounts = new Map();
  const fingerprintTexts = new Map();
  for (const { message, blocks } of messages) {
    const messageId = String(message.id ?? message.role);
    const blockCounts = new Map();
    const messageTexts = fingerprintTexts.get(messageId) ?? new Map();
    for (const block of blocks) {
      const print = fingerprint(block.text);
      const texts = messageTexts.get(print) ?? new Set();
      texts.add(block.text);
      messageTexts.set(print, texts);
      const occurrence = (blockCounts.get(print) ?? 0) + 1;
      blockCounts.set(print, occurrence);
      const key = `${messageId}:${print}:${occurrence}`;
      const entries = byKey.get(key) ?? [];
      entries.push({ role: message.role, kind: block.kind, text: block.text });
      byKey.set(key, entries);
      if (block.kind === "paragraph") {
        const identity = JSON.stringify([message.role, block.text]);
        paragraphCounts.set(identity, (paragraphCounts.get(identity) ?? 0) + 1);
      }
    }
    fingerprintTexts.set(messageId, messageTexts);
  }
  const uniqueParagraphs = new Set([...paragraphCounts].filter(([, count]) => count === 1).map(([identity]) => identity));
  return { byKey, uniqueParagraphs, fingerprintTexts };
}

// 段落改寫過幾次就有幾個舊位置，從最新的版本找起
function annotationForBlock(doc, key, role, block) {
  const alias = doc.annotationAliases?.get(key);
  if (!alias) return doc.annotations.get(key);
  for (const step of [...(alias.also ?? [])].reverse()) followAnnotation(doc, key, role, block, { ...alias, ...step });
  return followAnnotation(doc, key, role, block, alias);
}

function followAnnotation(doc, key, role, block, alias) {
  const current = doc.annotations.get(key);
  if (alias.role !== role || alias.text !== block.text) return current;
  const rewritten = alias.previous !== undefined;
  if (!rewritten && block.kind !== "paragraph") return current;
  const from = parseAnnotationAnchor(alias.from);
  const to = parseAnnotationAnchor(key);
  const print = fingerprint(block.text);
  if (from?.occurrence !== 1 || to?.occurrence !== 1 ||
      from.fingerprint !== fingerprint(alias.previous ?? block.text) || to.fingerprint !== print) {
    return current;
  }
  const index = doc.annotationAnchorIndex;
  const target = index?.byKey.get(key);
  const identity = JSON.stringify([role, block.text]);
  const collidingTexts = index?.fingerprintTexts.get(to.messageId)?.get(print);
  if (!target || target.length !== 1 || target[0].role !== role || target[0].kind !== block.kind ||
      target[0].text !== block.text || (!rewritten && !index.uniqueParagraphs.has(identity)) || index.byKey.has(alias.from) ||
      collidingTexts?.size !== 1 || !collidingTexts.has(block.text)) return current;

  if (doc.annotationAliasConflicts.has(alias.from)) return current;
  if (current) {
    if (doc.annotations.has(alias.from)) {
      doc.annotationAliasConflicts.add(alias.from);
      doc.savedAnnotationAliasConflicts.add(alias.from);
    }
    return current;
  }
  if (!doc.annotations.has(alias.from) || doc.savedAnnotations.has(key)) return undefined;

  const annotation = doc.annotations.get(alias.from);
  doc.annotations.set(key, annotation);
  doc.annotations.delete(alias.from);
  if (doc.savedAnnotations.has(alias.from)) {
    const saved = doc.savedAnnotations.get(alias.from);
    doc.savedAnnotations.delete(alias.from);
    if (!doc.savedAnnotations.has(key)) doc.savedAnnotations.set(key, saved);
  }
  updateDirty(doc);
  updateDraftCount();
  return annotation;
}

const cardMarkers = new Set(["lesson-cards", "lesson-card", "lesson-cards-end"]);

// 版面標記的內容：排法（rows 欄對齊、flow 一排短詞；不寫就是卡片格）、這一列各欄的段數（1+2）、長條百分比（bar=45）
function cardSpec(source) {
  const lines = source.split("\n");
  const bar = lines.map(line => /^bar=(\d+(?:\.\d+)?)$/.exec(line)?.[1]).find(value => value !== undefined);
  return {
    variant: lines.find(line => line === "rows" || line === "flow"),
    sizes: lines.find(line => /^\d+(?:\+\d+)+$/.test(line))?.split("+").map(Number),
    bar: bar === undefined ? undefined : Math.min(100, Number(bar))
  };
}

// rows 的一列：每一欄一格，回傳「第幾個區塊以前放哪一格」
function rowCells(card, grid, spec, start, blocks) {
  let next = start;
  while (next < blocks.length && !(blocks[next].kind === "code" && cardMarkers.has(blocks[next].language))) next++;
  const sizes = spec.sizes ?? Array.from({ length: next - start }, () => 1);
  const cells = [];
  let until = start;
  for (const size of sizes) {
    const node = element("div", undefined, "lesson-cell");
    until += size;
    cells.push({ node, until });
    card.append(node);
    if (spec.bar === undefined || cells.length !== 1) continue;
    const bar = element("span", undefined, "lesson-bar");
    bar.setAttribute("aria-hidden", "true");
    const fill = element("span");
    fill.style.width = `${spec.bar}%`;
    bar.append(fill);
    card.append(bar);
  }
  const tracks = card.childElementCount;
  if (tracks > Number(grid.dataset.tracks ?? 0)) {
    grid.dataset.tracks = tracks;
    grid.style.setProperty("--tracks", spec.bar === undefined
      ? "auto ".repeat(tracks - 1) + (tracks > 3 ? "minmax(0, 1fr)" : "minmax(5rem, 1fr)") : "auto minmax(3rem, 1fr) auto");
  }
  return cells;
}
// ChatGPT 介面的按鈕字樣與匯出留下的空項目，不是教材內容；舊註解掛在上面時仍會露出
const uiResidue = /^(?:-|\[按鈕：(?:提供回饋|重新載入回覆)\])$/;

// 平常由元件或題卡取代的段落，因為掛著註解或引導文字才露出
function revealedRow(block, key, note, leadIn) {
  const node = blockElement(block);
  node.dataset.anchor = key;
  if (!leadIn) node.dataset.onlyWithNote = "";
  const row = annotatableBlock(node, block, key, note);
  if (leadIn) renderLeadIn(row, leadIn);
  return row;
}

// 右側清單跟著閱讀位置亮起。點連結跳轉後先認那一項（靠近底部時捲不到頂），讀者自己一捲就回到看位置
let locationPin;
let locationShown = "";
let locationQueued = false;

function markLocation(reveal) {
  locationQueued = false;
  if (locationPin) {
    locationPin.top ??= window.scrollY;
    if (Math.abs(window.scrollY - locationPin.top) > 2 || !locationPin.node.isConnected) locationPin = undefined;
  }
  const nav = document.querySelector(".compact-navigation");
  // 用高度不用位置：抽屜開著時正文鎖住捲動，固定列會暫時跟著跑掉
  const line = nav.offsetHeight + 96;
  const bottom = window.scrollY > 0 && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
  const precedes = (a, b) => a === b || a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING;
  const passed = node => locationPin ? precedes(node, locationPin.node) : bottom || node.getBoundingClientRect().top <= line;
  const read = selector => [...document.querySelectorAll(selector)]
    .map(link => ({ link, node: document.getElementById(link.getAttribute("href").slice(1)) })).filter(item => item.node);
  const sections = read("#sections a");
  const section = sections.filter(item => passed(item.node)).at(-1);
  const depth = item => Number(/depth-(\d)/.exec(item.link.parentElement.className)?.[1] ?? 0);
  const chain = [];
  if (section) {
    chain.push(section);
    for (let index = sections.indexOf(section) - 1; index >= 0; index--) {
      if (depth(sections[index]) < depth(chain[0])) chain.unshift(sections[index]);
    }
  }
  let exercise = read("#exercise-links li > a").filter(item => passed(item.node)).at(-1);
  // 已經讀到後面的章節，前一節的習題就不算目前位置；捲到最底固定亮最後一題
  if (exercise && section && !(bottom && !locationPin) && section.node !== exercise.node && precedes(exercise.node, section.node)) exercise = undefined;
  // 題卡已經整張捲過去，就是回到內文了
  const card = (document.getElementById(exercise?.link.dataset.card) ?? exercise?.node)?.closest("form, .quiz-item");
  if (card && !locationPin && !bottom && (card.closest("form") ?? card).getBoundingClientRect().bottom <= line) exercise = undefined;
  const chapter = read("#exercise-links summary a").find(item => chain.some(entry => entry.node === item.node));
  const marked = [...chain, chapter, exercise].filter(Boolean).map(item => item.link);
  for (const link of document.querySelectorAll('#sections a, #exercise-links a')) {
    if (marked.includes(link)) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  }
  const shown = marked.map(link => link.getAttribute("href")).join(" ");
  if (!reveal && shown === locationShown) return;
  locationShown = shown;
  // 只捲清單自己的框：scrollIntoView 會連正文一起帶走。兩份清單共用一個框，正在做題就看習題，否則看小節
  for (const link of [section?.link, exercise?.link]) {
    if (!link?.getClientRects().length) continue;
    const box = link.closest(".navigation-content, .side-slot");
    if (!box) continue;
    const [item, frame] = [link.getBoundingClientRect(), box.getBoundingClientRect()];
    if (item.top < frame.top) box.scrollTop -= frame.top - item.top + 24;
    else if (item.bottom > frame.bottom) box.scrollTop += item.bottom - frame.bottom + 24;
  }
}

function queueLocation() {
  if (locationQueued) return;
  locationQueued = true;
  window.requestAnimationFrame(() => markLocation());
}

function setupLocation() {
  window.addEventListener("scroll", queueLocation, { passive: true });
  window.addEventListener("resize", queueLocation);
  // 元件載入、展開解析都會改變高度
  new ResizeObserver(queueLocation).observe($("body"));
  const release = () => { if (locationPin) { locationPin = undefined; queueLocation(); } };
  for (const type of ["wheel", "touchstart", "keydown", "pointerdown"]) window.addEventListener(type, release, { passive: true });
  document.addEventListener("click", event => {
    const link = event.target.closest("#sections a, #exercise-links a");
    const node = link && document.getElementById(link.getAttribute("href").slice(1));
    if (!node) return;
    locationPin = { node };
    queueLocation();
  }, true);
}

// 教材改版後，註解原本所在的段落可能已經改寫或移除。內容集中列在文末，仍可閱讀、編輯和刪除。
function appendStrayNotes(doc) {
  const placed = new Set([...$("body").querySelectorAll("[data-anchor]")].map(node => node.dataset.anchor));
  // 新舊兩則註解搶同一段時，畫面只顯示新的；舊的留在備份檔裡，不算找不到段落
  const stray = [...doc.annotations].filter(([key]) => !placed.has(key) && !doc.annotationAliasConflicts.has(key));
  if (!stray.length) return;
  const section = element("section", undefined, "stray-notes");
  section.append(element("h2", "原段落已改寫的註解"),
    element("p", "教材更新後，這些註解原本所在的段落已經改寫或移除。內容沒有遺失，可以在這裡查看、修改或刪除。"));
  for (const [key, note] of stray) section.append(revealedRow({ kind: "paragraph", text: "（原段落已不在這一版教材中）" }, key, note));
  $("body").append(section);
}

// 題目裡的作答欄已壞成佔位字、整組又都被原頁元件涵蓋的題組，讓給元件。
function quizGroupYields(blocks, [start, end], group, plan) {
  if (!group.questions.some(question => question.prompt?.includes("[輸入欄位提示文字"))) return false;
  const replaced = new Set([...plan].flatMap(([index, slot]) => slot.replace.map((_, offset) => index + offset)));
  return blocks.slice(start, end).every((_, offset) => replaced.has(start + offset));
}

// 決定哪些元件放得下（直接改 plan），回傳讓給元件的題組。稽核也用這個。
// 讓不讓位要看留下來的元件：拿掉一個，可能讓另一組不再整段被蓋住，所以淘汰到沒東西可拿為止。
function settleQuizWidgets(blocks, quizGroups, plan, titled = [], keepGroups = false) {
  const groups = blocks.flatMap((block, index) => {
    const group = quizGroups.find(item => item.start === block.text.trim());
    return group ? [{ group, at: index, range: [index + quizLead(blocks, index, group, quizGroups), quizGroupEndIndex(blocks, index, group)] }] : [];
  });
  for (;;) {
    const yielded = keepGroups ? [] : groups.filter(({ group, range }) => quizGroupYields(blocks, range, group, plan));
    // lead 題組的起點段落也不能被元件取代，否則題卡不會排進去
    const taken = [...titled, ...groups.filter(item => !yielded.includes(item)).flatMap(item => [item.range, [item.at, item.at + 1]])];
    const blocked = [...plan].filter(([index, slot]) =>
      taken.some(([from, to]) => from < index + Math.max(slot.replace.length, 1) && to > index));
    if (!blocked.length) return yielded;
    for (const [index] of blocked) plan.delete(index);
  }
}

// 取代題組的元件跑不起來：整篇重畫、這次不讓位，原本可作答的題組回來
function restoreQuizGroups(doc) {
  doc.widgetQuizFailed = true;
  queueMicrotask(() => {
    if (library.get(activeId) !== doc) return;
    const top = window.scrollY;
    render();
    restoreScroll(top);
  });
  return [];
}

// 習題標題只改顯示：教材裡的題名有很多寫法，題卡和右側清單統一成同一種。
// 段落檢查「理解檢查 2-1｜主題」（整組只有一題就不寫題號），章末題「第 5 題｜主題」。
const checkTitle = /^(觀念理解檢查|綜合理解檢查|理解檢查|觀念檢查|概念檢查|概念測驗)\s*([A-Z](?![A-Za-z])|[一二三四五六七八九十]+|[①-⑳]|\d+)?(.*)$/s;
const chapterTitle = /^(?:(?:章末(?:習題|試題|練習)?|(填空))?\s*第|習題|題目|題)\s*([0-9０-９]+|[一二三四五六七八九十]+(?=\s*題))\s*題?(.*)$/s;
// 題型、難度、配分：題卡上保留，右側清單省略
const titleNote = /\s*[（(][^（()）]*(?:單選|多選|簡答|問答|申論|填空|計算|基礎|中等|中偏難|進階|挑戰|應選|\d+\s*分)[^（()）]*[）)]\s*$/;
const titleSeparator = /^\s*[｜|:：・·]\s*/;

function splitNote(text) {
  const note = titleNote.exec(text)?.[0] ?? "";
  return [text.slice(0, text.length - note.length).trim(), note.trim()];
}

function composedTitle(label, topic, note) {
  const list = !topic ? label : /^[（(]/.test(topic) ? label + topic : `${label}｜${topic}`;
  return { card: list + (note.startsWith("(") ? ` ${note}` : note), list, topic };
}

function cjkNumber(text) {
  const digits = "一二三四五六七八九";
  const [tens, ones] = text.includes("十") ? text.split("十") : ["", text];
  return (text.includes("十") ? (digits.indexOf(tens) + 1 || 1) * 10 : 0) + digits.indexOf(ones || " ") + 1;
}

function parseCheck(text) {
  const match = checkTitle.exec(text);
  if (!match) return;
  const [, kind, label] = match;
  let rest = match[3];
  let number;
  const bare = /^\s*(?:[・·]|[-－])\s*(\d+)/.exec(rest) ?? (/^[A-Z]$/.test(label ?? "") ? /^\s*(\d+)\s*$/.exec(rest) : null);
  if (bare) {
    number = Number(bare[1]);
    rest = rest.slice(bare[0].length);
  }
  // 「理解檢查題目的做法」這類句子不是標題
  if (rest.trim() && !/^\s*[｜|:：・·（(＋+]/.test(rest)) return;
  rest = rest.replace(titleSeparator, "");
  const tail = /(?:^|\s*[・·]\s*|^第\s*)(\d+)\s*題?\s*$/.exec(rest);
  if (number === undefined && tail && /^(?:第\s*\d+\s*題|.*[・·]\s*\d+)\s*$/.test(rest)) {
    number = Number(tail[1]);
    rest = rest.slice(0, tail.index).replace(/第$/, "");
  }
  const [topic, note] = splitNote(rest.trim());
  const group = !label ? undefined : /^\d+$/.test(label) ? Number(label) : /^[①-⑳]$/.test(label) ? label.charCodeAt(0) - 0x245f : /^[A-Z]$/.test(label) ? label.charCodeAt(0) - 64 : cjkNumber(label);
  return { kind, group, number, topic, note };
}

function chapterName(text) {
  if (/^\d{2,3}\s*年/.test(text)) {
    const list = text.replace(/\s*[（(][^（()）]*\d+\s*分[^（()）]*[）)]\s*$/, "");
    return { card: text, list, topic: list };
  }
  const typed = /^(單選題|多選題|填空題|計算題|申論題)\s*[·・｜]\s*第\s*(\d+)\s*題$/.exec(text);
  if (typed) return composedTitle(`第 ${typed[2]} 題`, "", `（${typed[1]}）`);
  const match = /^\d+$/.test(text) ? [text, "", text, ""] : chapterTitle.exec(text);
  // 「第 1～5 題」之類不是單一題號
  if (!match || match[3].trim() && !/^\s*[｜|:：・·.（(]/.test(match[3])) return;
  const [topic, note] = splitNote(match[3].replace(/^\s*[｜|:：・·.]\s*/, "").trim());
  const digits = match[2].normalize("NFKC");
  // 填空題和選擇題各自從 1 編號，留著「填空」才分得出來
  return composedTitle(`${match[1] ?? ""}第 ${/^\d/.test(digits) ? Number(digits) : cjkNumber(digits)} 題`, topic, note);
}

// entries 依畫面順序：{ text, section: 所在章節, card: 是題卡（不是段落標題）, untitled: 原本沒有題名 }
// 回傳每一項的 { card, list, topic }；不認得的寫法回 undefined，照原樣顯示
function exerciseTitles(entries) {
  const last = new Map();
  let previous;
  const checks = entries.map(entry => {
    const near = previous?.section === entry.section ? previous : undefined;
    let check = parseCheck(entry.text.trim());
    // 沒有主題的題卡接在段落標題「理解檢查」或同組前一題後面，就是那一組的題目
    let joined = false;
    if (!check && (entry.untitled || /^(?:第\s*\d+\s*題|習題\s*\d+)$/.test(entry.text.trim())) && near && (!near.card || near.joined)) {
      const ordinal = /(?:第|習題)\s*(\d+)/.exec(entry.text);
      if (ordinal) {
        // 「習題 2」是全篇連續編號，放進「理解檢查 2」要從 1 重新算
        const number = !/習題/.test(entry.text) ? Number(ordinal[1]) : near.joined ? near.number + 1 : 1;
        check = { kind: near.kind, group: near.group, number, topic: "", note: "" };
        joined = true;
      }
    }
    if (check && check.group === undefined) {
      const follows = previous?.kind === check.kind && (check.number > 1 || near && (check.number !== undefined || !near.card));
      check.group = follows ? previous.group : (last.get(check.kind) ?? 0) + 1;
    }
    previous = check && { ...check, section: entry.section, card: entry.card, joined };
    if (check) last.set(check.kind, check.group);
    return check && { ...check, card: entry.card };
  });
  const sizes = new Map();
  for (const check of checks) {
    if (!check?.card) continue;
    const key = `${check.kind} ${check.group}`;
    sizes.set(key, Math.max(sizes.get(key) ?? 0, check.number ?? 1));
  }
  return entries.map((entry, index) => {
    const check = checks[index];
    if (!check) return chapterName(entry.text.trim());
    const key = `${check.kind} ${check.group}`;
    const number = check.number === undefined || sizes.get(key) === 1 && check.number === 1 ? "" : `-${check.number}`;
    return composedTitle(`${check.kind} ${check.group}${number}`, check.topic, check.note);
  });
}

// 把畫面上的題名換掉。只改頭尾的文字節點，中間主題裡的公式與粗體保留
function retitle(node, from, to, topic) {
  if (!node || node.textContent.trim() !== from.trim() || from.trim() === to) return;
  node.dataset.renamed = "";
  node.sourceTitle = [...node.childNodes].map(child => child.cloneNode(true));
  const texts = [];
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) if (walker.currentNode.data.trim()) texts.push(walker.currentNode);
  const at = topic ? from.indexOf(topic) : -1;
  const next = topic ? to.indexOf(topic) : -1;
  const before = from.slice(0, at), after = from.slice(at + topic.length);
  const [first, final] = [texts[0], texts.at(-1)];
  if (at >= 0 && next >= 0 && first.data.startsWith(before) && final.data.endsWith(after)) {
    final.data = final.data.slice(0, final.data.length - after.length) + to.slice(next + topic.length);
    first.data = to.slice(0, next) + first.data.slice(before.length);
  } else node.textContent = to;
}

// 章節的上下層。教材裡「3-1 …」和底下的「一、…」常常是同一個 Markdown 層級，要看編號才分得出來
const numberedChapter = /^\d+[-－]\d+(?!\d)/;
const cjkSection = /^[一二三四五六七八九十]+、/;
// 主要章節的編號寫法。同一層混著沒編號的短標題時，用它分辨真的章名和圖裡的文字
const chapterNumbers = [numberedChapter, cjkSection, /^第\s*[一二三四五六七八九十\d]+\s*(?:部分|[章節])/, /^\d+[.．]\s*(?!\d)/, /^\d+[.．]\d(?!\d)/];
// 不是章的兩種標題：夾在編號章節之間、完全沒有編號的（圖裡的「T₀（不變）」「2 × 4」「%」）；
// 層級比目前這一章低的（「12. 本章綜合習題」底下的「第一部分」）
function strayHeadings(headings) {
  for (const level of [...new Set(headings.map(heading => heading.level))].sort((a, b) => a - b)) {
    const scheme = chapterNumbers.find(pattern => headings.filter(heading => heading.level === level && pattern.test(heading.text)).length >= 3);
    if (!scheme) continue;
    const numbered = headings.map(heading => heading.level <= level && scheme.test(heading.text));
    const [first, last] = [numbered.indexOf(true), numbered.lastIndexOf(true)];
    let chapter;
    return { level, stray: headings.map((heading, index) => {
      if (numbered[index]) chapter = heading;
      if (!chapter || numbered[index] || heading.level > level) return false;
      return heading.level > chapter.level || index > first && index < last && !chapterNumbers.some(pattern => pattern.test(heading.text));
    }) };
  }
}
function headingDepths(headings) {
  const outline = strayHeadings(headings);
  if (outline?.stray.includes(true)) {
    const depths = headingDepths(headings.filter((_, index) => !outline.stray[index])
      .map(heading => ({ ...heading, level: Math.max(heading.level, outline.level) })));
    return headings.map((_, index) => outline.stray[index] ? 1 : depths.shift());
  }
  const levels = headings.map(heading => heading.level);
  let top = Math.min(...levels);
  // 全篇只有一個、底下另有好幾個的最上層標題不是章（匯出殘留的假標題也是這樣）
  const deeper = levels.filter(level => level > top);
  if (levels.length - deeper.length === 1 && deeper.length > 1) top = Math.min(...deeper);
  const mixed = headings.some(heading => heading.level === top && numberedChapter.test(heading.text)) &&
    headings.some(heading => heading.level === top && cjkSection.test(heading.text));
  let chapter = false;
  let section = false;
  return headings.map(heading => {
    if (heading.level < top) return 1;
    const depth = heading.level - top;
    if (!mixed) return depth;
    if (!depth) {
      if (chapter && cjkSection.test(heading.text)) {
        section = true;
        return 1;
      }
      chapter = numberedChapter.test(heading.text);
      section = false;
      return 0;
    }
    return depth + (section ? 1 : 0);
  });
}

function outlineRow(entry, depth = 0) {
  const row = element("li", undefined, depth ? `depth-${Math.min(depth, 2)}` : "");
  const link = navLabel(element("a"), entry.text);
  link.href = `#${entry.id}`;
  row.append(link);
  return row;
}

// 右側清單：教材章節縮排顯示上下層；習題依最上層章節分組，章名可跳轉、可收合
function renderOutline(headings, exercises) {
  const depths = headingDepths(headings);
  const sections = $("sections");
  headings.forEach((heading, index) => {
    // 第一個最上層標題之前的小標沒有可以掛的章，不縮排
    if (heading.level <= 3) sections.append(outlineRow(heading, index < depths.indexOf(0) ? 0 : depths[index]));
  });
  // 段落檢查本身寫成標題時不算章節
  const chapters = headings.filter((heading, index) => !depths[index] && !parseCheck(heading.text) && !chapterName(heading.text))
    .map(heading => ({ heading, node: document.getElementById(heading.id) })).filter(item => item.node);
  const groups = new Map();
  for (const [index, exercise] of exercises.entries()) {
    const node = document.getElementById(exercise.id);
    // 段落標題底下唯一的題卡和它同名：清單留標題那一列
    const before = exercises[index - 1];
    if (before?.text === exercise.text && !/^exercise-(?:item|quiz)-/.test(before.id)) {
      // 記住題卡，捲過去時才知道題目結束了
      document.querySelector(`#exercise-links a[href="#${before.id}"]`).dataset.card = exercise.id;
      continue;
    }
    const chapter = chapters.filter(item => item.node === node || item.node.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING).at(-1)?.heading;
    let list = chapter ? groups.get(chapter) : $("exercise-links");
    if (!list) {
      const details = element("details");
      details.open = true;
      const summary = element("summary");
      const link = navLabel(element("a"), chapter.text);
      link.href = `#${chapter.id}`;
      summary.append(link);
      list = element("ol");
      details.append(summary, list);
      const row = element("li", undefined, "chapter");
      row.append(details);
      $("exercise-links").append(row);
      groups.set(chapter, list);
    }
    list.append(outlineRow(exercise));
  }
  for (const list of [sections, $("exercise-links")]) list.parentElement.hidden = !list.children.length;
}

// 和原頁比對時拿原標題比
function restoreSourceTitles(root) {
  for (const node of root.querySelectorAll("[data-renamed]")) node.replaceChildren(...node.sourceTitle);
}

// 依畫面順序套用：回傳右側清單要用的文字
function nameExercises(exercises, headings) {
  const marks = headings.map(heading => [heading, document.getElementById(heading.id)]).filter(([, node]) => node);
  // 寫成「理解檢查 A」的章節標題也要編號，和底下的題卡才對得上
  const listed = new Set(exercises.map(exercise => exercise.id));
  const checks = marks.filter(([heading]) => !listed.has(heading.id) && parseCheck(heading.text)).map(([heading]) => ({ id: heading.id, text: heading.text }));
  const entries = [...exercises, ...checks].filter(exercise => document.getElementById(exercise.id)).sort((a, b) =>
    document.getElementById(a.id).compareDocumentPosition(document.getElementById(b.id)) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1).map(exercise => {
    const node = document.getElementById(exercise.id);
    const title = node?.querySelector("legend") ?? node;
    const section = marks.filter(([, mark]) => mark === node || mark.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING).at(-1)?.[0].id;
    return { exercise, title, section, text: exercise.text, card: /^exercise-(?:item|quiz)-/.test(exercise.id), untitled: exercise.untitled };
  });
  exerciseTitles(entries).forEach((named, index) => {
    if (!named) return;
    const { exercise, title } = entries[index];
    retitle(title, exercise.text, named.card, named.topic);
    const heading = headings.find(item => item.id === exercise.id);
    if (heading) heading.text = named.card;
    exercise.text = named.list;
  });
}

function renderMessage(message, doc, parent, pending, headings, exercises, blocks, explicitSlots) {
  const blockCounts = new Map();
  const chapterGaps = message.role === "assistant"
    ? LessonMarkdown.chapterQuizGaps(blocks, doc.quizGroups, doc.questions.length) : new Map();
  const legacyPlan = globalThis.LessonLegacyWidgets?.planMessage(doc, message, blocks) ?? new Map();
  const legacyWidgetBlocks = new Set([...legacyPlan.keys()].map(index => blocks[index]));
  const legacyInitialBlocks = new Set();
  const originalPlan = globalThis.LessonOriginalWidgets?.plan(doc.widgets, message, blocks, fingerprint) ?? new Map();
  // 元件不能蓋掉題組或題目佔的段落：重疊就不插，題目照常出現。
  const titled = message.role !== "assistant" ? [] : blocks.flatMap((block, index) =>
    block.kind === "code" && block.language === "lesson-quiz" || chapterGaps.has(block) ||
    pending.some(item => item.question.title && item.question.title === block.text) ? [[index, index + 1]] : []);
  const yielded = message.role !== "assistant" ? []
    : settleQuizWidgets(blocks, doc.quizGroups, originalPlan, titled, doc.widgetQuizFailed);
  for (const [index, slot] of originalPlan) {
    for (let offset = 0; offset < slot.replace.length; offset++) legacyInitialBlocks.add(blocks[index + offset]);
  }
  for (const [index, widget] of legacyPlan) {
    for (let offset = 1; offset <= widget.skippedCount; offset++) legacyInitialBlocks.add(blocks[index + offset]);
  }
  const presentation = markdownPresentation(message.text, blocks, block => legacyWidgetBlocks.has(block) ||
    legacyInitialBlocks.has(block) || message.role === "assistant" &&
    (chapterGaps.has(block) || pending.some(item => item.question.title && item.question.title === block.text) ||
      doc.quizGroups.some(group => !group.lead && group.start === block.text.trim())));
  let exerciseLevel;
  // 原頁的多欄卡片：```lesson-cards 開一組、```lesson-card 換下一張、```lesson-cards-end 收尾；卡片內的段落照常可註解
  let cardGrid, cardVariant, cells;
  const outerParent = parent;
  // 有 lead 的題組：起點只記下來，正文照常畫，到 at 才放題卡
  let deferred;
  for (let index = 0; index < blocks.length; index++) {
    const block = blocks[index];
    const print = fingerprint(block.text);
    const occurrence = (blockCounts.get(print) ?? 0) + 1;
    blockCounts.set(print, occurrence);
    const key = `${message.id ?? message.role}:${print}:${occurrence}`;
    if (cells) parent = (cells.find(cell => index < cell.until) ?? cells.at(-1)).node;
    // 元件換掉 index 到 end 的段落：元件不佔任何段落錨點；有註解的段落照常顯示原文，註解才找得回來
    const replaceThrough = (end, covered) => {
      for (let next = index; next <= end; next++) {
        const replaced = blocks[next];
        const replacedPrint = fingerprint(replaced.text);
        const count = next === index ? occurrence : (blockCounts.get(replacedPrint) ?? 0) + 1;
        blockCounts.set(replacedPrint, count);
        const replacedKey = `${message.id ?? message.role}:${replacedPrint}:${count}`;
        const note = annotationForBlock(doc, replacedKey, message.role, replaced);
        const leadIn = doc.leadIns.get(replacedKey);
        const row = note || leadIn ? revealedRow(replaced, replacedKey, note, leadIn) : undefined;
        if (row) parent.append(row);
        covered?.push({ block: replaced, key: replacedKey, row });
      }
      index = end;
    };
    const original = originalPlan.get(index);
    if (original) {
      // 被換掉的標題仍列在目錄，點了跳到元件
      for (const heading of blocks.slice(index, index + original.replace.length)) {
        if (message.role !== "assistant" || heading.kind !== "heading") continue;
        const anchor = element("span");
        anchor.id = `section-${headings.length + 1}`;
        headings.push({ id: anchor.id, text: inline(element("span"), heading.text).textContent, level: heading.level });
        parent.append(anchor);
      }
      // 元件跑不起來時放回原文，段落鍵和平常一樣，照常可註解
      const covered = [];
      const replacesQuiz = yielded.some(({ range: [from, to] }) => from < index + original.replace.length && to > index);
      const figure = globalThis.LessonOriginalWidgets.create(doc.widgets, original, () => replacesQuiz ? restoreQuizGroups(doc) : covered.flatMap(({ block: item, key: itemKey, row }) => {
        // 已經露出的段落搬回原順序；原文回來了，刪掉註解不能連它一起移除
        if (row) {
          delete row.querySelector("[data-only-with-note]")?.dataset.onlyWithNote;
          return [row];
        }
        if (item.kind === "code" && cardMarkers.has(item.language) || uiResidue.test(item.text.trim())) return [];
        const node = blockElement(item);
        node.dataset.anchor = itemKey;
        return [annotatableBlock(node, item, itemKey)];
      }));
      // 題目載入後操作時才壞掉，一樣要把原題組放回來
      if (replacesQuiz) figure.broken = () => { if (figure.isConnected) restoreQuizGroups(doc); };
      parent.append(figure);
      if (original.replace.length) {
        replaceThrough(index + original.replace.length - 1, covered);
        continue;
      }
    }
    if (block.kind === "code" && cardMarkers.has(block.language)) {
      const spec = cardSpec(block.text);
      if (block.language === "lesson-cards") {
        cardVariant = spec.variant;
        cardGrid = element("div", undefined, cardVariant ? `lesson-cards lesson-${cardVariant}` : "lesson-cards");
        outerParent.append(cardGrid);
      }
      cells = undefined;
      if (block.language === "lesson-cards-end" || !cardGrid) {
        parent = outerParent;
        cardGrid = undefined;
      } else {
        parent = element("div", undefined, "lesson-card");
        cardGrid.append(parent);
        if (cardVariant === "rows") cells = rowCells(parent, cardGrid, spec, index + 1, blocks);
      }
      continue;
    }
    if (uiResidue.test(block.text.trim())) {
      // 只為掛著的註解或引導文字露出；刪掉註解後這一行要一起收掉
      const note = annotationForBlock(doc, key, message.role, block);
      const leadIn = doc.leadIns.get(key);
      if (note || leadIn) parent.append(revealedRow(block, key, note, leadIn));
      continue;
    }
    const legacyWidget = legacyPlan.get(index);
    if (legacyWidget?.spec.after) {
      parent.append(globalThis.LessonLegacyWidgets.render(legacyWidget.spec, legacyWidget.values, legacyWidget.sourceParameters));
      replaceThrough(index + legacyWidget.skippedCount);
      continue;
    }
    if (legacyWidget) {
      const node = globalThis.LessonLegacyWidgets.render(legacyWidget.spec, legacyWidget.values, legacyWidget.sourceParameters);
      node.dataset.anchor = key;
      const row = annotatableBlock(node, block, key, annotationForBlock(doc, key, message.role, block));
      const leadIn = doc.leadIns.get(key);
      if (leadIn && row !== node) renderLeadIn(row, leadIn);
      parent.append(row);
      let skippedCount = legacyWidget.skippedCount;
      if (skippedCount) {
        const pendingCounts = new Map();
        for (let offset = 1; offset <= skippedCount; offset++) {
          const skippedPrint = fingerprint(blocks[index + offset].text);
          const skippedOccurrence = (blockCounts.get(skippedPrint) ?? 0) +
            (pendingCounts.get(skippedPrint) ?? 0) + 1;
          const skippedKey = (message.id ?? message.role) + ":" + skippedPrint + ":" + skippedOccurrence;
          if (annotationForBlock(doc, skippedKey, message.role, blocks[index + offset]) || doc.leadIns.has(skippedKey)) {
            skippedCount = 0;
            break;
          }
          pendingCounts.set(skippedPrint, (pendingCounts.get(skippedPrint) ?? 0) + 1);
        }
      }
      for (let offset = 1; offset <= skippedCount; offset++) {
        const skippedPrint = fingerprint(blocks[index + offset].text);
        blockCounts.set(skippedPrint, (blockCounts.get(skippedPrint) ?? 0) + 1);
      }
      index += skippedCount;
      continue;
    }
    const reconstructed = globalThis.LessonVisualization?.reconstructedSpecFor(doc, message, block);
    if (reconstructed) {
      const node = globalThis.LessonVisualization.renderReconstructed(reconstructed);
      node.dataset.anchor = key;
      const row = annotatableBlock(node, block, key, annotationForBlock(doc, key, message.role, block));
      const leadIn = doc.leadIns.get(key);
      if (leadIn && row !== node) renderLeadIn(row, leadIn);
      parent.append(row);
      continue;
    }
    if (chapterGaps.has(block)) {
      parent.append(LessonMarkdown.gapNotice(chapterGaps.get(block), key));
      continue;
    }
    if (message.role === "assistant" && block.kind === "code" && block.language === "lesson-quiz" &&
        /^\d+$/.test(block.text)) {
      const slot = pending.findIndex(item => item.index === Number(block.text));
      if (slot >= 0) {
        const [item] = pending.splice(slot, 1);
        const form = quiz(item.question, doc, item.index);
        form.id = "exercise-quiz-" + (item.index + 1);
        exercises.push({ id: form.id, text: item.question.title || "第 " + (item.index + 1) + " 題", untitled: !item.question.title });
        parent.append(form);
        continue;
      }
    }
    const found = message.role === "assistant" && block.kind !== "code" && block.kind !== "rule"
      ? doc.quizGroups.find(item => item.start === block.text.trim()) : undefined;
    const lead = found ? quizLead(blocks, index, found, doc.quizGroups) : 0;
    if (lead) deferred = { group: found, key, start: index, at: index + lead };
    const due = deferred?.at === index ? deferred : undefined;
    const group = due ? due.group : lead ? undefined : found;
    if (group) {
      if (block.kind === "heading" && chapterExerciseHeading.test(block.text)) {
        const heading = blockElement(block, presentation.get(index));
        heading.dataset.anchor = key;
        heading.id = `section-${headings.length + 1}`;
        headings.push({ id: heading.id, text: heading.textContent, level: block.level });
        const row = annotatableBlock(heading, block, key, annotationForBlock(doc, key, message.role, block));
        if (doc.leadIns.has(key)) renderLeadIn(row, doc.leadIns.get(key));
        parent.append(row);
      } else {
        // 起點段落平常由題卡取代；掛著註解時要顯示，註解才找得回來
        const note = annotationForBlock(doc, key, message.role, block);
        if (note) parent.append(revealedRow(block, key, note));
      }
      // 題組卡片取代原文的題目與選項；跳過的區塊仍計入出現次序，避免後面的註解錨點位移。
      const lastExercise = exercises.at(-1);
      const intro = group.questions.length === 1 && !group.questions[0].title && lastExercise &&
        parent.lastElementChild?.querySelector(`[id="${lastExercise.id}"]`) ? lastExercise : undefined;
      parent.append(quizGroup(group, doc, due?.key ?? key, exercises, intro));
      const end = quizGroupEndIndex(blocks, due?.start ?? index, group);
      for (let next = index + 1; next < end; next++) {
        const skipped = fingerprint(blocks[next].text);
        const skippedOccurrence = (blockCounts.get(skipped) ?? 0) + 1;
        blockCounts.set(skipped, skippedOccurrence);
        // 被題卡蓋掉的段落若掛著註解，仍要顯示，註解才找得回來
        const skippedKey = `${message.id ?? message.role}:${skipped}:${skippedOccurrence}`;
        const note = annotationForBlock(doc, skippedKey, message.role, blocks[next]);
        if (note) parent.append(revealedRow(blocks[next], skippedKey, note));
      }
      index = end - 1;
      continue;
    }
    // 匯出時留下的互動元件殘影：按鈕文字、作答進度。選項已經遺失的題目補一句說明，其餘直接略過。
    const leftover = message.role === "assistant" && block.kind === "paragraph" ? widgetLeftover(block.text) : "";
    if (leftover) {
      if (leftover === "lost" || leftover === "set") {
        parent.append(element("p", leftover === "lost"
          ? "這題的選項無法顯示，目前只能閱讀題幹。"
          : "這一節的作答題目無法顯示。", "widget-lost"));
      }
      continue;
    }
    const display = presentation.get(index);
    const node = display?.continuation ? element("span") : blockElement(block, display);
    node.dataset.anchor = key;
    const isAssistantHeading = block.kind === "heading" && message.role === "assistant";
    const title = block.text.replace(/^\*+|\*+$/g, "").trim();
    const isNumberedExercise = message.role === "assistant" && (isAssistantHeading || block.kind === "paragraph") &&
      (exerciseName.test(title) || (isAssistantHeading && exerciseLevel !== undefined
        && block.level > exerciseLevel && /^[0-9０-９]+\s*[.、)｜:：]/.test(title)));
    const question = isAssistantHeading
      ? pending.find(item => item.question.title === block.text && !explicitSlots.has(item.index)) : undefined;
    if (isAssistantHeading) {
      node.id = `section-${headings.length + 1}`;
      const headingText = display?.continuation ? inline(element("span"), block.text).textContent : node.textContent;
      headings.push({ id: node.id, text: headingText, level: block.level });
      if (exerciseLevel !== undefined && block.level <= exerciseLevel) exerciseLevel = undefined;
      if (!isNumberedExercise && exerciseSection.test(title)) exerciseLevel = block.level;
    }
    if (isNumberedExercise || question) {
      if (!node.id) node.id = "exercise-text-" + (exercises.length + 1);
      exercises.push({ id: node.id, text: isAssistantHeading && !display?.continuation ? node.textContent
        : inline(element("span"), block.text.split("\n")[0]).textContent.slice(0, 88) });
    }
    const annotation = block.kind === "rule" || node.hidden ? undefined : annotationForBlock(doc, key, message.role, block);
    if (display?.continuation && !annotation && !doc.leadIns.has(key)) {
      node.className = "reading-anchor";
      node.setAttribute("aria-hidden", "true");
      parent.append(node);
      continue;
    }
    const row = block.kind === "rule" || node.hidden ? node : annotatableBlock(node, block, key, annotation);
    const leadIn = doc.leadIns.get(key);
    if (leadIn && row !== node) renderLeadIn(row, leadIn);
    parent.append(row);
    if (!question) continue;
    // A matching heading anchors the widget. Skip source question text only when its options also match.
    const options = question.question.options.map(option => option.label.replace(/^([A-Z])\.\s*/, "$1. ").trim());
    const next = blocks[index + 1];
    const followingOptions = blocks.slice(index + 2, index + 2 + options.length);
    if (next?.text.trim() === question.question.prompt.trim()
        && followingOptions.length === options.length
        && followingOptions.every((item, slot) => item.text.trim() === options[slot])) {
      for (const skipped of [next, ...followingOptions]) {
        const print = fingerprint(skipped.text);
        blockCounts.set(print, (blockCounts.get(print) ?? 0) + 1);
      }
      index += 1 + options.length;
    }
    const form = quiz(question.question, doc, question.index);
    form.id = "exercise-quiz-" + (question.index + 1);
    row.after(form);
    pending.splice(pending.indexOf(question), 1);
  }
}

function libraryGroup(parent, key, label, count, searching) {
  const row = element("li", undefined, "library-group");
  const details = element("details");
  // 搜尋時一律展開，但不改掉使用者原本的展開狀態
  details.open = searching || (catalogGroupState.get(key) ?? false);
  if (!searching) details.addEventListener("toggle", () => catalogGroupState.set(key, details.open));
  const list = element("ul");
  details.append(element("summary", count === undefined ? label : `${label}（${count}）`), list);
  row.append(details);
  parent.append(row);
  return list;
}

// 必修自然四科在目錄併成一類；教材資料仍保留原科目。
const librarySubject = ({ project, subject }) => /^必修(物理|化學|生物|地球科學)/.test(project) ? "自然" : subject;

function renderLibrary() {
  $("library").replaceChildren();
  updateDraftCount();
  const subjects = new Map();
  for (const [subject] of courseSubjects) {
    const projects = catalogProjects.filter(project => librarySubject(project) === subject);
    if (!projects.length) continue;
    projects.sort((a, b) => a.project.localeCompare(b.project, "zh-Hant"));
    subjects.set(subject, new Map(projects.map(p => [p.projectId, { label: p.project, items: [] }])));
  }
  for (const item of library.values()) {
    if (!item.project) continue;
    const subject = librarySubject(item) ?? "其他教材";
    if (!subjects.has(subject)) subjects.set(subject, new Map());
    const projects = subjects.get(subject);
    const key = item.projectId ?? item.project;
    if (!projects.has(key)) projects.set(key, { label: item.project, items: [] });
    projects.get(key).items.push(item);
  }
  const renderRow = (parent, item) => {
    const row = element("li");
    const open = navLabel(element("button", undefined, "open"), item.title);
    open.title = item.dirty ? `${item.title}，尚未保存` : item.title;
    if (item.dirty) {
      open.lastChild.append(element("span", " •", "draft-marker"));
      open.setAttribute("aria-label", open.title);
    }
    if (item.id === activeId) open.setAttribute("aria-current", "true");
    open.addEventListener("click", () => {
      if ($("navigation-dialog").open) $("navigation-dialog").close("reading");
      openLesson(item);
    });
    row.append(open);
    parent.append(row);
  };
  // 每個詞都要出現在「分類 課程 篇名」裡
  const terms = searchText($("library-search").value).split(/\s+/).filter(Boolean);
  const matches = text => terms.every(term => searchText(text).includes(term));
  const searching = terms.length > 0;
  for (const [subject, projects] of subjects) {
    const label = courseSubjects.get(subject) ?? subject;
    const groups = [...projects].map(([key, project]) => [key, project.label,
      project.items.filter(item => matches(`${label} ${project.label} ${item.title}`))])
      .filter(([, , items]) => !searching || items.length);
    if (!groups.length) continue;
    const list = libraryGroup($("library"), `subject:${subject}`, label,
      groups.reduce((count, [, , items]) => count + items.length, 0), searching);
    for (const [key, projectLabel, items] of groups) {
      const lessons = libraryGroup(list, `project:${subject}:${key}`, projectLabel, undefined, searching);
      for (const item of items) renderRow(lessons, item);
    }
  }
  for (const item of library.values()) if (!item.project && matches(item.title)) renderRow($("library"), item);
  $("library-empty").hidden = !searching || $("library").childElementCount > 0;
}

function searchText(value) {
  return value.normalize("NFKC").toLocaleLowerCase("zh-TW");
}

function render() {
  for (const url of figureUrls) URL.revokeObjectURL(url);
  figureUrls = [];
  $("sections").replaceChildren();
  $("exercise-links").replaceChildren();
  $("body").replaceChildren();
  revealedBlock = undefined;
  const doc = library.get(activeId);
  const headings = [];
  renderLibrary();
  $("cover").hidden = false;
  $("body").hidden = !doc;
  $("reading-tools").hidden = !doc;
  $("outline").hidden = true;
  $("exercise-outline").hidden = true;
  $("show-outline").disabled = true;
  $("title").textContent = doc?.title ?? "開啟一份教材";
  $("subject").textContent = doc?.project ?? "";
  $("body").dataset.subject = doc?.subject ?? "";
  const subtitle = $("subtitle");
  subtitle.hidden = true;
  $("welcome").hidden = Boolean(doc);
  document.title = doc ? `${doc.title}｜講義桌` : "講義桌";
  // 自寫教材和練習是照順序交錯排的，讀完要能直接走到練習
  const course = ["學測英文", "學測混合題"].includes(doc?.project) ? [...library.values()].filter(item => item.projectId === doc.projectId) : [];
  const next = course[course.indexOf(doc) + 1];
  $("next-lesson").hidden = !next;
  $("next-lesson").textContent = next ? `下一頁：${next.title}` : "";
  $("next-lesson").onclick = next ? () => openLesson(next) : null;
  if (!doc) return renderExamNote();
  doc.answerable = new Set();
  doc.scored = [];
  const exercises = [];
  const pending = doc.questions.map((question, index) => ({ question, index }));
  const messages = doc.messages.map(message => ({ message, blocks: markdownBlocks(message.text) }));
  doc.annotationAnchorIndex = indexAnnotationAnchors(messages);
  const explicitSlots = new Set(messages.filter(({ message }) => message.role === "assistant")
    .flatMap(({ blocks }) => blocks.filter(block => block.kind === "code" && block.language === "lesson-quiz" &&
      /^\d+$/.test(block.text)).map(block => Number(block.text))));
  for (const { message, blocks } of messages) {
    // 原始提問是製作者給 AI 的指令；只有學生在裡面留過註解時才顯示，註解才找得回來
    if (message.role === "user" && ![...doc.annotations.keys(), ...doc.leadIns.keys()].some(key => key.startsWith(`${message.id}:`))) continue;
    if (message.role === "user") {
      const details = element("details", undefined, "user-turn");
      details.append(element("summary", "原始提問"));
      renderMessage(message, doc, details, [], [], [], blocks, explicitSlots);
      $("body").append(details);
    } else renderMessage(message, doc, $("body"), pending, headings, exercises, blocks, explicitSlots);
  }
  if (pending.length) {
    const heading = element("h2", "練習題");
    heading.id = "remaining-questions";
    $("body").append(heading);
    headings.push({ id: heading.id, text: heading.textContent, level: 2 });
    for (const item of pending) {
      const form = quiz(item.question, doc, item.index);
      form.id = "exercise-quiz-" + (item.index + 1);
      exercises.push({ id: form.id, text: item.question.title || "第 " + (item.index + 1) + " 題｜" + item.question.prompt.slice(0, 48) });
      $("body").append(form);
    }
  }
  if (doc.scored.length) {
    const summary = element("section", undefined, "score-summary");
    summary.id = "score-summary";
    summary.setAttribute("aria-label", "各題型得分");
    $("body").append(summary);
    renderScoreSummary(doc);
  }
  appendStrayNotes(doc);
  renderExamNote(doc, headings);
  nameExercises(exercises, headings);
  renderOutline(headings, exercises);
  locationPin = undefined;
  queueLocation();
  $("show-outline").disabled = !$("sections").children.length && !$("exercise-links").children.length;
  updateProgress(doc);
}

// 只算畫面上可作答的題目；申論題勾了「已完成」也算作答過
function updateProgress(doc) {
  if (doc.id !== activeId || !doc.answerable) return;
  const done = [...doc.answerable]
    .filter(key => [key, `${key}:completed`, `${key}:rubric`].some(name => doc.answers.has(name))).length;
  $("subtitle").textContent = doc.answerable.size ? `已作答 ${done} / ${doc.answerable.size} 題` : "";
  $("subtitle").hidden = !doc.answerable.size;
}

function setupNavigation() {
  const viewport = window.matchMedia("(max-width: 68rem)");
  const dialog = $("navigation-dialog");
  const drawer = window.matchMedia("(max-width: 32rem)");
  const libraryKey = "lesson-desk-library";
  let collapsed = false;
  try {
    collapsed = window.localStorage.getItem(libraryKey) === "collapsed";
  } catch (error) {
    console.warn("無法讀取左側清單偏好", error);
  }
  let opened;
  let jumpTarget;

  // 視窗縮窄藏起清單時，瀏覽器會先把焦點丟給 body，所以要記得它原本在哪
  let focused;
  document.addEventListener("focusin", event => { focused = event.target; });

  // 「☰ 教材」在手機寬度開抽屜，中寬度收合左側清單：屬性跟著它當下的用途走
  function syncLibrary() {
    const trigger = $("show-library");
    document.documentElement.dataset.library = collapsed ? "collapsed" : "open";
    if (drawer.matches) trigger.setAttribute("aria-haspopup", "dialog");
    else trigger.removeAttribute("aria-haspopup");
    trigger.setAttribute("aria-controls", drawer.matches ? "navigation-dialog" : "library-slot");
    trigger.setAttribute("aria-expanded", String(drawer.matches ? opened?.trigger === trigger : !collapsed));
    // 收起來的清單裡不能留著焦點
    const holder = document.activeElement === document.body ? focused : document.activeElement;
    if (collapsed && viewport.matches && !drawer.matches && $("library-slot").contains(holder)) {
      trigger.focus({ preventScroll: true });
    }
  }

  // 正文變寬會重新換行：讓畫面最上面那一段留在原處。iPad Safari 沒有捲動錨定，要自己捲
  function keepPosition(change) {
    const edge = document.querySelector(".compact-navigation").getBoundingClientRect().bottom;
    const blocks = [...$("body").querySelectorAll(".block-content, h2, h3, figure")];
    const anchor = window.scrollY > 0 && (blocks.find(node => node.getBoundingClientRect().bottom > edge)
      ?? blocks.findLast(node => node.getBoundingClientRect().height > 0));
    if (!anchor) return change();
    // 段落跨過頂端時，留住讀到的比例；整段在下面就留住它的上緣
    const box = anchor.getBoundingClientRect();
    const read = Math.min(1, Math.max(0, (edge - box.top) / box.height));
    const spot = () => { const now = anchor.getBoundingClientRect(); return now.top + read * now.height; };
    const before = spot();
    const root = document.documentElement;
    root.style.overflowAnchor = "none";
    change();
    const settle = () => window.scrollBy({ top: spot() - before, behavior: "instant" });
    settle();
    // 元件框晚一點才回報新高度
    const observer = new ResizeObserver(settle);
    observer.observe($("body"));
    const stop = () => {
      observer.disconnect();
      root.style.overflowAnchor = "";
      for (const type of ["wheel", "touchstart", "keydown", "pointerdown"]) window.removeEventListener(type, stop);
      window.clearTimeout(timer);
    };
    for (const type of ["wheel", "touchstart", "keydown", "pointerdown"]) window.addEventListener(type, stop, { passive: true });
    const timer = window.setTimeout(stop, 600);
  }

  function toggleLibrary() {
    keepPosition(() => {
      collapsed = !collapsed;
      syncLibrary();
    });
    try {
      window.localStorage.setItem(libraryKey, collapsed ? "collapsed" : "open");
    } catch (error) {
      console.warn("無法保存左側清單偏好", error);
    }
  }

  for (const [name, title] of [["library", "教材"], ["outline", "目錄與習題"]]) {
    const trigger = $("show-" + name);
    const home = $(name + "-slot");
    trigger.addEventListener("click", () => {
      if (!viewport.matches || dialog.open || opened) return;
      if (name === "library" && !drawer.matches) return toggleLibrary();
      const panel = home.querySelector("nav");
      opened = { trigger, home, panel };
      jumpTarget = undefined;
      $("navigation-title").textContent = title;
      dialog.dataset.side = name === "outline" ? "right" : "left";
      dialog.returnValue = "";
      $("navigation-content").append(panel);
      trigger.setAttribute("aria-expanded", "true");
      dialog.showModal();
      if (name === "outline") markLocation(true);
    });
  }
  $("close-navigation").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", event => {
    if (event.target === dialog) dialog.close();
    else {
      const link = event.target.closest("a[href^='#']");
      if (!link || event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      jumpTarget = $(link.hash.slice(1));
      dialog.close("jump");
    }
  });
  dialog.addEventListener("close", () => {
    if (!opened) return;
    const { trigger, home, panel } = opened;
    home.append(panel);
    opened = undefined;
    trigger.setAttribute("aria-expanded", "false");
    if (jumpTarget) {
      jumpTarget.tabIndex = -1;
      jumpTarget.focus({ preventScroll: true });
    } else if (!viewport.matches || dialog.returnValue === "reading") $("lesson").focus({ preventScroll: true });
    else trigger.focus({ preventScroll: true });
  });
  viewport.addEventListener("change", () => {
    if (!viewport.matches && dialog.open) dialog.close();
    syncLibrary();
  });
  drawer.addEventListener("change", () => {
    // 手機抽屜裡的教材清單在中寬度有自己的位置
    if (!drawer.matches && dialog.open && opened?.trigger === $("show-library")) dialog.close();
    syncLibrary();
  });
  syncLibrary();
}

function select(id) {
  requestedLesson = undefined;
  if (id === activeId) return;
  if (library.has(activeId)) library.get(activeId).scroll = window.scrollY;
  activeId = id;
  render();
  $("lesson").focus({ preventScroll: true });
  restoreScroll(library.get(id)?.scroll ?? 0);
  rememberPosition();
}

// 元件框載入後才知道高度，載完再捲一次；讀者自己動過就不搶
function restoreScroll(top) {
  window.scrollTo(0, top);
  const widgets = [...$("body").querySelectorAll(".lesson-original-widget")];
  if (!top || !widgets.length) return;
  const id = activeId;
  const interaction = new AbortController();
  let moved = false;
  for (const name of ["wheel", "touchstart", "keydown", "pointerdown"]) {
    window.addEventListener(name, () => { moved = true; }, { passive: true, signal: interaction.signal });
  }
  Promise.all(widgets.map(widget => widget.settled)).then(() => window.setTimeout(() => {
    interaction.abort();
    if (moved || id !== activeId) return;
    window.scrollTo(0, top);
    rememberPosition();
  }, 200));
}

const lastReadKey = "lesson-desk-last-read";
function rememberPosition() {
  if (!library.get(activeId)?.catalog) return;
  try {
    window.localStorage.setItem(lastReadKey, JSON.stringify({ id: activeId, scroll: Math.round(window.scrollY) }));
  } catch {}
}

async function resumeLastLesson() {
  let last;
  try {
    last = JSON.parse(window.localStorage.getItem(lastReadKey));
  } catch {
    return;
  }
  const item = library.get(last?.id);
  if (!item || activeId) return;
  await openLesson(item);
  if (activeId === item.id && Number.isFinite(last.scroll)) restoreScroll(last.scroll);
}

async function openLesson(item) {
  const request = { id: item.id };
  requestedLesson = request;
  const status = $("status");
  if (item.deferred) {
    status.textContent = `正在載入「${item.title}」…`;
    try {
      await loadCourseLesson(item);
    } catch (error) {
      console.warn("無法載入教材正文", item.id, error.message);
      if (requestedLesson === request) {
        status.textContent = `無法載入「${item.title}」，請再點一次重試。`;
      }
      return;
    }
  }
  if (requestedLesson !== request || !library.has(item.id)) return;
  status.textContent = "";
  select(item.id);
}

function loadCourseLesson(item) {
  if (item.loading) return item.loading;
  const script = document.createElement("script");
  script.src = new URL(`course-content/${item.id}.js${item.version ? `?v=${item.version}` : ""}`, readerAssets).href;
  item.loading = new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => finish(new Error("教材載入逾時")), 20000);
    function finish(error) {
      window.clearTimeout(timer);
      script.remove();
      if (error) reject(error);
      else resolve();
    }
    script.onerror = () => finish(new Error("找不到或無法讀取教材檔"));
    script.onload = () => {
      try {
        const record = script.lessonRecord;
        if (record?.conversationId !== item.id || record.projectId !== item.projectId) {
          throw new Error("教材檔與目錄不符");
        }
        const doc = normalizeCatalogLesson(record);
        window.clearTimeout(timer);
        loadLessonWidgets(item.id).then(widgets => {
          doc.widgets = widgets;
          if (library.get(item.id) === item) library.set(item.id, doc);
          finish();
        }).catch(finish);
      } catch (error) {
        finish(error);
      }
    };
    document.head.append(script);
  }).finally(() => { delete item.loading; });
  return item.loading;
}

// 原頁互動元件的資料另外放；載不到就照常顯示教材原文
function loadLessonWidgets(id) {
  const version = window.lessonWidgetIndex?.[id];
  if (!version) return Promise.resolve(undefined);
  const script = document.createElement("script");
  script.src = new URL(`course-widgets/${id}.js?v=${version}`, readerAssets).href;
  return new Promise(resolve => {
    const finish = record => {
      window.clearTimeout(timer);
      script.remove();
      resolve(record);
    };
    const timer = window.setTimeout(() => finish(undefined), 20000);
    script.onload = () => finish(script.widgetRecord);
    script.onerror = () => finish(undefined);
    document.head.append(script);
  });
}

function addLesson(doc) {
  if (library.has(doc.id)) return false;
  library.set(doc.id, doc);
  return true;
}

function draftCount() {
  let count = 0;
  for (const doc of library.values()) if (doc.dirty) count++;
  return count;
}

function updateDraftCount() {
  const pending = draftCount();
  $("draft-count").textContent = pending ? `${pending} 篇未保存` : "";
  const doc = library.get(activeId);
  const text = doc?.dirty ? "這篇的註解與作答沒有保存在這台裝置，請下載備份。"
    : doc?.storageProblem ? "讀不到這篇先前保存在這台裝置的註解與作答，目前從空白開始。" : "";
  const warning = $("save-warning");
  if ($("save-warning-text").textContent !== text) $("save-warning-text").textContent = text;
  warning.hidden = !text || warningDismissed;
}
// 按「×」到重新開啟網頁前不再提醒；按「不再顯示」記在這台裝置。頁首的未保存篇數一直都在。
const hideWarningKey = "lesson-desk-hide-save-warning";
let warningDismissed = (() => {
  try {
    return window.localStorage.getItem(hideWarningKey) === "1";
  } catch {
    return false;
  }
})();
function dismissWarning(forever) {
  warningDismissed = true;
  if (forever) {
    try {
      window.localStorage.setItem(hideWarningKey, "1");
    } catch {}
  }
  $("save-warning").hidden = true;
  $("lesson").focus({ preventScroll: true });
}

function updateDirty(doc) {
  const annotationsChanged = doc.annotations.size !== doc.savedAnnotations.size ||
    [...doc.annotations].some(([id, annotation]) => {
      const previous = doc.savedAnnotations.get(id);
      return annotation.note !== previous?.note || annotation.guide !== previous?.guide ||
        annotation.side !== previous?.side;
    });
  const answersChanged = doc.answers.size !== doc.savedAnswers.size ||
    [...doc.answers].some(([id, values]) => {
      const previous = doc.savedAnswers.get(id);
      return !previous || values.length !== previous.length || values.some((value, index) => value !== previous[index]);
    });
  const aliasConflictsChanged = doc.annotationAliasConflicts.size !== doc.savedAnnotationAliasConflicts.size ||
    [...doc.annotationAliasConflicts].some(key => !doc.savedAnnotationAliasConflicts.has(key));
  doc.dirty = annotationsChanged || aliasConflictsChanged || answersChanged;
}

function updateAnswer(doc, key, values) {
  const response = values.map(value => String(value));
  const hasResponse = response.some(value => value.trim());
  const previous = doc.answers.get(key);
  const unchanged = previous && response.length === previous.length &&
    response.every((value, index) => value === previous[index]);
  const changed = hasResponse ? !unchanged : doc.answers.delete(key);
  if (hasResponse && changed) doc.answers.set(key, response);
  if (!changed) return;
  updateProgress(doc);
  const wasDirty = doc.dirty;
  if (doc.catalog) saveCatalogAnnotations(doc);
  else updateDirty(doc);
  if (doc.dirty !== wasDirty) renderLibrary();
  else updateDraftCount();
}

function updateAnnotation(doc, key, entry) {
  entry.side = entry.side === "left" ? "left" : "right";
  if (entry.note || entry.guide) doc.annotations.set(key, entry);
  else doc.annotations.delete(key);
  updateDirty(doc);
}

function closeLesson(doc) {
  if (doc.dirty && !window.confirm("這篇有尚未保存的註解或作答。確定關閉？")) return;
  if (requestedLesson?.id === doc.id) requestedLesson = undefined;
  library.delete(doc.id);
  if (doc.id === activeId) {
    select([...library.values()].find(item => !item.deferred)?.id);
  } else render();
  $("lesson").focus({ preventScroll: true });
  $("status").textContent = `已關閉「${doc.title}」。`;
}

function normalizeCatalogLesson(record, storage) {
  const doc = normalize(record, "未命名教材");
  doc.catalog = true;
  const draft = readCatalogAnnotations(doc.id, storage);
  if (draft?.failed) doc.storageProblem = true;
  else if (draft) {
    doc.answers = normalizeResponses(draft.responses);
    doc.savedAnswers = new Map(doc.answers);
    doc.annotations = new Map(draft.annotations);
    doc.savedAnnotations = new Map(draft.annotations);
    doc.annotationAliasConflicts = normalizeAnnotationAliasConflicts(draft.annotationAliasConflicts);
    doc.savedAnnotationAliasConflicts = new Set(doc.annotationAliasConflicts);
  }
  return doc;
}

function catalogEntry(record) {
  const { conversationId: id, title, project, projectId, subject, version } = record;
  if (typeof id !== "string" || !conversationIdPattern.test(id) || typeof title !== "string" ||
      typeof project !== "string" || typeof projectId !== "string" || typeof subject !== "string" ||
      (version !== undefined && (typeof version !== "string" || !/^[a-f0-9]{12}$/.test(version)))) {
    throw new Error("教材目錄項目格式不符");
  }
  return { id, title, project, projectId, subject, version, deferred: true };
}

function loadCourseCatalog(source) {
  const status = $("catalog-status");
  try {
    const catalog = JSON.parse(source.textContent);
    if (!Array.isArray(catalog.conversations)) {
      throw new Error("教材目錄格式錯誤");
    }
    if (Array.isArray(catalog.projects)) catalogProjects.push(...catalog.projects);
    let rejected = 0;
    for (const record of catalog.conversations) {
      try {
        addLesson(catalog.deferred ? catalogEntry(record) : normalizeCatalogLesson(record));
      } catch (error) {
        rejected++;
        console.warn("無法載入一筆課程資料", error.name);
      }
    }
    status.textContent = rejected ? `${rejected} 篇無法顯示` : "";
    status.hidden = !rejected;
    render();
  } catch (error) {
    console.warn("無法開啟教材目錄", error.name);
    status.textContent = "無法載入教材清單。";
    status.hidden = false;
  }
}

function catalogAnnotationKey(id) {
  return `lesson-desk-catalog-annotations:${id}`;
}

// 讀不懂的舊資料先另存一份，下次自動保存才不會把它蓋掉
function readCatalogAnnotations(id, storage) {
  const store = storage ?? window.localStorage;
  let raw;
  try {
    raw = store.getItem(catalogAnnotationKey(id));
    if (!raw) return;
    const entries = JSON.parse(raw);
    if (Array.isArray(entries)) return { annotations: entries, annotationAliasConflicts: [] };
    if (!entries || typeof entries !== "object" || !Array.isArray(entries.annotations)) throw new TypeError("格式不符");
    const annotationAliasConflicts = entries.annotationAliasConflicts ?? [];
    if (!Array.isArray(annotationAliasConflicts)) {
      console.warn("忽略格式不正確的本機註記錨點衝突記錄");
      return { annotations: entries.annotations, annotationAliasConflicts: [], responses: entries.responses };
    }
    return { annotations: entries.annotations, annotationAliasConflicts, responses: entries.responses };
  } catch (error) {
    console.warn("無法讀取本機課程註解", error.name);
    try {
      const backup = `lesson-desk-catalog-annotations-unreadable:${id}`;
      if (raw && !store.getItem(backup)) store.setItem(backup, raw);
    } catch {}
    return { failed: true };
  }
}

function saveCatalogAnnotations(doc, storage) {
  try {
    (storage ?? window.localStorage).setItem(catalogAnnotationKey(doc.id), JSON.stringify({
      annotations: [...doc.annotations],
      annotationAliasConflicts: [...doc.annotationAliasConflicts],
      responses: Object.fromEntries(doc.answers)
    }));
    doc.savedAnnotations = new Map(doc.annotations);
    doc.savedAnnotationAliasConflicts = new Set(doc.annotationAliasConflicts);
    doc.savedAnswers = new Map(doc.answers);
    updateDirty(doc);
    return true;
  } catch (error) {
    console.warn("無法保存本機課程註解", error.name);
    updateDirty(doc);
    return false;
  }
}

function editAnnotation(view, origin) {
  const doc = library.get(activeId);
  if (!doc || $("annotation").open) return;
  annotationBlock = { view, origin };
  const saved = doc.annotations.get(view.key);
  $("excerpt").textContent = view.text;
  $("note").value = annotationText(saved);
  $("annotation").showModal();
}

function revealAnnotationTrigger(event) {
  const target = event.target;
  if (target.closest?.(".annotation-trigger") || window.getSelection()?.toString().trim()) return;
  const block = target.closest?.(".block-content");
  const interactive = target.closest?.("a, button, input, textarea, select, summary");
  const next = block && block !== revealedBlock && !interactive ? block : undefined;
  revealedBlock?.classList.remove("annotation-revealed");
  next?.classList.add("annotation-revealed");
  revealedBlock = next;
}

document.addEventListener("click", revealAnnotationTrigger);
// 教材裡的站內連結：#lesson=教材 ID
$("lesson").addEventListener("click", event => {
  const link = event.target.closest?.('a[href^="#lesson="]');
  const lesson = link && library.get(link.getAttribute("href").slice("#lesson=".length));
  if (!lesson) return;
  event.preventDefault();
  openLesson(lesson);
});
$("cancel-note").addEventListener("click", () => $("annotation").close());
$("annotation").addEventListener("close", () => {
  if ($("annotation").open || !annotationBlock) return;
  annotationBlock.origin.focus({ preventScroll: true });
  annotationBlock = undefined;
});
$("annotation-form").addEventListener("submit", event => {
  event.preventDefault();
  const doc = library.get(activeId);
  if (!doc || !annotationBlock) return;
  const { view } = annotationBlock;
  const note = $("note").value.trim();
  const top = view.content.getBoundingClientRect().top;
  // 往前找最近一個有控制項的區塊；嵌入的元件在框裡，外面沒有按鈕可以接焦點
  let neighbor = view.content.parentElement?.previousElementSibling;
  while (neighbor && !neighbor.querySelector("button, input, select, summary")) neighbor = neighbor.previousElementSibling;
  updateAnnotation(doc, view.key, { note, guide: "", side: "right" });
  let persisted = true;
  if (doc.catalog) {
    persisted = saveCatalogAnnotations(doc);
  }
  renderAnnotation(view, doc.annotations.get(view.key));
  renderLibrary();
  // 段落收起來時，焦點交給前一個區塊的控制項
  annotationBlock.origin = view.content.isConnected ? view.trigger
    : neighbor?.querySelector("button, input, select, summary") ?? $("lesson");
  $("annotation").close();
  if (view.content.isConnected) window.scrollBy(0, view.content.getBoundingClientRect().top - top);
  $("status").textContent = !persisted ? "" : note ? "已儲存段落註解。" : "已移除段落註解。";
});
function lessonExportData(doc) {
  const data = {
    conversationId: doc.id, title: doc.title, project: doc.project, projectId: doc.projectId,
    subject: doc.subject, sourceUrl: doc.sourceUrl,
    messages: doc.messages, questions: doc.questions, annotations: Object.fromEntries(doc.annotations)
  };
  if (doc.annotationAliases.size) data.annotationAliases = [...doc.annotationAliases.values()];
  if (doc.annotationAliasConflicts.size) data.annotationAliasConflicts = [...doc.annotationAliasConflicts];
  if (doc.leadIns.size) data.leadIns = Object.fromEntries(doc.leadIns);
  if (doc.quizGroups.length) data.quizGroups = doc.quizGroups;
  if (doc.answers.size) data.responses = Object.fromEntries(doc.answers);
  return data;
}

$("save").addEventListener("click", () => {
  const doc = library.get(activeId);
  const data = lessonExportData(doc);
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const link = element("a");
  link.href = url;
  link.download = doc.title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").slice(0, 90) + "-含註解與作答.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  doc.savedAnnotations = new Map(doc.annotations);
  doc.savedAnnotationAliasConflicts = new Set(doc.annotationAliasConflicts);
  doc.savedAnswers = new Map(doc.answers);
  updateDirty(doc);
  renderLibrary();
  $("status").textContent = "已開始下載筆記檔。";
});
$("save-warning-download").addEventListener("click", () => $("save").click());
$("save-warning-dismiss").addEventListener("click", () => dismissWarning(false));
$("save-warning-never").addEventListener("click", () => dismissWarning(true));
window.addEventListener("beforeunload", event => {
  if (![...library.values()].some(doc => doc.dirty)) return;
  event.preventDefault();
  event.returnValue = true;
});

// 橫向放不下的區塊：只差一點的公式縮字放進去；仍放不下的隱藏捲動條，改用邊緣淡出提示可左右捲動
const scrollBoxes = ".table-wrap, pre, .formula.block";
const overflowObserver = new ResizeObserver(entries => {
  for (const box of new Set(entries.map(entry => entry.target.closest(scrollBoxes)))) if (box) fitOverflow(box);
});

function watchOverflow(root) {
  for (const box of root.querySelectorAll(scrollBoxes)) {
    if (box.dataset.overflowWatched !== undefined) continue;
    box.dataset.overflowWatched = "";
    box.addEventListener("scroll", () => markOverflow(box), { passive: true });
    overflowObserver.observe(box);
    // 公式排版或字型晚一步完成時外框寬不變、內容變寬，所以內容也要觀察
    if (box.firstElementChild) overflowObserver.observe(box.firstElementChild);
  }
}

function fitOverflow(box) {
  if (box.matches(".formula.block")) {
    const applied = box.style.fontSize;
    box.style.fontSize = "";
    // 以「外框寬:原始內容寬」為鍵：沒變就套回上次的字級，避免縮字又觸發觀察而來回
    const key = `${box.clientWidth}:${box.scrollWidth}`;
    if (box.dataset.fitKey === key) box.style.fontSize = applied;
    else {
      box.dataset.fitKey = key;
      // 比的是內距以內的寬度：公式本體只能用這一段。MathML 的間距不完全跟字級等比，
      // 所以每縮一次重量一次，最多縮到原字級的 80%
      const style = getComputedStyle(box);
      const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      const base = parseFloat(style.fontSize);
      const ratio = (box.clientWidth - padding) / (box.scrollWidth - padding);
      if (ratio < 1 && ratio >= .8) {
        let size = base;
        for (let step = 0; step < 4 && box.scrollWidth - box.clientWidth > 1 && size > base * .8; step++) {
          size = Math.max(base * .8, size * (box.clientWidth - padding) / (box.scrollWidth - padding) * .98);
          box.style.fontSize = `${size}px`;
        }
        if (box.scrollWidth - box.clientWidth > 1) box.style.fontSize = "";
      }
    }
  }
  markOverflow(box);
}

function markOverflow(box) {
  const max = box.scrollWidth - box.clientWidth;
  box.classList.toggle("more-start", max > 1 && box.scrollLeft > 1);
  box.classList.toggle("more-end", max > 1 && box.scrollLeft < max - 1);
  // 捲動條隱藏後，鍵盤使用者要能聚焦才捲得動
  if (max > 1) box.tabIndex = 0;
  else box.removeAttribute("tabindex");
}

for (const id of ["body", "exam-note"]) new MutationObserver(() => watchOverflow($(id))).observe($(id), { childList: true, subtree: true });

// 注音組字中不篩選，選完字才篩
$("library-search").addEventListener("input", event => { if (!event.isComposing) renderLibrary(); });
$("library-search").addEventListener("compositionend", renderLibrary);

setupTheme();
setupNavigation();
setupLocation();
render();
const catalog = $("course-catalog");
if (catalog) loadCourseCatalog(catalog);
history.scrollRestoration = "manual";
window.addEventListener("pagehide", rememberPosition);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") rememberPosition();
});
resumeLastLesson();
