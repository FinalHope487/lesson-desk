const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "lesson-legacy-widgets.js"), "utf8"), sandbox);
const widgets = sandbox.window.LessonLegacyWidgets;

const units = {
  3: { lessonId: "6b10cdce-2d38-83ec-a4c0-549b4327b19e", messageId: "d6fda736-fb97-407f-98d1-56081dc5bc4b" },
  4: { lessonId: "6b10ce4f-6584-83e8-bea5-10ec29812ee9", messageId: "44fed0d3-8bf8-4be9-a6b0-cb61f752d10b" },
};

function planFor(unit, marker, items) {
  const { lessonId, messageId } = units[unit];
  const spec = widgets.specifications.find(item => item.lessonId === lessonId && item.messageId === messageId && item.marker === marker);
  assert.ok(spec, `missing ${marker} spec`);
  const blocks = [{ kind: "paragraph", text: marker }, { kind: "paragraph", text: "初始值：" }, { kind: "list", items }];
  const message = { id: messageId, role: "assistant" };
  return widgets.planMessage({ id: lessonId }, message, blocks).get(0);
}

test("割線互動重現來源 13 個滑桿值及端點斜率", () => {
  for (let index = 1; index <= 13; index++) {
    const h = index / 10;
    const result = widgets.calculateSecantTangent(h);
    assert.equal(result.point.x, 1);
    assert.equal(result.point.y, 1);
    assert.equal(result.movingPoint.x, 1 + h);
    assert.equal(result.movingPoint.y, (1 + h) ** 2);
    assert.ok(Math.abs(result.secantSlope - (2 + h)) < 1e-12);
    assert.equal(result.tangentSlope, 2);
  }
  assert.throws(() => widgets.calculateSecantTangent(0), error => error.name === "RangeError");
  assert.throws(() => widgets.calculateSecantTangent(0.15), error => error.name === "RangeError");
  assert.throws(() => widgets.calculateSecantTangent(1.4), error => error.name === "RangeError");
  const plan = planFor(3, "割線與切線的斜率互動示意（依講義公式重建）", ["h: 1"]);
  assert.equal(plan.values.h, 1);
  assert.equal(plan.skippedCount, 2);
});

test("牛頓法重現原頁 x₀=2 的迭代結果並防禦失效輸入", () => {
  const values = widgets.calculateNewtonMethod(2, 5);
  assert.equal(values.length, 6);
  assert.ok(Math.abs(values[1] - 1.5454545454545454) < 1e-12);
  assert.ok(Math.abs(values[2] - 1.359614915915184) < 1e-12);
  assert.ok(Math.abs(values[5] - 1.3247179572458576) < 1e-12);
  assert.throws(() => widgets.calculateNewtonMethod(NaN, 5), error => error.name === "RangeError");
  assert.throws(() => widgets.calculateNewtonMethod(Math.sqrt(1 / 3), 1), /導數過小/);
  assert.throws(() => widgets.calculateNewtonMethod(1.5, 0), /1 到 8 的整數/);
  assert.throws(() => widgets.calculateNewtonMethod(1.5, 9), /1 到 8 的整數/);
  const plan = planFor(4, "牛頓法迭代互動示意（依講義公式重建）", ["x0: 1.5", "iterations: 5"]);
  assert.equal(plan.values.x0, 1.5);
  assert.equal(plan.values.iterations, 5);
});

test("牛頓法 x₀=1.5 支援來源範圍內全部 1 到 8 次迭代", () => {
  for (let iterations = 1; iterations <= 8; iterations++) {
    const values = widgets.calculateNewtonMethod(1.5, iterations);
    assert.equal(values.length, iterations + 1);
    assert.ok(values.every(Number.isFinite));
    assert.match(widgets.summarizeNewtonMethod(values, 0), /≈/);
  }
});

test("牛頓法圖窗外的迭代會明示省略段數且保留近似結果", () => {
  const values = widgets.calculateNewtonMethod(3, 1);
  const plot = widgets.describeNewtonMethodPlot(values);
  const summary = widgets.summarizeNewtonMethod(values, plot.omittedCount);

  assert.equal(plot.omittedCount, 1);
  assert.equal(plot.visibleSegments.length, 0);
  assert.match(summary, /x₁ ≈ 2\.11538462/);
  assert.match(summary, /圖形有 1 段迭代超出 x∈\[0\.75, 2\.05\]/);
  const extremePlot = widgets.describeNewtonMethodPlot(widgets.calculateNewtonMethod(1e100, 1));
  assert.equal(extremePlot.visibleSegments.length, 0);
  assert.equal(extremePlot.omittedCount, 1);
});

test("牛頓法只把計算領域錯誤轉成輸入錯誤，繪圖錯誤繼續拋出", () => {
  const handled = [];
  assert.equal(widgets.evaluateNewtonStateSafely(
    () => widgets.calculateNewtonMethod(Math.sqrt(1 / 3), 1),
    () => assert.fail("領域錯誤不應繪圖"),
    error => handled.push(error.message)
  ), null);
  assert.match(handled[0], /導數過小/);
  assert.throws(() => widgets.evaluateNewtonStateSafely(
    () => widgets.calculateNewtonMethod(1.5, 1),
    () => { throw new Error("SVG render failure"); },
    () => assert.fail("繪圖錯誤不應交給數學錯誤處理器")
  ), /SVG render failure/);
});

test("固定周長矩形覆蓋來源半公分刻度並在 L=10 達最大面積", () => {
  for (let index = 0; index <= 36; index++) {
    const length = 1 + index * 0.5;
    const result = widgets.calculateRectangleOptimization(length);
    assert.equal(result.width, 20 - length);
    assert.equal(result.perimeter, 40);
    assert.equal(result.area, length * (20 - length));
    assert.equal(result.area, widgets.calculateRectangleOptimization(20 - length).area);
  }
  assert.equal(widgets.calculateRectangleOptimization(1).area, 19);
  assert.equal(widgets.calculateRectangleOptimization(19).area, 19);
  assert.equal(widgets.calculateRectangleOptimization(10).area, 100);
  assert.throws(() => widgets.calculateRectangleOptimization(0.5), error => error.name === "RangeError");
  assert.throws(() => widgets.calculateRectangleOptimization(1.25), error => error.name === "RangeError");
  assert.throws(() => widgets.calculateRectangleOptimization(19.5), error => error.name === "RangeError");
  const plan = planFor(4, "固定周長矩形面積互動示意（依講義公式重建）", ["length: 10"]);
  assert.equal(plan.values.length, 10);
});
