/**
 * Commander CLI program definition for digsafe.
 *
 * Wires auth commands (login, logout, whoami, token) and ticket subcommands
 * (list, views, columns, counts, explain) to their handlers. Parses flags
 * into typed option objects for the command layer.
 *
 * @module cli/program
 */

import { Command } from "commander";
import pc from "picocolors";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runLogin, runLogout, runWhoami } from "../commands/auth.ts";
import { runTicketsList, runTicketsExplain, type ListOptions } from "../commands/tickets/list.ts";
import { runTicketsViews, runTicketsColumns, runTicketsCounts } from "../commands/tickets/info.ts";
import type { OutputFormat } from "../util/output.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(join(__dirname, "..", "..", "package.json"), "utf8")) as {
  version: string;
};

/**
 * Commander custom option collector for repeatable `--columns` flags.
 *
 * Splits comma-separated values and accumulates across repeated options.
 *
 * @param value - Single `--columns` argument (may contain commas).
 * @param previous - Accumulated columns from prior occurrences.
 * @returns Merged trimmed column name list.
 */
function collectColumns(value: string, previous: string[]): string[] {
  return previous.concat(value.split(",").map((s) => s.trim()).filter(Boolean));
}

/**
 * Map a Commander subcommand instance to {@link ListOptions}.
 *
 * @param cmd - Commander command after option parsing (e.g. tickets list).
 * @returns Typed list/explain options for command handlers.
 */
function listOptionsFrom(cmd: Command): ListOptions {
  const o = cmd.opts();
  return {
    preset: o.preset,
    scope: o.scope,
    page: Number(o.page),
    pageSize: Number(o.pageSize),
    all: Boolean(o.all),
    format: o.format as OutputFormat,
    columns: o.columns?.length ? o.columns : undefined,
    sort: o.sort,
    desc: Boolean(o.desc),
    asc: Boolean(o.asc),
    days: o.days !== undefined ? Number(o.days) : undefined,
    status: o.status,
    workComplete: Boolean(o.workComplete),
    workIncomplete: Boolean(o.workIncomplete),
    ticketNumber: o.ticketNumber,
    address: o.address,
    city: o.city,
    workType: o.workType,
    jobNumber: o.jobNumber,
    company: o.company,
    noMeta: Boolean(o.noMeta),
    quiet: Boolean(o.quiet),
    color: !o.noColor && process.stdout.isTTY === true,
  };
}

/**
 * Build the root `digsafe` Commander program with all commands registered.
 *
 * Business use: Entry structure for the unofficial Dig Safe Exactix CLI covering
 * MA, ME, NH, RI, VT excavator ticket workflows.
 *
 * Postconditions:
 * - Returns configured Command; caller invokes parseAsync(argv).
 * - No side effects until parse/action runs.
 *
 * @returns Root Commander instance with auth and tickets subcommands.
 */
export function buildProgram(): Command {
  const program = new Command();

  program
    .name("digsafe")
    .description("Unofficial CLI for Dig Safe Exactix (MA, ME, NH, RI, VT)")
    .version(pkg.version)
    .option("--no-color", "Disable ANSI colors");

  program
    .command("login")
    .description("Authenticate with Exactix (Cognito USER_PASSWORD_AUTH)")
    .option("--username <email>", "Email address")
    .option("--password <pass>", "Password")
    .option("--show-token", "Print the full bearer JWT")
    .action(async (opts) => {
      const args: string[] = [];
      if (opts.username) args.push(`--username=${opts.username}`);
      if (opts.password) args.push(`--password=${opts.password}`);
      if (opts.showToken) args.push("--show-token");
      await runLogin(args);
    });

  program
    .command("logout")
    .description("Remove the local session file")
    .action(runLogout);

  program
    .command("whoami")
    .description("Show the current logged-in user and token expiry")
    .action(runWhoami);

  program
    .command("token")
    .description("Print the current bearer token (IdToken)")
    .option("-q, --quiet", "Token only, no labels")
    .action(async () => {
      const { getValidBearerToken } = await import("../auth/session.ts");
      console.log(await getValidBearerToken());
    });

  const tickets = program
    .command("tickets")
    .description("Search and list Dig Safe tickets");

  tickets
    .command("list")
    .description("List tickets with filters, presets, and flexible output")
    .option(
      "-p, --preset <name>",
      "View preset: dashboard, all, expiring, pending, incomplete, suspended, released, today, custom",
      "dashboard",
    )
    .option(
      "-S, --scope <scope>",
      "Ownership scope: my, office, company",
      "my",
    )
    .option("--page <n>", "Page number (1-based)", "1")
    .option("--page-size <n>", "Results per page", "25")
    .option("-a, --all", "Fetch all pages (respects filters)")
    .option(
      "-f, --format <format>",
      "Output: table, json, csv, tsv, ndjson",
      "table",
    )
    .option(
      "-c, --columns <cols>",
      "Columns (comma-separated or repeatable). Aliases: address, city, work-type, job-number, company, expires, status",
      collectColumns,
      [],
    )
    .option("--sort <field>", "Sort field (taken-end, work-start, expires, ticket-number, city, company, …)")
    .option("--desc", "Sort descending")
    .option("--asc", "Sort ascending")
    .option("--days <n>", "Taken within past N days (overrides preset window)")
    .option("--status <status>", "Filter by status: incomplete, suspended, released, void")
    .option("--work-complete", "Only completed work")
    .option("--work-incomplete", "Only incomplete work (dashboard default)")
    .option("-t, --ticket-number <num>", "Ticket number prefix search")
    .option("--address <text>", "Street address prefix")
    .option("--city <text>", "City / place prefix")
    .option("--work-type <text>", "Work type prefix")
    .option("--job-number <text>", "Job number prefix")
    .option("--company <text>", "Company name prefix")
    .option("--no-meta", "Hide summary footer")
    .option("-q, --quiet", "Suppress non-result messages")
    .action(async (_, cmd) => {
      await runTicketsList(listOptionsFrom(cmd));
    });

  tickets
    .command("views")
    .description("List available ticket list presets and scopes")
    .option("--json", "JSON output")
    .action(async (opts) => runTicketsViews(opts));

  tickets
    .command("columns")
    .description("List searchable/sortable ticket columns from Exactix")
    .option("--json", "JSON output")
    .action(async (opts) => runTicketsColumns(opts));

  tickets
    .command("counts")
    .description("Show dashboard ticket counts and account context")
    .option("--json", "JSON output")
    .alias("dashboard")
    .action(async (opts) => runTicketsCounts(opts));

  tickets
    .command("explain")
    .description("Print the Exactix search payload that would be sent (debug)")
    .option("-p, --preset <name>", "Preset", "dashboard")
    .option("-S, --scope <scope>", "Scope", "my")
    .option("--page <n>", "Page", "1")
    .option("--page-size <n>", "Page size", "25")
    .option("-c, --columns <cols>", "Columns", collectColumns, [])
    .option("--sort <field>", "Sort field")
    .option("--desc", "Sort descending")
    .option("--asc", "Sort ascending")
    .option("--days <n>", "Past N days")
    .option("--status <status>", "Status filter")
    .option("--work-incomplete", "Incomplete work only")
    .option("-t, --ticket-number <num>", "Ticket number")
    .option("--address <text>", "Address")
    .option("--city <text>", "City")
    .option("--work-type <text>", "Work type")
    .option("--job-number <text>", "Job number")
    .option("--company <text>", "Company")
    .action(async (_, cmd) => runTicketsExplain(listOptionsFrom(cmd)));

  program.addHelpText(
    "after",
    `
${pc.bold("Examples")}
  ${pc.cyan("digsafe login")}
  ${pc.cyan("digsafe tickets list")}
  ${pc.cyan("digsafe tickets list --scope=company --all --format=csv")}
  ${pc.cyan("digsafe tickets list --preset=expiring --columns=ticket,address,city,expires")}
  ${pc.cyan("digsafe tickets list --ticket-number=202626 --format=json")}
  ${pc.cyan("digsafe tickets views")}

${pc.dim("Environment: DIGSAFE_USERNAME, DIGSAFE_PASSWORD")}
`,
  );

  return program;
}
