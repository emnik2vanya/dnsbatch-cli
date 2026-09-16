import type { Row } from "./dns.ts";

export const COLUMNS = ["domain", "type", "value", "ttl_seconds", "status", "detail"] as const;

export function escapeField(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function formatRow(row: Row): string {
  return [
    escapeField(row.domain),
    escapeField(row.type),
    escapeField(row.value),
    row.ttl_seconds === null ? "" : String(row.ttl_seconds),
    escapeField(row.status),
    escapeField(row.detail),
  ].join(",");
}

export function toCsv(rows: Row[]): string {
  const lines: string[] = [COLUMNS.join(",")];
  for (const row of rows) lines.push(formatRow(row));
  return `${lines.join("\n")}\n`;
}
