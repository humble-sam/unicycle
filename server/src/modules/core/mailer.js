/**
 * Minimal SMTP mailer used only for college-email verification codes.
 * Disabled unless SMTP_HOST, SMTP_USER, SMTP_PASS and MAIL_FROM are set; callers must check isConfigured()
 * and tell the user plainly when email is unavailable.
 */
let transport = null;

function isConfigured() {
  const { SMTP_HOST, SMTP_USER, SMTP_PASS, MAIL_FROM } = process.env;
  return Boolean(SMTP_HOST && SMTP_USER && SMTP_PASS && MAIL_FROM);
}

function getTransport() {
  if (transport) return transport;
  const nodemailer = require('nodemailer');
  const port = parseInt(process.env.SMTP_PORT, 10) || 465;
  transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  return transport;
}

async function send({ to, subject, text }) {
  if (!isConfigured()) throw new Error('mail not configured');
  // Test hook: capture instead of sending.
  if (process.env.NODE_ENV === 'test') {
    module.exports.outbox.push({ to, subject, text });
    return;
  }
  await getTransport().sendMail({ from: process.env.MAIL_FROM, to, subject, text });
}

module.exports = { isConfigured, send, outbox: [] };
