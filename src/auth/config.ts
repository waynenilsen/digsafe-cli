/**
 * Static configuration for Dig Safe Exactix authentication and API access.
 *
 * These values mirror the Exactix web app (Amplify/Cognito). They are not
 * user-configurable: the CLI talks to the same AWS Cognito user pool and
 * Exactix origin as https://exactix.digsafe.com for MA, ME, NH, RI, and VT.
 *
 * @module auth/config
 */

/** AWS region hosting the Exactix Cognito user pool. */
export const COGNITO_REGION = "us-west-2";

/**
 * Cognito user pool identifier for Exactix excavator accounts.
 * All Dig Safe state portals share this pool in the current Exactix deployment.
 */
export const COGNITO_USER_POOL_ID = "us-west-2_m0gL2ZRHU";

/**
 * Cognito app client ID used by the Exactix SPA for USER_PASSWORD_AUTH.
 * Must match the client configured in Amplify; wrong ID yields NotAuthorizedException.
 */
export const COGNITO_CLIENT_ID = "443keb5ht0q8fp9vglsa1qef98";

/**
 * Cognito Identity Provider JSON API endpoint.
 * Used for InitiateAuth (login and refresh), not the hosted OAuth UI.
 */
export const COGNITO_ENDPOINT = `https://cognito-idp.${COGNITO_REGION}.amazonaws.com/`;

/**
 * Origin of the Exactix web application.
 * Used as Referer on API and Cognito requests so traffic resembles the browser client.
 */
export const EXACTIX_ORIGIN = "https://exactix.digsafe.com";

/**
 * Exactix backend URL passed in Cognito ClientMetadata during login.
 * The web app sends this so Cognito can link or validate excavator accounts.
 */
export const FIND_EXISTING_USER_URL = `${EXACTIX_ORIGIN}/api/CognitoAdmin/FindExistingUser`;

/**
 * Seconds before IdToken expiry when {@link refreshTokens} is triggered proactively.
 *
 * Business rationale: Exactix API calls fail with 401 once the bearer expires.
 * Refreshing 10 minutes early avoids mid-export failures on long `--all` runs.
 */
export const TOKEN_REFRESH_SKEW_SECONDS = 600;
