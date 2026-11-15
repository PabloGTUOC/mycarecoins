export async function deleteAccount(client, userId) {
  await client.query(`
    DELETE FROM activities
    WHERE assigned_to = $1 AND starts_at > NOW()
  `, [userId]);

  await client.query(`
    UPDATE family_members
    SET status = 'inactive'
    WHERE user_id = $1
  `, [userId]);

  await client.query(`
    UPDATE users
    SET email = NULL,
        display_name = 'Deleted User',
        firebase_uid = 'deleted_' || id,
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
