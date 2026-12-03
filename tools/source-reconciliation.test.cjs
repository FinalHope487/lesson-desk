const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const root = path.join(__dirname, "..");
const reconciliationPath = path.join(root, ".course-batch", "source-item-reconciliation-units3-6.json");
const units = {
  3: { id: "6b10cdce-2d38-83ec-a4c0-549b4327b19e", run: "unit3-secants-v2-20261203" },
  4: { id: "6b10ce4f-6584-83e8-bea5-10ec29812ee9", run: "unit4-calculus-widgets-v3-visuals-20261204" },
  5: { id: "6b10cf0e-09f4-83ec-93de-2e8346059324", run: "unit5-riemann-v2-20261203" },
  6: { id: "6b10cf6b-6dec-83e8-88d2-109e7d3aa3cb", run: "unit6-integral-application-diagrams-v4-20261204" },
};
const sourcePaths = Object.entries(units).map(([unit, spec]) =>
  path.join(root, ".course-batch", "imports", spec.id, spec.run, "source-capture.json"));
const u6OriginalSourcePath = path.join(root, ".course-batch", "imports", units[6].id, "unit6-source-20261203", "source-capture.json");
const u6ButtonIcons = new Map([
  [2, 5, "分享"], [3, 6, "複製學習區塊運算式"], [4, 7, "展開圖形"], [5, 8, "Hide"],
  [6, 9, "Delete"], [7, 10, "Hide"], [8, 11, "Delete"], [9, 12, "Add More"],
  [13, 13, "Expand x-axis"], [14, 14, "Expand y-axis"], [15, 15, "Window"], [16, 16, "Reset viewport"],
  [20, 19, "分享圖像"], [21, 20, "新增至我的最愛"],
  [22, 26, "分享"], [23, 27, "複製學習區塊運算式"], [24, 28, "展開圖形"], [25, 29, "Hide"],
  [26, 30, "Delete"], [27, 31, "Add More"], [31, 32, "Expand x-axis"], [32, 33, "Expand y-axis"],
  [33, 34, "Window"], [34, 35, "Reset viewport"],
  [37, 38, "分享圖像"], [38, 39, "新增至我的最愛"], [40, 41, "分享圖像"], [41, 42, "新增至我的最愛"],
  [43, 44, "分享圖像"], [44, 45, "新增至我的最愛"], [47, 52, "查看分析"],
].map(([assetIndex, controlIndex, label]) => [assetIndex, { controlIndex, label }]));
const hasPrivateSources = fs.existsSync(reconciliationPath) && sourcePaths.every(file => fs.existsSync(file));
const widgetSandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(root, "lesson-legacy-widgets.js"), "utf8"), widgetSandbox);
const widgets = widgetSandbox.window.LessonLegacyWidgets;

function resolvePointer(document, pointer) {
  return pointer.split("/").slice(1).reduce((value, part) => {
    const key = decodeURIComponent(part).replace(/~1/g, "/").replace(/~0/g, "~");
    return value?.[key];
  }, document);
}

test("U3–U6 source reconciliation is unique, evidenced, and points to real source/candidate data", {
  skip: !hasPrivateSources && "需本機 .course-batch 的來源擷取與對帳資料",
}, () => {
  const reconciliation = JSON.parse(fs.readFileSync(reconciliationPath, "utf8"));
  const captures = new Map(Object.entries(units).map(([unit, spec]) => [
    Number(unit),
    JSON.parse(fs.readFileSync(path.join(root, ".course-batch", "imports", spec.id, spec.run, "source-capture.json"), "utf8")),
  ]));
  const u6OriginalCapture = JSON.parse(fs.readFileSync(u6OriginalSourcePath, "utf8"));
  const u6CandidateCapture = captures.get(6);
  const u6MessageId = "7d8c7254-71ea-4268-a642-f663b5303742";
  const u6OriginalBlock = u6OriginalCapture.messages.find(message => message.id === u6MessageId)?.blocks?.[0];
  const u6CandidateBlock = u6CandidateCapture.messages.find(message => message.id === u6MessageId)?.blocks?.[0];
  assert.ok(u6OriginalBlock?.html, "original U6 capture must retain the Graphable source HTML");
  assert.deepEqual(u6CandidateCapture.messages, u6OriginalCapture.messages,
    "candidate attempt must preserve the original U6 messages and raw block capture");
  assert.equal(
    (u6OriginalBlock.html.match(/data-conversation-learning-type="GRAPHABLE_FUNCTION_V2"/g) ?? []).length,
    1,
    "original U6 HTML must contain exactly one explicit Graphable learning block",
  );
  for (const [rowId, label] of [["expression-1", "Expression 1"], ["expression-2", "Expression 2"]]) {
    const rowMarker = `data-graph-row-id="${rowId}"`;
    const rowStart = u6OriginalBlock.html.indexOf(rowMarker);
    assert.notEqual(rowStart, -1, `original U6 HTML must contain ${rowId}`);
    const nextRowStart = u6OriginalBlock.html.indexOf("data-graph-row-id=\"", rowStart + rowMarker.length);
    const rowHtml = u6OriginalBlock.html.slice(rowStart, nextRowStart < 0 ? undefined : nextRowStart);
    const mathFields = [...rowHtml.matchAll(/<math-field\b[^>]*>/g)];
    assert.equal(mathFields.length, 1, `${rowId} must contain exactly one math-field in original U6 HTML`);
    assert.match(mathFields[0][0], new RegExp(`\\baria-label="${label}"`), `${rowId} math-field label must match`);
    assert.equal((rowHtml.match(new RegExp(`aria-label="${label}"`, "g")) ?? []).length, 1,
      `${rowId} label must be unique in its source row`);
  }
  const u6Supplements = u6CandidateCapture.supplementalControls ?? [];
  assert.equal(u6Supplements.length, 3, "U6 candidate capture must retain all three live Graphable formula fields");
  const expectedU6Fields = [
    { graphIndex: 0, rowId: "expression-1", label: "Expression 1", itemIndex: "expression-1", value: "y=2x" },
    { graphIndex: 0, rowId: "expression-2", label: "Expression 2", itemIndex: "expression-2", value: "y=x^2" },
    { graphIndex: 1, rowId: "expression-1", label: "Expression 1", itemIndex: "graph-2:expression-1", value: "y=x-2" },
  ];
  for (const { graphIndex, rowId, label, itemIndex, value } of expectedU6Fields) {
    const supplement = u6Supplements.find(item => item.graphBlockIndex === graphIndex && item.dataGraphRowId === rowId);
    assert.ok(supplement, `U6 capture must supplement Graphable ${graphIndex + 1} ${rowId}`);
    assert.equal(supplement.label, label);
    assert.equal(supplement.initialExpression, value, "record the live math-field value observed in the source page");
    if (graphIndex === 1) {
      assert.match(supplement.html ?? "", /^<math-field\b[^>]*aria-label="Expression 1"/,
        "the second Graphable supplement must retain its observed math-field markup");
      assert.equal(supplement.observedGraphExpression, "y = x − 2",
        "the second Graphable's visible formula must come from the rendered source DOM");
    }
    const ledgerItem = JSON.parse(fs.readFileSync(reconciliationPath, "utf8")).items.find(item =>
      item.unit === 6 && item.sourceKind === "html" && item.itemIndex === itemIndex);
    assert.ok(ledgerItem, `${itemIndex} must have a reconciliation row`);
    assert.equal(ledgerItem.classification, "decorative-excluded");
    assert.equal(ledgerItem.blocking, false);
    assert.equal(ledgerItem.candidateRef, null);
  }
  const keys = new Set();
  const candidateRefs = new Set();
  const dataUrlSvgMappings = new Map();
  const counts = { restored: 0, "decorative-excluded": 0, "duplicate-mapped": 0, pending: 0 };

  for (const item of reconciliation.items) {
    const key = [item.unit, item.sourceMessageId, item.blockIndex, item.itemType, item.itemIndex].join(":");
    assert.ok(!keys.has(key), "duplicate source identifier: " + key);
    keys.add(key);
    assert.ok(item.evidence.trim(), "missing evidence: " + key);
    assert.ok(Object.hasOwn(counts, item.classification), "unknown classification: " + key);
    counts[item.classification] += 1;

    const message = captures.get(item.unit)?.messages.find(candidate => candidate.id === item.sourceMessageId);
    const block = message?.blocks?.[item.blockIndex];
    const supplemental = item.sourceKind === "html";
    const sourceItems = supplemental ? captures.get(item.unit)?.supplementalControls
      : item.itemType.startsWith("asset:") ? block?.assets : block?.controls;
    const sourceItem = supplemental
      ? sourceItems?.find(candidate => candidate.dataGraphRowId === item.itemIndex ||
        item.itemIndex === `graph-${(candidate.graphBlockIndex ?? 0) + 1}:${candidate.dataGraphRowId}`)
      : sourceItems?.[item.itemIndex];
    assert.ok(sourceItem, "source item does not exist: " + key);
    if (supplemental) {
      assert.equal(item.itemType, "control:math-field", "HTML supplement type mismatch: " + key);
      assert.equal(sourceItem.sourceMessageId, item.sourceMessageId, "supplemental control message mismatch: " + key);
      assert.equal(sourceItem.blockIndex, item.blockIndex, "supplemental control block mismatch: " + key);
      assert.equal(sourceItem.sourceKind, "html", "supplemental control source kind mismatch: " + key);
    }

    if (item.classification === "pending") {
      assert.equal(item.blocking, true, "pending source item must block: " + key);
      assert.equal(item.candidateRef, null, "pending source item must not claim a mapping: " + key);
      continue;
    }

    if (item.classification === "decorative-excluded") {
      assert.equal(item.blocking, false, "excluded item must not block: " + key);
      assert.equal(item.candidateRef, null, "excluded item must not claim a candidate mapping: " + key);
      if (item.itemType === "control:button") {
        const sourceLabel = sourceItems[item.itemIndex].label;
        if (item.unit === 6 && ((item.itemIndex >= 5 && item.itemIndex <= 17) || (item.itemIndex >= 26 && item.itemIndex <= 36))) {
          assert.ok(item.evidence.includes(JSON.stringify(sourceLabel)), "excluded Graphable or host control evidence must cite its live DOM label: " + key);
          assert.ok(item.evidence.includes("Graphable") || item.evidence.includes("宿主回饋入口"),
            "excluded U6 control evidence must identify the editor or host purpose: " + key);
          continue;
        }
        const previewControls = block.controls;
        const previewStart = sourceLabel.startsWith("Open ") ? item.itemIndex
          : sourceLabel === "分享圖像" ? item.itemIndex - 1
            : sourceLabel === "新增至我的最愛" ? item.itemIndex - 2 : -1;
        assert.ok(previewStart >= 0, "excluded source control must identify an image-preview action: " + key);
        assert.match(previewControls[previewStart]?.label ?? "", /^Open .+$/,
          "image-preview action group must start with its external source title: " + key);
        assert.equal(previewControls[previewStart + 1]?.label, "分享圖像", "preview group must include image-share action: " + key);
        assert.equal(previewControls[previewStart + 2]?.label, "新增至我的最愛", "preview group must include favorite action: " + key);
        assert.ok(item.evidence.includes(JSON.stringify(sourceLabel)), "excluded control evidence must cite its source label: " + key);
      } else {
        if (item.unit === 6 && item.itemType === "control:math-field") {
          const expectedExpression = item.itemIndex === "expression-1" ? "y=2x"
            : item.itemIndex === "expression-2" ? "y=x^2" : "y=x-2";
          const expectedDisplay = item.itemIndex === "expression-1" ? "y=2x"
            : item.itemIndex === "expression-2" ? "y=x²" : "y=x−2";
          assert.equal(sourceItem.initialExpression, expectedExpression, "excluded Graphable editor must cite its live initial formula: " + key);
          assert.ok(item.evidence.includes(expectedDisplay), "excluded Graphable editor evidence must cite its formula: " + key);
          continue;
        }
        const sourceAsset = sourceItems[item.itemIndex];
        if (item.unit === 6 && item.itemType === "asset:canvas") {
          assert.equal(sourceAsset.tag, "canvas", "excluded U6 canvas source type must be preserved: " + key);
          assert.ok(item.evidence.includes("aria-hidden") && item.evidence.includes("jsxgraph-"),
            "excluded U6 canvas must have DOM evidence that it is a hidden Graphable render layer: " + key);
          continue;
        }
        const sourceButtonIcon = item.unit === 6 ? u6ButtonIcons.get(item.itemIndex) : undefined;
        if (sourceButtonIcon) {
          const sourceControl = block.controls[sourceButtonIcon.controlIndex];
          assert.equal(sourceControl?.role, "button", "excluded SVG must belong to a source button: " + key);
          assert.equal(sourceControl?.label, sourceButtonIcon.label, "excluded SVG must cite its source button label: " + key);
          assert.ok(item.evidence.includes(`control ${sourceButtonIcon.controlIndex}`), "excluded SVG evidence must cite its source control index: " + key);
          assert.ok(item.evidence.includes(sourceButtonIcon.label), "excluded SVG evidence must cite its source control label: " + key);
        }
        const spriteIcon = item.evidence.match(/(codex-icon-arrow-up-open-base-light-20|codex-icon-bookmark-light-20)/)?.[1];
        if (spriteIcon) {
          assert.ok(sourceAsset.svg?.includes(spriteIcon), "excluded SVG must contain the cited sprite icon: " + key);
          if (sourceButtonIcon) {
            assert.equal(block.controls[sourceButtonIcon.controlIndex]?.label, sourceButtonIcon.label,
              "excluded sprite icon must map to the exact source button: " + key);
          } else {
            const expectedAction = spriteIcon.includes("arrow-up-open") ? /^Open .+$/ : /^新增至我的最愛$/;
            assert.ok(block.controls.some(control => expectedAction.test(control.label ?? "")),
              "excluded sprite icon must have a matching preview action: " + key);
          }
        } else {
          assert.ok(
            /data-d-component="icon"|google\.com\/s2\/favicons\?|codex-icon-code-light-16/.test(item.evidence) || sourceButtonIcon,
            "excluded asset needs explicit icon evidence: " + key,
          );
        }
      }
      continue;
    }

    assert.equal(item.blocking, false, "mapped item must not block: " + key);
    assert.ok(item.candidateRef, "mapped item needs a candidate target: " + key);
    assert.ok(!candidateRefs.has(item.candidateRef), "candidate target is not unique: " + item.candidateRef);
    candidateRefs.add(item.candidateRef);

    const jsonRef = item.candidateRef.match(/^(.+\.json)#(\/[^@]*)(?:@anchor=(.+))?$/);
    if (jsonRef) {
      const candidatePath = path.resolve(root, jsonRef[1]);
      assert.ok(fs.existsSync(candidatePath), "candidate file does not exist: " + item.candidateRef);
      const candidate = JSON.parse(fs.readFileSync(candidatePath, "utf8"));
      const target = resolvePointer(candidate, jsonRef[2]);
      assert.ok(target !== undefined, "candidate pointer does not resolve: " + item.candidateRef);
      if (jsonRef[3]) {
        assert.equal(typeof target, "string", "anchored candidate pointer must resolve to text: " + item.candidateRef);
        assert.ok(target.includes(jsonRef[3]), "candidate text anchor does not resolve: " + item.candidateRef);
        assert.ok(target.includes("```svg"), "candidate text must contain a restored SVG block: " + item.candidateRef);

        if ([4, 6].includes(item.unit) && item.itemType === "asset:img" && item.classification === "restored") {
          const sourceUrl = sourceItems[item.itemIndex].url;
          const dataUrlPrefix = "data:image/svg+xml;charset=utf-8,";
          if (sourceUrl?.startsWith(dataUrlPrefix)) {
            const sourceSvg = decodeURIComponent(sourceUrl.slice(dataUrlPrefix.length));
            const svgFences = [...target.matchAll(/```svg\s*([\s\S]*?)\s*```/g)];
            const exactFences = svgFences.filter(match => match[1].trim() === sourceSvg);
            assert.equal(exactFences.length, 1, "source SVG must appear exactly once in its candidate message: " + key);
            const fence = exactFences[0];
            const anchorPositions = [];
            for (let position = target.indexOf(jsonRef[3]); position >= 0; position = target.indexOf(jsonRef[3], position + 1)) {
              anchorPositions.push(position);
            }
            const fenceEnd = fence.index + fence[0].length;
            const nearestAnchorGap = Math.min(...anchorPositions.map(position =>
              position < fence.index ? fence.index - position : position > fenceEnd ? position - fenceEnd : 0));
            assert.ok(nearestAnchorGap <= 256, "source SVG must sit beside its cited candidate anchor: " + key);
            const mappings = dataUrlSvgMappings.get(item.unit) ?? [];
            mappings.push({ itemIndex: item.itemIndex, position: fence.index });
            dataUrlSvgMappings.set(item.unit, mappings);
          } else {
            assert.equal(item.unit, 6, "non-data image reconstruction is only expected for U6: " + key);
            assert.ok(item.evidence.includes(JSON.stringify(sourceItems[item.itemIndex].label)),
              "reconstructed U6 preview must cite the source alt label: " + key);
            assert.ok(target.includes(jsonRef[3]), "reconstructed U6 concept must resolve at its unique text anchor: " + key);
          }
        }
      }
    } else {
      assert.match(item.candidateRef, /^LessonLegacyWidgets\.specifications\[type=[\w]+\](?:\.controls\[key=[\w]+\])?$/,
        "unsupported widget reference: " + item.candidateRef);
      const type = item.candidateRef.match(/type=([\w]+)/)?.[1];
      const controlKey = item.candidateRef.match(/controls\[key=([\w]+)\]/)?.[1];
      const spec = widgets.specifications.find(candidate => candidate.type === type &&
        candidate.lessonId === units[item.unit].id && candidate.messageId === item.sourceMessageId);
      assert.ok(spec, "widget reference must match the source lesson and message: " + item.candidateRef);
      if (controlKey) {
        const control = spec.controls.find(candidate => candidate.key === controlKey);
        assert.ok(control, "widget reference control key does not resolve: " + item.candidateRef);
        if (item.unit === 4 && item.itemType === "control:text" && item.itemIndex === 16) {
          assert.equal(sourceItems[item.itemIndex].role, "text");
          assert.equal(String(control.initial), sourceItems[item.itemIndex].value);
          assert.equal(controlKey, "x0");
        }
      }
    }
  }

  assert.equal(keys.size, reconciliation.totals.total);
  const coveredSourceItems = new Set(reconciliation.items.map(item => [
    item.unit, item.sourceMessageId, item.blockIndex,
    item.sourceKind === "html" ? "supplementalControls"
      : item.itemType.startsWith("asset:") ? "assets" : "controls", item.itemIndex,
  ].join(":")));
  const expectedSourceItems = new Set();
  for (const [unit, capture] of captures) {
    for (const message of capture.messages) {
      for (const [blockIndex, sourceBlock] of message.blocks.entries()) {
        for (const [collection, sourceItems] of [["assets", sourceBlock.assets], ["controls", sourceBlock.controls]]) {
          for (let itemIndex = 0; itemIndex < (sourceItems?.length ?? 0); itemIndex++) {
            expectedSourceItems.add([unit, message.id, blockIndex, collection, itemIndex].join(":"));
          }
        }
      }
    }
    for (const sourceItem of (capture.supplementalControls ?? [])) {
      const itemIndex = sourceItem.graphBlockIndex
        ? `graph-${sourceItem.graphBlockIndex + 1}:${sourceItem.dataGraphRowId}` : sourceItem.dataGraphRowId;
      expectedSourceItems.add([
        unit, sourceItem.sourceMessageId, sourceItem.blockIndex, "supplementalControls", itemIndex,
      ].join(":"));
    }
  }
  assert.equal(coveredSourceItems.size, expectedSourceItems.size, "ledger must cover every source asset, control and supplemental DOM control exactly once");
  for (const key of expectedSourceItems) assert.ok(coveredSourceItems.has(key), "source item has no reconciliation row: " + key);
  assert.equal(counts.restored, reconciliation.classificationCounts.restored);
  assert.equal(counts["decorative-excluded"], reconciliation.classificationCounts["decorative-excluded"]);
  assert.equal(counts["duplicate-mapped"], reconciliation.classificationCounts["duplicate-mapped"]);
  assert.equal(counts.pending, reconciliation.classificationCounts.pending);
  assert.equal(counts.restored + counts["decorative-excluded"] + counts["duplicate-mapped"] + counts.pending, reconciliation.totals.total);
  for (const [unit, expectedCount] of [[4, 8], [6, 4]]) {
    const mappings = dataUrlSvgMappings.get(unit) ?? [];
    const orderedMappings = [...mappings].sort((left, right) => left.itemIndex - right.itemIndex);
    for (let index = 1; index < orderedMappings.length; index++) {
      assert.ok(orderedMappings[index - 1].position < orderedMappings[index].position,
        `restored U${unit} SVGs must preserve source order in the candidate`);
    }
    assert.equal(mappings.length, expectedCount, `all restored U${unit} data URL SVGs must map to their source content`);
  }
});
