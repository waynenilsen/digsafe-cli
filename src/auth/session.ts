/**
 * Local session persistence for Dig Safe CLI credentials.
 *
 * After Cognito login, tokens are stored at `~/.config/digsafe/session.json`
 * (mode 0600, directory 0700). All authenticated Exactix API calls flow through
 * {@link getValidBearerToken}, which loads, optionally refreshes, and returns
 * the IdToken bearer.
 *
 * @module auth/session
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { CognitoTokens } from "./cognito.ts";
import { bearerToken, decodeJwtPayload, isExpired, refreshTokens } from "./cognito.ts";

/**
 * On-disk session shape written to session.json.
 */
export interface SessionFile {
  /** Login username (email) used for Cognito USERNAME. */
  username: string;
  /** Cognito token bundle from last login or refresh. */
  tokens: CognitoTokens;
}

/** XDG-style config directory: `~/.config/digsafe`. */
const SESSION_DIR = join(homedir(), ".config", "digsafe");
/** Absolute path to session.json under XDG-style config dir. */
const SESSION_PATH = join(SESSION_DIR, "session.json");

/**
 * Absolute path to the session file.
 *
 * @returns Path to `~/.config/digsafe/session.json`.
 */
export function sessionPath(): string {
  return SESSION_PATH;
}

/**
 * Persist a successful login or token refresh to disk.
 *
 * Business use: Called after `digsafe login` and after silent token refresh
 * so subsequent commands do not require re-entering credentials.
 *
 * Prerequisites:
 * - Valid username and token bundle from Cognito.
 *
 * Postconditions (side effects):
 * - Creates `~/.config/digsafe/` with mode 0700 if missing.
 * - Overwrites session.json with mode 0600 containing username and tokens.
 *
 * @param username - Excavator email used at login.
 * @param tokens - Cognito tokens to store.
 * @throws Node fs errors (EACCES, ENOSPC) if directory or file cannot be written.
 */
export async function saveSession(username: string, tokens: CognitoTokens): Promise<void> {
  await mkdir(SESSION_DIR, { recursive: true, mode: 0o700 });
  const data: SessionFile = { username, tokens };
  await writeFile(SESSION_PATH, `${JSON.stringify(data, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });
}

/**
 * Load session from disk if present.
 *
 * Prerequisites: None (missing file is not an error).
 *
 * Postconditions: Read-only; does not refresh tokens or mutate disk.
 *
 * @returns Parsed session or null if file missing, unreadable, or invalid JSON.
 */
export async function loadSession(): Promise<SessionFile | null> {
  try {
    const raw = await readFile(SESSION_PATH, "utf8");
    return JSON.parse(raw) as SessionFile;
  } catch {
    return null;
  }
}

/**
 * Obtain a valid Exactix bearer JWT, refreshing the session if needed.
 *
 * Business use: Called before every encrypted Exactix API request. Ensures
 * the IdToken is valid for the excavator's ticket searches and dashboard calls.
 *
 * Prerequisites:
 * - Prior successful `digsafe login` with session file on disk.
 *
 * Postconditions:
 * - Returns non-expired IdToken string (may trigger refresh).
 * - If refresh occurred: updates session.json on disk (side effect).
 *
 * @returns Cognito IdToken for `Authorization: Bearer`.
 * @throws {Error} Not logged in — no session file or unreadable session.
 * @throws {Error} Cognito refresh failure — user must run `digsafe login` again.
 */
export async function getValidBearerToken(): Promise<string> {
  const session = await loadSession();
  if (!session) {
    throw new Error("Not logged in. Run: digsafe login");
  }

  let { tokens } = session;
  if (isExpired(tokens)) {
    tokens = await refreshTokens(tokens.refreshToken);
    await saveSession(session.username, tokens);
  }

  return bearerToken(tokens);
}

/**
 * Human-readable summary of a session for CLI output (`whoami`, post-login).
 *
 * Decodes JWT claims for display name and email; does not verify signature.
 *
 * @param session - Loaded or in-memory session.
 * @returns Display fields including truncated bearer preview.
 * @throws {Error} Invalid JWT if IdToken cannot be decoded.
 */
export function sessionSummary(session: SessionFile): {
  username: string;
  email: string;
  name: string;
  expiresAt: string;
  bearerPreview: string;
} {
  const claims = decodeJwtPayload(session.tokens.idToken);
  const expiresAt = new Date(
    session.tokens.obtainedAt + session.tokens.expiresIn * 1000,
  ).toISOString();
  const token = bearerToken(session.tokens);

  return {
    username: session.username,
    email: String(claims.email ?? session.username),
    name: [claims.given_name, claims.family_name].filter(Boolean).join(" ") || "Unknown",
    expiresAt,
    bearerPreview: `${token.slice(0, 24)}…${token.slice(-12)}`,
  };
}
