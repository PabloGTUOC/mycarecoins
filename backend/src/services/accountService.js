export async function deleteAccount(client, userId) {
  await client.query(`
    DELETE FROM activities
    WHERE assigned_to = $1 AND starts_at > NOW()
  `, [userId]);

  await client.query(`
    DELETE FROM family_invitations
    WHERE lower(email) = (SELECT lower(email) FROM users WHERE id = $1)
  `, [userId]);

  await client.query(`
    UPDATE family_members
    SET status = 'inactive', alias = NULL
    WHERE user_id = $1
  `, [userId]);

  await client.query(`
    UPDATE actors
    SET name = 'Deleted User', avatar_url = NULL
    WHERE user_id = $1
  `, [userId]);

  // Must match deletedFirebaseUid(uid) in db/users.js: 'deleted:' + sha256hex(uid)
  await client.query(`
    UPDATE users
    SET email = NULL,
        display_name = 'Deleted User',
        firebase_uid = 'deleted:' || encode(sha256(convert_to(firebase_uid, 'UTF8')), 'hex'),
        is_deleted = true,
        avatar_url = NULL
    WHERE id = $1
  `, [userId]);

  await client.query(`
    DELETE FROM login_history
    WHERE user_id = $1
  `, [userId]);

  await client.query(`
    DELETE FROM fcm_tokens
    WHERE user_id = $1
  `, [userId]);

  await client.query(`
    DELETE FROM notification_preferences
    WHERE user_id = $1
  `, [userId]);

  await client.query(`
    DELETE FROM onboarding_events
    WHERE user_id = $1
  `, [userId]);

  await client.query(`
    DELETE FROM device_keys
    WHERE user_id = $1
  `, [userId]);

  return { success: true };
}
