/**
 * Family invitations hold recipient email addresses, kept only while the
 * invitation can reasonably be acted on. GDPR's storage limitation
 * (Art. 5(1)(e)) means they cannot be kept for ever, so rows older than
 * INVITATION_DAYS are deleted whether or not they were accepted. The privacy
 * policy (fluterFront/web/privacy*.html) states the same period; change both
 * together.
 */
export const INVITATION_DAYS = 30;

export async function pruneInvitations(db, days = INVITATION_DAYS) {
  const { rowCount } = await db.query(
    `DELETE FROM family_invitations WHERE created_at < NOW() - make_interval(days => $1)`,
    [days]
  );
  return rowCount;
}

export function startInvitationPrune(db, { intervalMs = 6 * 60 * 60_000 } = {}) {
  const tick = () => pruneInvitations(db).catch((err) => {
    console.error('Invitation prune failed:', err);
  });
  tick();
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  return timer;
}
