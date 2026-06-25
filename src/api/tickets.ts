/**
 * Dig Safe ticket search API — payloads, presets, and pagination.
 *
 * Builds Exactix `/Tickets/search` requests from CLI presets and flags,
 * fetches dashboard account context, and supports single-page or full export
 * pagination. Entity type 2400 is the Exactix ticket entity in search API.
 *
 * @module api/tickets
 */

import { resolveColumns, type SearchColumn } from "./columns.ts";
import { ExactixClient } from "./client.ts";
import {
  filterEquals,
  filterNotEqual,
  filterPastDays,
  filterStartsWith,
  parseStatus,
  type OrderByClause,
  type SearchFilter,
} from "./filters.ts";
import {
  getPreset,
  type DashboardContext,
  type TicketPreset,
  type TicketScope,
} from "./presets.ts";

/**
 * Single ticket row from search results (flat keys with underscores).
 */
export interface TicketListItem {
  ID?: string;
  TicketNumber?: string;
  WorkStartDate?: string;
  TakenEndDate?: string;
  ExpiresDate?: string;
  [key: string]: unknown;
}

/**
 * Paginated response from `/Tickets/search`.
 */
export interface TicketSearchResult {
  Items: TicketListItem[];
  TotalCount: number;
  PreviousPageLastID?: string;
  NextPageFirstID?: string;
}

/**
 * Dashboard context plus aggregate ticket counts from TicketDashboardInfo.
 *
 * Used for preset day windows, scope IDs, and `digsafe tickets counts`.
 */
export interface TicketDashboardInfo extends DashboardContext {
  PersonID?: string;
  CalloutCount?: number;
  IncompletesCount?: number;
  SuspendsCount?: number;
  LockedCount?: number;
}

/**
 * Options for building and executing a ticket search.
 */
export interface TicketSearchOptions {
  /** Named view preset or raw preset name string. */
  preset?: TicketPreset | string;
  /** Ownership scope: my tickets, office, or company. */
  scope?: TicketScope;
  /** 1-based page number for pagination. */
  page?: number;
  /** Results per page (Exactix PageSize). */
  pageSize?: number;
  /** Column property paths or CLI aliases. */
  columns?: string[];
  /** Sort field alias or Exactix property name. */
  sort?: string;
  /** Sort direction override; undefined uses preset default. */
  descending?: boolean;
  /** Override TakenEndDate lookback days (`--days`). */
  days?: number;
  /** Status filter name (`--status`). */
  status?: string;
  /** When false, do not auto-exclude void on custom preset. */
  excludeVoid?: boolean;
  /** Filter IsWorkComplete true/false; undefined = no work-complete filter. */
  workComplete?: boolean;
  /** Ticket number prefix (`--ticket-number`). */
  ticketNumber?: string;
  /** Street address prefix (`--address`). */
  address?: string;
  /** City/place prefix (`--city`). */
  city?: string;
  /** Work type prefix (`--work-type`). */
  workType?: string;
  /** Job number prefix (`--job-number`). */
  jobNumber?: string;
  /** Company name prefix (`--company`). */
  company?: string;
  /** Additional filters appended after preset filters. */
  extraFilters?: SearchFilter[];
  /** Exactix LoadColumnsAndFilters flag (usually false for CLI). */
  loadColumnsAndFilters?: boolean;
  /** Injectable client for tests or shared session. */
  client?: ExactixClient;
}

/** Exactix entity type code for tickets in search payloads. */
const ENTITY_TYPE_TICKET = 2400;

/**
 * CLI sort field aliases → Exactix OrderBy property names.
 */
const SORT_ALIASES: Record<string, string> = {
  taken: "TakenEndDate",
  "taken-end": "TakenEndDate",
  start: "WorkStartDate",
  "work-start": "WorkStartDate",
  expires: "ExpiresDate",
  ticket: "TicketNumber",
  "ticket-number": "TicketNumber",
  city: "Search.PlaceName",
  address: "Search.EnteredStreetAddress",
  company: "Excavator.CompanyName",
};

/**
 * Fetch excavator dashboard context and ticket aggregate counts.
 *
 * Business use: Required before building scoped search payloads — provides
 * ExcavatorContactID, company/office IDs, and account day windows. Powers
 * `digsafe tickets counts` and scope filter injection.
 *
 * Prerequisites:
 * - Valid Exactix session.
 *
 * Postconditions:
 * - Read-only API call (may refresh session on disk via client).
 *
 * @param client - Optional ExactixClient.
 * @returns Dashboard info including counts and ID fields for filters.
 * @throws {Error} Auth or API errors from {@link ExactixClient.post}.
 */
export async function getDashboardInfo(
  client = new ExactixClient(),
): Promise<TicketDashboardInfo> {
  return client.post<TicketDashboardInfo>("/Tickets/TicketDashboardInfo", {});
}

/**
 * Map CLI `--sort` value to Exactix property name.
 *
 * @param sort - User sort field or alias; undefined returns undefined.
 * @returns Exactix property for OrderBy, or passthrough if unknown alias.
 */
function resolveSortField(sort?: string): string | undefined {
  if (!sort) return undefined;
  const key = sort.trim().toLowerCase();
  return SORT_ALIASES[key] ?? sort;
}

/**
 * Build CLI flag filters appended on top of preset filters.
 *
 * CLI flags win over preset when the same PropertyName is deduplicated later.
 * Custom preset auto-excludes void unless `--status` is set.
 *
 * @param options - Search options from CLI or API caller.
 * @returns Additional SearchFilter clauses (may be empty).
 * @throws {Error} From {@link parseStatus} if `--status` is invalid.
 */
function buildExtraFilters(options: TicketSearchOptions): SearchFilter[] {
  const filters: SearchFilter[] = [...(options.extraFilters ?? [])];

  if (options.days !== undefined) {
    filters.push(filterPastDays("TakenEndDate", options.days));
  }
  if (options.status) {
    filters.push(filterEquals("Status", parseStatus(options.status)));
  }
  if (options.excludeVoid === false) {
    // allow void when explicitly disabled
  } else if (options.preset === "custom" && !options.status) {
    filters.push(filterNotEqual("Status", 4));
  }
  if (options.workComplete === true) {
    filters.push(filterEquals("IsWorkComplete", true));
  } else if (options.workComplete === false) {
    filters.push(filterEquals("IsWorkComplete", false));
  }
  if (options.ticketNumber) {
    filters.push(filterStartsWith("TicketNumber", options.ticketNumber));
  }
  if (options.address) {
    filters.push(filterStartsWith("Search.EnteredStreetAddress", options.address));
  }
  if (options.city) {
    filters.push(filterStartsWith("Search.PlaceName", options.city));
  }
  if (options.workType) {
    filters.push(filterStartsWith("Ancillary.WorkType", options.workType));
  }
  if (options.jobNumber) {
    filters.push(filterStartsWith("Ancillary.JobNumber", options.jobNumber));
  }
  if (options.company) {
    filters.push(filterStartsWith("Excavator.CompanyName", options.company));
  }

  return filters;
}

/**
 * Apply `--scope` override to preset filters for dashboard/all/custom views.
 *
 * Replaces excavator contact filter with office or company filter when scope
 * is not `my`. Presets like `expiring` and `pending` are not scope-adjusted
 * here (they use preset-only filters).
 *
 * @param filters - Combined preset + CLI filters.
 * @param scope - CLI `--scope` value.
 * @param ctx - Dashboard context with office/company IDs.
 * @param preset - Preset name determining whether scope applies.
 * @returns Filters with scope ownership clause applied when applicable.
 */
function applyScopeToPresetFilters(
  filters: SearchFilter[],
  scope: TicketScope,
  ctx: DashboardContext,
  preset: TicketPreset | string,
): SearchFilter[] {
  const scopedPresets = new Set(["dashboard", "active", "all", "custom"]);
  if (!scopedPresets.has(preset) || scope === "my") {
    return filters;
  }

  const withoutScope = filters.filter(
    (f) =>
      !["ExcavatorOnTicket", "ExcavatorOfficeOnTicket", "Excavator.CompanyID"].includes(
        f.PropertyName,
      ),
  );

  if (scope === "office") {
    return [
      {
        Operator: 101,
        PropertyName: "ExcavatorOfficeOnTicket",
        Values: [{ FilterValue: ctx.ExcavatorOfficeIDs?.[0] ?? ctx.ExcavatorContactID }],
      },
      ...withoutScope,
    ];
  }

  if (scope === "company") {
    return [
      filterEquals("Excavator.CompanyID", ctx.ExcavatorCompanyIDs?.[0] ?? ""),
      ...withoutScope,
    ];
  }

  return filters;
}

/**
 * Build the Exactix `/Tickets/search` JSON payload without executing the search.
 *
 * Business use: Core of ticket listing and `digsafe tickets explain` debug output.
 * Merges preset filters, CLI overrides, scope, sort, columns, and pagination.
 *
 * Prerequisites:
 * - Valid {@link TicketDashboardInfo} from {@link getDashboardInfo} (caller supplies ctx).
 * - Valid preset name or defaults to dashboard.
 *
 * Postconditions:
 * - Pure function; no network or disk side effects.
 *
 * @param options - CLI/API search options.
 * @param ctx - Dashboard context for IDs and day windows.
 * @returns Exactix search request object ready for encrypt/post.
 * @throws {Error} Unknown preset via {@link getPreset}.
 * @throws {Error} Invalid status via {@link buildExtraFilters} → {@link parseStatus}.
 */
export function buildSearchPayload(
  options: TicketSearchOptions,
  ctx: TicketDashboardInfo,
): {
  Columns: string[];
  EntityType: number;
  Filters: SearchFilter[];
  LoadColumnsAndFilters: boolean;
  OrderBy: OrderByClause[];
  PageNum: number;
  PageSize: number;
} {
  const presetName = options.preset ?? "dashboard";
  const preset = getPreset(presetName);
  const scope = options.scope ?? "my";

  let filters = applyScopeToPresetFilters(
    [...preset.filters(ctx), ...buildExtraFilters(options)],
    scope,
    ctx,
    presetName,
  );

  // Deduplicate by property (CLI flags win over preset for same property)
  const byProperty = new Map<string, SearchFilter>();
  for (const filter of filters) {
    byProperty.set(filter.PropertyName, filter);
  }
  filters = [...byProperty.values()];

  const sortProperty =
    resolveSortField(options.sort) ?? preset.defaultSort.property;
  const descending = options.descending ?? preset.defaultSort.descending;

  const columns = resolveColumns(
    options.columns ?? preset.columns ?? undefined,
  );

  return {
    Columns: columns,
    EntityType: ENTITY_TYPE_TICKET,
    Filters: filters,
    LoadColumnsAndFilters: options.loadColumnsAndFilters ?? false,
    OrderBy: [{ PropertyName: sortProperty, Descending: descending }],
    PageNum: options.page ?? 1,
    PageSize: options.pageSize ?? 25,
  };
}

/**
 * Execute a single-page ticket search against Exactix.
 *
 * Business use: Default path for `digsafe tickets list` without `--all`.
 * Fetches dashboard context, validates excavator contact, posts search payload.
 *
 * Prerequisites:
 * - Valid session.
 * - For non-custom presets: ExcavatorContactID must be present in dashboard info.
 *
 * Postconditions:
 * - One encrypted API round-trip (plus TicketDashboardInfo fetch).
 * - May refresh session file via client auth.
 * - Returns ticket rows for current page only.
 *
 * @param options - Search options; defaults to dashboard preset page 1.
 * @returns Paginated search result with Items and TotalCount.
 * @throws {Error} Could not resolve ExcavatorContactID (account not linked as excavator).
 * @throws {Error} Preset, status, auth, or API errors from dependencies.
 */
export async function searchTickets(
  options: TicketSearchOptions = {},
): Promise<TicketSearchResult> {
  const client = options.client ?? new ExactixClient();
  const dashboard = await getDashboardInfo(client);

  if (!dashboard.ExcavatorContactID && options.preset !== "custom") {
    throw new Error("Could not resolve ExcavatorContactID from your account.");
  }

  const payload = buildSearchPayload(options, dashboard);
  return client.post<TicketSearchResult>("/Tickets/search", payload);
}

/**
 * Fetch all pages of a ticket search matching filters (for `--all` export).
 *
 * Business use: Company-wide CSV/JSON exports that need every matching ticket,
 * not just the first page. Loops pages until TotalCount reached or empty page.
 *
 * Prerequisites:
 * - Same as {@link searchTickets}.
 *
 * Postconditions:
 * - Multiple search API calls (one per page); may refresh session between calls.
 * - Returns concatenated items and reported TotalCount from first page.
 *
 * @param options - Search options without page; pageSize defaults to 100.
 * @param options.maxPages - Safety cap on pagination loops (default derived from TotalCount).
 * @returns All matching tickets and total count from server.
 * @throws {Error} Same as {@link searchTickets} on any page failure.
 */
export async function searchAllTickets(
  options: Omit<TicketSearchOptions, "page"> & { maxPages?: number },
): Promise<{ items: TicketListItem[]; totalCount: number }> {
  const pageSize = options.pageSize ?? 100;
  const first = await searchTickets({ ...options, page: 1, pageSize });
  const items = [...first.Items];
  const maxPages = options.maxPages ?? Math.ceil(first.TotalCount / pageSize) + 1;

  for (let page = 2; page <= maxPages && items.length < first.TotalCount; page++) {
    const next = await searchTickets({ ...options, page, pageSize });
    if (!next.Items.length) break;
    items.push(...next.Items);
  }

  return { items, totalCount: first.TotalCount };
}

export type { SearchColumn };
