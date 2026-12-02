const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

test("quiz-fill lists choice questions with omitted title and answers without undefined text", () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "quiz-fill-test-"));
  try {
    const lessons = path.join(scratch, "lessons");
    fs.mkdirSync(lessons);
    const record = {
      title: "fixture",
      quizGroups: [{ start: "check", questions: [{
        type: "choice",
        prompt: "P?",
        multiple: false,
        options: [{ value: "A", label: "A. x" }, { value: "B", label: "B. y" }],
      }] }],
    };
    const source = "document.currentScript.lessonRecord = JSON.parse(" + JSON.stringify(JSON.stringify(record)) + ");\n";
    fs.writeFileSync(path.join(lessons, "fixture.js"), source);
    const result = spawnSync(process.execPath, [path.join(__dirname, "../quiz-fill.js"), "todo", "fixture", "--dir", lessons, "--text"], { encoding: "utf8" });
    assert.equal(result.status, 0, `exit=${result.status}\n${result.stderr}`);
    assert.match(result.stdout, /待填 1/);
    assert.match(result.stdout, /P\?/);
    assert.doesNotMatch(result.stdout, /undefined/);
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
});
