import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import express from 'express';
import app from '../src/app.js';
import { meRouter } from '../src/routes/me.js';
import { createExportRouter } from '../src/routes/export.js';
import {
  createExportToken,
  consumeExportToken,
  clearExportTokens,
} from '../src/services/exportTokens.js';
import { pool } from '../src/db/pool.js';

describe('Data export routes', () => {
  test('POST /api/me/export-link requires authentication (401 authMissingToken)', async () => {
    const res = await request(app).post('/api/me/export-link').send({});
    assert.equal(res.status, 401);
    assert.equal(res.body.code, 'authMissingToken');
  });

  test('POST /api/me/export-link issues a one-time path and rate-limits after 5 per hour per user', async () => {
    clearExportTokens();
    const originalConnect = pool.connect;
    pool.connect = async () => ({
      async query(sql) {
        if (sql.includes('UPDATE users')) {
          return { rows: [{ id: 42, firebase_uid: 'export_uid_1' }] };
        }
        return { rows: [] };
      },
      release() {},
    });

    const testApp = express();
    testApp.use(express.json());
    testApp.use((req, _res, next) => {
      req.auth = { uid: 'export_uid_1', email: 'a@example.com', name: 'Alice' };
      next();
    });
    testApp.use('/api/me', meRouter);

    try {
      for (let i = 0; i < 5; i++) {
        const res = await request(testApp).post('/api/me/export-link').send({});
        assert.equal(res.status, 200);
        assert.match(res.body.path, /^\/api\/export\/[A-Za-z0-9_-]+$/);
        assert.equal(res.body.expiresInSeconds, 600);
      }

      const sixth = await request(testApp).post('/api/me/export-link').send({});
      assert.equal(sixth.status, 429);
      assert.equal(sixth.body.code, 'exportTooMany');
    } finally {
      pool.connect = originalConnect;
    }
  });

  test('GET /api/export/:token serves pretty JSON with download headers on first use and 404 exportLinkInvalid on second use', async () => {
    clearExportTokens();
    const fixedNow = new Date('2026-12-20T15:30:00.000Z');
    const token = createExportToken(42, { now: fixedNow });

    let readOnlyCalled = false;
    const router = createExportRouter({
      consumeToken: consumeExportToken,
      nowFn: () => fixedNow,
      runReadOnlyTransaction: async (cb) => {
        readOnlyCalled = true;
        return cb({});
      },
      buildExport: async (_client, userId, { now }) => ({
        format: 'carecoins-export',
        version: 1,
        generatedAt: now.toISOString(),
        account: { id: userId },
      }),
    });

    const testApp = express();
    testApp.use('/api/export', router);

    const first = await request(testApp).get(`/api/export/${token}`);
    assert.equal(first.status, 200);
    assert.equal(readOnlyCalled, true);
    assert.equal(first.headers['content-type'], 'application/json; charset=utf-8');
    assert.equal(
      first.headers['content-disposition'],
      'attachment; filename="carecoins-data-2026-12-20.json"'
    );
    assert.equal(first.headers['cache-control'], 'no-store');
    assert.equal(
      first.text,
      JSON.stringify(
        {
          format: 'carecoins-export',
          version: 1,
          generatedAt: '2026-12-20T15:30:00.000Z',
          account: { id: 42 },
        },
        null,
        2
      )
    );

    const second = await request(testApp).get(`/api/export/${token}`);
    assert.equal(second.status, 404);
    assert.equal(second.body.code, 'exportLinkInvalid');
  });

  test('GET /api/export/:token on mounted app returns 404 exportLinkInvalid without auth header', async () => {
    clearExportTokens();
    const res = await request(app).get('/api/export/nonexistent-token');
    assert.equal(res.status, 404);
    assert.equal(res.body.code, 'exportLinkInvalid');
  });
});
