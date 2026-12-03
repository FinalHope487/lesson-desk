const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "lesson-legacy-widgets.js"), "utf8"), sandbox);
const widgets = sandbox.window.LessonLegacyWidgets;
const lessonId = "6b105e39-37b8-83ee-b52d-69d0b1611217";
const messageId = "a24f9c9d-481d-46fb-bcbf-616678d56c2d";

function planFor(marker, entries) {
  const spec = widgets.specifications.find(item => item.lessonId === lessonId && item.messageId === messageId && item.marker === marker);
  assert.ok(spec, `missing ${marker} spec`);
  const blocks = [{ kind: "heading", text: marker }, { kind: "paragraph", text: "初始值：" },
    { kind: "list", items: entries.map(([key, value]) => `${key}: ${value}`) }];
  const plan = widgets.planMessage({ id: lessonId }, { id: messageId, role: "assistant" }, blocks);
  return plan.get(0);
}

test("八個原頁控制標題可定位並載入其初值", () => {
  const fixtures = [
    ["互動觀察：數列的變化趨勢", [["series", "inverse"], ["terms", "20"]]],
    ["觀察低次項如何逐漸失去影響", [["n", "10"]]],
    ["互動觀察：公比如何影響極限", [["ratio", "0.5"], ["preset", "0.5"]]],
    ["夾擠定理的幾何意義", [["terms", "20"]]],
    ["互動觀察：圓周率的內接與外切估計", [["sides", "6"]]],
    ["無窮多項如何相加成有限值？", [["terms", "4"]]],
    ["計息頻率與連續複利", [["rate", "10"], ["frequency", "12"]]],
    ["學習自我評量", Array.from({ length: 10 }, (_, index) => [`skill${index + 1}`, "false"])],
  ];
  for (const [marker, entries] of fixtures) {
    const plan = planFor(marker, entries);
    assert.equal(plan.skippedCount, 2, marker);
    assert.equal(Object.keys(plan.values).length, entries.length, marker);
  }
  assert.equal(planFor("學習自我評量", Array.from({ length: 10 }, (_, index) => [`skill${index + 1}`, "false"])).values.skill1, false);
});

test("數列趨勢、低次項與公比模型符合原頁基準並拒絕超界值", () => {
  const sequence = widgets.calculateSequenceTrend("inverse", 20);
  assert.equal(sequence.last, 0.05);
  assert.equal(sequence.limit, 0);
  assert.equal(widgets.calculateSequenceTrend("oscillate", 20).limit, null);
  assert.throws(() => widgets.calculateSequenceTrend("inverse", 21), /每次增加 4/);

  const lowOrder = widgets.calculateLowOrderTerms(10);
  assert.ok(Math.abs(lowOrder.value - 1.635897435897436) < 1e-15);
  assert.equal(lowOrder.denominator, 1.95);
  assert.throws(() => widgets.calculateLowOrderTerms(1), error => error.name === "RangeError");

  assert.match(widgets.calculateGeometricRatio(-1.2).behavior, /絕對值增大/);
  assert.match(widgets.calculateGeometricRatio(-1).behavior, /極限不存在/);
  assert.match(widgets.calculateGeometricRatio(0.5).behavior, /收斂至 0/);
  assert.match(widgets.calculateGeometricRatio(1).behavior, /收斂至 1/);
  assert.throws(() => widgets.calculateGeometricRatio(1.6), error => error.name === "RangeError");
});

test("夾擠、圓周率與部分和輸出對應來源初值及操作值", () => {
  const squeeze = widgets.calculateSqueezeSequence(20);
  assert.equal(squeeze.values[0].value, -1);
  assert.equal(squeeze.values[1].value, 0.5);
  assert.equal(squeeze.values.at(-1).upper, 0.05);
  assert.throws(() => widgets.calculateSqueezeSequence(4), error => error.name === "RangeError");

  const pi6 = widgets.calculatePiBounds("6");
  assert.ok(Math.abs(pi6.inner - 3) < 1e-12);
  assert.ok(Math.abs(pi6.outer - 3.4641016151377544) < 1e-12);
  const pi12 = widgets.calculatePiBounds(12);
  assert.ok(Math.abs(pi12.inner - 3.105828541230249) < 1e-12);
  assert.ok(Math.abs(pi12.outer - 3.2153903091734723) < 1e-12);
  assert.throws(() => widgets.calculatePiBounds(7), error => error.name === "RangeError");

  assert.equal(widgets.calculatePartialGeometricSum(4).sum, 0.9375);
  assert.equal(widgets.calculatePartialGeometricSum(4).remainder, 0.0625);
  assert.equal(widgets.calculatePartialGeometricSum(5).sum, 0.96875);
});

test("複利頻率與十項自我評量維持原頁數值", () => {
  const interest = widgets.calculateCompoundInterest(10, "12");
  assert.ok(Math.abs(interest.amount - 1104.7130674412968) < 1e-9);
  assert.ok(Math.abs(interest.continuous - 1105.1709180756477) < 1e-9);
  assert.ok(Math.abs(widgets.calculateCompoundInterest(10, 365).amount - 1105.1557816162644) < 1e-9);
  assert.throws(() => widgets.calculateCompoundInterest(0, 12), error => error.name === "RangeError");
  assert.throws(() => widgets.calculateCompoundInterest(10, 3), error => error.name === "RangeError");

  const start = Object.fromEntries(Array.from({ length: 10 }, (_, index) => [`skill${index + 1}`, false]));
  assert.equal(widgets.calculateSelfAssessment(start).summary, "0 / 10");
  start.skill1 = true;
  assert.equal(widgets.calculateSelfAssessment(start).summary, "1 / 10");
  assert.throws(() => widgets.calculateSelfAssessment({ skill1: true }), error => error.name === "RangeError");
});
