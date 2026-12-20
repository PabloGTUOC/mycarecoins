import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  createExportToken,
  consumeExportToken,
  clearExportTokens,
  EXPORT_TOKEN_TTL_MS,
} from '../src/services/exportTokens.js';

describe('exportTokens', () => {
  test('token is single use: first consume returns userId, second returns null', () => {
    clearExportTokens();
    const now = 1_700_000_000_000;
    const token = createExportToken(42, { now });

    assert.equal(typeof token, 'string');
    assert.ok(token.length >= 40, '32 random bytes base64url should be 43 chars');

    assert.equal(consumeExportToken(token, { now: now + 1000 }), 42);
    assert.equal(consumeExportToken(token, { now: now + 1001 }), null);
  });

  test('expired token returns null and cannot be consumed', () => {
    clearExportTokens();
    const now = 1_700_000_000_000;
    const token = createExportToken(7, { now, ttlMs: 60_000 });

    assert.equal(consumeExportToken(token, { now: now + 60_000 }), null);
    assert.equal(consumeExportToken(token, { now: now + 10_000 }), null);
  });

  test('default TTL lasts 10 minutes', () => {
    clearExportTokens();
    const now = 1_700_000_000_000;
    const token = createExportToken(9, { now });

    assert.equal(EXPORT_TOKEN_TTL_MS, 10 * 60 * 1000);
    assert.equal(consumeExportToken(token, { now: now + EXPORT_TOKEN_TTL_MS - 1 }), 9);
  });

  test('creating a token evicts previously expired entries', () => {
    clearExportTokens();
    const t0 = 1_700_000_000_000;
    const oldToken = createExportToken(1, { now: t0, ttlMs: 5_000 });
    const freshToken = createExportToken(2, { now: t0 + 10_000, ttlMs: 60_000 });

    // Even if queried with an earlier clock, oldToken was evicted on creation.
    assert.equal(consumeExportToken(oldToken, { now: t0 + 1_000 }), null);
    assert.equal(consumeExportToken(freshToken, { now: t0 + 11_000 }), 2);
  });

  test('unknown, empty or non-string token returns null', () => {
    clearExportTokens();
    assert.equal(consumeExportToken('not-a-real-token'), null);
    assert.equal(consumeExportToken(''), null);
    assert.equal(consumeExportToken(null), null);
    assert.equal(consumeExportToken(undefined), null);
  });
});
