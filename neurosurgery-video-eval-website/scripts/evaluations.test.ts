import assert from "node:assert/strict";
import { test } from "node:test";
import { collectEvaluations } from "../src/data/evaluations.ts";
import { evaluationLogos } from "../src/data/evaluationLogos.ts";
import { DATASET_ORDER } from "../src/data/resultsSchema.ts";
import { DOMAIN_DATASET_ORDER } from "../src/data/domainResultsSchema.ts";
import { GESTURE_DATASET_ID } from "../src/data/gestureResultsSchema.ts";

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

const ACTION = { id: GESTURE_DATASET_ID, exactMatch: 65.4321, macroF1: 0, weightedF1: 100 };
const FRAME_SCORES = [...DOMAIN_DATASET_ORDER, ...DATASET_ORDER].map((id) => ({ id, exactMatch: 0, microF1: 0 }));

test("unique jobs with the same model name keep their own metrics, dates and costs", () => {
  const other = {
    ...JOB,
    id: "eval-two",
    releaseDate: "2026-01-02",
    datasets: FRAME_SCORES,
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

test("combined evaluations join Action metrics to the frame results and preserve the frame cost", () => {
  const before = collectEvaluations({}).gestures;
  const job = {
    ...JOB,
    datasets: [ACTION, ...FRAME_SCORES],
    costPerMillionFrames: 5,
    completedAt: Date.parse(before.generatedAt) + 1,
  };
  const data = collectEvaluations({ "eval-one.json": job });
  const frame = data.instruments.datasets.pitvis.results.find(({ id }) => id === "evaluation-eval-one")!;
  const { benchmark, generatedAt } = data.gestures;
  assert.equal(generatedAt, new Date(job.completedAt).toISOString());
  assert.equal(benchmark.id, ACTION.id);
  assert.deepEqual(benchmark.results.find(({ id }) => id === frame.id), {
    id: frame.id,
    model: frame.model,
    provider: frame.provider,
    sourceRunId: `evaluation/${job.id}/${ACTION.id}`,
    metrics: {
      exactAccuracy: { value: ACTION.exactMatch, ciLow: null, ciHigh: null },
      macroF1: { value: ACTION.macroF1, ciLow: null, ciHigh: null },
      weightedF1: { value: ACTION.weightedF1, ciLow: null, ciHigh: null },
    },
  });
  assert.equal(data.costs.find(({ id }) => id === frame.id)?.costPerMillionFrames, job.costPerMillionFrames);
  assert.deepEqual(data.unpriced, []);
  assert.deepEqual(benchmark.results.filter(({ id }) => id !== frame.id), before.benchmark.results);
});

test("Action backfills retain the referenced model, release and price regardless of input order", () => {
  const original = { ...JOB, displayName: "Example [max]", datasets: FRAME_SCORES, costPerMillionFrames: 5 };
  const action = {
    ...JOB,
    id: "eval-action",
    displayName: "Alias [max]",
    family: { id: "alternate", name: "Alternate" },
    releaseDate: "2026-02-01",
    datasets: [ACTION],
  };
  const records = { "eval-one.json": original, "eval-two.json": { ...original, id: "eval-two" } };
  const separate = collectEvaluations({ ...records, "eval-action.json": action });
  assert.deepEqual(separate.unpriced, ["evaluation-eval-action"]);
  const backfill = { ...action, actionForJobId: original.id };
  const { gestures, ...rest } = collectEvaluations({ ...records, "eval-action.json": backfill });
  const before = collectEvaluations(records);
  assert.deepEqual({ ...rest, gestures: before.gestures }, before);
  assert.equal(gestures.benchmark.results.length, before.gestures.benchmark.results.length + 1);
  const added = gestures.benchmark.results.find(({ id }) => id === "evaluation-eval-one")!;
  assert.equal(added.model, original.displayName);
  assert.equal(added.provider, original.family.id);
  assert.equal(added.sourceRunId, `evaluation/${action.id}/${ACTION.id}`);
});

test("Action and frame scores cannot be interchanged or counted toward incomplete frame costs", () => {
  for (const datasets of [
    [ACTION, ACTION],
    [{ ...ACTION, exactMatch: -1 }],
    [{ ...ACTION, weightedF1: 101 }],
    [{ ...ACTION, macroF1: "50" }],
    [{ ...ACTION, weightedF1: undefined }],
    [{ ...ACTION, microF1: 5 }],
    [{ ...ACTION, exactMatchCI: [10, 90] }],
    [{ ...ACTION, macroF1CI: [0, 100] }],
    [{ ...FRAME_SCORES[0], weightedF1: 50 }],
  ]) {
    assert.throws(() => collectEvaluations({ "eval-one.json": { ...JOB, datasets } }), /invalid/);
  }
  const job = { ...JOB, costPerMillionFrames: 5, datasets: [...FRAME_SCORES.slice(1), ACTION] };
  assert.throws(() => collectEvaluations({ "eval-one.json": job }), /invalid cost/);
});

test("the historical Astra max job keeps its own result ID and cannot match Astra low", () => {
  const job = {
    ...JOB,
    modelId: "openai/gpt-6-astra",
    displayName: "GPT-6 Astra [max]",
    actionForJobId: "eval-mviu3nta-b76a1f4b-37f9-4b82-822f-af7e189d1a30",
    datasets: [ACTION],
  };
  const before = collectEvaluations({});
  const result = collectEvaluations({ "eval-one.json": job });
  const actions = result.gestures.benchmark.results;
  const max = actions.find(({ id }) => id === "gpt-6-astra-max")!;
  assert.equal(max.model, job.displayName);
  assert.equal(max.provider, "openai");
  assert.equal(max.metrics.exactAccuracy?.value, ACTION.exactMatch);
  assert.deepEqual(actions.filter(({ id }) => id !== max.id), before.gestures.benchmark.results);
  assert.deepEqual(result.costs, before.costs);
  assert.deepEqual(result.releases, before.releases);
  assert.deepEqual(result.unpriced, before.unpriced);
  for (const change of [
    { displayName: "GPT-6 Astra [low]" },
    { modelId: "openai/gpt-6.3-astra" },
    { actionForJobId: job.actionForJobId + "x" },
  ]) {
    assert.throws(() => collectEvaluations({ "eval-one.json": { ...job, ...change } }), /invalid Action target/);
  }
});

test("backfills require one unambiguous Action score for a matching original job and effort", () => {
  const original = { ...JOB, displayName: "Example [high]" };
  const action = { ...original, id: "eval-addon", actionForJobId: original.id, datasets: [ACTION] };
  const records = { "eval-one.json": original, "eval-addon.json": action };
  for (const change of [
    { actionForJobId: "eval-missing" },
    { actionForJobId: action.id },
    { modelId: "another/test" },
    { displayName: "Example [max]" },
    { displayName: "Example" },
    { datasets: [...JOB.datasets, ACTION] },
    { datasets: JOB.datasets },
    { costPerMillionFrames: 5 },
  ]) {
    assert.throws(() => collectEvaluations({ ...records, "eval-addon.json": { ...action, ...change } }), /invalid/);
  }
  const other = { ...action, id: "eval-other" };
  const chained = { ...other, actionForJobId: action.id };
  assert.throws(() => collectEvaluations({ ...records, "eval-other.json": chained }), /invalid Action target/);
  assert.throws(() => collectEvaluations({ ...records, "eval-other.json": other }), /unique/);
  const combined = { ...original, datasets: [...original.datasets, ACTION] };
  assert.throws(() => collectEvaluations({ ...records, "eval-one.json": combined }), /unique/);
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
