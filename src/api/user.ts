/**
 * Exactix user profile lookup.
 *
 * Resolves the logged-in excavator's Exactix Person record via Cognito claims
 * sent to the Administration API. Used for account context beyond JWT claims.
 *
 * @module api/user
 */

import { decodeJwtPayload } from "../auth/cognito.ts";
import { loadSession } from "../auth/session.ts";
import { ExactixClient } from "./client.ts";

/**
 * Cognito attribute name/value pair expected by Exactix GetUserInfo.
 */
export interface CognitoAttribute {
  Name: string;
  Value: string;
}

/**
 * Exactix Person / user record from GetUserInfo.
 */
export interface ExactixUser {
  ID: string;
  ExcavatorContactID?: string;
  FullName?: string;
  Email?: string;
  [key: string]: unknown;
}

/**
 * Build CognitoAttribute[] from IdToken JWT claims for GetUserInfo POST body.
 *
 * Maps standard OIDC claims (sub, email, given_name, etc.) to the shape
 * the Exactix Administration endpoint expects.
 *
 * @param idToken - Cognito IdToken from session.
 * @returns Attribute list for API request body.
 * @throws {Error} Invalid JWT if token cannot be decoded.
 */
function cognitoAttributesFromIdToken(idToken: string): CognitoAttribute[] {
  const claims = decodeJwtPayload(idToken);
  const attrs: CognitoAttribute[] = [];

  const mapping: Record<string, string> = {
    sub: "sub",
    email: "email",
    given_name: "given_name",
    family_name: "family_name",
    email_verified: "email_verified",
  };

  for (const [claim, name] of Object.entries(mapping)) {
    if (claims[claim] !== undefined) {
      attrs.push({
        Name: name,
        Value: String(claims[claim]),
      });
    }
  }

  return attrs;
}

/**
 * Fetch the current excavator's Exactix user profile.
 *
 * Business use: Link Cognito identity to Exactix PersonID and excavator
 * contact metadata (available for future commands; not all CLI paths call this yet).
 *
 * Prerequisites:
 * - Valid local session with IdToken.
 *
 * Postconditions:
 * - Read-only API call; may refresh session file via client auth path.
 *
 * @param client - Optional ExactixClient instance.
 * @returns Exactix user/person record.
 * @throws {Error} Not logged in.
 * @throws {Error} Exactix API errors from {@link ExactixClient.post}.
 */
export async function getCurrentUser(client = new ExactixClient()): Promise<ExactixUser> {
  const session = await loadSession();
  if (!session) throw new Error("Not logged in. Run: digsafe login");

  const cognitoAttrs = cognitoAttributesFromIdToken(session.tokens.idToken);
  return client.post<ExactixUser>("/Administration/Person/GetUserInfo", cognitoAttrs);
}
