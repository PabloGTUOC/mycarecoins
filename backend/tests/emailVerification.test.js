import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import { pool } from '../src/db/pool.js';
import { upsertUserFromAuth, deletedFirebaseUid } from '../src/db/users.js';
import { meRouter } from '../src/routes/me.js';
import { familiesRouter } from '../src/routes/families.js';

describe('upsertUserFromAuth email verification guard', () => {
  test('with emailVerified: false passes null as email to both UPDATE and INSERT', async () => {
    const calls = [];
    const mockClient = {
      async query(sql, params) {
        calls.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
        if (calls.length === 1) {
          return { rows: [] }; // UPDATE misses -> fall through to INSERT
        }
        return { rows: [{ id: 1, firebase_uid: 'uid_unverified', email: null }] };
      },
    };

    const user = await upsertUserFromAuth(mockClient, {
      uid: 'uid_unverified',
      email: 'victim@example.com',
      emailVerified: false,
      name: 'Impostor',
    });

    assert.equal(calls.length, 2);
    assert.ok(calls[0].sql.startsWith('UPDATE users'));
    assert.deepEqual(calls[0].params, ['uid_unverified', null, 'Impostor']);
    assert.ok(calls[1].sql.startsWith('INSERT INTO users'));
    assert.deepEqual(calls[1].params, [
      'uid_unverified',
      null,
      'Impostor',
      deletedFirebaseUid('uid_unverified'),
    ]);
    assert.equal(user.email, null);
  });

  test('with emailVerified: true passes the email to both UPDATE and INSERT', async () => {
    const calls = [];
    const mockClient = {
      async query(sql, params) {
        calls.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
        if (calls.length === 1) {
          return { rows: [] }; // force INSERT path too so both statements are checked
        }
        return {
          rows: [{ id: 2, firebase_uid: 'uid_verified', email: 'alice@example.com' }],
        };
      },
    };

    const user = await upsertUserFromAuth(mockClient, {
      uid: 'uid_verified',
      email: 'alice@example.com',
      emailVerified: true,
      name: 'Alice',
    });

    assert.equal(calls.length, 2);
    assert.ok(calls[0].sql.startsWith('UPDATE users'));
    assert.deepEqual(calls[0].params, ['uid_verified', 'alice@example.com', 'Alice']);
    assert.ok(calls[1].sql.startsWith('INSERT INTO users'));
    assert.deepEqual(calls[1].params, [
      'uid_verified',
      'alice@example.com',
      'Alice',
      deletedFirebaseUid('uid_verified'),
    ]);
    assert.equal(user.email, 'alice@example.com');
  });

  test('deletedFirebaseUid matches sha256 marker and blocks recreating a deleted account', async () => {
    const expected = 'deleted:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
    assert.equal(deletedFirebaseUid('abc'), expected);

    const calls = [];
    const mockClient = {
      async query(sql, params) {
        calls.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
        return { rows: [] };
      },
    };

    await assert.rejects(
      () =>
        upsertUserFromAuth(mockClient, {
          uid: 'abc',
          email: 'abc@example.com',
          emailVerified: true,
          name: 'ABC',
        }),
      (err) => err && err.code === 'accountDeleted'
    );

    assert.equal(calls.length, 2);
    assert.equal(calls[1].params[3], expected);
  });
});

describe('email verification on invite and profile routes', () => {
  function createApp(auth) {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.auth = auth;
      next();
    });
    app.use('/api/me', meRouter);
    app.use('/api/families', familiesRouter);
    return app;
  }

  test('GET /api/me/invites with emailVerified: false returns empty invites and never queries family_invitations', async () => {
    const originalConnect = pool.connect;
    const queries = [];
    pool.connect = async () => ({
      async query(sql, params) {
        queries.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
        return { rows: [] };
      },
      release() {},
    });

    try {
      const app = createApp({
        uid: 'uid_1',
        email: 'alice@example.com',
        emailVerified: false,
        name: 'Alice',
      });
      const res = await request(app).get('/api/me/invites');

      assert.equal(res.status, 200);
      assert.deepEqual(res.body, { invites: [], emailVerified: false });
      assert.equal(
        queries.some((q) => q.sql.includes('family_invitations')),
        false
      );
    } finally {
      pool.connect = originalConnect;
    }
  });

  test('GET /api/me/invites with emailVerified: true returns pending rows and emailVerified: true', async () => {
    const originalConnect = pool.connect;
    const inviteRow = {
      id: 7,
      family_id: 3,
      family_name: 'Garcia',
      inviter_name: 'Ana',
      created_at: '2026-01-01T00:00:00.000Z',
    };
    pool.connect = async () => ({
      async query(sql) {
        const normalized = sql.replace(/\s+/g, ' ').trim();
        if (normalized.includes('UPDATE users SET') && normalized.includes('firebase_uid = $1')) {
          return { rows: [{ id: 1, firebase_uid: 'uid_1', email: 'alice@example.com' }] };
        }
        if (normalized.includes('FROM family_invitations')) {
          return { rows: [inviteRow] };
        }
        return { rows: [] };
      },
      release() {},
    });

    try {
      const app = createApp({
        uid: 'uid_1',
        email: 'alice@example.com',
        emailVerified: true,
        name: 'Alice',
      });
      const res = await request(app).get('/api/me/invites');

      assert.equal(res.status, 200);
      assert.deepEqual(res.body, { invites: [inviteRow], emailVerified: true });
    } finally {
      pool.connect = originalConnect;
    }
  });

  test('POST /api/families/join-request with emailVerified: false returns 403 emailNotVerified and does not touch family_members', async () => {
    const originalConnect = pool.connect;
    const queries = [];
    pool.connect = async () => ({
      async query(sql, params) {
        queries.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
        return { rows: [] };
      },
      release() {},
    });

    try {
      const app = createApp({
        uid: 'uid_1',
        email: 'alice@example.com',
        emailVerified: false,
        name: 'Alice',
      });
      const res = await request(app)
        .post('/api/families/join-request')
        .send({ familyId: 3, alias: 'Alice' });

      assert.equal(res.status, 403);
      assert.equal(res.body.code, 'emailNotVerified');
      assert.equal(
        queries.some((q) => q.sql.includes('family_members')),
        false
      );
    } finally {
      pool.connect = originalConnect;
    }
  });

  test('PATCH /api/me/profile ignores email in body and does not pass it to UPDATE', async () => {
    const originalConnect = pool.connect;
    const queries = [];
    pool.connect = async () => ({
      async query(sql, params) {
        const normalized = sql.replace(/\s+/g, ' ').trim();
        queries.push({ sql: normalized, params });
        if (normalized.includes('UPDATE users SET') && normalized.includes('firebase_uid = $1')) {
          return {
            rows: [{ id: 1, firebase_uid: 'uid_1', email: 'real@example.com', display_name: 'Old' }],
          };
        }
        if (normalized.includes('UPDATE users SET display_name')) {
          return {
            rows: [{ id: 1, firebase_uid: 'uid_1', email: 'real@example.com', display_name: 'A' }],
          };
        }
        return { rows: [] };
      },
      release() {},
    });

    try {
      const app = createApp({
        uid: 'uid_1',
        email: 'real@example.com',
        emailVerified: true,
        name: 'Real',
      });
      const res = await request(app)
        .patch('/api/me/profile')
        .send({ email: 'x@y.z', displayName: 'A' });

      assert.equal(res.status, 200);
      const profileUpdate = queries.find((q) =>
        q.sql.includes('UPDATE users SET display_name')
      );
      assert.ok(profileUpdate);
      assert.equal(profileUpdate.params.includes('x@y.z'), false);
      assert.deepEqual(profileUpdate.params, ['A', 1]);
    } finally {
      pool.connect = originalConnect;
    }
  });
});
