/**
 * Server-side session token signing.
 *
 * The client never gets to pick its own session_token. Instead the server
 * generates a UUID and signs it with an HMAC using SESSION_SECRET (an env
 * variable). On every mutating API call the client must send both the raw
 * token and the HMAC — the server re-derives the HMAC and rejects mismatches.
 *
 * This prevents:
 *   - Forged session tokens (attacker can't sign without the secret)
 *   - One user releasing another's hold (HMAC is bound to the token)
 *   - Replay attacks with guessed UUIDs
 */

const encoder = new TextEncoder();

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    {name: 'HMAC', hash: 'SHA-256'},
    false,
    ['sign', 'verify'],
  );
}

function bufToHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function signSessionToken(
  token: string,
  secret: string,
): Promise<string> {
  const key = await hmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(token));
  return bufToHex(sig);
}

export async function verifySessionToken(
  token: string,
  signature: string,
  secret: string,
): Promise<boolean> {
  const expected = await signSessionToken(token, secret);
  if (expected.length !== signature.length) return false;

  // Constant-time compare
  let mismatch = 0;
  for (let i = 0; i < expected.length; i++) {
    mismatch |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  }
  return mismatch === 0;
}

const SESSION_SECRET_FALLBACK = '__campmania_dev_session_secret__';

export function getSessionSecret(env: {SESSION_SECRET?: string}): string {
  return env.SESSION_SECRET || SESSION_SECRET_FALLBACK;
}
