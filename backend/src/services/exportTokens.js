import crypto from 'node:crypto';

export const EXPORT_TOKEN_TTL_MS = 10 * 60 * 1000;
export const EXPORT_TOKEN_TTL_SECONDS = 600;

const tokens = new Map();

function toTimestamp(now) {
  if (now instanceof Date) return now.getTime();
  return typeof now === 'number' ? now : Date.now();
}

/**
 * Generates a one-time export token stored in memory and evicts expired entries.
 * Never log the returned token.
 */
export function createExportToken(
  userId,
  { now = Date.now(), ttlMs = EXPORT_TOKEN_TTL_MS } = {}
) {
  const nowMs = toTimestamp(now);
  for (const [key, entry] of tokens.entries()) {
    if (entry.expiresAt <= nowMs) {
      tokens.delete(key);
    }
  }

  const token = crypto.randomBytes(32).toString('base64url');
  tokens.set(token, { userId, expiresAt: nowMs + ttlMs });
  return token;
}

/**
 * Consumes a one-time export token. Deletes the entry before returning so it
 * can never be reused. Returns the userId, or null if unknown or expired.
 */
export function consumeExportToken(token, { now = Date.now() } = {}) {
  if (typeof token !== 'string' || token.length === 0) {
    return null;
  }

  const entry = tokens.get(token);
  if (!entry) {
    return null;
  }

  tokens.delete(token);

  const nowMs = toTimestamp(now);
  if (entry.expiresAt <= nowMs) {
    return null;
  }

  return entry.userId;
}

export function clearExportTokens() {
  tokens.clear();
}
