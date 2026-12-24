import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const DIRECTORY = join(import.meta.dirname, "../src/data/evaluations");
const FILES = existsSync(DIRECTORY) ? readdirSync(DIRECTORY) : [];

export default Object.fromEntries(
  FILES.filter((name) => name.endsWith(".json")).map((name) => [
    name,
    JSON.parse(readFileSync(join(DIRECTORY, name), "utf8")),
  ]),
);
