import files from "#evaluation-files";
import rawDomains from "./domainResults.json" with { type: "json" };
import rawCosts from "./paretoCosts.json" with { type: "json" };
import rawInstruments from "./results.json" with { type: "json" };
import { parseDomainResultsFile } from "./domainResultsSchema.ts";
import { parseResultsFile, type ModelResult } from "./resultsSchema.ts";

type Family = { id: string; name: string; logo?: string };
type Interval = [number, number];
type Scores = {
  id: string;
  exactMatch: number;
  microF1?: number;
  exactMatchCI?: Interval;
  microF1CI?: Interval;
};
type Evaluation = {
  id: string;
  modelId: string;
  displayName: string;
  releaseDate: string;
  completedAt: number;
  family: Family;
  datasets: Scores[];
  costPerMillionFrames?: number;
};

const DATASETS = new Set([
  ...Object.keys(rawInstruments.datasets),
  ...Object.keys(rawDomains.datasets),
]);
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

function readEvaluation(path: string, raw: unknown): Evaluation {
  const job = raw as Evaluation;
  const fail = (field: string): never => {
    throw new Error(`${path}: invalid ${field}`);
  };
  if (!text(job?.id) || !/^eval-[\w-]{1,115}$/.test(job.id) || path.split("/").at(-1) !== `${job.id}.json`) {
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
    if (!DATASETS.has(row?.id) || seen.has(row.id)) fail("dataset ID");
    seen.add(row.id);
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
  const cost = job.costPerMillionFrames;
  if (cost !== undefined && (seen.size !== DATASETS.size || !Number.isFinite(cost) || cost <= 0)) fail("cost");
  return job;
}

/** Join approved jobs to the original datasets without modifying the imported records. */
export function collectEvaluations(records: Record<string, unknown>) {
  const instruments = structuredClone(rawInstruments);
  const domains = structuredClone(rawDomains);
  const datasets: Record<string, { results: ModelResult[] }> = {
    ...instruments.datasets,
    ...domains.datasets,
  };
  const ids = new Set(Object.values(datasets).flatMap((data) => data.results.map((row) => row.id)));
  const releases: Record<string, { date: string }> = {};
  const families = new Map<string, Family>();
  const costs = [...rawCosts.models];
  const unpriced: string[] = [];

  for (const path of Object.keys(records).sort()) {
    const job = readEvaluation(path, records[path]);
    const id = `evaluation-${job.id}`;
    if (ids.has(id)) throw new Error(`${path}: duplicate model ID ${id}`);
    ids.add(id);
    releases[id] = { date: job.releaseDate };
    const family = families.get(job.family.id);
    if (!family || (!family.logo && job.family.logo)) families.set(job.family.id, job.family);
    if (job.costPerMillionFrames === undefined) unpriced.push(id);
    else costs.push({ id, costPerMillionFrames: job.costPerMillionFrames });

    for (const row of job.datasets) {
      const result = {
        id,
        model: job.displayName,
        provider: job.family.id,
        sourceRunId: `evaluation/${job.id}/${row.id}`,
        metrics: {
          exactMatch: metric(row.exactMatch, row.exactMatchCI),
          microF1: metric(row.microF1, row.microF1CI),
        },
      };
      datasets[row.id].results.push(result);
      const file = Object.hasOwn(instruments.datasets, row.id) ? instruments : domains;
      if (job.completedAt > Date.parse(file.generatedAt)) file.generatedAt = new Date(job.completedAt).toISOString();
    }
  }
  return {
    instruments: parseResultsFile(instruments),
    domains: parseDomainResultsFile(domains),
    families,
    releases,
    costs,
    unpriced,
  };
}

export const EVALUATIONS = collectEvaluations(files);
