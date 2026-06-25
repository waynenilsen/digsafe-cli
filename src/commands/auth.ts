/**
 * Authentication command handlers — login, logout, whoami.
 *
 * Manages excavator Cognito credentials and local session file lifecycle.
 * Credentials may come from flags, DIGSAFE_* env vars, or interactive stdin.
 *
 * @module commands/auth
 */

import { unlink } from "node:fs/promises";
import { loginWithPassword } from "../auth/cognito.ts";
import { saveSession, sessionPath, sessionSummary, loadSession } from "../auth/session.ts";

/**
 * Run `digsafe login` — authenticate and persist session.
 *
 * Business use: One-time (or re-) authentication so ticket commands can call
 * Exactix without embedding passwords in every command.
 *
 * Prerequisites:
 * - Valid Exactix excavator email and password (flags, env, or prompts).
 *
 * Postconditions (side effects):
 * - Writes/overwrites `~/.config/digsafe/session.json` with Cognito tokens.
 * - Prints user summary and session path to stdout.
 * - Optional `--show-token` prints full IdToken JWT to stdout (sensitive).
 *
 * @param args - Raw argv-style flags: `--username=`, `--password=`, `--show-token`.
 * @throws {Error} Missing username or password after all sources exhausted.
 * @throws {Error} Cognito auth failures (wrong password, MFA challenge, etc.).
 * @throws Node fs errors if session directory cannot be created.
 */
export async function runLogin(args: string[]): Promise<void> {
  const showToken = args.includes("--show-token");
  const usernameFlag = args.find((a) => a.startsWith("--username="))?.split("=")[1];
  const passwordFlag = args.find((a) => a.startsWith("--password="))?.split("=")[1];

  const username =
    usernameFlag ??
    process.env.DIGSAFE_USERNAME ??
    (await prompt("Username (email): "));
  const password =
    passwordFlag ??
    process.env.DIGSAFE_PASSWORD ??
    (await promptHidden("Password: "));

  if (!username || !password) {
    throw new Error("Username and password are required.");
  }

  const tokens = await loginWithPassword(username, password);
  await saveSession(username, tokens);

  const summary = sessionSummary({ username, tokens });
  console.log(`Logged in as ${summary.name} <${summary.email}>`);
  console.log(`Session saved to ${sessionPath()}`);
  console.log(`Bearer expires: ${summary.expiresAt}`);

  if (showToken) {
    console.log(`\nBearer token (IdToken):\n${tokens.idToken}`);
  } else {
    console.log(`Bearer preview: ${summary.bearerPreview}`);
    console.log("Use --show-token to print the full JWT.");
  }
}

/**
 * Run `digsafe logout` — delete local session file.
 *
 * Business use: Clear stored tokens on shared machines or before switching accounts.
 * Does not revoke tokens server-side (Cognito refresh token may still work until expiry).
 *
 * Prerequisites: None.
 *
 * Postconditions (side effects):
 * - Deletes session.json if it exists.
 * - Prints "Logged out." or "Not logged in." — never throws for missing file.
 *
 * @returns Promise resolved when unlink attempt completes.
 */
export async function runLogout(): Promise<void> {
  try {
    await unlink(sessionPath());
    console.log("Logged out.");
  } catch {
    console.log("Not logged in.");
  }
}

/**
 * Run `digsafe whoami` — show current session user and token expiry.
 *
 * Business use: Verify login state before long exports; check when re-login needed.
 *
 * Prerequisites: None (missing session is handled gracefully).
 *
 * Postconditions:
 * - Prints user info to stdout if logged in.
 * - Sets process.exitCode = 1 if not logged in (no thrown error).
 *
 * @returns Promise resolved after printing; check exitCode for auth state.
 * @throws {Error} Invalid JWT in session file when decoding for summary.
 */
export async function runWhoami(): Promise<void> {
  const session = await loadSession();
  if (!session) {
    console.log("Not logged in.");
    process.exitCode = 1;
    return;
  }

  const summary = sessionSummary(session);
  console.log(`User: ${summary.name} <${summary.email}>`);
  console.log(`Expires: ${summary.expiresAt}`);
  console.log(`Bearer preview: ${summary.bearerPreview}`);
}

/**
 * Read a line of user input from stdin (visible).
 *
 * @param label - Prompt text written to stdout before read.
 * @returns Trimmed input string (may be empty).
 */
async function prompt(label: string): Promise<string> {
  process.stdout.write(label);
  return (await Bun.stdin.text()).trim();
}

/**
 * Read password from stdin.
 *
 * Note: Bun stdin is not truly hidden — label warns that input is visible.
 *
 * @param label - Prompt prefix written to stdout.
 * @returns Trimmed password string (may be empty).
 */
async function promptHidden(label: string): Promise<string> {
  process.stdout.write(`${label}(input visible)\n`);
  return (await Bun.stdin.text()).trim();
}
