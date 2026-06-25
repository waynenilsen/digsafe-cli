/**
 * Ticket metadata command handlers — views, columns, dashboard counts.
 *
 * Read-only informational commands that help excavators discover presets,
 * searchable fields, and account dashboard statistics without running a search.
 *
 * @module commands/tickets/info
 */

import pc from "picocolors";
import { getSearchColumns } from "../../api/columns.ts";
import { PRESETS } from "../../api/presets.ts";
import { getDashboardInfo } from "../../api/tickets.ts";

/**
 * Run `digsafe tickets views` — list presets, scopes, and account windows.
 *
 * Business use: Discover which `--preset` and `--scope` values match Exactix
 * dashboard views before running list or export commands.
 *
 * Prerequisites:
 * - Valid session (dashboard fetch for account day windows).
 *
 * Postconditions:
 * - Prints human table or JSON to stdout; no local file changes.
 *
 * @param options - `{ json: true }` for machine-readable output.
 * @throws {Error} Auth or API failure from {@link getDashboardInfo}.
 */
export async function runTicketsViews(options: { json?: boolean }): Promise<void> {
  const dashboard = await getDashboardInfo();

  const views = PRESETS.filter((p) => p.name !== "custom").map((preset) => ({
    name: preset.name,
    title: preset.title,
    description: preset.description,
    defaultSort: preset.defaultSort,
    columns: preset.columns,
  }));

  if (options.json) {
    console.log(JSON.stringify({ dashboard, views }, null, 2));
    return;
  }

  console.log(pc.bold("\nTicket list presets\n"));
  for (const view of views) {
    console.log(`  ${pc.cyan(view.name.padEnd(12))} ${pc.bold(view.title)}`);
    console.log(`  ${"".padEnd(12)} ${pc.dim(view.description)}`);
    console.log(
      `  ${"".padEnd(12)} ${pc.dim(`sort: ${view.defaultSort.property} ${view.defaultSort.descending ? "desc" : "asc"}`)}`,
    );
    console.log();
  }

  console.log(pc.bold("Scopes") + pc.dim(" (use with --scope)\n"));
  for (const [name, desc] of [
    ["my", "Tickets you are on (default dashboard)"],
    ["office", "Your excavator office"],
    ["company", "Your entire company"],
  ]) {
    console.log(`  ${pc.cyan(name.padEnd(12))} ${desc}`);
  }

  console.log(
    pc.dim(
      `\nAccount: ${dashboard.ExcavatorTicketsDays ?? 180} day ticket window · ${dashboard.ExcavatorExpireDays ?? 5} day expiry horizon\n`,
    ),
  );
}

/**
 * Run `digsafe tickets columns` — list Exactix searchable/sortable columns.
 *
 * Business use: See which fields support `--sort` and filter flags; map CLI
 * aliases to Exactix property names via `--json` full metadata.
 *
 * Prerequisites:
 * - Valid session.
 *
 * Postconditions:
 * - Prints table or JSON to stdout; caches columns in API module for process lifetime.
 *
 * @param options - `{ json: true }` for full SearchColumn array.
 * @throws {Error} Auth or API failure from {@link getSearchColumns}.
 */
export async function runTicketsColumns(options: { json?: boolean }): Promise<void> {
  const columns = await getSearchColumns();

  if (options.json) {
    console.log(JSON.stringify(columns, null, 2));
    return;
  }

  console.log(pc.bold("\nSearchable / sortable columns\n"));
  console.log(
    formatTable(
      ["Display Name", "Property", "Filter", "Sort"],
      columns.map((c) => [
        c.DisplayName,
        c.PropertyName,
        c.CanFilter ? "yes" : "no",
        c.CanSort ? "yes" : "no",
      ]),
    ),
  );
  console.log(
    pc.dim(
      `\nUse aliases in --columns (e.g. address, city, work-type). Run with --json for full metadata.\n`,
    ),
  );
}

/**
 * Run `digsafe tickets counts` (alias `dashboard`) — excavator dashboard stats.
 *
 * Business use: Quick view of incomplete/suspended/locked ticket counts and
 * account IDs without running a full ticket search.
 *
 * Prerequisites:
 * - Valid session.
 *
 * Postconditions:
 * - Prints summary table or JSON to stdout.
 *
 * @param options - `{ json: true }` for raw TicketDashboardInfo JSON.
 * @throws {Error} Auth or API failure from {@link getDashboardInfo}.
 */
export async function runTicketsCounts(options: { json?: boolean }): Promise<void> {
  const dashboard = await getDashboardInfo();

  if (options.json) {
    console.log(JSON.stringify(dashboard, null, 2));
    return;
  }

  console.log(pc.bold("\nTicket dashboard\n"));
  const rows: [string, string][] = [
    ["Contact ID", dashboard.ExcavatorContactID ?? "—"],
    ["Person ID", dashboard.PersonID ?? "—"],
    ["Ticket window", `${dashboard.ExcavatorTicketsDays ?? 180} days`],
    ["Expiry horizon", `${dashboard.ExcavatorExpireDays ?? 5} days`],
    ["Callouts", String(dashboard.CalloutCount ?? 0)],
    ["Incomplete", String(dashboard.IncompletesCount ?? 0)],
    ["Suspended", String(dashboard.SuspendsCount ?? 0)],
    ["Locked", String(dashboard.LockedCount ?? 0)],
  ];
  console.log(formatTable(["Field", "Value"], rows));
  console.log();
}

/**
 * Format a simple fixed-width text table for CLI output.
 *
 * @param headers - Column header labels.
 * @param rows - Cell data rows aligned to headers.
 * @returns Multi-line table string with bold header row.
 */
function formatTable(headers: string[], rows: string[][]): string {
  const widths = headers.map((h, i) =>
    Math.max(h.length, ...rows.map((r) => (r[i] ?? "").length)),
  );
  const line = (cells: string[]) =>
    cells.map((c, i) => c.padEnd(widths[i] ?? 0)).join("  ");
  return [
    pc.bold(line(headers)),
    line(widths.map((w) => "-".repeat(w))),
    ...rows.map(line),
  ].join("\n");
}
