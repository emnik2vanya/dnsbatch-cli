import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

import { createLookup, parseTypes, readDomains, resolveBatch, UsageError } from "./dns.ts";
import type { RecordType, Row } from "./dns.ts";
import { toCsv } from "./csv.ts";

export interface Options {
  input: string;
  types: string;
  concurrency: number;
  timeoutMs: number;
  resolvers: string[];
  out: string | null;
  quiet: boolean;
}

const USAGE = [
  "usage: cli.ts <domains.txt> [--types A,CNAME] [--concurrency 8]",
  "              [--timeout-ms 5000] [--resolver 1.1.1.1] [--out file.csv] [--quiet]",
  "",
  "reads one domain per line, resolves the requested record types, writes CSV.",
].join("\n");

function requireValue(argv: string[], index: number, flag: string): string {
  const value = argv[index];
  if (value === undefined || value.startsWith("--")) {
    throw new UsageError(`${flag} needs a value`);
  }
  return value;
}

function positiveInt(raw: string, flag: string): number {
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value <= 0) throw new UsageError(`${flag} needs a positive integer`);
  return value;
}

function serverList(raw: string): string[] {
  return raw
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part !== "");
}

export function parseArgs(argv: string[]): Options {
  const options: Options = {
    input: "",
    types: "A,CNAME",
    concurrency: 8,
    timeoutMs: 5000,
    resolvers: [],
    out: null,
    quiet: false,
  };
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--types") options.types = requireValue(argv, (i += 1), arg);
    else if (arg === "--concurrency") options.concurrency = positiveInt(requireValue(argv, (i += 1), arg), arg);
    else if (arg === "--timeout-ms") options.timeoutMs = positiveInt(requireValue(argv, (i += 1), arg), arg);
    else if (arg === "--resolver") options.resolvers = serverList(requireValue(argv, (i += 1), arg));
    else if (arg === "--out") options.out = requireValue(argv, (i += 1), arg);
    else if (arg === "--quiet") options.quiet = true;
    else if (arg === "-h" || arg === "--help") throw new UsageError("help requested");
    else if (arg.startsWith("-")) throw new UsageError(`unknown flag: ${arg}`);
    else positional.push(arg);
  }
  if (positional.length !== 1) throw new UsageError("expected exactly one domains file");
  options.input = positional[0];
  return options;
}

export async function main(argv: string[]): Promise<number> {
  let options: Options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    const wantsHelp = error.message === "help requested";
    if (!wantsHelp) process.stderr.write(`error: ${error.message}\n\n`);
    process.stderr.write(`${USAGE}\n`);
    return wantsHelp ? 0 : 2;
  }

  let types: RecordType[];
  let domains: string[];
  try {
    types = parseTypes(options.types);
    domains = readDomains(await readFile(options.input, "utf8"));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`error: ${message}\n`);
    return 2;
  }
  if (domains.length === 0) {
    process.stderr.write("error: no domains to resolve\n");
    return 2;
  }

  const lookup = createLookup({ timeoutMs: options.timeoutMs, servers: options.resolvers });
  const rows = await resolveBatch(domains, types, lookup, options.concurrency);
  const csv = toCsv(rows);
  if (options.out) {
    await writeFile(options.out, csv, "utf8");
  } else {
    process.stdout.write(csv);
  }

  const failed = rows.filter((row: Row) => row.status === "error").length;
  if (!options.quiet) {
    process.stderr.write(`${domains.length} domains, ${rows.length} rows, ${failed} errors\n`);
  }
  return failed > 0 ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
