import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import { pool } from '../src/db/pool.js';
import { familiesRouter } from '../src/routes/families.js';
import { escapeHtml, formatInvitationEmail, sendInvitationEmail } from '../src/utils/mailer.js';

describe('escapeHtml', () => {
  test('escapes all five HTML special characters: & < > " \'', () => {
    assert.equal(
      escapeHtml('Tom & Jerry <script>alert("xss")</script> it\'s fun'),
      'Tom &amp; Jerry &lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; it&#39;s fun'
    );
  });

  test('handles null, undefined and non-strings safely', () => {
    assert.equal(escapeHtml(null), '');
    assert.equal(escapeHtml(undefined), '');
    assert.equal(escapeHtml(123), '123');
  });

  test('leaves safe strings unchanged', () => {
    assert.equal(escapeHtml('Hello World'), 'Hello World');
  });
});

describe('formatInvitationEmail', () => {
  test('escapes user inputs in HTML but leaves subject plain text', () => {
    const email = formatInvitationEmail({
      toEmail: 'alice+test@example.com',
      toName: '<Alice> & "Friend"',
      inviterName: '<Bob> & \'Family\'',
      familyName: 'The <Smiths> & Co',
      language: 'en',
    });

    // Subject is plain text: unescaped
    assert.equal(email.subject, "You've been invited to join The <Smiths> & Co on CareCoins");

    // HTML body has escaped variables
    assert.ok(email.html.includes('&lt;Bob&gt; &amp; &#39;Family&#39;'));
    assert.ok(email.html.includes('The &lt;Smiths&gt; &amp; Co'));
    assert.ok(email.html.includes('&lt;Alice&gt; &amp; &quot;Friend&quot;'));
    assert.ok(!email.html.includes('<script>'));
  });

  test('formats in recipient/inviter language (e.g. es)', () => {
    const email = formatInvitationEmail({
      toEmail: 'carlos@example.com',
      toName: 'Carlos',
      inviterName: 'Elena',
      familyName: 'Familia Perez',
      language: 'es',
    });

    assert.equal(email.subject, 'Te han invitado a unirte a Familia Perez en CareCoins');
    assert.ok(email.html.includes('¡Te han invitado!'));
    assert.ok(email.html.includes('Hola, Carlos:'));
    assert.ok(email.html.includes('Abrir CareCoins'));
  });

  test('formats generic greeting when toName is omitted', () => {
    const email = formatInvitationEmail({
      toEmail: 'carlos@example.com',
      toName: null,
      inviterName: 'Elena',
      familyName: 'Familia Perez',
      language: 'es',
    });

    assert.ok(email.html.includes('Hola:'));
  });
});

describe('POST /api/families/:familyId/invitations route', () => {
  function createTestApp() {
    const app = express();
    app.use(express.json());
    // Attach auth for an inviter whose language is Spanish
    app.use((req, res, next) => {
      req.auth = { uid: 'user_inviter', email: 'inviter@example.com', name: 'Inviter' };
      next();
    });
    app.use('/api/families', familiesRouter);
    return app;
  }

  test('creates invitation (201) and passes inviter language to sendInvitationEmail', async () => {
    let capturedEmailArgs = null;
    sendInvitationEmail._interceptor = (args) => {
      capturedEmailArgs = args;
    };

    const originalConnect = pool.connect;
    const queries = [];
    pool.connect = async () => ({
      async query(sql, params) {
        const normalized = sql.replace(/\s+/g, ' ').trim();
        queries.push({ sql: normalized, params });

        // 1. requireRole -> upsertUserFromAuth
        if (normalized.includes('UPDATE users SET') && normalized.includes('firebase_uid = $1')) {
          return {
            rows: [{
              id: 42,
              firebase_uid: 'user_inviter',
              email: 'inviter@example.com',
              display_name: 'Inviter',
              language: 'es',
              time_zone: 'Europe/Madrid',
              timeZone: 'Europe/Madrid',
            }],
          };
        }

        // 2. requireRole -> SELECT role FROM family_members
        if (normalized.includes('SELECT role FROM family_members WHERE family_id = $1 AND user_id = $2')) {
          return { rows: [{ role: 'caregiver' }] };
        }

        // 3. createInvitation -> SELECT name FROM families WHERE id = $1
        if (normalized.includes('SELECT name FROM families WHERE id = $1')) {
          return { rows: [{ name: 'Familia Gomez' }] };
        }

        // 4. createInvitation -> INSERT INTO family_invitations
        if (normalized.includes('INSERT INTO family_invitations')) {
          return {
            rows: [{
              id: 99,
              email: 'invitee@example.com',
              name: 'Invitee',
              status: 'pending',
              created_at: new Date().toISOString(),
            }],
          };
        }

        return { rows: [] };
      },
      release() {},
    });

    try {
      const app = createTestApp();
      const res = await request(app)
        .post('/api/families/10/invitations')
        .send({ email: 'invitee@example.com', name: 'Invitee' });

      assert.equal(res.status, 201);
      assert.equal(res.body.invitation.id, 99);
      assert.equal(res.body.invitation.email, 'invitee@example.com');

      // Verify sendInvitationEmail was called with inviter's language
      assert.ok(capturedEmailArgs, 'sendInvitationEmail should have been called');
      assert.equal(capturedEmailArgs.toEmail, 'invitee@example.com');
      assert.equal(capturedEmailArgs.toName, 'Invitee');
      assert.equal(capturedEmailArgs.inviterName, 'Inviter');
      assert.equal(capturedEmailArgs.familyName, 'Familia Gomez');
      assert.equal(capturedEmailArgs.language, 'es');
    } finally {
      pool.connect = originalConnect;
      sendInvitationEmail._interceptor = null;
    }
  });
});
