import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { deleteAccount } from '../src/services/accountService.js';

function mockClient(responses) {
  let idx = 0;
  const calls = [];
  return {
    async query(sql, params) {
      calls.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
      if (idx >= responses.length) throw new Error(`Unexpected query #${idx}: ${sql.trim().slice(0, 60)}`);
      const resp = responses[idx++];
      if (resp instanceof Error) throw resp;
      return resp;
    },
    _calls: calls,
  };
}

const empty = () => ({ rows: [], rowCount: 0 });

describe('accountService.deleteAccount', () => {
  test('executes all 10 delete and anonymization statements in order with userId', async () => {
    const userId = 42;
    const client = mockClient([
      empty(), // 1. activities
      empty(), // 2. family_invitations
      empty(), // 3. family_members
      empty(), // 4. actors
      empty(), // 5. users
      empty(), // 6. login_history
      empty(), // 7. fcm_tokens
      empty(), // 8. notification_preferences
      empty(), // 9. onboarding_events
      empty(), // 10. device_keys
    ]);

    await deleteAccount(client, userId);

    assert.equal(client._calls.length, 10);

    // 1. Future activities
    assert.match(client._calls[0].sql, /^DELETE FROM activities WHERE assigned_to = \$1 AND starts_at > NOW\(\)$/i);
    assert.deepEqual(client._calls[0].params, [userId]);

    // 2. Family invitations sent to user's email (before email is cleared)
    assert.match(client._calls[1].sql, /^DELETE FROM family_invitations WHERE lower\(email\) = \(SELECT lower\(email\) FROM users WHERE id = \$1\)$/i);
    assert.deepEqual(client._calls[1].params, [userId]);

    // 3. Family memberships inactive + clear nickname
    assert.match(client._calls[2].sql, /^UPDATE family_members SET status = 'inactive', alias = NULL WHERE user_id = \$1$/i);
    assert.deepEqual(client._calls[2].params, [userId]);

    // 4. Anonymize actor rows for this user
    assert.match(client._calls[3].sql, /^UPDATE actors SET name = 'Deleted User', avatar_url = NULL WHERE user_id = \$1$/i);
    assert.deepEqual(client._calls[3].params, [userId]);

    // 5. Anonymize user row with hashed deleted firebase_uid marker
    assert.match(client._calls[4].sql, /^UPDATE users SET email = NULL, display_name = 'Deleted User', firebase_uid = 'deleted:' \|\| encode\(sha256\(convert_to\(firebase_uid, 'UTF8'\)\), 'hex'\), is_deleted = true, avatar_url = NULL WHERE id = \$1$/i);
    assert.deepEqual(client._calls[4].params, [userId]);

    // 6. Login history
    assert.match(client._calls[5].sql, /^DELETE FROM login_history WHERE user_id = \$1$/i);
    assert.deepEqual(client._calls[5].params, [userId]);

    // 7. FCM tokens
    assert.match(client._calls[6].sql, /^DELETE FROM fcm_tokens WHERE user_id = \$1$/i);
    assert.deepEqual(client._calls[6].params, [userId]);

    // 8. Notification preferences
    assert.match(client._calls[7].sql, /^DELETE FROM notification_preferences WHERE user_id = \$1$/i);
    assert.deepEqual(client._calls[7].params, [userId]);

    // 9. Onboarding events
    assert.match(client._calls[8].sql, /^DELETE FROM onboarding_events WHERE user_id = \$1$/i);
    assert.deepEqual(client._calls[8].params, [userId]);

    // 10. Device keys
    assert.match(client._calls[9].sql, /^DELETE FROM device_keys WHERE user_id = \$1$/i);
    assert.deepEqual(client._calls[9].params, [userId]);
  });

  test('every statement runs with the user id and never touches coin_ledger', async () => {
    const userId = 99;
    const client = mockClient([
      empty(), empty(), empty(), empty(), empty(),
      empty(), empty(), empty(), empty(), empty(),
    ]);

    await deleteAccount(client, userId);

    assert.equal(client._calls.length, 10);
    for (const call of client._calls) {
      assert.deepEqual(call.params, [userId]);
      assert.doesNotMatch(call.sql, /coin_ledger/i);
      assert.doesNotMatch(call.sql, /(UPDATE|DELETE).*coin_ledger/i);
    }
  });

  test('propagates query errors', async () => {
    const client = mockClient([
      new Error('database failure'),
    ]);

    await assert.rejects(
      async () => deleteAccount(client, 123),
      { message: 'database failure' }
    );
  });
});
