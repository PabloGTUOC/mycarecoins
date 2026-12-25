import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { Router } from 'express';
import multer from 'multer';
import { sendError } from './httpError.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const UPLOADS_ROOT =
  process.env.UPLOADS_DIR || path.resolve(__dirname, '../../uploads');

export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;

const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const INVALID_TYPE_MESSAGE = 'Only JPEG, PNG, and WebP images are allowed.';
const VALID_EXTS = new Set(['jpg', 'png', 'webp']);
const ALLOWED_SERVE_EXT = /\.(?:jpe?g|png|webp)$/i;

export function sniffImageType(buffer) {
  if (!Buffer.isBuffer(buffer)) return null;

  // JPEG: FF D8 FF
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return 'jpg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png';
  }

  // WebP: 'RIFF' at 0..3 and 'WEBP' at 8..11
  if (
    buffer.length >= 12 &&
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return 'webp';
  }

  return null;
}

export const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: AVATAR_MAX_BYTES, files: 1, fields: 10 },
  fileFilter(_req, file, cb) {
    if (ALLOWED_MIME_TYPES.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(INVALID_TYPE_MESSAGE));
    }
  },
});

export function avatarUploadMiddleware() {
  return (req, res, next) => {
    avatarUpload.single('avatar')(req, res, (err) => {
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return sendError(
          res,
          400,
          'fileTooLarge',
          'File too large. Maximum size is 2 MB.',
          { maxSize: '2 MB' }
        );
      }
      if (err) {
        if (err.message === INVALID_TYPE_MESSAGE) {
          return sendError(res, 400, 'fileInvalidType', err.message);
        }
        return sendError(res, 400, 'invalidInput', err.message);
      }
      next();
    });
  };
}

export async function saveAvatar(dir, buffer, ext) {
  if (!VALID_EXTS.has(ext)) {
    throw new Error(`Invalid avatar extension: ${ext}`);
  }

  await fs.promises.mkdir(dir, { recursive: true });

  const filename = `avatar.${ext}`;
  const tmpPath = path.join(dir, `.avatar-${crypto.randomBytes(8).toString('hex')}.tmp`);
  const finalPath = path.join(dir, filename);

  try {
    await fs.promises.writeFile(tmpPath, buffer);
    await fs.promises.rename(tmpPath, finalPath);
  } catch (err) {
    await fs.promises.unlink(tmpPath).catch(() => {});
    throw err;
  }

  const entries = await fs.promises.readdir(dir);
  for (const entry of entries) {
    if (entry === filename) continue;
    await fs.promises.rm(path.join(dir, entry), { recursive: true, force: true });
  }

  return filename;
}

export function serveUploads(root = UPLOADS_ROOT) {
  const router = Router();

  router.use((req, res, next) => {
    let decoded;
    try {
      decoded = decodeURIComponent(req.path);
    } catch {
      return sendError(res, 404, 'notFound', 'Not found.');
    }

    if (
      decoded.includes('\0') ||
      decoded.split(/[\\/]/).includes('..') ||
      !ALLOWED_SERVE_EXT.test(decoded)
    ) {
      return sendError(res, 404, 'notFound', 'Not found.');
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    next();
  });

  router.use(
    express.static(root, { dotfiles: 'deny', index: false, redirect: false })
  );

  return router;
}

function parsePositiveIntId(value) {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value > 0 ? String(value) : null;
  }
  if (typeof value === 'string' && /^[1-9]\d*$/.test(value)) {
    const n = Number(value);
    return Number.isSafeInteger(n) && n > 0 ? String(n) : null;
  }
  return null;
}

async function removeDirSafe(dir) {
  try {
    await fs.promises.rm(dir, { recursive: true, force: true });
    return true;
  } catch (err) {
    console.error('Failed to remove uploads directory:', dir, err);
    return false;
  }
}

export async function removeUserUploads(firebaseUid) {
  if (typeof firebaseUid !== 'string') return false;
  const safeUid = firebaseUid.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeUid) return false;
  return removeDirSafe(path.join(UPLOADS_ROOT, 'users', safeUid));
}

export async function removeFamilyUploads(familyId) {
  const safeFamilyId = parsePositiveIntId(familyId);
  if (!safeFamilyId) return false;
  return removeDirSafe(path.join(UPLOADS_ROOT, 'families', safeFamilyId));
}

export async function removeActorUploads(familyId, actorId) {
  const safeFamilyId = parsePositiveIntId(familyId);
  const safeActorId = parsePositiveIntId(actorId);
  if (!safeFamilyId || !safeActorId) return false;
  return removeDirSafe(
    path.join(UPLOADS_ROOT, 'families', safeFamilyId, 'actors', safeActorId)
  );
}
