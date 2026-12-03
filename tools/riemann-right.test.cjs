const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "lesson-legacy-widgets.js"), "utf8"), sandbox);
const widgets = sandbox.window.LessonLegacyWidgets;
const lessonId = "6b10cf0e-09f4-83ec-93de-2e8346059324";
const messageId = "aa401177-bab4-4ecc-b7fc-ab999d5fc6a3";

test("右端點黎曼和符合來源初值與精確積分的收斂方向", () => {
  const initial = widgets.calculateRightRiemann(4);
  assert.equal(initial.rectangles.length, 4);
  assert.equal(initial.dx, 0.25);
  assert.equal(initial.approximation, 0.46875);
  assert.equal(initial.exact, 1 / 3);
  assert.ok(initial.error > 0);
  let previous = Infinity;
  for (let n = 2; n <= 24; n++) {
    const result = widgets.calculateRightRiemann(n);
    const expected = (n + 1) * (2 * n + 1) / (6 * n ** 2);
    assert.equal(result.rectangles.length, n);
    assert.equal(result.rectangles[0].left, 0);
    assert.equal(result.rectangles[n - 1].right, 1);
    assert.ok(Math.abs(result.approximation - expected) < 1e-12);
    assert.ok(result.approximation > result.exact);
    assert.ok(result.approximation < previous);
    for (const [index, rectangle] of result.rectangles.entries()) {
      assert.equal(rectangle.left, index / n);
      assert.equal(rectangle.right, (index + 1) / n);
      assert.equal(rectangle.height, rectangle.right ** 2);
      assert.ok(Math.abs(rectangle.area - rectangle.height * (rectangle.right - rectangle.left)) < 1e-12);
    }
    previous = result.approximation;
  }
});

test("右端點黎曼和拒絕控制範圍外或非整數 n", () => {
  for (const value of [1, 2.5, 25, NaN, Infinity]) {
    assert.throws(() => widgets.calculateRightRiemann(value), error =>
      error.name === "RangeError" && /2 到 24 的整數/.test(error.message));
  }
});

test("講義標記與初始值會映射到右端點黎曼和控制", () => {
  const spec = widgets.specifications.find(item => item.lessonId === lessonId && item.messageId === messageId);
  assert.ok(spec);
  const blocks = [
    { kind: "paragraph", text: spec.marker },
    { kind: "paragraph", text: "初始值：" },
    { kind: "list", items: ["n: 4"] },
  ];
  const message = { id: messageId, role: "assistant" };
  const plan = widgets.planMessage({ id: lessonId }, message, blocks);
  assert.equal(plan.get(0).values.n, 4);
  assert.equal(plan.get(0).skippedCount, 2);
  for (const initial of ["n: 25", "n: 4.5"]) {
    const invalidBlocks = [...blocks.slice(0, 2), { kind: "list", items: [initial] }];
    assert.throws(() => widgets.planMessage({ id: lessonId }, message, invalidBlocks), error =>
      error.name === "RangeError" && /控制範圍或刻度/.test(error.message));
  }
  assert.equal(widgets.planMessage({ id: "wrong-lesson" }, message, blocks).size, 0);
  assert.equal(widgets.planMessage({ id: lessonId }, { ...message, id: "wrong-message" }, blocks).size, 0);
  assert.equal(widgets.planMessage({ id: lessonId }, { ...message, role: "user" }, blocks).size, 0);
});
