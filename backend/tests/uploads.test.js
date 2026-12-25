import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';

const routeUploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'carecoins-uploads-route-'));
process.env.UPLOADS_DIR = routeUploadsDir;

const { pool } = await import('../src/db/pool.js');
const { meRouter } = await import('../src/routes/me.js');
const { familiesRouter } = await import('../src/routes/families.js');
const {
  UPLOADS_ROOT,
  sniffImageType,
  saveAvatar,
  serveUploads,
  removeUserUploads,
  removeFamilyUploads,
  removeActorUploads,
} = await import('../src/utils/uploads.js');

after(() => {
  fs.rmSync(routeUploadsDir, { recursive: true, force: true });
  delete process.env.UPLOADS_DIR;
});

const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const WEBP_BYTES = Buffer.from([
  0x52, 0x49, 0x46, 0x46, // RIFF
  0x24, 0x00, 0x00, 0x00, // size
  0x57, 0x45, 0x42, 0x50, // WEBP
]);
const HTML_BYTES = Buffer.from('<!doctype html><script>alert(1)</script>');

describe('sniffImageType', () => {
  test('recognises JPEG, PNG, and WebP magic bytes', () => {
    assert.equal(sniffImageType(JPEG_BYTES), 'jpg');
    assert.equal(sniffImageType(PNG_BYTES), 'png');
    assert.equal(sniffImageType(WEBP_BYTES), 'webp');
  });

  test('returns null for HTML, SVG, GIF, empty buffer, and 3-byte non-image buffer', () => {
    assert.equal(sniffImageType(HTML_BYTES), null);
    assert.equal(
      sniffImageType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')),
      null
    );
    assert.equal(sniffImageType(Buffer.from('GIF89a\x01\x00\x01\x00', 'binary')), null);
    assert.equal(sniffImageType(Buffer.alloc(0)), null);
    assert.equal(sniffImageType(Buffer.from([0x01, 0x02, 0x03])), null);
  });
});

describe('saveAvatar', () => {
  test('writes avatar.<ext> atomically and deletes old variants and planted files', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'carecoins-save-avatar-'));
    try {
      fs.writeFileSync(path.join(dir, 'avatar.html'), HTML_BYTES);

      const pngName = await saveAvatar(dir, PNG_BYTES, 'png');
      assert.equal(pngName, 'avatar.png');
      assert.deepEqual(fs.readdirSync(dir), ['avatar.png']);
      assert.deepEqual(fs.readFileSync(path.join(dir, 'avatar.png')), PNG_BYTES);

      const jpgName = await saveAvatar(dir, JPEG_BYTES, 'jpg');
      assert.equal(jpgName, 'avatar.jpg');
      assert.deepEqual(fs.readdirSync(dir), ['avatar.jpg']);
      assert.deepEqual(fs.readFileSync(path.join(dir, 'avatar.jpg')), JPEG_BYTES);

      await assert.rejects(() => saveAvatar(dir, HTML_BYTES, 'html'));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('serveUploads', () => {
  test('serves allowed images with security headers and blocks HTML and path traversal', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'carecoins-serve-uploads-'));
    try {
      fs.writeFileSync(path.join(dir, 'avatar.png'), PNG_BYTES);
      fs.writeFileSync(path.join(dir, 'avatar.html'), HTML_BYTES);
      fs.writeFileSync(path.join(dir, 'upper.PNG'), PNG_BYTES);

      const app = express();
      app.use('/uploads', serveUploads(dir));

      const pngRes = await request(app).get('/uploads/avatar.png');
      assert.equal(pngRes.status, 200);
      assert.equal(pngRes.headers['x-content-type-options'], 'nosniff');
      assert.equal(pngRes.headers['content-security-policy'], "default-src 'none'; sandbox");
      assert.equal(pngRes.headers['cross-origin-resource-policy'], 'same-origin');

      const htmlRes = await request(app).get('/uploads/avatar.html');
      assert.equal(htmlRes.status, 404);
      assert.equal(htmlRes.body.code, 'notFound');

      const traversalRes = await request(app).get('/uploads/x/..%2Favatar.png');
      assert.equal(traversalRes.status, 404);
      assert.equal(traversalRes.body.code, 'notFound');

      const badEncodingRes = await request(app).get('/uploads/%E0%A4%A.png');
      assert.equal(badEncodingRes.status, 404);
      assert.equal(badEncodingRes.body.code, 'notFound');

      const nulRes = await request(app).get('/uploads/avatar.png%00.png');
      assert.equal(nulRes.status, 404);
      assert.equal(nulRes.body.code, 'notFound');

      const upperRes = await request(app).get('/uploads/upper.PNG');
      assert.equal(upperRes.status, 200);
      assert.equal(upperRes.headers['x-content-type-options'], 'nosniff');
      assert.equal(upperRes.headers['content-security-policy'], "default-src 'none'; sandbox");
      assert.equal(upperRes.headers['cross-origin-resource-policy'], 'same-origin');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('avatar upload routes', () => {
  function createApp() {
    const app = express();
    app.use((req, _res, next) => {
      req.auth = { uid: 'user_123', email: 'test@example.com', name: 'Tester' };
      next();
    });
    app.use('/api/me', meRouter);
    app.use('/api/families', familiesRouter);
    return app;
  }

  test('UPLOADS_ROOT honours UPLOADS_DIR env var', () => {
    assert.equal(UPLOADS_ROOT, routeUploadsDir);
  });

  test('POST /api/me/avatar rejects HTML disguised as image/png and writes nothing', async () => {
    const app = createApp();
    const res = await request(app)
      .post('/api/me/avatar')
      .attach('avatar', HTML_BYTES, { filename: 'x.html', contentType: 'image/png' });

    assert.equal(res.status, 400);
    assert.equal(res.body.code, 'fileInvalidType');
    assert.deepEqual(fs.readdirSync(routeUploadsDir), []);
  });

  test('POST /api/me/avatar accepts a real PNG, updates DB, and saves avatar.png', async () => {
    const originalConnect = pool.connect;
    const queries = [];
    pool.connect = async () => ({
      async query(sql, params) {
        const normalized = sql.replace(/\s+/g, ' ').trim();
        queries.push({ sql: normalized, params });
        if (normalized.includes('UPDATE users SET') && normalized.includes('firebase_uid = $1')) {
          return { rows: [{ id: 1, firebase_uid: 'user_123', avatar_url: null }] };
        }
        return { rows: [] };
      },
      release() {},
    });

    try {
      const app = createApp();
      const res = await request(app)
        .post('/api/me/avatar')
        .attach('avatar', PNG_BYTES, { filename: 'photo.html', contentType: 'image/png' });

      assert.equal(res.status, 200);
      assert.ok(res.body.avatar_url.endsWith('/avatar.png'));
      assert.equal(res.body.avatar_url, '/uploads/users/user_123/avatar.png');

      const savedPath = path.join(routeUploadsDir, 'users', 'user_123', 'avatar.png');
      assert.ok(fs.existsSync(savedPath));
      assert.deepEqual(fs.readFileSync(savedPath), PNG_BYTES);
    } finally {
      pool.connect = originalConnect;
    }
  });

  test('POST /api/families/5/actors/3/avatar returns 403 for non-member and creates no family folder', async () => {
    const originalConnect = pool.connect;
    pool.connect = async () => ({
      async query(sql) {
        const normalized = sql.replace(/\s+/g, ' ').trim();
        if (normalized.includes('UPDATE users SET') && normalized.includes('firebase_uid = $1')) {
          return { rows: [{ id: 1, firebase_uid: 'user_123' }] };
        }
        if (normalized.includes('SELECT role FROM family_members')) {
          return { rows: [] };
        }
        return { rows: [] };
      },
      release() {},
    });

    try {
      const app = createApp();
      const res = await request(app)
        .post('/api/families/5/actors/3/avatar')
        .attach('avatar', PNG_BYTES, { filename: 'dog.png', contentType: 'image/png' });

      assert.equal(res.status, 403);
      assert.equal(res.body.code, 'familyNotMember');
      assert.equal(fs.existsSync(path.join(routeUploadsDir, 'families', '5')), false);
    } finally {
      pool.connect = originalConnect;
    }
  });

  test('POST /api/families/5/actors/3/avatar returns 404 actorNotFound and writes no file when actor is not in family', async () => {
    const originalConnect = pool.connect;
    pool.connect = async () => ({
      async query(sql) {
        const normalized = sql.replace(/\s+/g, ' ').trim();
        if (normalized.includes('UPDATE users SET') && normalized.includes('firebase_uid = $1')) {
          return { rows: [{ id: 1, firebase_uid: 'user_123' }] };
        }
        if (normalized.includes('SELECT role FROM family_members')) {
          return { rows: [{ role: 'caregiver' }] };
        }
        if (normalized.includes('UPDATE actors SET avatar_url')) {
          return { rows: [] };
        }
        return { rows: [] };
      },
      release() {},
    });

    try {
      const app = createApp();
      const res = await request(app)
        .post('/api/families/5/actors/3/avatar')
        .attach('avatar', PNG_BYTES, { filename: 'dog.png', contentType: 'image/png' });

      assert.equal(res.status, 404);
      assert.equal(res.body.code, 'actorNotFound');
      assert.equal(fs.existsSync(path.join(routeUploadsDir, 'families', '5')), false);
    } finally {
      pool.connect = originalConnect;
    }
  });

  test('POST /api/families/5/actors/3/avatar saves avatar.png when caregiver updates a valid actor', async () => {
    const originalConnect = pool.connect;
    pool.connect = async () => ({
      async query(sql, params) {
        const normalized = sql.replace(/\s+/g, ' ').trim();
        if (normalized.includes('UPDATE users SET') && normalized.includes('firebase_uid = $1')) {
          return { rows: [{ id: 1, firebase_uid: 'user_123' }] };
        }
        if (normalized.includes('SELECT role FROM family_members')) {
          return { rows: [{ role: 'caregiver' }] };
        }
        if (normalized.includes('UPDATE actors SET avatar_url')) {
          return { rows: [{ id: 3, avatar_url: params[0] }] };
        }
        return { rows: [] };
      },
      release() {},
    });

    try {
      const app = createApp();
      const res = await request(app)
        .post('/api/families/5/actors/3/avatar')
        .attach('avatar', PNG_BYTES, { filename: 'dog.png', contentType: 'image/png' });

      assert.equal(res.status, 200);
      assert.equal(res.body.avatar_url, '/uploads/families/5/actors/3/avatar.png');

      const savedPath = path.join(routeUploadsDir, 'families', '5', 'actors', '3', 'avatar.png');
      assert.ok(fs.existsSync(savedPath));
      assert.deepEqual(fs.readFileSync(savedPath), PNG_BYTES);
    } finally {
      pool.connect = originalConnect;
    }
  });

  test('POST /api/families/:familyId/deletion-requests/:requestId/approve returns 200 and removes family uploads when deleted', async () => {
    const originalConnect = pool.connect;
    const targetDir = path.join(routeUploadsDir, 'families', '42', 'actors', '7');
    const siblingDir = path.join(routeUploadsDir, 'families', '43', 'actors', '1');
    fs.mkdirSync(targetDir, { recursive: true });
    fs.mkdirSync(siblingDir, { recursive: true });
    fs.writeFileSync(path.join(targetDir, 'avatar.png'), PNG_BYTES);
    fs.writeFileSync(path.join(siblingDir, 'avatar.png'), PNG_BYTES);

    pool.connect = async () => ({
      async query(sql) {
        const normalized = sql.replace(/\s+/g, ' ').trim();
        if (normalized.includes('UPDATE users SET') && normalized.includes('firebase_uid = $1')) {
          return { rows: [{ id: 1, firebase_uid: 'user_123' }] };
        }
        if (normalized.includes('SELECT role FROM family_members')) {
          return { rows: [{ role: 'caregiver' }] };
        }
        if (normalized.includes('FROM family_deletion_requests')) {
          return { rows: [{ id: 9 }] };
        }
        if (normalized.includes('UPDATE family_deletion_approvals')) {
          return { rows: [{ id: 1 }] };
        }
        if (normalized.includes('FROM family_deletion_approvals')) {
          return { rows: [] }; // no remaining pending approvals -> triggers family deletion
        }
        return { rows: [] };
      },
      release() {},
    });

    try {
      const app = createApp();
      const res = await request(app).post('/api/families/42/deletion-requests/9/approve');

      assert.equal(res.status, 200);
      assert.deepEqual(res.body, { success: true, deleted: true });
      assert.equal(fs.existsSync(path.join(routeUploadsDir, 'families', '42')), false);
      assert.equal(fs.existsSync(path.join(siblingDir, 'avatar.png')), true);
    } finally {
      pool.connect = originalConnect;
    }
  });

  test('POST /api/families/:familyId/deletion-requests/:requestId/reject returns 200', async () => {
    const originalConnect = pool.connect;
    pool.connect = async () => ({
      async query(sql) {
        const normalized = sql.replace(/\s+/g, ' ').trim();
        if (normalized.includes('UPDATE users SET') && normalized.includes('firebase_uid = $1')) {
          return { rows: [{ id: 1, firebase_uid: 'user_123' }] };
        }
        if (normalized.includes('SELECT role FROM family_members')) {
          return { rows: [{ role: 'caregiver' }] };
        }
        if (normalized.includes('FROM family_deletion_requests')) {
          return { rows: [{ id: 9 }] };
        }
        if (normalized.includes('UPDATE family_deletion_approvals')) {
          return { rows: [{ id: 1 }] };
        }
        return { rows: [] };
      },
      release() {},
    });

    try {
      const app = createApp();
      const res = await request(app).post('/api/families/42/deletion-requests/9/reject');

      assert.equal(res.status, 200);
      assert.deepEqual(res.body, { success: true });
    } finally {
      pool.connect = originalConnect;
    }
  });
});

describe('remove*Uploads helpers', () => {
  test('removes target user/family/actor directories and leaves siblings intact', async () => {
    const userA = path.join(routeUploadsDir, 'users', 'rm_user_a');
    const userB = path.join(routeUploadsDir, 'users', 'rm_user_b');
    const famA = path.join(routeUploadsDir, 'families', '70', 'actors', '1');
    const famB = path.join(routeUploadsDir, 'families', '71', 'actors', '1');
    const actorA = path.join(routeUploadsDir, 'families', '71', 'actors', '2');
    for (const d of [userA, userB, famA, famB, actorA]) {
      fs.mkdirSync(d, { recursive: true });
      fs.writeFileSync(path.join(d, 'avatar.png'), PNG_BYTES);
    }

    assert.equal(await removeUserUploads('rm_user_a'), true);
    assert.equal(fs.existsSync(userA), false);
    assert.equal(fs.existsSync(path.join(userB, 'avatar.png')), true);

    assert.equal(await removeFamilyUploads(70), true);
    assert.equal(fs.existsSync(path.join(routeUploadsDir, 'families', '70')), false);
    assert.equal(fs.existsSync(path.join(famB, 'avatar.png')), true);

    assert.equal(await removeActorUploads(71, 2), true);
    assert.equal(fs.existsSync(actorA), false);
    assert.equal(fs.existsSync(path.join(famB, 'avatar.png')), true);
  });

  test('returns false and deletes nothing on invalid identifiers', async () => {
    const keepUser = path.join(routeUploadsDir, 'users', 'keep_me');
    const keepActor = path.join(routeUploadsDir, 'families', '80', 'actors', '1');
    fs.mkdirSync(keepUser, { recursive: true });
    fs.mkdirSync(keepActor, { recursive: true });
    fs.writeFileSync(path.join(keepUser, 'avatar.png'), PNG_BYTES);
    fs.writeFileSync(path.join(keepActor, 'avatar.png'), PNG_BYTES);

    assert.equal(await removeUserUploads(''), false);
    assert.equal(await removeUserUploads('///'), false);

    for (const bad of [0, -1, '1/../2', NaN]) {
      assert.equal(await removeFamilyUploads(bad), false);
      assert.equal(await removeActorUploads(bad, 1), false);
      assert.equal(await removeActorUploads(80, bad), false);
    }

    assert.equal(fs.existsSync(path.join(keepUser, 'avatar.png')), true);
    assert.equal(fs.existsSync(path.join(keepActor, 'avatar.png')), true);
  });
});
