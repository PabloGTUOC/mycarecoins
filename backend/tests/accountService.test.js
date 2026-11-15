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
  test('executes all delete and anonymization statements in order with userId', async () => {
    const userId = 42;
    const client = mockClient([
      empty(), // activities
      empty(), // family_members
      empty(), // users
      empty(), // login_history
      empty(), // fcm_tokens
      empty(), // notification_preferences
      empty(), // onboarding_events
      empty(), // device_keys
    ]);

    await deleteAccount(client, userId);

    assert.equal(client._calls.length, 8);

    // 1. Future activities
    assert.match(client._calls[0].sql, /^DELETE FROM activities WHERE assigned_to = \$1 AND starts_at > NOW\(\)$/i);
    assert.deepEqual(client._calls[0].params, [userId]);

    // 2. Family memberships inactive
    assert.match(client._calls[1].sql, /^UPDATE family_members SET status = 'inactive' WHERE user_id = \$1$/i);
    assert.deepEqual(client._calls[1].params, [userId]);

    // 3. Anonymize user row
    assert.match(client._calls[2].sql, /^UPDATE users SET email = NULL, display_name = 'Deleted User', firebase_uid = 'deleted_' \|\| id, is_deleted = true, avatar_url = NULL WHERE id = \$1$/i);
    assert.deepEqual(client._calls[2].params, [userId]);

    // 4. Login history
    assert.match(client._calls[3].sql, /^DELETE FROM login_history WHERE user_id = \$1$/i);
    assert.deepEqual(client._calls[3].params, [userId]);

    // 5. FCM tokens
    assert.match(client._calls[4].sql, /^DELETE FROM fcm_tokens WHERE user_id = \$1$/i);
    assert.deepEqual(client._calls[4].params, [userId]);

    // 6. Notification preferences
    assert.match(client._calls[5].sql, /^DELETE FROM notification_preferences WHERE user_id = \$1$/i);
    assert.deepEqual(client._calls[5].params, [userId]);

    // 7. Onboarding events
    assert.match(client._calls[6].sql, /^DELETE FROM onboarding_events WHERE user_id = \$1$/i);
    assert.deepEqual(client._calls[6].params, [userId]);

    // 8. Device keys
    assert.match(client._calls[7].sql, /^DELETE FROM device_keys WHERE user_id = \$1$/i);
    assert.deepEqual(client._calls[7].params, [userId]);
  });

  test('every statement runs with the user id and never touches coin_ledger', async () => {
    const userId = 99;
    const client = mockClient([
      empty(), empty(), empty(), empty(),
      empty(), empty(), empty(), empty(),
    ]);

    await deleteAccount(client, userId);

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
