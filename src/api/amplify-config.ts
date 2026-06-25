/**
 * Fetches and caches Exactix client configuration from the live web app.
 *
 * The SPA ships `amplifyConfig.json` with the RSA public key for API encryption
 * and a build/version string sent as `exactix-client`. Cached in-process for
 * the lifetime of the CLI process.
 *
 * @module api/amplify-config
 */

import { EXACTIX_ORIGIN } from "../auth/config.ts";

/**
 * Subset of amplifyConfig.json fields used by this CLI.
 */
export interface AmplifyConfig {
  /** Exactix client build id (exactix-client header). */
  Build: string;
  /** Base64 SPKI RSA public key for {@link createEncryptionSession}. */
  Key: string;
}

/** In-process cache of amplifyConfig.json after first successful fetch. */
let cached: AmplifyConfig | null = null;

/**
 * Load Exactix amplifyConfig.json (cached after first fetch).
 *
 * Business use: Required before any encrypted API call to obtain the current
 * encryption public key and client version. Key rotation on Exactix deploys
 * is picked up on next CLI invocation (cache is per-process only).
 *
 * Prerequisites:
 * - Network access to exactix.digsafe.com.
 *
 * Postconditions:
 * - Caches config in module memory for subsequent calls in same process.
 * - No disk writes.
 *
 * @returns Build string and RSA public key for encryption.
 * @throws {Error} HTTP non-OK or unreachable host when fetching amplifyConfig.json.
 * @throws {SyntaxError} If response is not valid JSON.
 */
export async function getAmplifyConfig(): Promise<AmplifyConfig> {
  if (cached) return cached;
  const response = await fetch(`${EXACTIX_ORIGIN}/assets/amplifyConfig.json`, {
    headers: { "ngsw-bypass": "true" },
  });
  if (!response.ok) {
    throw new Error(`Failed to load amplifyConfig.json (${response.status})`);
  }
  cached = (await response.json()) as AmplifyConfig;
  return cached;
}
