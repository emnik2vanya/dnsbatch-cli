import test from "node:test";
import assert from "node:assert/strict";

import { normalizeDomain, parseTypes, readDomains, resolveBatch, UsageError } from "../src/dns.ts";
import type { Answer, Lookup } from "../src/dns.ts";
import { escapeField, toCsv } from "../src/csv.ts";
import { parseArgs } from "../src/cli.ts";

const table: Record<string, Record<string, Answer[]>> = {
  "python.org": {
    A: [
      { value: "151.101.64.223", ttl: 3600 },
      { value: "151.101.0.223", ttl: 3600 },
    ],
  },
  "kernel.org": {
    CNAME: [{ value: "edge.kernel.org", ttl: null }],
  },
};

const fakeLookup: Lookup = async (domain, type) => {
  const answers = table[domain]?.[type];
  if (!answers) {
    const error = new Error(`queryA ${type} ENODATA`) as Error & { code: string };
    error.code = "ENODATA";
    throw error;
  }
  return answers;
};

test("parseTypes normalises and dedupes", () => {
  assert.deepEqual(parseTypes("a, cname,A"), ["A", "CNAME"]);
});

test("parseTypes rejects unknown types", () => {
  assert.throws(() => parseTypes("A,SRV"), UsageError);
});

test("normalizeDomain lowercases and strips the root dot", () => {
  assert.equal(normalizeDomain("  Kernel.ORG. "), "kernel.org");
  assert.throws(() => normalizeDomain("not a domain"), UsageError);
});

test("readDomains skips comments and duplicates", () => {
  assert.deepEqual(readDomains("# top\npython.org\n\npython.org\nkernel.org\n"), ["python.org", "kernel.org"]);
});

test("resolveBatch expands one row per answer", async () => {
  const rows = await resolveBatch(["python.org"], ["A"], fakeLookup, 2);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].status, "ok");
  assert.equal(rows[0].ttl_seconds, 3600);
});

test("missing records come back as empty", async () => {
  const rows = await resolveBatch(["kernel.org"], ["A"], fakeLookup, 1);
  assert.equal(rows[0].status, "empty");
  assert.equal(rows[0].detail, "ENODATA");
});

test("csv escapes commas and quotes", () => {
  assert.equal(escapeField('a,"b"'), '"a,""b"""');
  const csv = toCsv([
    { domain: "kernel.org", type: "CNAME", value: "edge.kernel.org", ttl_seconds: null, status: "ok", detail: "" },
  ]);
  const lines = csv.split("\n");
  assert.equal(lines[0], "domain,type,value,ttl_seconds,status,detail");
  assert.equal(lines[1], "kernel.org,CNAME,edge.kernel.org,,ok,");
});

test("parseArgs reads flags and the positional file", () => {
  const options = parseArgs(["domains.txt", "--types", "A", "--concurrency", "4", "--quiet"]);
  assert.equal(options.input, "domains.txt");
  assert.equal(options.types, "A");
  assert.equal(options.concurrency, 4);
  assert.equal(options.quiet, true);
});

test("parseArgs rejects unknown flags", () => {
  assert.throws(() => parseArgs(["--nope", "domains.txt"]), UsageError);
});
