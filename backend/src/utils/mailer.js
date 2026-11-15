import { Resend } from 'resend';
import { render } from '../i18n/messages.js';

// Lazy: the Resend constructor throws without an API key, and keyless
// environments (tests, local dev) must still be able to import this module
// and hit the mock path below.
let resend;
const getResend = () => (resend ??= new Resend(process.env.RESEND_API_KEY));
const FROM = process.env.EMAIL_FROM || 'CareCoins <noreply@mycarecoins.app>';
const APP_URL = process.env.APP_URL || 'https://mycarecoins.app';

export function escapeHtml(str) {
  if (typeof str !== 'string') return str == null ? '' : String(str);
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatInvitationEmail({ toEmail, toName, inviterName, familyName, language }) {
  const lang = language || 'en';
  // Subject is plain text: render from unescaped values
  const subject = render('emailInviteSubject', lang, { familyName }).body;

  // HTML parameters must be escaped
  const safeInviter = escapeHtml(inviterName);
  const safeFamily = escapeHtml(familyName);
  const safeToName = toName ? escapeHtml(toName) : '';
  const safeToEmail = escapeHtml(toEmail);

  const heading = render('emailInviteBody', lang, { inviterName: safeInviter, familyName: safeFamily }).title;
  const bodyText = render('emailInviteBody', lang, { inviterName: safeInviter, familyName: safeFamily }).body;
  const greeting = toName
    ? render('emailInviteGreetingNamed', lang, { toName: safeToName }).body
    : render('emailInviteGreetingGeneric', lang).body;
  const button = render('emailInviteButton', lang).body;
  const footer = render('emailInviteFooter', lang, { toEmail: safeToEmail }).body;

  const html = `
<!DOCTYPE html>
<html>
<body style="font-family: sans-serif; background: #f8fafc; margin: 0; padding: 32px;">
  <div style="max-width: 480px; margin: 0 auto; background: #fff; border-radius: 12px; padding: 36px; box-shadow: 0 1px 4px rgba(0,0,0,0.08);">
    <h2 style="margin: 0 0 8px; color: #1e293b;">${heading}</h2>
    <p style="color: #475569; margin: 0 0 24px;">${greeting}<br><br>
      ${bodyText}
    </p>
    <a href="${APP_URL}" style="display: inline-block; background: #6366f1; color: #fff; text-decoration: none; border-radius: 8px; padding: 12px 28px; font-weight: 600; font-size: 0.95rem;">
      ${button}
    </a>
    <p style="color: #94a3b8; font-size: 0.8rem; margin: 28px 0 0;">
      ${footer}
    </p>
  </div>
</body>
</html>`;

  return { subject, html };
}

export async function sendInvitationEmail({ toEmail, toName, inviterName, familyName, language }) {
  if (typeof sendInvitationEmail._interceptor === 'function') {
    sendInvitationEmail._interceptor({ toEmail, toName, inviterName, familyName, language });
  }

  if (!process.env.RESEND_API_KEY) {
    console.log(`[MOCK EMAIL] Invitation to ${toEmail} for family "${familyName}" by ${inviterName}`);
    return;
  }

  const { subject, html } = formatInvitationEmail({ toEmail, toName, inviterName, familyName, language });

  await getResend().emails.send({
    from: FROM,
    to: toEmail,
    subject,
    html,
  });
}
