/**
 * Exactix request/response encryption matching the web client.
 *
 * Every POST body to Exactix is gzip-compressed JSON, AES-256-GCM encrypted,
 * with the AES key and IV wrapped in RSA-OAEP using the public key from
 * `amplifyConfig.json`. The base64-wrapped key is sent in the `exactix-key` header.
 *
 * @module api/encryption
 */

/**
 * Per-request encryption context tied to one API call.
 *
 * A new session is created for each HTTP request; the same session decrypts
 * that request's response when the body is application/octet-stream.
 */
export interface EncryptionSession {
  /** AES-256-GCM key for this request/response pair. */
  aesKey: CryptoKey;
  /** 12-byte GCM initialization vector. */
  iv: Uint8Array<ArrayBuffer>;
  /** RSA-OAEP-wrapped (aesKey || iv), base64, sent as exactix-key header. */
  exactixKey: string;
}

/**
 * Import Exactix RSA public key (SPKI base64) for OAEP key wrapping.
 *
 * @param spkiBase64 - Public key from amplifyConfig.json `Key` field.
 * @returns Web Crypto RSA-OAEP public key (SHA-256).
 * @throws DOMException if key material is invalid or import fails.
 */
async function importPublicKey(spkiBase64: string): Promise<CryptoKey> {
  const spki = Buffer.from(spkiBase64, "base64");
  return crypto.subtle.importKey(
    "spki",
    spki,
    { name: "RSA-OAEP", hash: "SHA-256" },
    false,
    ["encrypt"],
  );
}

/**
 * Create a fresh encryption session for one Exactix API call.
 *
 * Business use: Required before every encrypted POST/GET to Exactix. Mirrors
 * the browser client's per-request key exchange so the server can decrypt payloads.
 *
 * Prerequisites:
 * - Valid RSA public key from {@link getAmplifyConfig} (rotates with Exactix deploys).
 *
 * Postconditions:
 * - Returns new random AES key and IV; no disk or network side effects.
 *
 * @param publicKeyBase64 - SPKI public key from amplifyConfig.json.
 * @returns Session with exactixKey header value and AES key for payload crypto.
 * @throws DOMException on invalid key or crypto failure.
 */
export async function createEncryptionSession(publicKeyBase64: string): Promise<EncryptionSession> {
  const publicKey = await importPublicKey(publicKeyBase64);
  const aesKeyBytes = crypto.getRandomValues(new Uint8Array(32));
  const ivBuffer = new ArrayBuffer(12);
  const iv = crypto.getRandomValues(new Uint8Array(ivBuffer));
  const combined = Buffer.concat([aesKeyBytes, iv]);
  const encryptedKey = await crypto.subtle.encrypt({ name: "RSA-OAEP" }, publicKey, combined);
  const aesKey = await crypto.subtle.importKey(
    "raw",
    aesKeyBytes,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );

  return {
    aesKey,
    iv,
    exactixKey: Buffer.from(encryptedKey).toString("base64"),
  };
}

/**
 * Gzip-compress a UTF-8 string (Exactix wire format before AES).
 *
 * @param data - Plain text (typically JSON.stringify output).
 * @returns Gzip-compressed bytes.
 */
async function gzip(data: string): Promise<ArrayBuffer> {
  const stream = new Blob([data]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Response(stream).arrayBuffer();
}

/**
 * Decompress gzip bytes to UTF-8 string.
 *
 * @param data - Gzip-compressed buffer from AES decrypt.
 * @returns Decompressed text.
 * @throws If data is not valid gzip.
 */
async function gunzip(data: ArrayBuffer): Promise<string> {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).text();
}

/**
 * Encrypt a JSON-serializable payload for Exactix POST bodies.
 *
 * Pipeline: JSON.stringify → gzip → AES-256-GCM encrypt.
 *
 * Prerequisites:
 * - Valid {@link EncryptionSession} from {@link createEncryptionSession}.
 *
 * Postconditions: Returns binary body for fetch; no side effects.
 *
 * @param session - Encryption context for this request.
 * @param payload - Exactix API request object (search filters, empty object, etc.).
 * @returns Encrypted ArrayBuffer for HTTP body.
 * @throws DOMException on AES encrypt failure.
 */
export async function encryptJson(
  session: EncryptionSession,
  payload: unknown,
): Promise<ArrayBuffer> {
  const compressed = await gzip(JSON.stringify(payload));
  return crypto.subtle.encrypt(
    { name: "AES-GCM", iv: session.iv, tagLength: 128 },
    session.aesKey,
    compressed,
  );
}

/**
 * Decrypt an Exactix encrypted response body to typed JSON.
 *
 * Pipeline: AES-256-GCM decrypt → gunzip → JSON.parse.
 *
 * Prerequisites:
 * - Same {@link EncryptionSession} used to encrypt the paired request.
 * - Response body is encrypted octet-stream (normal Exactix success path).
 *
 * Postconditions: Returns parsed API result; no side effects.
 *
 * @typeParam T - Expected JSON shape after decrypt.
 * @param session - Session from the request that produced this response.
 * @param body - Raw response bytes.
 * @returns Parsed JSON object.
 * @throws DOMException if decrypt fails (wrong key, tampered payload).
 * @throws SyntaxError if decompressed content is not valid JSON.
 */
export async function decryptJson<T>(session: EncryptionSession, body: ArrayBuffer): Promise<T> {
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: session.iv, tagLength: 128 },
    session.aesKey,
    body,
  );
  const text = await gunzip(decrypted);
  return JSON.parse(text) as T;
}
