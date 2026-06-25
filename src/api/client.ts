/**
 * HTTP client for the Exactix REST API (Dig Safe ticketing platform).
 *
 * All authenticated calls use Cognito IdToken bearer auth, per-request RSA/AES
 * encryption, and headers that mirror the Exactix Angular web client. Ticket
 * search, dashboard info, and column metadata all flow through this client.
 *
 * @module api/client
 */

import { EXACTIX_ORIGIN } from "../auth/config.ts";
import { getValidBearerToken } from "../auth/session.ts";
import { getAmplifyConfig } from "./amplify-config.ts";
import {
  createEncryptionSession,
  decryptJson,
  encryptJson,
  type EncryptionSession,
} from "./encryption.ts";

/**
 * Typed wrapper around Exactix `/api/*` endpoints with encryption and auth.
 *
 * Instantiate per command or share one instance across related calls in a
 * single process; each method performs its own encryption session and bearer lookup.
 */
export class ExactixClient {
  /**
   * POST encrypted JSON to an Exactix API path.
   *
   * Business use: Ticket search (`/Tickets/search`), dashboard info
   * (`/Tickets/TicketDashboardInfo`), user info, etc.
   *
   * Prerequisites:
   * - Valid local session ({@link getValidBearerToken} succeeds).
   * - Network access to Exactix.
   *
   * Postconditions:
   * - May refresh Cognito tokens and rewrite session.json (via getValidBearerToken).
   * - Returns decrypted JSON body; no other local side effects.
   *
   * @typeParam T - Expected response type after decrypt.
   * @param path - API path after `/api`, e.g. `/Tickets/search`.
   * @param body - Plain JSON request object (encrypted on wire).
   * @returns Decrypted response payload.
   * @throws {Error} Not logged in or token refresh failure.
   * @throws {Error} amplifyConfig fetch failure.
   * @throws {Error} API error — response.Message or HTTP status in message.
   * @throws {Error} Non-JSON or decrypt failure on unexpected response bodies.
   */
  async post<T>(path: string, body: unknown): Promise<T> {
    const config = await getAmplifyConfig();
    const bearer = await getValidBearerToken();
    const session = await createEncryptionSession(config.Key);
    const encryptedBody = await encryptJson(session, body);

    const response = await fetch(`${EXACTIX_ORIGIN}/api${path}`, {
      method: "POST",
      headers: this.headers(bearer, config.Build, session),
      body: encryptedBody,
    });

    return this.readResponse<T>(response, session, path);
  }

  /**
   * GET from an Exactix API path (encrypted response when octet-stream).
   *
   * Business use: Search column metadata (`/Tickets/SearchColumns`).
   *
   * Prerequisites: Same as {@link post}.
   *
   * Postconditions: Same as {@link post}; GET body is empty but encryption
   * session is still established for response decrypt.
   *
   * @typeParam T - Expected response type.
   * @param path - API path after `/api`.
   * @returns Decrypted or plain JSON response.
   * @throws Same error cases as {@link post}.
   */
  async get<T>(path: string): Promise<T> {
    const config = await getAmplifyConfig();
    const bearer = await getValidBearerToken();
    const session = await createEncryptionSession(config.Key);

    const response = await fetch(`${EXACTIX_ORIGIN}/api${path}`, {
      method: "GET",
      headers: this.headers(bearer, config.Build, session),
    });

    return this.readResponse<T>(response, session, path);
  }

  /**
   * Build Exactix request headers matching the web SPA.
   *
   * @param bearer - Cognito IdToken JWT.
   * @param clientVersion - amplifyConfig Build string.
   * @param session - Encryption session for exactix-key header.
   * @returns Header map for fetch.
   */
  private headers(
    bearer: string,
    clientVersion: string,
    session: EncryptionSession,
  ): Record<string, string> {
    return {
      Authorization: `Bearer ${bearer}`,
      Accept: "application/json",
      "Content-Type": "application/octet-stream",
      "exactix-client": clientVersion,
      "exactix-key": session.exactixKey,
      "ngsw-bypass": "true",
      Referer: `${EXACTIX_ORIGIN}/`,
    };
  }

  /**
   * Parse Exactix HTTP response (encrypted or plain JSON error paths).
   *
   * Success responses are typically gzip+AES octet-stream. Errors may return
   * encrypted JSON with Message field or plain text/HTML on hard failures.
   *
   * @typeParam T - Expected success payload type.
   * @param response - fetch Response.
   * @param session - Encryption session from the paired request.
   * @param path - API path for error messages.
   * @returns Parsed success body.
   * @throws {Error} API or HTTP error with Message or status text.
   * @throws {Error} Unparseable body on non-OK responses.
   */
  private async readResponse<T>(
    response: Response,
    session: EncryptionSession,
    path: string,
  ): Promise<T> {
    const body = await response.arrayBuffer();
    const contentType = response.headers.get("content-type") ?? "";

    if (contentType.includes("application/octet-stream") && body.byteLength > 0) {
      const data = await decryptJson<T & { Message?: string }>(session, body);
      if (!response.ok) {
        throw new Error(data.Message ?? `${path} failed (${response.status})`);
      }
      return data;
    }

    const text = new TextDecoder().decode(body);
    let data: T & { Message?: string };
    try {
      data = JSON.parse(text) as T & { Message?: string };
    } catch {
      throw new Error(text || `${path} failed (${response.status})`);
    }
    if (!response.ok) {
      throw new Error(data.Message ?? `${path} failed (${response.status})`);
    }
    return data;
  }
}
