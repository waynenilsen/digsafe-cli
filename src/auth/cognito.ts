/**
 * AWS Cognito authentication for Exactix excavator accounts.
 *
 * Exactix uses Amplify with USER_PASSWORD_AUTH (username/password), not the
 * Cognito hosted UI or OAuth redirect flow. The returned IdToken is the
 * bearer JWT sent to Exactix API endpoints; AccessToken is stored but unused
 * by this CLI today.
 *
 * @module auth/cognito
 */

import {
  COGNITO_CLIENT_ID,
  COGNITO_ENDPOINT,
  FIND_EXISTING_USER_URL,
  EXACTIX_ORIGIN,
  TOKEN_REFRESH_SKEW_SECONDS,
} from "./config.ts";

/** Headers mimicking the Exactix Amplify browser client on Cognito JSON RPC. */
const AMZ_HEADERS = {
  "Content-Type": "application/x-amz-json-1.1",
  "X-Amz-User-Agent": "aws-amplify/0.1.x js",
  Referer: `${EXACTIX_ORIGIN}/`,
} as const;

/**
 * Token bundle returned by Cognito InitiateAuth (login or refresh).
 */
export interface CognitoTokens {
  /** Cognito access token; stored locally but not sent to Exactix. */
  accessToken: string;
  /** Cognito ID token; used as `Authorization: Bearer` for all Exactix API calls. */
  idToken: string;
  /** Long-lived refresh token; used to obtain new IdTokens without re-entering password. */
  refreshToken: string;
  /** Token lifetime in seconds from {@link CognitoTokens.obtainedAt}. */
  expiresIn: number;
  /** Typically `"Bearer"`. */
  tokenType: string;
  /** Unix epoch ms when tokens were obtained; used with expiresIn for expiry checks. */
  obtainedAt: number;
}

/** Cognito InitiateAuth JSON response shape (success, challenge, or error). */
interface InitiateAuthResponse {
  AuthenticationResult?: {
    AccessToken: string;
    IdToken: string;
    RefreshToken: string;
    ExpiresIn: number;
    TokenType: string;
  };
  ChallengeName?: string;
  ChallengeParameters?: Record<string, string>;
  Session?: string;
  __type?: string;
  message?: string;
}

/**
 * Low-level Cognito JSON RPC over HTTPS.
 *
 * @param target - X-Amz-Target header value, e.g. `AWSCognitoIdentityProviderService.InitiateAuth`.
 * @param body - JSON request body for the Cognito operation.
 * @returns Parsed JSON payload on success.
 * @throws {Error} Cognito service error (`__type` in body) or non-OK HTTP status.
 *   Message format: `{ExceptionName}: {message}` (e.g. `NotAuthorizedException: Incorrect username or password.`).
 */
async function cognitoRequest<T>(
  target: string,
  body: Record<string, unknown>,
): Promise<T> {
  const response = await fetch(COGNITO_ENDPOINT, {
    method: "POST",
    headers: {
      ...AMZ_HEADERS,
      "X-Amz-Target": target,
    },
    body: JSON.stringify(body),
  });

  const payload = (await response.json()) as T & { __type?: string; message?: string };

  if (!response.ok || payload.__type) {
    const name = payload.__type?.split("#").pop() ?? "CognitoError";
    throw new Error(`${name}: ${payload.message ?? response.statusText}`);
  }

  return payload;
}

/**
 * Authenticate an excavator user with email and password.
 *
 * Business use: First step of `digsafe login`. Validates credentials against
 * the same Cognito pool as the Exactix web app and returns tokens for local
 * session storage.
 *
 * Prerequisites:
 * - Valid Exactix excavator username (email) and password.
 * - Account must not require an unimplemented Cognito challenge (MFA, NEW_PASSWORD_REQUIRED).
 *
 * Postconditions (on success):
 * - Returns fresh tokens; caller should persist via {@link saveSession} (side effect on disk).
 * - No network state beyond the Cognito response; session file is not written here.
 *
 * @param username - Excavator email address (Cognito USERNAME).
 * @param password - Account password.
 * @returns Token bundle including IdToken for Exactix API bearer auth.
 * @throws {Error} Cognito challenge required (MFA, forced password change) — not implemented.
 * @throws {Error} Cognito did not return tokens (unexpected empty AuthenticationResult).
 * @throws {Error} Cognito service errors: wrong password, user not found, throttling, etc.
 */
export async function loginWithPassword(
  username: string,
  password: string,
): Promise<CognitoTokens> {
  const payload = await cognitoRequest<InitiateAuthResponse>(
    "AWSCognitoIdentityProviderService.InitiateAuth",
    {
      AuthFlow: "USER_PASSWORD_AUTH",
      ClientId: COGNITO_CLIENT_ID,
      AuthParameters: {
        USERNAME: username,
        PASSWORD: password,
      },
      ClientMetadata: {
        FindExistingUserUrl: FIND_EXISTING_USER_URL,
        Password: password,
      },
    },
  );

  if (payload.ChallengeName) {
    throw new Error(
      `Cognito challenge required (${payload.ChallengeName}). MFA/new-password flows are not implemented yet.`,
    );
  }

  const result = payload.AuthenticationResult;
  if (!result) {
    throw new Error("Cognito did not return tokens.");
  }

  return {
    accessToken: result.AccessToken,
    idToken: result.IdToken,
    refreshToken: result.RefreshToken,
    expiresIn: result.ExpiresIn,
    tokenType: result.TokenType,
    obtainedAt: Date.now(),
  };
}

/**
 * Refresh an expired or near-expired session using the refresh token.
 *
 * Business use: Called automatically by {@link getValidBearerToken} before API
 * calls so long-running exports do not fail mid-run.
 *
 * Prerequisites:
 * - Valid, non-revoked refresh token from a prior successful login.
 *
 * Postconditions (on success):
 * - Returns new IdToken and usually new AccessToken; refresh token may be unchanged.
 * - Caller ({@link getValidBearerToken}) persists updated tokens to session file (side effect).
 *
 * @param refreshToken - Refresh token from stored session.
 * @returns Updated token bundle with new obtainedAt timestamp.
 * @throws {Error} Cognito refresh did not return tokens.
 * @throws {Error} Cognito errors if refresh token is invalid, expired, or revoked (user must re-login).
 */
export async function refreshTokens(refreshToken: string): Promise<CognitoTokens> {
  const payload = await cognitoRequest<InitiateAuthResponse>(
    "AWSCognitoIdentityProviderService.InitiateAuth",
    {
      ClientId: COGNITO_CLIENT_ID,
      AuthFlow: "REFRESH_TOKEN_AUTH",
      AuthParameters: {
        REFRESH_TOKEN: refreshToken,
      },
    },
  );

  const result = payload.AuthenticationResult;
  if (!result) {
    throw new Error("Cognito refresh did not return tokens.");
  }

  return {
    accessToken: result.AccessToken,
    idToken: result.IdToken,
    refreshToken: result.RefreshToken ?? refreshToken,
    expiresIn: result.ExpiresIn,
    tokenType: result.TokenType,
    obtainedAt: Date.now(),
  };
}

/**
 * Extract the bearer string Exactix expects on API requests.
 *
 * Exactix validates the Cognito IdToken JWT, not the AccessToken.
 *
 * @param tokens - Token bundle from login or refresh.
 * @returns Raw JWT string for `Authorization: Bearer {token}`.
 */
export function bearerToken(tokens: CognitoTokens): string {
  return tokens.idToken;
}

/**
 * Whether the IdToken should be refreshed before use.
 *
 * Uses {@link TOKEN_REFRESH_SKEW_SECONDS} so refresh happens before hard expiry.
 *
 * @param tokens - Token bundle with obtainedAt and expiresIn.
 * @param skewSeconds - Optional override for refresh skew (default from config).
 * @returns True if current time is within skew window of expiry.
 */
export function isExpired(
  tokens: CognitoTokens,
  skewSeconds = TOKEN_REFRESH_SKEW_SECONDS,
): boolean {
  const expiresAt = tokens.obtainedAt + tokens.expiresIn * 1000;
  return Date.now() >= expiresAt - skewSeconds * 1000;
}

/**
 * Decode the payload segment of a JWT without signature verification.
 *
 * Used only for display (email, name, expiry hints). Do not trust claims for
 * authorization decisions without verifying the token.
 *
 * @param token - JWT string (three dot-separated segments).
 * @returns Parsed JSON claims object.
 * @throws {Error} Invalid JWT if payload segment is missing.
 * @throws {SyntaxError} If payload is not valid JSON (malformed token).
 */
export function decodeJwtPayload(token: string): Record<string, unknown> {
  const [, payload] = token.split(".");
  if (!payload) throw new Error("Invalid JWT.");
  return JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
}
