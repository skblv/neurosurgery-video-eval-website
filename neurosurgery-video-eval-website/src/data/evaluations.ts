import files from "#evaluation-files";
import rawDomains from "./domainResults.json" with { type: "json" };
import rawGestures from "./gestureResults.json" with { type: "json" };
import rawCosts from "./paretoCosts.json" with { type: "json" };
import rawInstruments from "./results.json" with { type: "json" };
import { parseDomainResultsFile, type DomainDatasetId } from "./domainResultsSchema.ts";
import { GESTURE_DATASET_ID, parseGestureResultsFile, type GestureModelResult } from "./gestureResultsSchema.ts";
import { parseResultsFile, type DatasetId, type ModelResult } from "./resultsSchema.ts";

type Family = { id: string; name: string; logo?: string };
type Interval = [number, number];
type Scores = {
  id: DatasetId | DomainDatasetId;
  exactMatch: number;
  microF1?: number;
  exactMatchCI?: Interval;
  microF1CI?: Interval;
};
type ActionScores = {
  id: typeof GESTURE_DATASET_ID;
  exactMatch: number;
  macroF1: number;
  weightedF1: number;
};
type Evaluation = {
  id: string;
  actionForJobId?: string;
  modelId: string;
  displayName: string;
  releaseDate: string;
  completedAt: number;
  family: Family;
  datasets: (Scores | ActionScores)[];
  costPerMillionFrames?: number;
};

const COST_DATASETS = [
  ...Object.keys(rawInstruments.datasets),
  ...Object.keys(rawDomains.datasets),
];
const ACTION_FIELDS = new Set(["id", "exactMatch", "macroF1", "weightedF1"]);
const EVALUATION_ID = /^eval-[\w-]{1,115}$/;
const ASTRA_MAX_JOB = "eval-mviu3nta-b76a1f4b-37f9-4b82-822f-af7e189d1a30";
const LOGO = /^data:image\/(png|jpeg|webp|svg\+xml);base64,([A-Za-z0-9+/]+={0,2})$/;

function text(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function score(value: number): boolean {
  return Number.isFinite(value) && value >= 0 && value <= 100;
}

function metric(value: number | undefined, interval?: Interval) {
  if (value === undefined) return null;
  return { value, ciLow: interval?.[0] ?? null, ciHigh: interval?.[1] ?? null };
}

function effort(job: Evaluation): string {
  return job.displayName.trim().match(/\[([^\]]+)\]$/)?.[1] ?? "none";
}

function resultIdentity(
  job: Evaluation,
  jobs: Map<string, Evaluation>,
  datasets: Record<string, { results: ModelResult[] }>,
) {
  if (job.actionForJobId === ASTRA_MAX_JOB) {
    const id = "gpt-6-astra-max";
    const model = "GPT-6 Astra [max]";
    const provider = "openai";
    const matched = Object.entries(datasets).every(([key, { results }]) => {
      const rows = results.filter((row) => row.sourceRunId === `evaluation/${ASTRA_MAX_JOB}/${key}`);
      return rows.length === 1 && rows[0].id === id && rows[0].model === model && rows[0].provider === provider;
    });
    if (!matched || job.modelId !== "openai/gpt-6-astra" || effort(job) !== "max") {
      throw new Error(`${job.id}: invalid Action target ${job.actionForJobId}`);
    }
    return { id, model, provider };
  }
  const original = job.actionForJobId ? jobs.get(job.actionForJobId) : job;
  if (!original || original.actionForJobId || original.modelId !== job.modelId || effort(original) !== effort(job)) {
    throw new Error(`${job.id}: invalid Action target ${job.actionForJobId}`);
  }
  return { id: `evaluation-${original.id}`, model: original.displayName, provider: original.family.id };
}

function updateGeneratedAt(file: { generatedAt: string }, completedAt: number) {
  if (completedAt > Date.parse(file.generatedAt)) file.generatedAt = new Date(completedAt).toISOString();
}

function readEvaluation(path: string, raw: unknown): Evaluation {
  const job = raw as Evaluation;
  const fail = (field: string): never => {
    throw new Error(`${path}: invalid ${field}`);
  };
  if (!text(job?.id) || !EVALUATION_ID.test(job.id) || path.split("/").at(-1) !== `${job.id}.json`) {
    fail("evaluation ID");
  }
  if (!text(job.displayName) || !text(job.modelId)) fail("model");
  if (!Number.isSafeInteger(job.completedAt) || job.completedAt < 0 || job.completedAt > 8.64e15) {
    fail("completion time");
  }
  const date = new Date(`${job.releaseDate}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== job.releaseDate) fail("release date");
  const family = job.family;
  if (!text(family?.name) || !text(family.id) || family.id.length > 80 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(family.id)) {
    fail("family");
  }
  if (family.logo !== undefined) {
    const logo = text(family.logo) && family.logo.length <= 300_000 && LOGO.exec(family.logo);
    if (!logo || btoa(atob(logo[2])) !== logo[2]) fail("family logo");
  }
  if (!Array.isArray(job.datasets) || !job.datasets.length) fail("datasets");
  const seen = new Set<string>();
  for (const row of job.datasets) {
    if (!row || seen.has(row.id)) fail("dataset ID");
    seen.add(row.id);
    if (row.id === GESTURE_DATASET_ID) {
      if (Object.keys(row).some((key) => !ACTION_FIELDS.has(key)) ||
          ![row.exactMatch, row.macroF1, row.weightedF1].every(score)) fail("Action scores");
      continue;
    }
    if (!COST_DATASETS.includes(row.id)) fail("dataset ID");
    if ("macroF1" in row || "weightedF1" in row) fail(`${row.id} metrics`);
    for (const key of ["exactMatch", "microF1"] as const) {
      const value = row[key];
      const interval = row[`${key}CI`];
      if (row.id === "sarrarp50" && key === "microF1" && value === undefined && interval === undefined) continue;
      if (value === undefined || !score(value)) fail(`${row.id} ${key}`);
      if (interval !== undefined && (
        !Array.isArray(interval) || interval.length !== 2 || !interval.every(score) ||
        interval[0] > interval[1]
      )) fail(`${row.id} ${key} interval`);
    }
  }
  if (job.actionForJobId !== undefined && (
    !text(job.actionForJobId) || !EVALUATION_ID.test(job.actionForJobId) ||
    seen.size !== 1 || !seen.has(GESTURE_DATASET_ID)
  )) fail("Action backfill");
  const cost = job.costPerMillionFrames;
  if (cost !== undefined && (!COST_DATASETS.every((id) => seen.has(id)) || !Number.isFinite(cost) || cost <= 0)) {
    fail("cost");
  }
  return job;
}

/** Join approved jobs to the original datasets without modifying the imported records. */
export function collectEvaluations(records: Record<string, unknown>) {
  const instruments = structuredClone(rawInstruments);
  const domains = structuredClone(rawDomains);
  const gestures = structuredClone(rawGestures);
  const actions: GestureModelResult[] = gestures.benchmark.results;
  const datasets: Record<string, { results: ModelResult[] }> = {
    ...instruments.datasets,
    ...domains.datasets,
  };
  const ids = new Set(
    [...Object.values(datasets), gestures.benchmark].flatMap((data) => data.results.map((row) => row.id)),
  );
  const jobs = new Map<string, Evaluation>();
  const releases: Record<string, { date: string }> = {};
  const families = new Map<string, Family>();
  const costs = [...rawCosts.models];
  const unpriced: string[] = [];

  for (const path of Object.keys(records).sort()) {
    const job = readEvaluation(path, records[path]);
    const id = `evaluation-${job.id}`;
    if (job.id === ASTRA_MAX_JOB || ids.has(id)) throw new Error(`${path}: duplicate model ID ${id}`);
    ids.add(id);
    jobs.set(job.id, job);
    if (job.actionForJobId) continue;
    releases[id] = { date: job.releaseDate };
    const family = families.get(job.family.id);
    if (!family || (!family.logo && job.family.logo)) families.set(job.family.id, job.family);
    if (job.costPerMillionFrames === undefined) unpriced.push(id);
    else costs.push({ id, costPerMillionFrames: job.costPerMillionFrames });
  }

  for (const job of jobs.values()) {
    const model = resultIdentity(job, jobs, datasets);
    for (const row of job.datasets) {
      const identity = {
        ...model,
        sourceRunId: `evaluation/${job.id}/${row.id}`,
      };
      if (row.id === GESTURE_DATASET_ID) {
        actions.push({
          ...identity,
          metrics: {
            exactAccuracy: metric(row.exactMatch),
            macroF1: metric(row.macroF1),
            weightedF1: metric(row.weightedF1),
          },
        });
        updateGeneratedAt(gestures, job.completedAt);
        continue;
      }
      datasets[row.id].results.push({
        ...identity,
        metrics: {
          exactMatch: metric(row.exactMatch, row.exactMatchCI),
          microF1: metric(row.microF1, row.microF1CI),
        },
      });
      const file = Object.hasOwn(instruments.datasets, row.id) ? instruments : domains;
      updateGeneratedAt(file, job.completedAt);
    }
  }
  return {
    instruments: parseResultsFile(instruments),
    domains: parseDomainResultsFile(domains),
    gestures: parseGestureResultsFile(gestures),
    families,
    releases,
    costs,
    unpriced,
  };
}

export const EVALUATIONS = collectEvaluations(files);
