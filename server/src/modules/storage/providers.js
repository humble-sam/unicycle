/**
 * Storage providers behind one interface: put(key, buffer, mime), get(key) -> stream, remove(key), signedUrl(key).
 *  - local (default): files under STORAGE_LOCAL_DIR (default <app>/../storage/platform), outside the web root,
 *    so they are only reachable through the authorized /api/media/:id route.
 *  - s3: any S3-compatible service (AWS S3, Cloudflare R2). Enabled when STORAGE_PROVIDER=s3 and S3_* are set.
 */
const fs = require('fs');
const path = require('path');

function localDir() {
  return process.env.STORAGE_LOCAL_DIR
    || path.resolve(__dirname, '..', '..', '..', '..', '..', 'storage', 'platform');
}

const local = {
  name: 'local',
  async put(key, buffer) {
    const full = path.join(localDir(), key);
    await fs.promises.mkdir(path.dirname(full), { recursive: true });
    await fs.promises.writeFile(full, buffer, { flag: 'wx' });
  },
  get(key) {
    const full = path.join(localDir(), key);
    if (!full.startsWith(localDir())) throw new Error('bad key');
    return fs.createReadStream(full);
  },
  async remove(key) {
    await fs.promises.unlink(path.join(localDir(), key)).catch(() => {});
  },
  async signedUrl() {
    return null; // local files are always proxied
  },
};

let s3Client = null;
function s3() {
  if (s3Client) return s3Client;
  const { S3Client } = require('@aws-sdk/client-s3');
  s3Client = new S3Client({
    region: process.env.S3_REGION || 'auto',
    endpoint: process.env.S3_ENDPOINT || undefined,
    forcePathStyle: Boolean(process.env.S3_ENDPOINT),
    credentials: { accessKeyId: process.env.S3_ACCESS_KEY_ID, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY },
  });
  return s3Client;
}

const s3Provider = {
  name: 's3',
  async put(key, buffer, mime) {
    const { PutObjectCommand } = require('@aws-sdk/client-s3');
    await s3().send(new PutObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key, Body: buffer, ContentType: mime }));
  },
  async get(key) {
    const { GetObjectCommand } = require('@aws-sdk/client-s3');
    const out = await s3().send(new GetObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key }));
    return out.Body;
  },
  async remove(key) {
    const { DeleteObjectCommand } = require('@aws-sdk/client-s3');
    await s3().send(new DeleteObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key })).catch(() => {});
  },
  async signedUrl(key, seconds = 300) {
    const { GetObjectCommand } = require('@aws-sdk/client-s3');
    const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
    return getSignedUrl(s3(), new GetObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key }), { expiresIn: seconds });
  },
};

/**
 * Public marketplace uploads (<app>/uploads, served at /uploads/...). Only removal is needed here: listing images are
 * written by middleware/upload.js and removed through the cleanup queue after a listing is deleted.
 * Keys look like 'products/<file>'; anything that resolves outside the uploads directory is refused.
 */
function uploadsDir() {
  return process.env.UPLOADS_DIR || path.resolve(__dirname, '..', '..', '..', '..', 'uploads');
}
const uploads = {
  name: 'uploads',
  async put() { throw new Error('uploads provider is remove-only'); },
  get() { throw new Error('uploads provider is remove-only'); },
  async remove(key) {
    const base = uploadsDir();
    const full = path.resolve(base, String(key));
    if (!full.startsWith(base + path.sep) || !/^products\/[A-Za-z0-9._-]+$/.test(String(key))) throw new Error('bad key');
    await fs.promises.unlink(full).catch((err) => { if (err.code !== 'ENOENT') throw err; });
  },
  async signedUrl() { return null; },
};

function s3Configured() {
  const e = process.env;
  return e.STORAGE_PROVIDER === 's3' && e.S3_BUCKET && e.S3_ACCESS_KEY_ID && e.S3_SECRET_ACCESS_KEY;
}

const current = () => (s3Configured() ? s3Provider : local);
const byName = (name) => (name === 's3' ? s3Provider : name === 'uploads' ? uploads : local);

module.exports = { current, byName, localDir, uploadsDir, s3Configured };
