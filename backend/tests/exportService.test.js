import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildUserExport } from '../src/services/exportService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function mockClient(responses) {
  let idx = 0;
  const calls = [];
  return {
    async query(sql, params) {
      calls.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
      if (idx >= responses.length) {
        throw new Error(`Unexpected query #${idx}: ${sql.trim().slice(0, 60)}`);
      }
      const resp = responses[idx++];
      if (resp instanceof Error) throw resp;
      return resp;
    },
    _calls: calls,
  };
}

const ok = (rows = []) => ({ rows, rowCount: rows.length });

const EXPECTED_TOP_LEVEL_KEYS = [
  'format',
  'version',
  'generatedAt',
  'about',
  'account',
  'families',
  'activities',
  'personalTime',
  'absences',
  'coinLedger',
  'rewardsCreated',
  'redemptions',
  'invitationsSent',
  'invitationsReceived',
  'inviteLinksCreated',
  'familyDeletionRequests',
  'loginHistory',
  'pushDevices',
  'notificationPreferences',
  'connectedDevices',
  'onboardingEvents',
  'billingEvents',
  'adminActions',
];

function makeFullResponses({
  userAvatar = null,
  actorAvatar = null,
  notifPref = null,
} = {}) {
  const ts = new Date('2026-05-01T10:00:00.000Z');
  return [
    // 1. users
    ok([{
      id: 42,
      firebase_uid: 'fb_uid_42',
      email: 'alice@example.com',
      display_name: 'Alice',
      avatar_url: userAvatar,
      platform_role: 'user',
      language: 'en',
      time_zone: 'Europe/Madrid',
      created_at: ts,
    }]),
    // 2. family_members + families + family_plans
    ok([
      {
        family_id: 10,
        name: 'Current Home',
        created_at: ts,
        role: 'caregiver',
        alias: 'Mom',
        coin_balance: 250,
        status: 'active',
        joined_at: ts,
        plan_code: 'pro',
        plan_status: 'active',
        current_period_end: new Date('2026-06-01T10:00:00.000Z'),
        plan_platform: 'ios',
        billing_owner_user_id: 42,
      },
      {
        family_id: 11,
        name: 'Old Family',
        created_at: ts,
        role: 'member',
        alias: null,
        coin_balance: 0,
        status: 'inactive',
        joined_at: ts,
        plan_code: null,
        plan_status: null,
        current_period_end: null,
        plan_platform: null,
        billing_owner_user_id: null,
      },
    ]),
    // 3. family members (contaminated with email & firebase_uid to prove stripping)
    ok([
      {
        family_id: 10,
        user_id: 42,
        alias: 'Mom',
        display_name: 'Alice',
        email: 'alice@example.com',
        firebase_uid: 'fb_uid_42',
      },
      {
        family_id: 10,
        user_id: 43,
        alias: null,
        display_name: 'Bob',
        email: 'bob-secret@example.com',
        firebase_uid: 'fb_uid_other_secret',
      },
    ]),
    // 4. care recipients (actors with user_id IS NULL)
    ok([
      {
        id: 100,
        family_id: 10,
        name: 'Grandma',
        actor_type: 'elder',
        care_time: 'full_time',
        avatar_url: actorAvatar,
        created_at: ts,
      },
    ]),
    // 5. activities (contaminated with client_ref to prove omission)
    ok([
      {
        id: 500,
        family_id: 10,
        created_by: 42,
        assigned_to: 42,
        title: 'Cook dinner',
        category: 'care',
        type: 'household',
        description: 'Pasta',
        starts_at: ts,
        ends_at: new Date('2026-05-01T11:00:00.000Z'),
        duration_minutes: 60,
        coin_value: 20,
        status: 'completed',
        is_template: false,
        is_recurrent: false,
        approved_by: 43,
        approved_at: ts,
        bounty_amount: 5,
        bounty_offered_by: 43,
        running_since: null,
        client_ref: 'should-never-appear',
        personal_time_request_id: null,
        counterpart_activity_id: null,
        created_at: ts,
      },
    ]),
    // 6. personal_time_requests
    ok([
      {
        id: 600,
        family_id: 10,
        requester_id: 42,
        requested_of: 43,
        parent_request_id: null,
        title: 'Run',
        type: 'sport',
        description: null,
        starts_at: ts,
        ends_at: new Date('2026-05-01T11:00:00.000Z'),
        coverage_needed: true,
        baseline_coins: 10,
        sweetener_coins: 5,
        escrowed_coins: 5,
        recurrence: null,
        recurrence_until: null,
        status: 'accepted',
        responded_by: 43,
        responded_at: ts,
        expires_at: ts,
        created_at: ts,
      },
    ]),
    // 7. absences
    ok([
      {
        id: 700,
        family_id: 10,
        title: 'Work trip',
        start_time: ts,
        end_time: new Date('2026-05-03T10:00:00.000Z'),
        created_at: ts,
      },
    ]),
    // 8. coin_ledger
    ok([
      {
        id: 800,
        family_id: 10,
        activity_id: 500,
        amount: 20,
        reason: 'activity_completed',
        created_at: ts,
      },
    ]),
    // 9. marketplace_rewards
    ok([
      {
        id: 'rew-1',
        family_id: 10,
        title: 'Movie night',
        description: 'Pick the film',
        cost: 50,
        max_uses: null,
        valid_from: null,
        valid_until: null,
        status: 'active',
        created_at: ts,
        updated_at: ts,
      },
    ]),
    // 10. reward_redemptions
    ok([
      {
        id: 'red-1',
        family_id: 10,
        reward_id: 'rew-1',
        reward_title: 'Movie night',
        redeemed_at: ts,
      },
    ]),
    // 11. invitationsSent
    ok([
      {
        family_id: 10,
        email: 'invited@example.com',
        name: 'Carol',
        role: 'caregiver',
        status: 'pending',
        created_at: ts,
      },
    ]),
    // 12. invitationsReceived
    ok([
      {
        family_id: 11,
        email: 'alice@example.com',
        name: 'Alice',
        role: 'member',
        status: 'accepted',
        created_at: ts,
      },
    ]),
    // 13. invite_links (contaminated with secret id to prove omission)
    ok([
      {
        id: 'secret-uuid-link-token',
        family_id: 10,
        max_uses: 5,
        uses: 1,
        expires_at: null,
        revoked: false,
        created_at: ts,
      },
    ]),
    // 14. family_deletion_requests
    ok([
      {
        id: 900,
        family_id: 11,
        status: 'rejected',
        created_at: ts,
      },
    ]),
    // 15. family_deletion_approvals
    ok([
      {
        id: 901,
        request_id: 900,
        status: 'approved',
        responded_at: ts,
      },
    ]),
    // 16. login_history
    ok([
      {
        login_at: ts,
        logout_at: null,
        ip_address: '198.51.100.1',
        user_agent: 'CareCoins/1.0',
      },
    ]),
    // 17. fcm_tokens
    ok([
      {
        created_at: ts,
        token: 'super-secret-full-fcm-device-token-xyz987',
      },
    ]),
    // 18. notification_preferences
    ok(notifPref ? [notifPref] : []),
    // 19. device_keys (contaminated with key_hash to prove omission)
    ok([
      {
        label: 'iPhone',
        family_id: 10,
        key_hash: 'sha256-super-secret-key-hash',
        created_at: ts,
        last_used_at: ts,
        revoked_at: null,
      },
    ]),
    // 20. onboarding_events
    ok([
      {
        event: 'tour_completed',
        detail: { screen: 'daily' },
        created_at: ts,
      },
    ]),
    // 21. billing_events
    ok([
      {
        provider: 'revenuecat',
        event_type: 'INITIAL_PURCHASE',
        created_at: ts,
        payload: { app_user_id: '42', type: 'INITIAL_PURCHASE' },
      },
    ]),
    // 22. admin_audit_log
    ok([]),
  ];
}

describe('exportService.buildUserExport', () => {
  test('returns exact top-level key order, shape, and strips all forbidden secrets', async () => {
    const client = mockClient(
      makeFullResponses({
        notifPref: {
          activity_assigned: true,
          activity_validated: false,
          activity_completed: true,
          bounty_offered: true,
          family_events: true,
          coverage_requests: false,
        },
      })
    );
    const now = new Date('2026-12-20T12:00:00.000Z');
    const result = await buildUserExport(client, 42, { now });

    assert.deepEqual(Object.keys(result), EXPECTED_TOP_LEVEL_KEYS);
    assert.equal(result.format, 'carecoins-export');
    assert.equal(result.version, 1);
    assert.equal(result.generatedAt, '2026-12-20T12:00:00.000Z');
    assert.ok(result.about.includes('Privacy Policy'));

    // Account shape
    assert.deepEqual(Object.keys(result.account), [
      'id',
      'email',
      'displayName',
      'language',
      'timeZone',
      'createdAt',
      'platformRole',
      'signInId',
      'photo',
    ]);
    assert.equal(result.account.signInId, 'fb_uid_42');
    assert.equal(result.account.photo, null);

    // Families include active and inactive memberships
    assert.equal(result.families.length, 2);
    assert.equal(result.families[0].yourMembership.status, 'active');
    assert.equal(result.families[0].plan.youAreBillingOwner, true);
    assert.equal(result.families[1].yourMembership.status, 'inactive');
    assert.equal(result.families[1].plan, null);

    // Members carry ONLY { userId, name } — never email or firebase_uid
    assert.deepEqual(result.families[0].members, [
      { userId: 42, name: 'Mom' },
      { userId: 43, name: 'Bob' },
    ]);
    for (const member of result.families[0].members) {
      assert.deepEqual(Object.keys(member), ['userId', 'name']);
      assert.equal('email' in member, false);
      assert.equal('firebaseUid' in member, false);
    }

    // Activities omit client_ref
    assert.equal(result.activities.length, 1);
    assert.equal('clientRef' in result.activities[0], false);
    assert.equal('client_ref' in result.activities[0], false);

    // Invite links omit id
    assert.equal(result.inviteLinksCreated.length, 1);
    assert.equal('id' in result.inviteLinksCreated[0], false);
    assert.deepEqual(Object.keys(result.inviteLinksCreated[0]), [
      'familyId',
      'maxUses',
      'uses',
      'expiresAt',
      'revoked',
      'createdAt',
    ]);

    // Connected devices omit keyHash / key_hash
    assert.equal(result.connectedDevices.length, 1);
    assert.equal('keyHash' in result.connectedDevices[0], false);
    assert.equal('key_hash' in result.connectedDevices[0], false);
    assert.deepEqual(Object.keys(result.connectedDevices[0]), [
      'label',
      'familyId',
      'createdAt',
      'lastUsedAt',
      'revokedAt',
    ]);

    // Push devices reduce token to last 6 characters only
    assert.equal(result.pushDevices.length, 1);
    assert.deepEqual(result.pushDevices[0], {
      createdAt: '2026-05-01T10:00:00.000Z',
      tokenEnding: 'xyz987',
    });

    // Notification preferences mapped to camelCase
    assert.deepEqual(result.notificationPreferences, {
      activityAssigned: true,
      activityValidated: false,
      activityCompleted: true,
      bountyOffered: true,
      familyEvents: true,
      coverageRequests: false,
    });

    // Family deletion requests has both arrays
    assert.equal(result.familyDeletionRequests.requests.length, 1);
    assert.equal(result.familyDeletionRequests.approvals.length, 1);

    // Redemptions include rewardTitle
    assert.equal(result.redemptions[0].rewardTitle, 'Movie night');

    // Serialized output must never contain forbidden secrets
    const serialized = JSON.stringify(result);
    assert.equal(serialized.includes('bob-secret@example.com'), false);
    assert.equal(serialized.includes('fb_uid_other_secret'), false);
    assert.equal(serialized.includes('secret-uuid-link-token'), false);
    assert.equal(serialized.includes('sha256-super-secret-key-hash'), false);
    assert.equal(serialized.includes('super-secret-full-fcm-device-token'), false);
    assert.equal(serialized.includes('should-never-appear'), false);
  });

  test('reads existing photos from disk with contentType and base64, and marks missing photos', async () => {
    const tmpUploads = fs.mkdtempSync(path.join(os.tmpdir(), 'carecoins-export-test-'));
    try {
      const userDir = path.join(tmpUploads, 'users', 'fb_uid_42');
      fs.mkdirSync(userDir, { recursive: true });
      const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      fs.writeFileSync(path.join(userDir, 'avatar.png'), pngBytes);

      const client = mockClient(
        makeFullResponses({
          userAvatar: '/uploads/users/fb_uid_42/avatar.png',
          actorAvatar: '/uploads/families/10/actors/100/avatar.webp',
        })
      );

      const result = await buildUserExport(client, 42, { uploadsDir: tmpUploads });

      assert.deepEqual(result.account.photo, {
        fileName: 'avatar.png',
        contentType: 'image/png',
        base64: pngBytes.toString('base64'),
      });
      assert.deepEqual(result.families[0].careRecipients[0].photo, {
        fileName: 'avatar.webp',
        missing: true,
      });
    } finally {
      fs.rmSync(tmpUploads, { recursive: true, force: true });
    }
  });

  test('refuses path traversal avatar_url (/uploads/../../etc/passwd) and never reads outside uploadsDir', async () => {
    const tmpUploads = fs.mkdtempSync(path.join(os.tmpdir(), 'carecoins-export-test-'));
    try {
      const client = mockClient(
        makeFullResponses({
          userAvatar: '/uploads/../../etc/passwd',
          actorAvatar: '/uploads/../../../etc/hosts',
        })
      );

      const result = await buildUserExport(client, 42, { uploadsDir: tmpUploads });

      assert.equal(result.account.photo, null);
      assert.equal(result.families[0].careRecipients[0].photo, null);
    } finally {
      fs.rmSync(tmpUploads, { recursive: true, force: true });
    }
  });

  test('every query in exportService is strictly read-only (no INSERT, UPDATE or DELETE)', async () => {
    const client = mockClient(makeFullResponses());
    await buildUserExport(client, 42);

    assert.ok(client._calls.length > 0);
    for (const call of client._calls) {
      assert.doesNotMatch(
        call.sql,
        /\b(INSERT|UPDATE|DELETE)\b/i,
        `Query must be read-only: ${call.sql}`
      );
      assert.match(call.sql, /^SELECT\b/i, `Expected SELECT query: ${call.sql}`);
    }

    // Also verify the source file itself contains no write SQL keywords
    const source = fs.readFileSync(
      path.resolve(__dirname, '../src/services/exportService.js'),
      'utf8'
    );
    assert.doesNotMatch(source, /\b(INSERT|UPDATE|DELETE)\b/i);
  });
});
