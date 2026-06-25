/**
 * Ticket list view presets mirroring Exactix dashboard views.
 *
 * Each preset defines default filters, sort, and optional columns for
 * `/Tickets/search`. Scope (`my` | `office` | `company`) further restricts
 * which excavator's tickets appear — matching the web app's ownership filters.
 *
 * @module api/presets
 */

import {
  filterDaysFromToday,
  filterEquals,
  filterNotEqual,
  filterPastDays,
  Op,
  TicketStatus,
  type SearchFilter,
} from "./filters.ts";

/**
 * Who "owns" tickets in a list view — maps to excavator contact, office, or company filters.
 */
export type TicketScope = "my" | "office" | "company";

/**
 * Named ticket list presets exposed as `--preset` on the CLI.
 */
export type TicketPreset =
  | "dashboard"
  | "active"
  | "all"
  | "expiring"
  | "pending"
  | "incomplete"
  | "suspended"
  | "released"
  | "today"
  | "custom";

/**
 * Account-specific context from {@link getDashboardInfo} used to build scoped filters.
 *
 * ExcavatorTicketsDays and ExcavatorExpireDays come from the excavator's Exactix
 * account settings (typically 180-day ticket window and 5-day expiry horizon).
 */
export interface DashboardContext {
  /** Cognito-linked excavator contact ID for "my tickets" scope. */
  ExcavatorContactID: string;
  /** Company GUID(s) for company-wide scope. */
  ExcavatorCompanyIDs?: string[];
  /** Office GUID(s) for office scope. */
  ExcavatorOfficeIDs?: string[];
  /** Default lookback days for active/all ticket views. */
  ExcavatorTicketsDays?: number;
  /** Days ahead for "expiring" released tickets. */
  ExcavatorExpireDays?: number;
}

/**
 * Definition of one list preset (filters + default sort + metadata for `tickets views`).
 */
export interface PresetDefinition {
  /** CLI preset name (`--preset`). */
  name: TicketPreset;
  /** Human title shown in `digsafe tickets views`. */
  title: string;
  /** Business description of what tickets this view includes. */
  description: string;
  /** Optional default column set; otherwise CLI defaults apply. */
  columns?: string[];
  /** Factory producing filters given account dashboard context. */
  filters: (ctx: DashboardContext) => SearchFilter[];
  /** Default sort when `--sort` is not specified. */
  defaultSort: { property: string; descending: boolean };
}

/**
 * Build the excavator ownership filter for a given scope.
 *
 * - `my`: tickets where the logged-in contact is on the ticket.
 * - `office`: tickets for the excavator's office.
 * - `company`: tickets for the excavator's company ID.
 *
 * @param scope - Ownership scope from CLI `--scope`.
 * @param ctx - Dashboard context with contact/office/company IDs.
 * @returns Single scope SearchFilter (may use ExcavatorOnTicket operator).
 */
function scopeFilter(scope: TicketScope, ctx: DashboardContext): SearchFilter {
  switch (scope) {
    case "office":
      return {
        Operator: Op.ExcavatorOnTicket,
        PropertyName: "ExcavatorOfficeOnTicket",
        Values: [{ FilterValue: ctx.ExcavatorOfficeIDs?.[0] ?? ctx.ExcavatorContactID }],
      };
    case "company":
      return filterEquals("Excavator.CompanyID", ctx.ExcavatorCompanyIDs?.[0] ?? "");
    case "my":
    default:
      return {
        Operator: Op.ExcavatorOnTicket,
        PropertyName: "ExcavatorOnTicket",
        Values: [{ FilterValue: ctx.ExcavatorContactID }],
      };
  }
}

/**
 * Shared filter set for dashboard/active views: scoped contact, incomplete work,
 * account ticket window, excluding void.
 *
 * @param ctx - Dashboard context for day window and contact ID.
 * @param scope - Ownership scope (dashboard defaults to `my`).
 * @returns Filter array for active excavator ticket lists.
 */
const activeWorkFilters = (ctx: DashboardContext, scope: TicketScope): SearchFilter[] => [
  scopeFilter(scope, ctx),
  filterEquals("IsWorkComplete", false),
  filterPastDays("TakenEndDate", ctx.ExcavatorTicketsDays ?? 180),
  filterNotEqual("Status", TicketStatus.Void),
];

/**
 * All registered ticket list presets.
 *
 * Order is display order for `digsafe tickets views`. `custom` has no preset
 * filters — only CLI flags contribute.
 */
export const PRESETS: PresetDefinition[] = [
  {
    name: "dashboard",
    title: "Dashboard (My Tickets)",
    description: "Active tickets on your dashboard — incomplete work, past N days, not void.",
    filters: (ctx) => activeWorkFilters(ctx, "my"),
    defaultSort: { property: "TakenEndDate", descending: true },
  },
  {
    name: "active",
    title: "Active",
    description: "Alias for dashboard.",
    filters: (ctx) => activeWorkFilters(ctx, "my"),
    defaultSort: { property: "TakenEndDate", descending: true },
  },
  {
    name: "all",
    title: "All Tickets",
    description: "All tickets created in the past N days (from your account settings).",
    columns: [
      "Search.EnteredStreetAddress",
      "Search.PlaceName",
      "Ancillary.WorkType",
      "Ancillary.JobNumber",
      "WorkStartDate",
      "Excavator.CompanyName",
      "TicketNumber",
    ],
    filters: (ctx) => [
      filterPastDays("TakenEndDate", ctx.ExcavatorTicketsDays ?? 180),
      filterNotEqual("Status", TicketStatus.Void),
    ],
    defaultSort: { property: "TakenEndDate", descending: true },
  },
  {
    name: "expiring",
    title: "Expiring",
    description: "Released tickets expiring in the next N days.",
    columns: [
      "ExpiresDate",
      "Search.EnteredStreetAddress",
      "Search.PlaceName",
      "Ancillary.WorkType",
      "WorkStartDate",
      "TicketNumber",
    ],
    filters: (ctx) => [
      filterEquals("Status", TicketStatus.Released),
      filterDaysFromToday("ExpiresDate", ctx.ExcavatorExpireDays ?? 5),
      filterEquals("IsMostRecentForTicketNumber", true),
      filterEquals("IsCanceled", false),
    ],
    defaultSort: { property: "ExpiresDate", descending: true },
  },
  {
    name: "pending",
    title: "Pending",
    description: "Incomplete or suspended tickets.",
    filters: () => [
      {
        Operator: Op.Equals,
        PropertyName: "Status",
        Values: [
          { FilterValue: TicketStatus.Incomplete },
          { FilterValue: TicketStatus.Suspended },
        ],
      },
    ],
    defaultSort: { property: "TakenEndDate", descending: true },
  },
  {
    name: "incomplete",
    title: "Incomplete",
    description: "Tickets with incomplete status.",
    filters: () => [filterEquals("Status", TicketStatus.Incomplete)],
    defaultSort: { property: "TakenEndDate", descending: true },
  },
  {
    name: "suspended",
    title: "Suspended",
    description: "Suspended tickets.",
    filters: () => [filterEquals("Status", TicketStatus.Suspended)],
    defaultSort: { property: "TakenEndDate", descending: false },
  },
  {
    name: "released",
    title: "Released",
    description: "Released tickets.",
    filters: () => [filterEquals("Status", TicketStatus.Released)],
    defaultSort: { property: "TakenEndDate", descending: true },
  },
  {
    name: "today",
    title: "Today",
    description: "Tickets taken today.",
    filters: () => [filterPastDays("TakenEndDate", 0)],
    defaultSort: { property: "TakenEndDate", descending: true },
  },
  {
    name: "custom",
    title: "Custom",
    description: "Build filters from CLI flags only.",
    filters: () => [],
    defaultSort: { property: "TakenEndDate", descending: true },
  },
];

/**
 * Resolve a preset by CLI name.
 *
 * @param name - `--preset` value (case-sensitive).
 * @returns Preset definition.
 * @throws {Error} Unknown preset with hint to run `digsafe tickets views`.
 */
export function getPreset(name: string): PresetDefinition {
  const preset = PRESETS.find((p) => p.name === name);
  if (!preset) {
    throw new Error(
      `Unknown preset "${name}". Run \`digsafe tickets views\` to see available presets.`,
    );
  }
  return preset;
}
