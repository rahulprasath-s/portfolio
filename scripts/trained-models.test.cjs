const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");
const { renderToStaticMarkup } = require("react-dom/server");
const React = require("react");

const root = path.resolve(__dirname, "..");

function load(relativePath, overrides = {}) {
  const source = fs.readFileSync(path.join(root, relativePath), "utf8");
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(output, {
    exports: module.exports,
    require: (name) => overrides[name] ?? require(name),
  }, { filename: relativePath });
  return module.exports;
}

const data = load("lib/data.ts");
const { german } = load("lib/translations.ts");
const v3 = data.trainedModels.find((model) => model.version === "v3");

test("preserves all three releases with distinct IDs and weights", () => {
  assert.equal(data.trainedModels.map((model) => model.version).join(","), "v3,v2,v1");
  assert.equal(new Set(data.trainedModels.map((model) => model.id)).size, 3);
  assert.equal(new Set(data.trainedModels.map((model) => model.weightsUrl)).size, 3);
  assert.equal(v3.weightsUrl, "https://huggingface.co/Uruva/Koor-aerial-reconstruction-v3");
  assert.equal(v3.datasetUrl, "https://huggingface.co/datasets/Uruva/Koor-v3-3DBAG-PDOK");
  assert.equal(v3.results.length, 0);
  assert.equal(v3.evaluationSummary[0].value, "0 / 10");
  assert.equal(v3.evaluationSummary[1].value, "10 / 10");
  assert.equal(v3.evaluationSummary[2].value, "10 / 99");
  assert.match(v3.description, /782 training examples/);
  assert.match(v3.training, /98 optimizer steps/);
  assert.match(v3.limitations, /no predicted GLB or mesh accuracy score/);
});

test("translates release-specific content and evaluation labels", () => {
  for (const model of data.trainedModels) {
    for (const key of ["task", "summary", "caveat", "description", "training", "limitations", "evaluationNote", "weightsLabel", "architectureLabel", "environmentNote", "licensingNote"]) {
      if (model[key]) assert.ok(german[model[key]], `${model.version}: missing ${key}`);
    }
    for (const item of [...(model.evaluationSummary ?? []), ...(model.resourceLinks ?? [])]) {
      assert.ok(german[item.label], `Missing translation: ${item.label}`);
    }
    for (const row of model.results) assert.ok(german[row.dataset]);
  }
  assert.ok(german.Dataset);
});

for (const language of ["en", "de"]) {
  test(`renders v3 generation results without point-cloud claims in ${language}`, () => {
    const t = (text) => language === "de" ? german[text] ?? text : text;
    const { default: TrainedModels } = load("components/TrainedModels.tsx", {
      "@/lib/data": data,
      "./LanguageProvider": { useLanguage: () => ({ language, t }) },
      // Motion is irrelevant to static content and release-specific rendering.
      "framer-motion": { motion: { div: ({ initial, whileInView, viewport, transition, ...props }) => React.createElement("div", props) } },
    });
    const html = renderToStaticMarkup(React.createElement(TrainedModels));
    const card = html.match(/<article\b[^>]*aria-labelledby="model-koor-v3"[\s\S]*?<\/article>/)?.[0];
    assert.ok(card);
    assert.ok(card.includes(v3.datasetUrl));
    assert.ok(card.includes(v3.weightsUrl));
    assert.ok(card.includes(t("Based on Qwen3-VL-2B-Instruct")));
    assert.ok(card.includes("0 / 10"));
    assert.ok(card.includes("10 / 99"));
    assert.ok(!card.includes("<table"));
    assert.ok(!card.includes("Point2Roof"));
    assert.ok(!card.includes("<details open"));
    assert.equal((html.match(/<article\b/g) ?? []).length, 3);
    assert.equal((html.match(/<table\b/g) ?? []).length, 2);
  });
}
