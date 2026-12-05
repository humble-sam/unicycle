/**
 * Image-safety provider adapter. Off unless IMAGE_SAFETY_PROVIDER is set.
 * Supported: 'sightengine' (SIGHTENGINE_USER, SIGHTENGINE_SECRET). Fails open with a log line if the
 * provider errors, so an outage never blocks all uploads; reports and moderation remain the backstop.
 */
function isConfigured() {
  const p = process.env.IMAGE_SAFETY_PROVIDER;
  if (p === 'sightengine') return Boolean(process.env.SIGHTENGINE_USER && process.env.SIGHTENGINE_SECRET);
  return false;
}

async function check(buffer, mime) {
  if (!isConfigured()) return { blocked: false, checked: false };
  try {
    const form = new FormData();
    form.append('media', new Blob([buffer], { type: mime }), 'upload');
    form.append('models', 'nudity-2.1,gore-2.0');
    form.append('api_user', process.env.SIGHTENGINE_USER);
    form.append('api_secret', process.env.SIGHTENGINE_SECRET);
    const res = await fetch('https://api.sightengine.com/1.0/check.json', { method: 'POST', body: form, signal: AbortSignal.timeout(8000) });
    const data = await res.json();
    const nudity = data.nudity || {};
    const unsafe = (nudity.sexual_activity || 0) > 0.6 || (nudity.sexual_display || 0) > 0.6 || ((data.gore || {}).prob || 0) > 0.7;
    return { blocked: unsafe, checked: true };
  } catch (err) {
    console.error('[image-safety] check failed (allowing upload):', err.message);
    return { blocked: false, checked: false };
  }
}

module.exports = { isConfigured, check };
