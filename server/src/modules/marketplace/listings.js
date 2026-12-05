/**
 * Marketplace listing helpers (round 3): flats / rooms / PG fields, soft delete, mark sold / rented.
 *
 * Flats are ordinary listings with category 'flats' plus extra columns on `products` (migration 011) — there is no
 * second listings system. `price` is the monthly rent in ₹ for flats.
 */
const db = require('../../config/database');
const { cleanText } = require('../moderation/filter');

const FLATS = 'flats';
const FLAT_TYPES = ['flat', 'room', 'pg'];
const FURNISHING = ['unfurnished', 'semi', 'fully'];
const TENANTS = ['any', 'boys', 'girls', 'family'];
const AMENITIES = ['wifi', 'ac', 'parking', 'power-backup', 'laundry', 'meals', 'kitchen', 'attached-bathroom',
  'geyser', 'security', 'lift', 'housekeeping', 'water-purifier', 'tv', 'fridge', 'gym'];

const isFlat = (category) => category === FLATS;

/**
 * Validates and normalizes flat fields from a request body. Returns { values } (column → value) or { error }.
 * Non-flat listings get all flat columns set to NULL.
 */
function flatFields(body, category) {
  const empty = {
    flat_type: null, deposit: null, furnishing: null, bedrooms: null, bathrooms: null, locality: null,
    available_from: null, preferred_tenant: null, amenities: null,
  };
  if (!isFlat(category)) return { values: empty };
  const b = body || {};
  if (!FLAT_TYPES.includes(b.flatType)) return { error: 'Choose flat, room or PG' };
  const rent = Number(b.price);
  if (!Number.isInteger(rent) || rent <= 0 || rent > 1000000) return { error: 'Enter the monthly rent in ₹ (more than 0)' };
  const int = (v, min, max) => {
    if (v === undefined || v === null || v === '') return null;
    const n = Number(v);
    return Number.isInteger(n) && n >= min && n <= max ? n : NaN;
  };
  const deposit = int(b.deposit, 0, 10000000);
  if (Number.isNaN(deposit)) return { error: 'Deposit must be a whole number of rupees' };
  if (!FURNISHING.includes(b.furnishing)) return { error: 'Choose how furnished it is' };
  const bedrooms = int(b.bedrooms, 0, 20);
  const bathrooms = int(b.bathrooms, 0, 20);
  if (Number.isNaN(bedrooms) || Number.isNaN(bathrooms)) return { error: 'Bedrooms and bathrooms must be 0–20' };
  const locality = cleanText(b.locality, 120);
  if (!locality || locality.length < 2) return { error: 'Enter the locality / area' };
  let available = null;
  if (b.availableFrom) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.availableFrom))) return { error: 'Available-from must be a date' };
    const d = new Date(`${b.availableFrom}T00:00:00Z`);
    const y = d.getUTCFullYear();
    if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== b.availableFrom || y < 2020 || y > new Date().getUTCFullYear() + 2) {
      return { error: 'Available-from must be a valid date' };
    }
    available = b.availableFrom;
  }
  const tenant = b.preferredTenant || 'any';
  if (!TENANTS.includes(tenant)) return { error: 'Choose a preferred tenant' };
  let amenities = Array.isArray(b.amenities) ? b.amenities : typeof b.amenities === 'string' && b.amenities ? b.amenities.split(',') : [];
  amenities = [...new Set(amenities.map((a) => String(a).trim().toLowerCase()))];
  if (amenities.some((a) => !AMENITIES.includes(a))) return { error: 'Unknown amenity' };
  return {
    values: {
      flat_type: b.flatType, deposit, furnishing: b.furnishing, bedrooms, bathrooms, locality,
      available_from: available, preferred_tenant: tenant, amenities: amenities.length ? JSON.stringify(amenities) : null,
    },
  };
}

/** DATE columns arrive as local-midnight Date objects (mysql2): format with local getters, never toISOString(). */
function ymd(d) {
  if (!(d instanceof Date)) return String(d).slice(0, 10);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function serializeFlat(p) {
  if (!isFlat(p.category)) return null;
  let amenities = [];
  try { amenities = p.amenities ? JSON.parse(p.amenities) : []; } catch { amenities = []; }
  const d = p.available_from;
  return {
    type: p.flat_type, rent: p.price, deposit: p.deposit, furnishing: p.furnishing, bedrooms: p.bedrooms, bathrooms: p.bathrooms,
    locality: p.locality, availableFrom: d ? ymd(d) : null,
    preferredTenant: p.preferred_tenant, amenities,
  };
}

const parseImages = (v) => {
  try { return (typeof v === 'string' ? JSON.parse(v || '[]') : v) || []; } catch { return []; }
};

/**
 * Soft delete in one transaction: flag + timestamp, remove from wishlists, hide its notifications, queue its images
 * for cleanup (storage abstraction, modules/jobs.storageCleanup). Open enquiries keep their messages; the listing chip
 * then shows "Listing no longer available". Idempotent: deleting a deleted listing is a no-op.
 * Returns { deleted: boolean, alreadyDeleted: boolean }.
 */
async function softDelete(productId, by = 'owner') {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[p]] = await conn.query('SELECT id, images, deleted_at FROM products WHERE id = ? FOR UPDATE', [productId]);
    if (!p) { await conn.rollback(); return { deleted: false, alreadyDeleted: false }; }
    if (p.deleted_at) { await conn.rollback(); return { deleted: false, alreadyDeleted: true }; }
    await conn.query('UPDATE products SET deleted_at = NOW(), deleted_by = ?, is_active = FALSE WHERE id = ?', [by, productId]);
    await conn.query('DELETE FROM wishlist WHERE product_id = ?', [productId]);
    await conn.query(`UPDATE notifications SET hidden_at = NOW() WHERE entity_type IN ('listing', 'product') AND entity_id = ? AND hidden_at IS NULL`, [productId]);
    for (const url of parseImages(p.images)) {
      const m = /^\/uploads\/(products\/[A-Za-z0-9._-]+)$/.exec(String(url));
      if (m) await conn.query(`INSERT INTO storage_cleanup_queue (provider, storage_key, reason) VALUES ('uploads', ?, 'listing_deleted')`, [m[1]]);
    }
    await conn.commit();
    return { deleted: true, alreadyDeleted: false };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

module.exports = { FLATS, FLAT_TYPES, FURNISHING, TENANTS, AMENITIES, isFlat, flatFields, serializeFlat, parseImages, softDelete };
