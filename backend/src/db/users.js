import crypto from 'node:crypto';

// Must match the SQL in accountService.deleteAccount:
// 'deleted:' || encode(sha256(convert_to(firebase_uid, 'UTF8')), 'hex')
export function deletedFirebaseUid(uid) {
  return 'deleted:' + crypto.createHash('sha256').update(uid, 'utf8').digest('hex');
}

export async function assertActiveMember(client, familyId, userId) {
  const { rowCount } = await client.query(
    `SELECT 1 FROM family_members WHERE family_id = $1 AND user_id = $2 AND status = 'active'`,
    [familyId, userId]
  );
  return rowCount > 0;
}

export async function upsertUserFromAuth(client, auth) {
  // Only store/match emails Firebase has verified; NULL skips ON CONFLICT (email) and keeps any existing email via COALESCE.
  const email = auth.emailVerified ? auth.email : null;

  // Update by firebase_uid first — handles returning users and email changes.
  const { rows: updated } = await client.query(
    `UPDATE users
     SET email        = COALESCE($2, email),
         display_name = COALESCE($3, display_name)
     WHERE firebase_uid = $1
     RETURNING id, firebase_uid, email, display_name, avatar_url, platform_role, language, time_zone, time_zone AS "timeZone"`,
    [auth.uid, email, auth.name]
  );
  if (updated.length) return updated[0];

  // New user — insert, handling the case where the email already exists
  // (e.g. an invited user signing up for the first time), while refusing to
  // recreate a deleted account whose Firebase ID token has not expired yet.
  const { rows } = await client.query(
    `INSERT INTO users (firebase_uid, email, display_name)
     SELECT $1, $2, $3
     WHERE NOT EXISTS (SELECT 1 FROM users WHERE firebase_uid = $4)
     ON CONFLICT (email)
     DO UPDATE SET firebase_uid  = EXCLUDED.firebase_uid,
                   display_name  = COALESCE(EXCLUDED.display_name, users.display_name)
     RETURNING id, firebase_uid, email, display_name, avatar_url, platform_role, language, time_zone, time_zone AS "timeZone"`,
    [auth.uid, email, auth.name, deletedFirebaseUid(auth.uid)]
  );
  if (!rows.length) {
    throw Object.assign(new Error('This account was deleted.'), { code: 'accountDeleted' });
  }
  return rows[0];
}
