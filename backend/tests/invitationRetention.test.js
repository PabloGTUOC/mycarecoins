import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  INVITATION_DAYS,
  pruneInvitations,
  startInvitationPrune,
} from '../src/services/invitationRetention.js';

describe('invitationRetention', () => {
  test('deletes invitations older than 30 days', async () => {
    const calls = [];
    const db = {
      async query(sql, params) {
        calls.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
        return { rows: [], rowCount: 4 };
      },
    };

    assert.equal(INVITATION_DAYS, 30);
    const deleted = await pruneInvitations(db);
    assert.equal(deleted, 4);
    assert.equal(calls.length, 1);
    assert.match(
      calls[0].sql,
      /^DELETE FROM family_invitations WHERE created_at < NOW\(\) - make_interval\(days => \$1\)$/
    );
    assert.deepEqual(calls[0].params, [30]);
  });

  test('startInvitationPrune returns an interval timer and triggers initial tick', () => {
    const db = {
      async query() {
        return { rows: [], rowCount: 0 };
      },
    };

    const timer = startInvitationPrune(db, { intervalMs: 60_000 });
    try {
      assert.ok(timer);
      assert.equal(typeof timer.unref, 'function');
    } finally {
      clearInterval(timer);
    }
  });
});
