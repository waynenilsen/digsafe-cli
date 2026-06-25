/**
 * Ticket list and search debug command handlers.
 *
 * Implements `digsafe tickets list` (search + formatted output) and
 * `digsafe tickets explain` (print Exactix search payload for debugging).
 *
 * @module commands/tickets/list
 */

import pc from "picocolors";
import type { OutputFormat } from "../../util/output.ts";
import { buildSearchPayload, getDashboardInfo, searchAllTickets, searchTickets } from "../../api/tickets.ts";
import { resolveColumns } from "../../api/columns.ts";
import { renderMeta, renderTickets } from "../../util/output.ts";

/**
 * Parsed CLI options for `tickets list` and `tickets explain`.
 */
export interface ListOptions {
  /** View preset name (`--preset`). */
  preset: string;
  /** Ownership scope (`--scope`). */
  scope: "my" | "office" | "company";
  /** 1-based page number. */
  page: number;
  /** Page size for Exactix search. */
  pageSize: number;
  /** Fetch all pages (`--all`). */
  all: boolean;
  /** Output format (`--format`). */
  format: OutputFormat;
  /** Optional column list from `--columns`. */
  columns?: string[];
  /** Sort field alias or property. */
  sort?: string;
  /** Sort descending (`--desc`). */
  desc: boolean;
  /** Sort ascending (`--asc`); takes precedence over desc when set. */
  asc: boolean;
  /** TakenEndDate lookback override (`--days`). */
  days?: number;
  /** Status filter (`--status`). */
  status?: string;
  /** Only completed work (`--work-complete`). */
  workComplete?: boolean;
  /** Only incomplete work (`--work-incomplete`). */
  workIncomplete?: boolean;
  /** Ticket number prefix (`-t`). */
  ticketNumber?: string;
  /** Address prefix filter. */
  address?: string;
  /** City prefix filter. */
  city?: string;
  /** Work type prefix filter. */
  workType?: string;
  /** Job number prefix filter. */
  jobNumber?: string;
  /** Company name prefix filter. */
  company?: string;
  /** Suppress footer meta line (`--no-meta`). */
  noMeta: boolean;
  /** Suppress informational messages (`--quiet`). */
  quiet: boolean;
  /** Enable ANSI colors in table output. */
  color: boolean;
}

/**
 * Map {@link ListOptions} to {@link TicketSearchOptions} for the API layer.
 *
 * Resolves work-complete flags: `--work-incomplete` forces workComplete false;
 * `--work-complete` forces true; neither leaves work-complete filter unset.
 *
 * @param opts - CLI list options.
 * @returns API search options object.
 */
function searchOptions(opts: ListOptions) {
  return {
    preset: opts.preset,
    scope: opts.scope,
    page: opts.page,
    pageSize: opts.pageSize,
    columns: opts.columns,
    sort: opts.sort,
    descending: opts.asc ? false : opts.desc ? true : undefined,
    days: opts.days,
    status: opts.status,
    workComplete: opts.workIncomplete ? false : opts.workComplete ? true : undefined,
    ticketNumber: opts.ticketNumber,
    address: opts.address,
    city: opts.city,
    workType: opts.workType,
    jobNumber: opts.jobNumber,
    company: opts.company,
  };
}

/**
 * Run `digsafe tickets list` — search Exactix and print results.
 *
 * Business use: Primary excavator workflow — view dashboard tickets, export
 * company lists, filter by address/ticket number, etc.
 *
 * Prerequisites:
 * - Valid session (`digsafe login`).
 * - Network access to Exactix.
 *
 * Postconditions (side effects):
 * - Writes formatted ticket data to stdout.
 * - May refresh session file during API auth.
 * - Does not mutate local files beyond possible token refresh.
 * - Empty result: prints hint (non-quiet, non-machine formats only); no error exit.
 *
 * @param opts - Parsed list command options from Commander.
 * @throws {Error} Auth, preset, status, or API failures propagate to CLI exit 1.
 */
export async function runTicketsList(opts: ListOptions): Promise<void> {
  const columns = resolveColumns(opts.columns);
  const machineFormats = new Set<OutputFormat>(["json", "csv", "tsv", "ndjson"]);
  const isMachine = machineFormats.has(opts.format);

  if (opts.all) {
    const { items, totalCount } = await searchAllTickets({
      ...searchOptions(opts),
      pageSize: opts.pageSize,
    });

    if (!items.length) {
      if (!opts.quiet && !isMachine) {
        console.log(pc.yellow("No tickets found."));
      }
      return;
    }

    process.stdout.write(
      renderTickets(items, {
        format: opts.format,
        columns,
        color: opts.color && !isMachine,
      }),
    );

    if (!opts.noMeta && !isMachine && !opts.quiet) {
      console.log(renderMeta({
        total: totalCount,
        page: 1,
        pageSize: items.length,
        shown: items.length,
        preset: opts.preset,
        scope: opts.scope,
        color: opts.color,
      }));
    }
    return;
  }

  const result = await searchTickets(searchOptions(opts));

  if (!result.Items.length) {
    if (!opts.quiet && !isMachine) {
      console.log(pc.yellow("No tickets found."));
      if (opts.preset === "dashboard") {
        console.log(
          pc.dim("Try --preset=all, --preset=expiring, or run `digsafe tickets views`."),
        );
      }
    }
    return;
  }

  process.stdout.write(
    renderTickets(result.Items, {
      format: opts.format,
      columns,
      color: opts.color && !isMachine,
    }),
  );

  if (!opts.noMeta && !isMachine && !opts.quiet) {
    console.log(
      renderMeta({
        total: result.TotalCount,
        page: opts.page,
        pageSize: opts.pageSize,
        shown: result.Items.length,
        preset: opts.preset,
        scope: opts.scope,
        color: opts.color,
      }),
    );
  }
}

/**
 * Run `digsafe tickets explain` — print Exactix search JSON without searching.
 *
 * Business use: Debug why list results differ from the web app — inspect
 * Filters, OrderBy, Columns, and pagination exactly as sent to Exactix.
 *
 * Prerequisites:
 * - Valid session (dashboard info fetch requires auth).
 *
 * Postconditions:
 * - Prints pretty JSON to stdout only; no ticket search executed.
 *
 * @param opts - Same options as list (preset, scope, filters, sort, columns).
 * @throws {Error} Auth, preset, status, or dashboard fetch failures.
 */
export async function runTicketsExplain(opts: ListOptions): Promise<void> {
  const dashboard = await getDashboardInfo();
  const payload = buildSearchPayload(searchOptions(opts), dashboard);
  console.log(JSON.stringify(payload, null, 2));
}
