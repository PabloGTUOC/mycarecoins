import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import { pool } from '../src/db/pool.js';
import { meRouter } from '../src/routes/me.js';
import { notifyUser, notifyFamilyCaregivers, notifyFamilyAll } from '../src/utils/notify.js';
import { sendInvitationEmail } from '../src/utils/mailer.js';
import admin from 'firebase-admin';

describe('user locale and notification grouping', () => {
  test('notifyUser joins users for language and time_zone', async () => {
    const originalQuery = pool.query;
    let querySql = '';
    let queryParams = [];

    pool.query = async (sql, params) => {
      querySql = sql;
      queryParams = params;
      return { rows: [] };
    };

    try {
      await notifyUser(123, {
        key: 'activityValidated',
        params: { coins: 10 },
        url: '/dashboard',
        prefKey: 'activity_validated',
      });

      assert.ok(querySql.includes('JOIN users u ON u.id = ft.user_id'));
      assert.ok(querySql.includes('u.language'));
      assert.ok(querySql.includes('u.time_zone'));
      assert.deepEqual(queryParams, [123]);
    } finally {
      pool.query = originalQuery;
    }
  });

  test('notifyFamilyCaregivers joins users for language and time_zone', async () => {
    const originalQuery = pool.query;
    let querySql = '';
    let queryParams = [];

    pool.query = async (sql, params) => {
      querySql = sql;
      queryParams = params;
      return { rows: [] };
    };

    try {
      await notifyFamilyCaregivers(1, 2, {
        key: 'activityNeedsValidation',
        params: { title: 'Test' },
        url: '/activities',
        prefKey: 'activity_assigned',
      });

      assert.ok(querySql.includes('JOIN users u ON u.id = ft.user_id'));
      assert.ok(querySql.includes('u.language'));
      assert.ok(querySql.includes('u.time_zone'));
      assert.deepEqual(queryParams, [1, 2]);
    } finally {
      pool.query = originalQuery;
    }
  });

  test('notifyFamilyAll joins users for language and time_zone', async () => {
    const originalQuery = pool.query;
    let querySql = '';
    let queryParams = [];

    pool.query = async (sql, params) => {
      querySql = sql;
      queryParams = params;
      return { rows: [] };
    };

    try {
      await notifyFamilyAll(1, 2, {
        key: 'activityCompleted',
        params: { title: 'Test' },
        url: '/activities',
        prefKey: 'activity_completed',
      });

      assert.ok(querySql.includes('JOIN users u ON u.id = ft.user_id'));
      assert.ok(querySql.includes('u.language'));
      assert.ok(querySql.includes('u.time_zone'));
      assert.deepEqual(queryParams, [1, 2]);
    } finally {
      pool.query = originalQuery;
    }
  });

  test('notification groups tokens by (language, time_zone) and renders per group', async () => {
    const originalQuery = pool.query;
    const sentMessages = [];

    // Mock admin.apps and admin.messaging
    const originalMessagingDesc = Object.getOwnPropertyDescriptor(admin, 'messaging') ||
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(admin), 'messaging');
    const originalAppsDesc = Object.getOwnPropertyDescriptor(admin, 'apps') ||
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(admin), 'apps');

    Object.defineProperty(admin, 'apps', {
      value: [{ name: 'mock' }],
      configurable: true,
      writable: true,
    });
    Object.defineProperty(admin, 'messaging', {
      value: () => ({
        async sendEachForMulticast(msg) {
          sentMessages.push(msg);
          return { responses: msg.tokens.map(() => ({})) };
        },
      }),
      configurable: true,
      writable: true,
    });

    pool.query = async () => ({
      rows: [
        { token: 'tok_es_1', language: 'es', time_zone: 'Europe/Madrid' },
        { token: 'tok_es_2', language: 'es', time_zone: 'Europe/Madrid' },
        { token: 'tok_en_1', language: 'en', time_zone: 'America/New_York' },
        { token: 'tok_fr_1', language: 'fr', time_zone: 'Europe/Paris' },
      ],
    });

    try {
      await notifyFamilyAll(10, 0, {
        key: 'activityCompleted',
        params: { title: 'Dishwasher' },
        url: '/activities',
        prefKey: 'activity_completed',
      });

      assert.equal(sentMessages.length, 3);

      const esMsg = sentMessages.find((m) => m.tokens.includes('tok_es_1'));
      assert.ok(esMsg);
      assert.deepEqual(esMsg.tokens, ['tok_es_1', 'tok_es_2']);
      assert.equal(esMsg.notification.title, 'Actividad completada');
      assert.equal(esMsg.notification.body, '«Dishwasher» acaba de completarse.');

      const enMsg = sentMessages.find((m) => m.tokens.includes('tok_en_1'));
      assert.ok(enMsg);
      assert.equal(enMsg.notification.title, 'Activity completed');
      assert.equal(enMsg.notification.body, '"Dishwasher" has just been completed.');

      const frMsg = sentMessages.find((m) => m.tokens.includes('tok_fr_1'));
      assert.ok(frMsg);
      assert.equal(frMsg.notification.title, 'Activité terminée');
      assert.equal(frMsg.notification.body, '« Dishwasher » vient d\'être terminée.');
    } finally {
      pool.query = originalQuery;
      if (originalMessagingDesc) Object.defineProperty(admin, 'messaging', originalMessagingDesc);
      if (originalAppsDesc) Object.defineProperty(admin, 'apps', originalAppsDesc);
    }
  });
});

describe('sendInvitationEmail in recipient/inviter language', () => {
  test('logs mock email in absence of RESEND_API_KEY without throwing', async () => {
    await sendInvitationEmail({
      toEmail: 'newbie@example.com',
      toName: 'Newbie',
      inviterName: 'Alice',
      familyName: 'Wonderland',
      language: 'es',
    });
  });
});

describe('PUT /api/me/locale route', () => {
  function createTestApp() {
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => {
      req.auth = { uid: 'user_123', email: 'test@example.com', name: 'Tester' };
      next();
    });
    app.use('/api/me', meRouter);
    return app;
  }

  test('rejects empty body with 400 invalidInput', async () => {
    const app = createTestApp();
    const res = await request(app).put('/api/me/locale').send({});
    assert.equal(res.status, 400);
    assert.equal(res.body.code, 'invalidInput');
  });

  test('rejects invalid language with 400 languageInvalid', async () => {
    const app = createTestApp();
    const res = await request(app).put('/api/me/locale').send({ language: 'jp' });
    assert.equal(res.status, 400);
    assert.equal(res.body.code, 'languageInvalid');
  });

  test('rejects invalid timeZone with 400 timeZoneInvalid', async () => {
    const app = createTestApp();
    const res = await request(app).put('/api/me/locale').send({ timeZone: 'Atlantis/Underwater' });
    assert.equal(res.status, 400);
    assert.equal(res.body.code, 'timeZoneInvalid');
  });

  test('accepts valid language and timeZone and updates database', async () => {
    const originalConnect = pool.connect;
    const queries = [];
    pool.connect = async () => ({
      async query(sql, params) {
        const normalized = sql.replace(/\s+/g, ' ').trim();
        queries.push({ sql: normalized, params });
        if (normalized.includes('UPDATE users SET') && normalized.includes('firebase_uid = $1')) {
          return { rows: [{ id: 1, firebase_uid: 'user_123', language: null, time_zone: null }] };
        }
        if (normalized.includes('UPDATE users SET') && normalized.includes('language = $1')) {
          return { rows: [{ language: 'es', timeZone: 'Europe/Madrid' }] };
        }
        return { rows: [] };
      },
      release() {},
    });

    try {
      const app = createTestApp();
      const res = await request(app).put('/api/me/locale').send({
        language: 'es',
        timeZone: 'Europe/Madrid',
      });

      assert.equal(res.status, 200);
      assert.deepEqual(res.body, { language: 'es', timeZone: 'Europe/Madrid' });
      assert.ok(queries.some((q) => q.sql.includes('UPDATE users SET language = $1, time_zone = $2')));
    } finally {
      pool.connect = originalConnect;
    }
  });
});
