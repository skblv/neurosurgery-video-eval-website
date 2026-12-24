import assert from "node:assert/strict";
import { test } from "node:test";
import { collectEvaluations } from "../src/data/evaluations.ts";
import { evaluationLogos } from "../src/data/evaluationLogos.ts";
import { DATASET_ORDER } from "../src/data/resultsSchema.ts";
import { DOMAIN_DATASET_ORDER } from "../src/data/domainResultsSchema.ts";

const JOB = {
  id: "eval-one",
  modelId: "example/test",
  displayName: "Example",
  releaseDate: "2026-01-01",
  completedAt: Date.UTC(2026, 0, 2),
  family: { id: "example", name: "Example" },
  datasets: [
    { id: "sarrarp50", exactMatch: 50, exactMatchCI: [40, 60] },
    { id: "pitvis", exactMatch: 0, microF1: 10, microF1CI: [0, 20] },
  ],
};

test("unique jobs with the same model name keep their own metrics, dates and costs", () => {
  const other = {
    ...JOB,
    id: "eval-two",
    releaseDate: "2026-01-02",
    datasets: [...DOMAIN_DATASET_ORDER, ...DATASET_ORDER].map((id) => ({ id, exactMatch: 0, microF1: 0 })),
    costPerMillionFrames: 5,
  };
  const records = { "eval-two.json": other, "eval-one.json": JOB };
  const data = collectEvaluations(records);
  assert.deepEqual(data, collectEvaluations({ "eval-one.json": JOB, "eval-two.json": other }));
  assert.deepEqual(data.releases, {
    "evaluation-eval-one": { date: JOB.releaseDate },
    "evaluation-eval-two": { date: other.releaseDate },
  });
  assert.deepEqual(data.unpriced, ["evaluation-eval-one"]);
  assert.deepEqual(data.costs.at(-1), { id: "evaluation-eval-two", costPerMillionFrames: 5 });
  const first = data.instruments.datasets.pitvis.results.find((r) => r.id === "evaluation-eval-one")!;
  assert.equal(first.sourceRunId, "evaluation/eval-one/pitvis");
  assert.deepEqual(first.metrics.microF1, { value: 10, ciLow: 0, ciHigh: 20 });
  const skill = data.domains.datasets.sarrarp50.results.find((r) => r.id === first.id)!;
  assert.equal(skill.metrics.microF1, null);
  assert.deepEqual(skill.metrics.exactMatch, { value: 50, ciLow: 40, ciHigh: 60 });
  assert(!data.domains.datasets.dsad.results.some((r) => r.id === first.id));
  assert(!collectEvaluations({}).instruments.datasets.pitvis.results.some((r) => r.id === first.id));
});

test("invalid IDs, duplicate records, unknown datasets and partial costs fail the build", () => {
  assert.throws(() => collectEvaluations({ "eval-two.json": JOB }), /evaluation ID/);
  assert.throws(() => collectEvaluations({ "eval-one.json": JOB, "other/eval-one.json": JOB }), /duplicate/);
  for (const change of [
    { datasets: [{ id: "unrecognized", exactMatch: 0, microF1: 0 }] },
    { datasets: [...JOB.datasets, ...JOB.datasets] },
    { datasets: [{ id: "pitvis", exactMatch: 10 }] },
    { datasets: [{ id: "pitvis", exactMatch: 10, microF1: 10, microF1CI: [20, 0] }] },
    { family: { id: "../test", name: "Test" } },
    { family: { ...JOB.family, logo: "data:text/plain;base64,QQ==" } },
    { releaseDate: "2026-02-30" },
    { costPerMillionFrames: 5 },
  ]) {
    assert.throws(() => collectEvaluations({ "eval-one.json": { ...JOB, ...change } }), /invalid/);
  }
});

test("family logos preserve uploaded formats and never replace built-in marks", () => {
  for (const type of ["png", "jpeg", "webp", "svg+xml"]) {
    const logo = `data:image/${type};base64,${btoa("test")}`;
    const family = { ...JOB.family, logo };
    const data = collectEvaluations({
      "eval-one.json": JOB,
      "eval-two.json": { ...JOB, id: "eval-two", family },
      "eval-three.json": { ...JOB, id: "eval-three", family: { ...family, id: "anthropic" } },
    });
    const logos = evaluationLogos(data.families);
    assert.equal(logos.size, 1);
    assert.deepEqual(logos.get(family.id), { url: logo, extension: type === "svg+xml" ? "svg" : type });
  }
  const fallback = evaluationLogos(collectEvaluations({ "eval-one.json": JOB }).families);
  assert.match(fallback.get("example")!.url, /^data:image\/svg\+xml;base64,/);
});
