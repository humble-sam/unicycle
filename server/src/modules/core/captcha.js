/**
 * Optional CAPTCHA / bot protection for signup. Off unless CAPTCHA_PROVIDER (turnstile | hcaptcha),
 * CAPTCHA_SITE_KEY and CAPTCHA_SECRET are set. When on, the signup form must send `captchaToken`.
 */
const VERIFY_URLS = {
  turnstile: 'https://challenges.cloudflare.com/turnstile/v0/siteverify',
  hcaptcha: 'https://api.hcaptcha.com/siteverify',
};

function isConfigured() {
  const p = process.env.CAPTCHA_PROVIDER;
  return Boolean(VERIFY_URLS[p] && process.env.CAPTCHA_SITE_KEY && process.env.CAPTCHA_SECRET);
}

async function verify(token, ip) {
  if (!isConfigured()) return true;
  if (!token || typeof token !== 'string') return false;
  try {
    const body = new URLSearchParams({ secret: process.env.CAPTCHA_SECRET, response: token });
    if (ip) body.set('remoteip', ip);
    const res = await fetch(VERIFY_URLS[process.env.CAPTCHA_PROVIDER], { method: 'POST', body, signal: AbortSignal.timeout(5000) });
    const data = await res.json();
    return Boolean(data.success);
  } catch {
    return false;
  }
}

// Express middleware for routes that need bot protection.
const requireCaptcha = async (req, res, next) => {
  if (!isConfigured()) return next();
  if (await verify(req.body && req.body.captchaToken, req.ip)) return next();
  res.status(400).json({ error: 'Please complete the verification challenge', code: 'captcha_failed' });
};

module.exports = { isConfigured, verify, requireCaptcha };
