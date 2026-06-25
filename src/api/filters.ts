/**
 * Exactix ticket search filter operators and builders.
 *
 * Operator numeric values match the Exactix web client's filter enum. Filters
 * are composed into search payloads for `/Tickets/search` to mirror dashboard
 * views (my tickets, expiring, pending, etc.) and CLI flag overrides.
 *
 * @module api/filters
 */

/**
 * Exactix list filter operators (from web client enum).
 *
 * Used in {@link SearchFilter.Operator} when building ticket search requests.
 */
export const Op = {
  Contains: 0,
  Equals: 1,
  NotEqual: 2,
  IsNotNull: 3,
  IsNull: 4,
  StartsWith: 5,
  GreaterThan: 10,
  GreaterThanOrEqual: 11,
  LessThan: 20,
  LessThanOrEqual: 21,
  PastDaysFromToday: 41,
  DaysFromToday: 46,
  Today: 49,
  ExcavatorOnTicket: 101,
} as const;

/**
 * Dig Safe ticket lifecycle status codes in Exactix.
 *
 * Maps to filter values on the `Status` property in search payloads.
 */
export const TicketStatus = {
  /** Ticket not yet fully processed / open items remain. */
  Incomplete: 0,
  /** Ticket held pending utility response or excavator action. */
  Suspended: 1,
  /** Ticket released to excavator; may be near expiration. */
  Released: 2,
  /** Voided ticket; typically excluded from active views. */
  Void: 4,
} as const;

/** Union of CLI-accepted status name keys. */
export type TicketStatusName = keyof typeof TicketStatus;

/**
 * Single value in a search filter's Values array.
 */
export interface FilterValue {
  /** Human-readable value for UI; optional in API payloads. */
  DisplayValue?: string | null;
  /** Exactix filter value (string, number, boolean, or null). */
  FilterValue?: string | number | boolean | null;
}

/**
 * One filter clause in a ticket search request.
 *
 * PropertyName uses Exactix dotted paths (e.g. `Search.PlaceName`, `Excavator.CompanyID`).
 */
export interface SearchFilter {
  /** {@link Op} operator code. */
  Operator: number;
  /** Exactix entity property to filter. */
  PropertyName: string;
  /** One or more filter values (multi-value for OR-style status filters). */
  Values: FilterValue[];
}

/**
 * Sort directive in ticket search OrderBy array.
 */
export interface OrderByClause {
  /** Exactix property name to sort by. */
  PropertyName: string;
  /** True for descending (newest first on date fields). */
  Descending: boolean;
}

/**
 * Build an equality filter (`Operator: Equals`).
 *
 * @param property - Exactix property path.
 * @param value - Value to match.
 * @returns SearchFilter for payload Filters array.
 */
export function filterEquals(
  property: string,
  value: string | number | boolean,
): SearchFilter {
  return {
    Operator: Op.Equals,
    PropertyName: property,
    Values: [{ FilterValue: value }],
  };
}

/**
 * Build a not-equal filter (`Operator: NotEqual`).
 *
 * Business use: Exclude void tickets from dashboard and "all" presets.
 *
 * @param property - Exactix property path.
 * @param value - Value to exclude.
 * @returns SearchFilter for payload Filters array.
 */
export function filterNotEqual(
  property: string,
  value: string | number | boolean,
): SearchFilter {
  return {
    Operator: Op.NotEqual,
    PropertyName: property,
    Values: [{ FilterValue: value }],
  };
}

/**
 * Filter records where a date field falls within the past N days from today.
 *
 * Business use: Dashboard "my tickets" window ({@link DashboardContext.ExcavatorTicketsDays}),
 * `--days` CLI override, and "today" preset (days=0).
 *
 * @param property - Date field, typically `TakenEndDate`.
 * @param days - Number of days lookback (0 = today only).
 * @returns SearchFilter using PastDaysFromToday operator.
 */
export function filterPastDays(property: string, days: number): SearchFilter {
  return {
    Operator: Op.PastDaysFromToday,
    PropertyName: property,
    Values: [{ FilterValue: days }],
  };
}

/**
 * Filter records where a date field is within N days from today (forward window).
 *
 * Business use: "Expiring" preset — released tickets whose ExpiresDate is
 * within {@link DashboardContext.ExcavatorExpireDays} days.
 *
 * @param property - Date field, typically `ExpiresDate`.
 * @param days - Forward day horizon from account settings.
 * @returns SearchFilter using DaysFromToday operator.
 */
export function filterDaysFromToday(property: string, days: number): SearchFilter {
  return {
    Operator: Op.DaysFromToday,
    PropertyName: property,
    Values: [{ FilterValue: days }],
  };
}

/**
 * Prefix match filter for text search fields.
 *
 * Business use: CLI `--ticket-number`, `--address`, `--city`, etc. Maps to
 * Exactix StartsWith operator with DisplayValue for UI parity.
 *
 * @param property - Exactix searchable property.
 * @param value - Prefix string (case behavior follows Exactix server).
 * @returns SearchFilter using StartsWith operator.
 */
export function filterStartsWith(property: string, value: string): SearchFilter {
  return {
    Operator: Op.StartsWith,
    PropertyName: property,
    Values: [{ DisplayValue: value, FilterValue: value }],
  };
}

/**
 * Parse CLI `--status` string to Exactix TicketStatus numeric code.
 *
 * Accepts names (incomplete, suspended, released, void) or numeric strings 0/1/2/4.
 *
 * @param value - User-provided status from CLI.
 * @returns Exactix Status enum value.
 * @throws {Error} Unknown status string with usage hint.
 */
export function parseStatus(value: string): number {
  const normalized = value.trim().toLowerCase();
  const map: Record<string, number> = {
    incomplete: TicketStatus.Incomplete,
    suspended: TicketStatus.Suspended,
    released: TicketStatus.Released,
    void: TicketStatus.Void,
    "0": TicketStatus.Incomplete,
    "1": TicketStatus.Suspended,
    "2": TicketStatus.Released,
    "4": TicketStatus.Void,
  };
  const status = map[normalized];
  if (status === undefined) {
    throw new Error(
      `Unknown status "${value}". Use: incomplete, suspended, released, void`,
    );
  }
  return status;
}
