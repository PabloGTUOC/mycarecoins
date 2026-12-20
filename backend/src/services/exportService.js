import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_UPLOADS_DIR = path.resolve(__dirname, '../../uploads');

const EXT_CONTENT_TYPES = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

const ABOUT_TEXT =
  'This file is a portable export of the personal data CareCoins stores about your account ' +
  '(GDPR Articles 15 and 20). It covers your profile, family memberships, care recipients, ' +
  'activities, personal-time requests, absences, coin ledger, rewards, invitations, sign-in ' +
  'history, notification preferences, connected devices, onboarding events, billing events, ' +
  'and any platform admin actions. Details about other people are limited to their names. ' +
  'For questions or further privacy requests, please use the contact address in the CareCoins Privacy Policy.';

function toIso(value) {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

/**
 * Reads an avatar referenced by `/uploads/...` from under `uploadsDir`.
 * Refuses any path resolving outside `uploadsDir` (returning null).
 * Returns `{ fileName, missing: true }` when the file is absent on disk.
 */
async function readPhoto(avatarUrl, uploadsDir) {
  if (!avatarUrl || typeof avatarUrl !== 'string') {
    return null;
  }
  if (!avatarUrl.startsWith('/uploads/')) {
    return null;
  }

  const relativePath = avatarUrl.slice('/uploads/'.length);
  if (!relativePath || relativePath.includes('\0')) {
    return null;
  }

  const baseDir = path.resolve(uploadsDir);
  const resolved = path.resolve(baseDir, relativePath);
  const basePrefix = baseDir.endsWith(path.sep) ? baseDir : baseDir + path.sep;
  if (!resolved.startsWith(basePrefix)) {
    return null;
  }

  const fileName = path.basename(resolved);
  const ext = path.extname(resolved).toLowerCase();
  const contentType = EXT_CONTENT_TYPES[ext] || 'application/octet-stream';

  try {
    const realBase = await fs.promises.realpath(baseDir);
    const realTarget = await fs.promises.realpath(resolved);
    const realPrefix = realBase.endsWith(path.sep) ? realBase : realBase + path.sep;
    if (!realTarget.startsWith(realPrefix)) {
      return null;
    }
    const bytes = await fs.promises.readFile(realTarget);
    return {
      fileName,
      contentType,
      base64: bytes.toString('base64'),
    };
  } catch {
    return { fileName, missing: true };
  }
}

/**
 * Builds the full GDPR data export object for a user in a single read-only
 * database session. Every query is strictly read-only and scoped by userId
 * (not active memberships) so families the user left are still included.
 */
export async function buildUserExport(
  client,
  userId,
  { uploadsDir = DEFAULT_UPLOADS_DIR, now = new Date() } = {}
) {
  const generatedAtDate = now instanceof Date ? now : new Date(now);

  // 1. Account
  const { rows: userRows } = await client.query(
    `SELECT id, firebase_uid, email, display_name, avatar_url,
            platform_role, language, time_zone, created_at
     FROM users
     WHERE id = $1`,
    [userId]
  );
  if (userRows.length === 0) {
    return null;
  }
  const user = userRows[0];

  // 2. Families (every family_members row of the user, any status) + plan
  const { rows: familyRows } = await client.query(
    `SELECT fm.family_id, f.name, f.created_at,
            fm.role, fm.alias, fm.coin_balance, fm.status, fm.joined_at,
            fp.plan_code, fp.status AS plan_status, fp.current_period_end,
            fp.platform AS plan_platform, fp.billing_owner_user_id
     FROM family_members fm
     JOIN families f ON f.id = fm.family_id
     LEFT JOIN family_plans fp ON fp.family_id = fm.family_id
     WHERE fm.user_id = $1
     ORDER BY fm.joined_at ASC, fm.family_id ASC`,
    [userId]
  );

  // 3. Family members (names only — no emails, no firebase_uid)
  const { rows: memberRows } = await client.query(
    `SELECT fm.family_id, fm.user_id, fm.alias, u.display_name
     FROM family_members fm
     JOIN users u ON u.id = fm.user_id
     WHERE fm.family_id IN (SELECT family_id FROM family_members WHERE user_id = $1)
     ORDER BY fm.family_id ASC, fm.user_id ASC`,
    [userId]
  );

  // 4. Care recipients (actors with user_id IS NULL) in those families
  const { rows: careRecipientRows } = await client.query(
    `SELECT id, family_id, name, actor_type, care_time, avatar_url, created_at
     FROM actors
     WHERE user_id IS NULL
       AND family_id IN (SELECT family_id FROM family_members WHERE user_id = $1)
     ORDER BY family_id ASC, id ASC`,
    [userId]
  );

  // 5. Activities (all columns except client_ref)
  const { rows: activityRows } = await client.query(
    `SELECT id, family_id, created_by, assigned_to, title, category, type, description,
            starts_at, ends_at, duration_minutes, coin_value, status, is_template,
            is_recurrent, approved_by, approved_at, bounty_amount, bounty_offered_by,
            running_since, personal_time_request_id, counterpart_activity_id, created_at
     FROM activities
     WHERE created_by = $1 OR assigned_to = $1 OR approved_by = $1 OR bounty_offered_by = $1
     ORDER BY created_at ASC, id ASC`,
    [userId]
  );

  // 6. Personal time requests
  const { rows: personalTimeRows } = await client.query(
    `SELECT id, family_id, requester_id, requested_of, parent_request_id,
            title, type, description, starts_at, ends_at, coverage_needed,
            baseline_coins, sweetener_coins, escrowed_coins, recurrence,
            recurrence_until, status, responded_by, responded_at, expires_at, created_at
     FROM personal_time_requests
     WHERE requester_id = $1 OR requested_of = $1 OR responded_by = $1
     ORDER BY created_at ASC, id ASC`,
    [userId]
  );

  // 7. Absences
  const { rows: absenceRows } = await client.query(
    `SELECT id, family_id, title, start_time, end_time, created_at
     FROM absences
     WHERE user_id = $1
     ORDER BY start_time ASC, id ASC`,
    [userId]
  );

  // 8. Coin ledger
  const { rows: ledgerRows } = await client.query(
    `SELECT id, family_id, activity_id, amount, reason, created_at
     FROM coin_ledger
     WHERE user_id = $1
     ORDER BY created_at ASC, id ASC`,
    [userId]
  );

  // 9. Rewards created
  const { rows: rewardRows } = await client.query(
    `SELECT id, family_id, title, description, cost, max_uses,
            valid_from, valid_until, status, created_at, updated_at
     FROM marketplace_rewards
     WHERE creator_id = $1
     ORDER BY created_at ASC, id ASC`,
    [userId]
  );

  // 10. Redemptions (with reward title)
  const { rows: redemptionRows } = await client.query(
    `SELECT rr.id, rr.family_id, rr.reward_id, mr.title AS reward_title, rr.redeemed_at
     FROM reward_redemptions rr
     LEFT JOIN marketplace_rewards mr ON mr.id = rr.reward_id
     WHERE rr.user_id = $1
     ORDER BY rr.redeemed_at ASC, rr.id ASC`,
    [userId]
  );

  // 11. Invitations sent
  const { rows: invitationsSentRows } = await client.query(
    `SELECT family_id, email, name, role, status, created_at
     FROM family_invitations
     WHERE invited_by = $1
     ORDER BY created_at ASC, id ASC`,
    [userId]
  );

  // 12. Invitations received
  const { rows: invitationsReceivedRows } = await client.query(
    `SELECT family_id, email, name, role, status, created_at
     FROM family_invitations
     WHERE lower(email) = lower($1)
     ORDER BY created_at ASC, id ASC`,
    [user.email ?? null]
  );

  // 13. Invite links created (never include id — it is the link's secret)
  const { rows: inviteLinkRows } = await client.query(
    `SELECT family_id, max_uses, uses, expires_at, revoked, created_at
     FROM invite_links
     WHERE created_by = $1
     ORDER BY created_at ASC`,
    [userId]
  );

  // 14. Family deletion requests made by the user
  const { rows: deletionRequestRows } = await client.query(
    `SELECT id, family_id, status, created_at
     FROM family_deletion_requests
     WHERE requested_by = $1
     ORDER BY created_at ASC, id ASC`,
    [userId]
  );

  // 15. Family deletion approvals given by the user
  const { rows: deletionApprovalRows } = await client.query(
    `SELECT id, request_id, status, responded_at
     FROM family_deletion_approvals
     WHERE caregiver_id = $1
     ORDER BY id ASC`,
    [userId]
  );

  // 16. Login history
  const { rows: loginHistoryRows } = await client.query(
    `SELECT login_at, logout_at, ip_address, user_agent
     FROM login_history
     WHERE user_id = $1
     ORDER BY login_at ASC, id ASC`,
    [userId]
  );

  // 17. Push devices (last 6 characters of token only)
  const { rows: pushDeviceRows } = await client.query(
    `SELECT created_at, token
     FROM fcm_tokens
     WHERE user_id = $1
     ORDER BY created_at ASC, id ASC`,
    [userId]
  );

  // 18. Notification preferences
  const { rows: notifPrefRows } = await client.query(
    `SELECT activity_assigned, activity_validated, activity_completed,
            bounty_offered, family_events, coverage_requests
     FROM notification_preferences
     WHERE user_id = $1`,
    [userId]
  );

  // 19. Connected devices (never include key_hash)
  const { rows: connectedDeviceRows } = await client.query(
    `SELECT label, family_id, created_at, last_used_at, revoked_at
     FROM device_keys
     WHERE user_id = $1
     ORDER BY created_at ASC, id ASC`,
    [userId]
  );

  // 20. Onboarding events
  const { rows: onboardingEventRows } = await client.query(
    `SELECT event, detail, created_at
     FROM onboarding_events
     WHERE user_id = $1
     ORDER BY created_at ASC, id ASC`,
    [userId]
  );

  // 21. Billing events
  const { rows: billingEventRows } = await client.query(
    `SELECT provider, event_type, created_at, payload
     FROM billing_events
     WHERE payload->>'app_user_id' = $1::text
     ORDER BY created_at ASC, id ASC`,
    [String(userId)]
  );

  // 22. Admin actions
  const { rows: adminActionRows } = await client.query(
    `SELECT id, action, target_type, target_id, payload, created_at
     FROM admin_audit_log
     WHERE admin_id = $1
     ORDER BY created_at ASC, id ASC`,
    [userId]
  );

  // Group family members and care recipients by family_id
  const membersByFamily = new Map();
  for (const m of memberRows) {
    const key = String(m.family_id);
    if (!membersByFamily.has(key)) membersByFamily.set(key, []);
    membersByFamily.get(key).push({
      userId: m.user_id,
      name: m.alias != null && m.alias !== '' ? m.alias : (m.display_name ?? null),
    });
  }

  const careRecipientsByFamily = new Map();
  for (const a of careRecipientRows) {
    const key = String(a.family_id);
    if (!careRecipientsByFamily.has(key)) careRecipientsByFamily.set(key, []);
    careRecipientsByFamily.get(key).push({
      id: a.id,
      name: a.name ?? null,
      type: a.actor_type,
      careTime: a.care_time ?? null,
      createdAt: toIso(a.created_at),
      photo: await readPhoto(a.avatar_url, uploadsDir),
    });
  }

  const accountPhoto = await readPhoto(user.avatar_url, uploadsDir);

  const families = familyRows.map((f) => {
    const key = String(f.family_id);
    return {
      id: f.family_id,
      name: f.name,
      createdAt: toIso(f.created_at),
      yourMembership: {
        role: f.role,
        alias: f.alias ?? null,
        coinBalance: f.coin_balance,
        status: f.status,
        joinedAt: toIso(f.joined_at),
      },
      members: membersByFamily.get(key) || [],
      careRecipients: careRecipientsByFamily.get(key) || [],
      plan:
        f.plan_code != null
          ? {
              planCode: f.plan_code,
              status: f.plan_status,
              currentPeriodEnd: toIso(f.current_period_end),
              platform: f.plan_platform ?? null,
              youAreBillingOwner:
                f.billing_owner_user_id != null &&
                String(f.billing_owner_user_id) === String(userId),
            }
          : null,
    };
  });

  const notifPref = notifPrefRows[0]
    ? {
        activityAssigned: notifPrefRows[0].activity_assigned,
        activityValidated: notifPrefRows[0].activity_validated,
        activityCompleted: notifPrefRows[0].activity_completed,
        bountyOffered: notifPrefRows[0].bounty_offered,
        familyEvents: notifPrefRows[0].family_events,
        coverageRequests: notifPrefRows[0].coverage_requests,
      }
    : null;

  return {
    format: 'carecoins-export',
    version: 1,
    generatedAt: toIso(generatedAtDate),
    about: ABOUT_TEXT,
    account: {
      id: user.id,
      email: user.email ?? null,
      displayName: user.display_name ?? null,
      language: user.language ?? null,
      timeZone: user.time_zone ?? null,
      createdAt: toIso(user.created_at),
      platformRole: user.platform_role,
      signInId: user.firebase_uid,
      photo: accountPhoto,
    },
    families,
    activities: activityRows.map((a) => ({
      id: a.id,
      familyId: a.family_id,
      createdBy: a.created_by,
      assignedTo: a.assigned_to ?? null,
      title: a.title,
      category: a.category,
      type: a.type,
      description: a.description ?? null,
      startsAt: toIso(a.starts_at),
      endsAt: toIso(a.ends_at),
      durationMinutes: a.duration_minutes,
      coinValue: a.coin_value,
      status: a.status,
      isTemplate: a.is_template,
      isRecurrent: a.is_recurrent,
      approvedBy: a.approved_by ?? null,
      approvedAt: toIso(a.approved_at),
      bountyAmount: a.bounty_amount,
      bountyOfferedBy: a.bounty_offered_by ?? null,
      runningSince: toIso(a.running_since),
      personalTimeRequestId: a.personal_time_request_id ?? null,
      counterpartActivityId: a.counterpart_activity_id ?? null,
      createdAt: toIso(a.created_at),
    })),
    personalTime: personalTimeRows.map((p) => ({
      id: p.id,
      familyId: p.family_id,
      requesterId: p.requester_id,
      requestedOf: p.requested_of ?? null,
      parentRequestId: p.parent_request_id ?? null,
      title: p.title,
      type: p.type,
      description: p.description ?? null,
      startsAt: toIso(p.starts_at),
      endsAt: toIso(p.ends_at),
      coverageNeeded: p.coverage_needed,
      baselineCoins: p.baseline_coins,
      sweetenerCoins: p.sweetener_coins,
      escrowedCoins: p.escrowed_coins,
      recurrence: p.recurrence ?? null,
      recurrenceUntil: toIso(p.recurrence_until),
      status: p.status,
      respondedBy: p.responded_by ?? null,
      respondedAt: toIso(p.responded_at),
      expiresAt: toIso(p.expires_at),
      createdAt: toIso(p.created_at),
    })),
    absences: absenceRows.map((ab) => ({
      id: ab.id,
      familyId: ab.family_id,
      title: ab.title,
      startTime: toIso(ab.start_time),
      endTime: toIso(ab.end_time),
      createdAt: toIso(ab.created_at),
    })),
    coinLedger: ledgerRows.map((l) => ({
      id: l.id,
      familyId: l.family_id,
      activityId: l.activity_id ?? null,
      amount: l.amount,
      reason: l.reason,
      createdAt: toIso(l.created_at),
    })),
    rewardsCreated: rewardRows.map((r) => ({
      id: r.id,
      familyId: r.family_id,
      title: r.title,
      description: r.description ?? null,
      cost: r.cost,
      maxUses: r.max_uses ?? null,
      validFrom: toIso(r.valid_from),
      validUntil: toIso(r.valid_until),
      status: r.status,
      createdAt: toIso(r.created_at),
      updatedAt: toIso(r.updated_at),
    })),
    redemptions: redemptionRows.map((rd) => ({
      id: rd.id,
      familyId: rd.family_id,
      rewardId: rd.reward_id,
      rewardTitle: rd.reward_title ?? null,
      redeemedAt: toIso(rd.redeemed_at),
    })),
    invitationsSent: invitationsSentRows.map((i) => ({
      familyId: i.family_id,
      email: i.email,
      name: i.name ?? null,
      role: i.role,
      status: i.status,
      createdAt: toIso(i.created_at),
    })),
    invitationsReceived: invitationsReceivedRows.map((i) => ({
      familyId: i.family_id,
      email: i.email,
      name: i.name ?? null,
      role: i.role,
      status: i.status,
      createdAt: toIso(i.created_at),
    })),
    inviteLinksCreated: inviteLinkRows.map((il) => ({
      familyId: il.family_id,
      maxUses: il.max_uses ?? null,
      uses: il.uses,
      expiresAt: toIso(il.expires_at),
      revoked: il.revoked,
      createdAt: toIso(il.created_at),
    })),
    familyDeletionRequests: {
      requests: deletionRequestRows.map((r) => ({
        id: r.id,
        familyId: r.family_id,
        status: r.status,
        createdAt: toIso(r.created_at),
      })),
      approvals: deletionApprovalRows.map((a) => ({
        id: a.id,
        requestId: a.request_id,
        status: a.status,
        respondedAt: toIso(a.responded_at),
      })),
    },
    loginHistory: loginHistoryRows.map((lh) => ({
      loginAt: toIso(lh.login_at),
      logoutAt: toIso(lh.logout_at),
      ipAddress: lh.ip_address ?? null,
      userAgent: lh.user_agent ?? null,
    })),
    pushDevices: pushDeviceRows.map((pd) => ({
      createdAt: toIso(pd.created_at),
      tokenEnding: pd.token ? String(pd.token).slice(-6) : null,
    })),
    notificationPreferences: notifPref,
    connectedDevices: connectedDeviceRows.map((cd) => ({
      label: cd.label,
      familyId: cd.family_id,
      createdAt: toIso(cd.created_at),
      lastUsedAt: toIso(cd.last_used_at),
      revokedAt: toIso(cd.revoked_at),
    })),
    onboardingEvents: onboardingEventRows.map((oe) => ({
      event: oe.event,
      detail: oe.detail ?? null,
      createdAt: toIso(oe.created_at),
    })),
    billingEvents: billingEventRows.map((be) => ({
      provider: be.provider,
      eventType: be.event_type,
      createdAt: toIso(be.created_at),
      payload: be.payload,
    })),
    adminActions: adminActionRows.map((aa) => ({
      id: aa.id,
      action: aa.action,
      targetType: aa.target_type,
      targetId: aa.target_id ?? null,
      payload: aa.payload ?? null,
      createdAt: toIso(aa.created_at),
    })),
  };
}
