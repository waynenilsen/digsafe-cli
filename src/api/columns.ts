/**
 * Ticket search column metadata and CLI column resolution.
 *
 * Exactix returns searchable/sortable column definitions from the API; this
 * module caches them and maps user-friendly aliases (`address`, `work-type`)
 * to dotted Exactix property names used in search payloads and response fields.
 *
 * @module api/columns
 */

import { ExactixClient } from "./client.ts";

/**
 * One column from Exactix `/Tickets/SearchColumns`.
 */
export interface SearchColumn {
  /** Label shown in Exactix UI. */
  DisplayName: string;
  /** Dotted property path in search/response (e.g. `Search.PlaceName`). */
  PropertyName: string;
  /** Internal filter field name. */
  FilterName: string;
  /** Whether column supports OrderBy. */
  CanSort: boolean;
  /** Whether column supports Filters. */
  CanFilter: boolean;
  /** Optional enum map for fixed-value filters. */
  FixedValues?: Record<string, string | number>;
}

/** In-process cache of SearchColumns API response after first fetch. */
let cached: SearchColumn[] | null = null;

/**
 * Fetch searchable/sortable ticket columns from Exactix (cached per process).
 *
 * Business use: Powers `digsafe tickets columns` and validates which fields
 * users can filter/sort in the web app vs CLI.
 *
 * Prerequisites:
 * - Valid session ({@link ExactixClient} auth succeeds).
 *
 * Postconditions:
 * - Caches column list in module memory; no disk writes.
 *
 * @param client - Optional shared client (defaults to new ExactixClient).
 * @returns Array of column metadata.
 * @throws {Error} Auth, network, or API errors from {@link ExactixClient.get}.
 */
export async function getSearchColumns(client = new ExactixClient()): Promise<SearchColumn[]> {
  if (cached) return cached;
  cached = await client.get<SearchColumn[]>("/Tickets/SearchColumns");
  return cached;
}

/**
 * CLI-friendly column aliases → Exactix property names.
 *
 * Used by `--columns` and `--sort` so users need not memorize dotted paths.
 */
export const COLUMN_ALIASES: Record<string, string> = {
  ticket: "TicketNumber",
  "ticket-number": "TicketNumber",
  number: "TicketNumber",
  address: "Search.EnteredStreetAddress",
  street: "Search.EnteredStreetAddress",
  city: "Search.PlaceName",
  place: "Search.PlaceName",
  "work-type": "Ancillary.WorkType",
  work: "Ancillary.WorkType",
  "job-number": "Ancillary.JobNumber",
  job: "Ancillary.JobNumber",
  company: "Excavator.CompanyName",
  "work-start": "WorkStartDate",
  start: "WorkStartDate",
  "taken-end": "TakenEndDate",
  taken: "TakenEndDate",
  expires: "ExpiresDate",
  expiration: "ExpiresDate",
  status: "Status",
  type: "TicketType.Name",
  "ticket-type": "TicketType.Name",
  contact: "Excavator.ContactName",
  agent: "Agent.Fullname",
  "create-source": "CreateSource",
  locked: "LockedDate",
};

/**
 * Default columns for ticket list table output when `--columns` is omitted.
 *
 * Matches a practical excavator workflow: ticket #, location, work details, dates, status.
 */
export const DEFAULT_LIST_COLUMNS = [
  "TicketNumber",
  "Search.EnteredStreetAddress",
  "Search.PlaceName",
  "Ancillary.WorkType",
  "Ancillary.JobNumber",
  "WorkStartDate",
  "ExpiresDate",
  "Excavator.CompanyName",
  "Status",
  "TicketType.Name",
] as const;

/**
 * Resolve CLI column names to Exactix property paths.
 *
 * Unknown names pass through unchanged (allows raw Exactix property names).
 *
 * @param input - Column list from `--columns` flags; undefined uses defaults.
 * @returns Resolved property name array for search payload and rendering.
 */
export function resolveColumns(input?: string[]): string[] {
  if (!input?.length) return [...DEFAULT_LIST_COLUMNS];
  return input.map((col) => {
    const key = col.trim().toLowerCase();
    return COLUMN_ALIASES[key] ?? col;
  });
}

/**
 * Map Exactix property path to flat response JSON key.
 *
 * API responses use underscores instead of dots (e.g. `Search_PlaceName`).
 *
 * @param propertyName - Dotted Exactix property.
 * @returns Underscore key used in ticket list item objects.
 */
export function responseFieldKey(propertyName: string): string {
  return propertyName.replace(/\./g, "_");
}

/**
 * Read a field value from a ticket list item for display or export.
 *
 * Tries flat underscore key first, then dotted key fallback.
 *
 * @param ticket - Single ticket from search results.
 * @param propertyName - Exactix property path.
 * @returns String value or empty string if missing/null.
 */
export function ticketField(
  ticket: Record<string, unknown>,
  propertyName: string,
): string {
  const flatKey = responseFieldKey(propertyName);
  const value = ticket[flatKey] ?? ticket[propertyName];
  if (value === null || value === undefined) return "";
  return String(value);
}
