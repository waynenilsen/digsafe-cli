#!/usr/bin/env bun

/**
 * Dig Safe CLI entry point.
 *
 * Parses `process.argv` via Commander, dispatches to auth or ticket commands,
 * and exits with code 1 on unhandled errors. Intended to be run as `digsafe`
 * (see package.json `bin`) or `bun run src/index.ts`.
 *
 * @module index
 */

import { buildProgram } from "./cli/program.ts";

const program = buildProgram();

program.parseAsync(process.argv).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(message);
  process.exit(1);
});
