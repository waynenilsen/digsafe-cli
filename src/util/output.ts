/**
 * Ticket list output formatting — table, JSON, CSV, TSV, NDJSON.
 *
 * Transforms Exactix ticket search results into CLI-friendly formats for
 * excavator workflows (terminal viewing, spreadsheet import, scripting).
 *
 * @module util/output
 */

import pc from "picocolors";
import { ticketField } from "../api/columns.ts";
import type { TicketListItem } from "../api/tickets.ts";

/** Supported `--format` values for `digsafe tickets list`. */
export type OutputFormat = "table" | "json" | "csv" | "tsv" | "ndjson";

/**
 * Options passed to {@link renderTickets}.
 */
export interface OutputOptions {
  /** Output format selector. */
  format: OutputFormat;
  /** Exactix property paths for columns to include. */
  columns: string[];
  /** Optional header override; defaults from {@link headerForColumn}. */
  headers?: string[];
  /** Enable ANSI styling in table format. */
  color?: boolean;
}

/**
 * Human-readable table headers for common Exactix ticket columns.
 * Keys are Exactix property paths; values are short labels for terminal tables and CSV headers.
 */
const DEFAULT_HEADERS: Record<string, string> = {
  TicketNumber: "Ticket #",
  "Search.EnteredStreetAddress": "Address",
  "Search.PlaceName": "City",
  "Ancillary.WorkType": "Work Type",
  "Ancillary.JobNumber": "Job #",
  WorkStartDate: "Work Start",
  TakenEndDate: "Taken",
  ExpiresDate: "Expires",
  "Excavator.CompanyName": "Company",
  Status: "Status",
  "TicketType.Name": "Type",
  "Excavator.ContactName": "Contact",
  "Agent.Fullname": "Agent",
  CreateSource: "Source",
  LockedDate: "Locked",
};

/**
 * Resolve display header for an Exactix column property.
 *
 * @param property - Dotted property path.
 * @returns Friendly header or property with dots replaced by spaces.
 */
export function headerForColumn(property: string): string {
  return DEFAULT_HEADERS[property] ?? property.replace(/\./g, " ");
}

/**
 * Format an ISO date string for US locale terminal display.
 *
 * @param value - Date string from Exactix; empty returns empty.
 * @returns Formatted local datetime or original string if unparseable.
 */
export function formatDate(value: string): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("en-US", {
    month: "2-digit",
    day: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Format a single cell value, applying date formatting for date fields.
 *
 * @param property - Column property path.
 * @param raw - Raw string from {@link ticketField}.
 * @returns Display-ready cell string.
 */
function formatCell(property: string, raw: string): string {
  if (
    property.endsWith("Date") ||
    property === "WorkStartDate" ||
    property === "TakenEndDate" ||
    property === "ExpiresDate" ||
    property === "LockedDate"
  ) {
    return formatDate(raw);
  }
  return raw;
}

/**
 * Convert one ticket to a row of display strings aligned to column order.
 *
 * @param ticket - Ticket list item from search API.
 * @param columns - Property paths to extract.
 * @returns Array of formatted cell strings.
 */
export function ticketToRow(ticket: TicketListItem, columns: string[]): string[] {
  const record = ticket as Record<string, unknown>;
  return columns.map((col) => formatCell(col, ticketField(record, col)));
}

/**
 * Escape a value for RFC-style CSV (quote if contains comma, quote, or newline).
 *
 * @param value - Raw cell string.
 * @returns CSV-safe field string.
 */
function escapeCsv(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

/**
 * Render rows as a fixed-width ASCII/ANSI table.
 *
 * @param rows - Data rows (already formatted strings).
 * @param headers - Column headers.
 * @param color - Apply bold/dim ANSI codes when true.
 * @returns Multi-line table string with trailing newline implied by caller.
 */
export function formatTable(
  rows: string[][],
  headers: string[],
  color = true,
): string {
  const widths = headers.map((header, index) =>
    Math.max(header.length, ...rows.map((row) => (row[index] ?? "").length)),
  );

  const paint = (text: string, style: (s: string) => string) =>
    color ? style(text) : text;

  const line = (cells: string[], header = false) =>
    cells
      .map((cell, i) => {
        const padded = cell.padEnd(widths[i] ?? 0);
        return header ? paint(padded, pc.bold) : padded;
      })
      .join("  ");

  return [
    line(headers, true),
    widths.map((w) => paint("-".repeat(w), pc.dim)).join("  "),
    ...rows.map((row) => line(row)),
  ].join("\n");
}

/**
 * Render ticket search results in the requested output format.
 *
 * Business use: Terminal table for daily work; JSON/CSV for pipes and exports.
 *
 * Prerequisites:
 * - Valid columns list (from {@link resolveColumns}).
 *
 * Postconditions:
 * - Pure string output; no I/O side effects.
 * - Empty ticket array: table returns ""; JSON returns `[]\n`; csv/tsv return empty or headers-only.
 *
 * @param tickets - Ticket items to render.
 * @param options - Format, columns, headers, color flags.
 * @returns Formatted output string (caller writes to stdout).
 */
export function renderTickets(
  tickets: TicketListItem[],
  options: OutputOptions,
): string {
  const headers = options.headers ?? options.columns.map(headerForColumn);
  const rows = tickets.map((t) => ticketToRow(t, options.columns));

  switch (options.format) {
    case "json":
      return `${JSON.stringify(tickets, null, 2)}\n`;
    case "ndjson":
      return tickets.map((t) => JSON.stringify(t)).join("\n") + (tickets.length ? "\n" : "");
    case "csv":
      return [
        headers.map(escapeCsv).join(","),
        ...rows.map((row) => row.map(escapeCsv).join(",")),
      ].join("\n") + (rows.length ? "\n" : "");
    case "tsv":
      return [
        headers.join("\t"),
        ...rows.map((row) => row.join("\t")),
      ].join("\n") + (rows.length ? "\n" : "");
    case "table":
    default:
      if (!rows.length) return "";
      return `${formatTable(rows, headers, options.color !== false)}\n`;
  }
}

/**
 * Render pagination footer for human-readable list output.
 *
 * @param options - Total count, page info, preset/scope labels, color flag.
 * @returns Dim single-line summary string (no trailing newline).
 */
export function renderMeta(options: {
  total: number;
  page: number;
  pageSize: number;
  shown: number;
  preset?: string;
  scope?: string;
  color?: boolean;
}): string {
  const paint = (text: string) => (options.color === false ? text : pc.dim(text));
  const pages = Math.max(1, Math.ceil(options.total / options.pageSize));
  const parts = [
    `${options.total} total`,
    `page ${options.page}/${pages}`,
    `${options.shown} shown`,
  ];
  if (options.preset) parts.push(`preset ${options.preset}`);
  if (options.scope && options.scope !== "my") parts.push(`scope ${options.scope}`);
  return paint(parts.join(" · "));
}
