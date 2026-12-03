const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const root = path.join(__dirname, "..");
const candidateSources = [
  { unit: 3, lessonId: "6b10cdce-2d38-83ec-a4c0-549b4327b19e", messageId: "d6fda736-fb97-407f-98d1-56081dc5bc4b", run: "unit3-secants-v2-20261203", expected: [{ marker: "割線與切線的斜率互動示意（依講義公式重建）", values: { h: 1 } }] },
  { unit: 4, lessonId: "6b10ce4f-6584-83e8-bea5-10ec29812ee9", messageId: "44fed0d3-8bf8-4be9-a6b0-cb61f752d10b", run: "unit4-calculus-widgets-v3-visuals-20261204", expected: [
    { marker: "牛頓法迭代互動示意（依講義公式重建）", values: { x0: 1.5, iterations: 5 } },
    { marker: "固定周長矩形面積互動示意（依講義公式重建）", values: { length: 10 } },
  ] },
  { unit: 5, lessonId: "6b10cf0e-09f4-83ec-93de-2e8346059324", messageId: "aa401177-bab4-4ecc-b7fc-ab999d5fc6a3", run: "unit5-riemann-v2-20261203", expected: [{ marker: "右端點黎曼和互動示意（依來源公式重建）", values: { n: 4 } }] },
  { unit: 6, lessonId: "6b10cf6b-6dec-83e8-88d2-109e7d3aa3cb", messageId: "", run: "unit6-integral-application-diagrams-v4-20261204", expected: [] },
];
const candidatePaths = candidateSources.map(item => path.join(root, ".course-batch", "imports", item.lessonId, item.run, "candidate.json"));
const hasCandidates = candidatePaths.every(file => fs.existsSync(file));

const widgetSandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(root, "lesson-legacy-widgets.js"), "utf8"), widgetSandbox);
const widgets = widgetSandbox.window.LessonLegacyWidgets;
const markdownSandbox = { window: {}, marked: require("../marked.umd.js") };
vm.runInNewContext(fs.readFileSync(path.join(root, "lesson-markdown.js"), "utf8") + "\nthis.LessonMarkdown = LessonMarkdown;", markdownSandbox);
const readerSource = fs.readFileSync(path.join(root, "reader.js"), "utf8");
const normalizerStart = readerSource.indexOf("function normalizeQuizGroups(");
const normalizerEnd = readerSource.indexOf("\nfunction normalizeQuestion(", normalizerStart);
assert.ok(normalizerStart >= 0 && normalizerEnd > normalizerStart, "Reader quiz normalizer boundaries must remain identifiable");
const normalizationSandbox = {};
vm.runInNewContext(readerSource.slice(normalizerStart, normalizerEnd) +
  "\nglobalThis.normalizeQuizGroups = normalizeQuizGroups;", normalizationSandbox);
const svgSourceStart = readerSource.indexOf("function svgImageSource(");
const svgSourceEnd = readerSource.indexOf("\nfunction blockElement(", svgSourceStart);
assert.ok(svgSourceStart >= 0 && svgSourceEnd > svgSourceStart, "Reader SVG source helper boundaries must remain identifiable");
const svgSandbox = {};
vm.runInNewContext(readerSource.slice(svgSourceStart, svgSourceEnd) +
  "\nglobalThis.svgImageSource = svgImageSource;", svgSandbox);
const parserStart = readerSource.indexOf("const chartMarker =");
const parserEnd = readerSource.indexOf("\nfunction tableCells(", parserStart);
const presentationStart = readerSource.indexOf("function markdownPresentation(", parserEnd);
const presentationEnd = readerSource.indexOf("\nfunction appendMarkdown(", presentationStart);
assert.ok(parserStart >= 0 && parserEnd > parserStart && presentationStart > parserEnd && presentationEnd > presentationStart,
  "Reader parser boundaries must remain identifiable");
const readerParserSource = readerSource.slice(parserStart, parserEnd) + "\n" +
  readerSource.slice(presentationStart, presentationEnd) +
  "\nglobalThis.__readerTest = { markdownBlocks, markdownPresentation, startsQuizGroupUntil, quizGroupStopIndex, ensureEssayAnswerArea };";
const readerSandbox = { LessonMarkdown: markdownSandbox.LessonMarkdown };
vm.runInNewContext(readerParserSource, readerSandbox);

test("新版候選經 Markdown parser 後，U3–U5 widgets 與初值只映射到正確訊息", { skip: !hasCandidates && "需本機私有 U3–U5 candidate.json" }, () => {
  for (const [index, entry] of candidateSources.entries()) {
    if (!entry.messageId) continue;
    const candidate = JSON.parse(fs.readFileSync(candidatePaths[index], "utf8"));
    const message = candidate.messages.find(item => item.id === entry.messageId && item.role === "assistant");
    assert.ok(message, `U${entry.unit} candidate must contain its assistant message`);

    for (const expected of entry.expected) {
      assert.equal(message.text.split(expected.marker).length - 1, 1, `U${entry.unit} marker must be unique`);
      const blocks = readerSandbox.__readerTest.markdownBlocks(message.text);
      const presentation = readerSandbox.__readerTest.markdownPresentation(message.text, blocks);

      const planned = widgets.planMessage({ id: candidate.conversationId }, message, blocks);
      const match = [...planned].find(([, widget]) => widget.spec.marker === expected.marker);
      assert.ok(match, `U${entry.unit} marker must map to one widget`);
      const [blockIndex, widget] = match;
      assert.deepEqual(JSON.parse(JSON.stringify(widget.values)), expected.values);
      assert.equal(widget.skippedCount, 2);

      const block = blocks[blockIndex];
      assert.equal(block.kind, "paragraph");
      assert.equal(block.text, expected.marker);
      assert.notEqual(presentation.get(blockIndex)?.continuation, true, `U${entry.unit} widget marker must remain a visible Reader block`);
      for (const group of candidate.quizGroups) {
        const start = blocks.findIndex(item => item.text?.includes(group.start));
        const end = readerSandbox.__readerTest.quizGroupStopIndex(blocks, start, group);
        if (start >= 0) assert.ok(blockIndex < start || blockIndex >= end, `U${entry.unit} widget must not be inside quiz replacement interval`);
      }

      assert.equal(widgets.planMessage({ id: candidate.conversationId }, { ...message, role: "user" }, blocks).size, 0);
      assert.equal(widgets.planMessage({ id: candidate.conversationId }, { ...message, id: "wrong-message" }, blocks).size, 0);
    }

    assert.equal(widgets.planMessage({ id: "wrong-lesson" }, message, readerSandbox.__readerTest.markdownBlocks(message.text)).size, 0);
  }
});

test("U3–U6 題組邊界在 Reader 區塊中各自可定位", { skip: !hasCandidates && "需本機私有 U3–U6 candidate.json" }, () => {
  for (const [index, entry] of candidateSources.entries()) {
    const candidate = JSON.parse(fs.readFileSync(candidatePaths[index], "utf8"));
    const message = candidate.messages.find(item => item.role === "assistant" && (!entry.messageId || item.id === entry.messageId));
    assert.ok(message, `U${entry.unit} candidate must contain its assistant message`);
    const blocks = readerSandbox.__readerTest.markdownBlocks(message.text);

    for (const group of candidate.quizGroups) {
      const start = blocks.findIndex(block => block.text?.trim() === group.start.trim());
      assert.notEqual(start, -1, `U${entry.unit} quiz group start must be a Reader block: ${group.start}`);
      if (!group.until) continue;
      const matches = blocks.flatMap((block, blockIndex) =>
        blockIndex > start && readerSandbox.__readerTest.startsQuizGroupUntil(block, group.until) ? [blockIndex] : []);
      assert.equal(matches.length, 1, `U${entry.unit} quiz group end must be one later Reader block: ${group.until}`);
    }
  }
});

test("U4 二階導數題組只取代原題，後續教學內容與 SVG 保留", { skip: !hasCandidates && "需本機私有 U4 candidate.json" }, () => {
  const entry = candidateSources.find(item => item.unit === 4);
  const candidate = JSON.parse(fs.readFileSync(candidatePaths[1], "utf8"));
  const message = candidate.messages.find(item => item.role === "assistant" && item.id === entry.messageId);
  const blocks = readerSandbox.__readerTest.markdownBlocks(message.text);
  const group = candidate.quizGroups.find(item => item.start === "理解檢查 2｜二階導數代表什麼？");
  const start = blocks.findIndex(block => block.text?.trim() === group.start);
  const stop = readerSandbox.__readerTest.quizGroupStopIndex(blocks, start, group);
  assert.equal(blocks[stop - 1].text.includes("提交多選答案"), true);
  assert.equal(blocks[stop].text, "局部極值與整體最大、最小值");
  assert.ok(blocks.slice(stop).some(block => block.kind === "code" && block.language === "svg"),
    "lesson SVG after the original quiz must remain outside the replacement range");
});

test("沒有 SVG namespace 的 Graphable 輸出可作為瀏覽器圖片解碼", { skip: !hasCandidates && "需本機私有 U6 candidate.json" }, () => {
  const candidate = JSON.parse(fs.readFileSync(candidatePaths[3], "utf8"));
  const message = candidate.messages.find(item => item.role === "assistant");
  const svgBlock = readerSandbox.__readerTest.markdownBlocks(message.text)
    .find(block => block.kind === "code" && block.language === "svg" && /<foreignObject\b/.test(block.text));
  assert.ok(svgBlock, "U6 source must include the Graphable SVG that failed Chrome decoding");
  const repaired = svgSandbox.svgImageSource(svgBlock.text);
  assert.match(repaired, /^<svg\b[^>]*\bxmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.equal(svgSandbox.svgImageSource('<svg xmlns="custom"><g/></svg>'), '<svg xmlns="custom"><g/></svg>');
});

test("申論題的文字 parts 缺作答區時只補一個可保存作答欄", () => {
  const ensureArea = readerSandbox.__readerTest.ensureEssayAnswerArea;
  assert.equal(typeof ensureArea, "function");
  const repaired = ensureArea({ type: "essay", placeholder: "寫下推導", parts: [{ text: "說明你的理由。" }] });
  assert.deepEqual(JSON.parse(JSON.stringify(repaired)), [
    { text: "說明你的理由。" },
    { area: { hint: "寫下推導" } },
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(ensureArea({ type: "essay", prompt: "求最大值。", parts: [] }))), [
    { text: "求最大值。" },
    { area: { hint: "在這裡寫下你的作答" } },
  ]);
  const existing = [{ text: "計算。" }, { area: { hint: "答案" } }];
  assert.equal(ensureArea({ type: "essay", parts: existing }), existing);
  const choiceParts = [{ text: "選出正確敘述。" }];
  assert.equal(ensureArea({ type: "choice", parts: choiceParts }), choiceParts);
});

test("多選題把 HTML 預設 on 值按選項標籤還原成答案代號", () => {
  const [group] = normalizationSandbox.normalizeQuizGroups([{
    start: "檢查",
    questions: [{
      type: "choice",
      prompt: "選出正確敘述。",
      multiple: true,
      answers: ["b", "c"],
      options: [
        { value: "on", label: "A. 錯誤選項" },
        { value: "on", label: "B. 正確選項一" },
        { value: "on", label: "C. 正確選項二" },
      ],
    }],
  }]);
  assert.deepEqual(JSON.parse(JSON.stringify(group.questions[0].options.map(option => option.value))), ["A", "b", "c"]);
  assert.deepEqual(JSON.parse(JSON.stringify(group.questions[0].answers)), ["b", "c"]);
});

test("U4–U6 實際候選多選題經正規化後保留正解", { skip: !hasCandidates && "需本機私有 U3–U6 candidate.json" }, () => {
  for (const entry of candidateSources.filter(item => item.unit >= 4)) {
    const candidate = JSON.parse(fs.readFileSync(path.join(root, ".course-batch", "imports", entry.lessonId, entry.run, "candidate.json"), "utf8"));
    for (const group of candidate.quizGroups) {
      const [normalized] = normalizationSandbox.normalizeQuizGroups([group]);
      for (const [questionIndex, question] of group.questions.entries()) {
        if (question.type !== "choice" || !question.answers?.length) continue;
        assert.deepEqual(JSON.parse(JSON.stringify(normalized.questions[questionIndex].answers)), question.answers,
          `U${entry.unit} group ${group.start} question ${questionIndex + 1} must retain its configured answers`);
      }
    }
  }
});
