import { Router } from 'express';
import { pool } from '../db/pool.js';
import { consumeExportToken } from '../services/exportTokens.js';
import { buildUserExport } from '../services/exportService.js';
import { sendError } from '../utils/httpError.js';

async function defaultReadOnlyTransaction(callback) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN TRANSACTION READ ONLY');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function createExportRouter({
  consumeToken = consumeExportToken,
  runReadOnlyTransaction = defaultReadOnlyTransaction,
  buildExport = buildUserExport,
  nowFn = () => new Date(),
} = {}) {
  const router = Router();

  router.get('/:token', async (req, res) => {
    const now = nowFn();
    const userId = consumeToken(req.params.token, { now });
    if (userId == null) {
      return sendError(
        res,
        404,
        'exportLinkInvalid',
        'This download link is invalid or has expired.'
      );
    }

    try {
      const payload = await runReadOnlyTransaction((client) =>
        buildExport(client, userId, { now })
      );
      if (!payload) {
        return sendError(
          res,
          404,
          'exportLinkInvalid',
          'This download link is invalid or has expired.'
        );
      }

      const dateStr = now.toISOString().slice(0, 10);
      res.set('Content-Type', 'application/json; charset=utf-8');
      res.set(
        'Content-Disposition',
        `attachment; filename="carecoins-data-${dateStr}.json"`
      );
      res.set('Cache-Control', 'no-store');
      return res.status(200).send(JSON.stringify(payload, null, 2));
    } catch (err) {
      console.error('GET /api/export failed:', err.message);
      return sendError(res, 500, 'internal', 'Failed to export account data.');
    }
  });

  return router;
}

export const exportRouter = createExportRouter();
