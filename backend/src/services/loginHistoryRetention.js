/**
 * Sign-in history holds IP addresses and device descriptions, kept for account
 * security only. GDPR's storage limitation (Art. 5(1)(e)) means it cannot be
 * kept for ever, so rows older than LOGIN_HISTORY_DAYS are deleted. The privacy
 * policy (fluterFront/web/privacy*.html) states the same period; change both
 * together.
 */
export const LOGIN_HISTORY_DAYS = 90;

export async function pruneLoginHistory(db, days = LOGIN_HISTORY_DAYS) {
  const { rowCount } = await db.query(
    `DELETE FROM login_history WHERE login_at < NOW() - make_interval(days => $1)`,
    [days]
  );
  return rowCount;
}

export function startLoginHistoryPrune(db, { intervalMs = 6 * 60 * 60_000 } = {}) {
  const tick = () => pruneLoginHistory(db).catch((err) => {
    console.error('Sign-in history prune failed:', err);
  });
  tick();
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  return timer;
}
