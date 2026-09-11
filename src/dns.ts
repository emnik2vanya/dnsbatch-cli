import { Resolver } from "node:dns/promises";

export const SUPPORTED_TYPES = ["A", "AAAA", "CNAME", "MX", "TXT"] as const;
export type RecordType = (typeof SUPPORTED_TYPES)[number];

export type Status = "ok" | "empty" | "error";

export interface Row {
  domain: string;
  type: RecordType;
  value: string;
  ttl_seconds: number | null;
  status: Status;
  detail: string;
}

export interface Answer {
  value: string;
  ttl: number | null;
}

export type Lookup = (domain: string, type: RecordType) => Promise<Answer[]>;

export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsageError";
  }
}

export function parseTypes(raw: string): RecordType[] {
  const picked = new Set<RecordType>();
  for (const part of raw.split(",")) {
    const token = part.trim().toUpperCase();
    if (token === "") continue;
    if (!(SUPPORTED_TYPES as readonly string[]).includes(token)) {
      throw new UsageError(`unsupported record type: ${token}`);
    }
    picked.add(token as RecordType);
  }
  if (picked.size === 0) throw new UsageError("no record types given");
  return [...picked];
}

const DOMAIN_RE = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export function normalizeDomain(input: string): string {
  const trimmed = input.trim().toLowerCase().replace(/\.$/, "");
  if (!DOMAIN_RE.test(trimmed)) throw new UsageError(`invalid domain: ${input.trim()}`);
  return trimmed;
}

export function readDomains(text: string): string[] {
  const seen = new Set<string>();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (line === "") continue;
    seen.add(normalizeDomain(line));
  }
  return [...seen];
}

export interface LookupOptions {
  timeoutMs?: number;
  tries?: number;
  servers?: string[];
}

export function createLookup(options: LookupOptions = {}): Lookup {
  const resolver = new Resolver({ timeout: options.timeoutMs ?? 5000, tries: options.tries ?? 2 });
  if (options.servers && options.servers.length > 0) resolver.setServers(options.servers);
  return async (domain, type) => {
    switch (type) {
      case "A":
        return (await resolver.resolve4(domain, { ttl: true })).map((record) => ({
          value: record.address,
          ttl: record.ttl,
        }));
      case "AAAA":
        return (await resolver.resolve6(domain, { ttl: true })).map((record) => ({
          value: record.address,
          ttl: record.ttl,
        }));
      case "CNAME":
        return (await resolver.resolveCname(domain)).map((value) => ({ value, ttl: null }));
      case "MX":
        return (await resolver.resolveMx(domain)).map((record) => ({
          value: `${record.priority} ${record.exchange}`,
          ttl: null,
        }));
      case "TXT":
        return (await resolver.resolveTxt(domain)).map((chunks) => ({ value: chunks.join(""), ttl: null }));
    }
  };
}

function errorCode(error: unknown): string {
  if (error !== null && typeof error === "object" && "code" in error) {
    return String((error as { code: unknown }).code);
  }
  return "EUNKNOWN";
}

export async function resolveOne(domain: string, type: RecordType, lookup: Lookup): Promise<Row[]> {
  try {
    const answers = await lookup(domain, type);
    if (answers.length === 0) {
      return [{ domain, type, value: "", ttl_seconds: null, status: "empty", detail: "no records" }];
    }
    return answers.map((answer) => ({
      domain,
      type,
      value: answer.value,
      ttl_seconds: answer.ttl,
      status: "ok" as Status,
      detail: "",
    }));
  } catch (error) {
    const code = errorCode(error);
    const status: Status = code === "ENOTFOUND" || code === "ENODATA" ? "empty" : "error";
    return [{ domain, type, value: "", ttl_seconds: null, status, detail: code }];
  }
}

export async function resolveBatch(
  domains: string[],
  types: RecordType[],
  lookup: Lookup,
  concurrency = 8,
): Promise<Row[]> {
  const tasks: { domain: string; type: RecordType }[] = [];
  for (const domain of domains) {
    for (const type of types) tasks.push({ domain, type });
  }
  if (tasks.length === 0) return [];
  const buckets: Row[][] = tasks.map(() => []);
  const width = Math.max(1, Math.min(concurrency, tasks.length));
  let cursor = 0;
  const workers = Array.from({ length: width }, async () => {
    while (true) {
      const index = cursor;
      cursor += 1;
      if (index >= tasks.length) return;
      buckets[index] = await resolveOne(tasks[index].domain, tasks[index].type, lookup);
    }
  });
  await Promise.all(workers);
  return buckets.flat();
}
