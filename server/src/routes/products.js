const express = require('express');
const router = express.Router();
const { v4: uuidv4 } = require('uuid');
const { body, query, validationResult } = require('express-validator');
const db = require('../config/database');
const { authenticateToken, optionalAuth } = require('../middleware/auth');
const { checkProductCreationEnabled, checkProductEditingEnabled } = require('../middleware/settings');
const { upload, processUploadedImages } = require('../middleware/upload');
const { sanitizeBody } = require('../middleware/sanitize');
const { canViewProduct, hasMarketplace, scopeSql, scopeParams, liveSql } = require('../modules/marketplace/scope');
const listings = require('../modules/marketplace/listings');

// Keyword to category mapping for better search
const searchKeywordMappings = {
  // Electronics logic refined - removed specific brands to prevent keyword poisoning
  'laptop': 'electronics',
  'laptops': 'electronics',
  'computer': 'electronics',
  'pc': 'electronics',
  'macbook': 'electronics',
  'phone': 'electronics',
  'mobile': 'electronics',
  // Removed brands (dell, hp, etc) to ensure search is irrelevant unless searching for "electronics" explicitly

  // Books & Stationary
  'book': 'books-stationary',
  'books': 'books-stationary',
  'textbook': 'books-stationary',
  'textbooks': 'books-stationary',
  'notebook': 'books-stationary',
  'notes': 'books-stationary',
  'pen': 'books-stationary',
  'pencil': 'books-stationary',
  'stationary': 'books-stationary',
  'stationery': 'books-stationary',
  'paper': 'books-stationary',
  'novel': 'books-stationary',
  'fiction': 'books-stationary',
  'study': 'books-stationary',
  'material': 'books-stationary',

  // Furniture
  'furniture': 'furniture',
  'chair': 'furniture',
  'desk': 'furniture',
  'table': 'furniture',
  'bed': 'furniture',
  'mattress': 'furniture',
  'shelf': 'furniture',
  'shelves': 'furniture',
  'cupboard': 'furniture',
  'wardrobe': 'furniture',
  'lamp': 'furniture',
  'fan': 'furniture',
  'mirror': 'furniture',

  // Kitchen Items
  'kitchen': 'kitchen-items',
  'utensil': 'kitchen-items',
  'utensils': 'kitchen-items',
  'cookware': 'kitchen-items',
  'pot': 'kitchen-items',
  'pan': 'kitchen-items',
  'plate': 'kitchen-items',
  'dishes': 'kitchen-items',
  'spoon': 'kitchen-items',
  'fork': 'kitchen-items',
  'knife': 'kitchen-items',
  'blender': 'kitchen-items',
  'mixer': 'kitchen-items',
  'microwave': 'kitchen-items',
  'kettle': 'kitchen-items',
  'induction': 'kitchen-items',
  'cooker': 'kitchen-items',
  'bottle': 'kitchen-items',

  // Vehicles
  'vehicle': 'vehicles',
  'vehicles': 'vehicles',
  'cycle': 'vehicles',
  'bicycle': 'vehicles',
  'bike': 'vehicles',
  'scooter': 'vehicles',
  'scooty': 'vehicles',
  'motorcycle': 'vehicles',
  'activa': 'vehicles',
  'honda': 'vehicles',
  'hero': 'vehicles',
  'tvs': 'vehicles',
  'car': 'vehicles',

  // Giveaways
  'free': 'giveaways',
  'giveaway': 'giveaways',
  'donate': 'giveaways',
  'donation': 'giveaways',

  // High-level categories
  'electronics': 'electronics',
  'gadget': 'electronics',
  'books': 'books-stationary',
  'study': 'books-stationary',
  'furniture': 'furniture',
  'room': 'flats',
  'flat': 'flats',
  'flats': 'flats',
  'pg': 'flats',
  'rent': 'flats',
  'kitchen': 'kitchen-items',
  'cooking': 'kitchen-items',
  'vehicle': 'vehicles',
  'cycle': 'vehicles'
};

// PATCH /api/products/:id/contact - Handle contact event (for analytics only, no auto-delist)
router.patch('/:id/contact', optionalAuth, async (req, res) => {
  try {
    const { id } = req.params;

    // Check if product exists
    const [products] = await db.query('SELECT user_id, is_active, is_flagged, college_id, city_id, visibility, deleted_at FROM products WHERE id = ?', [id]);

    if (products.length === 0 || !canViewProduct(req.user, products[0])) {
      return res.status(404).json({ error: 'Product not found' });
    }

    // Log the contact event for analytics (but don't delist - seller must confirm sale)
    await db.query(
      'INSERT INTO analytics_events (id, event_type, user_id, product_id, ip_address) VALUES (?, ?, ?, ?, ?)',
      [uuidv4(), 'product_contacted', req.user?.id || null, id, req.ip]
    );

    res.json({ success: true, message: 'Contact request logged' });
  } catch (err) {
    console.error('Contact product error:', err);
    res.status(500).json({ error: 'Failed to process contact request' });
  }
});

// ---- Scoped marketplace (round 2; round 3 adds flats, sold, soft delete, "Other" college users) ---------
// A buyer sees listings from their own college, plus city-visible listings from their own city (see
// modules/marketplace/scope.js). Filters always apply inside that scope. Out-of-scope listings are 404.

const CONDITIONS = ['like-new', 'good', 'well-used'];
const PRODUCT_SELECT = `p.*, pr.full_name AS seller_name, co.name AS college_name, ci.name AS city_name`;
const PRODUCT_JOINS = `LEFT JOIN profiles pr ON pr.user_id = p.user_id
  LEFT JOIN colleges co ON co.id = p.college_id LEFT JOIN cities ci ON ci.id = p.city_id`;

/** Public shape: no seller ids, emails or phone numbers. Contact happens through Unicycle DMs. */
function serializeProduct(p, viewer) {
  return {
    id: p.id, title: p.title, description: p.description, price: p.price, category: p.category, condition: p.condition,
    negotiable: Boolean(p.negotiable), images: listings.parseImages(p.images), is_active: Boolean(p.is_active), view_count: p.view_count,
    created_at: p.created_at, updated_at: p.updated_at, visibility: p.visibility || 'college',
    seller_name: p.seller_name || 'Student', seller_college: p.college_name || null, city: p.city_name || null,
    is_mine: Boolean(viewer && p.user_id === viewer.id),
    is_sold: Boolean(p.sold_at), sold_at: p.sold_at || null,
    flat: listings.serializeFlat(p),
  };
}

const listValidation = [
  query('category').optional().isString().isLength({ max: 60 }),
  query('search').optional().isString().isLength({ max: 100 }),
  query('minPrice').optional({ checkFalsy: true }).isInt({ min: 0 }),
  query('maxPrice').optional({ checkFalsy: true }).isInt({ min: 0 }),
  query('condition').optional().isString().isLength({ max: 40 }),
  query('sort').optional().isIn(['recent', 'price-low', 'price-high', 'popular']),
  query('scope').optional().isIn(['all', 'college', 'city']),
  query('mine').optional().isIn(['0', '1', 'true', 'false']),
  query('limit').optional().isInt({ min: 1, max: 60 }),
  query('offset').optional().isInt({ min: 0, max: 10000 }),
  // Flats filters (category=flats)
  query('flatType').optional().isString().isLength({ max: 30 }),
  query('furnishing').optional().isString().isLength({ max: 40 }),
  query('bedrooms').optional({ checkFalsy: true }).isInt({ min: 0, max: 20 }),
  query('locality').optional().isString().isLength({ max: 120 }),
  query('availableBy').optional({ checkFalsy: true }).isISO8601({ strict: true }),
];

const csvIn = (value, allowed) => String(value || '').split(',').map((s) => s.trim()).filter((s) => allowed.includes(s));

// GET /api/products - List products with filters (within scope)
router.get('/', optionalAuth, listValidation, async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ error: errors.array()[0].msg });
    const { category, search, minPrice, maxPrice, condition, sort = 'recent', scope = 'all' } = req.query;
    const limit = parseInt(req.query.limit || '20', 10);
    const offset = parseInt(req.query.offset || '0', 10);
    const mine = req.query.mine === '1' || req.query.mine === 'true';

    const where = [];
    const params = [];
    if (mine) {
      if (!req.user) return res.status(401).json({ error: 'Please sign in to see your listings' });
      // My listings: active, hidden and sold (labelled); deleted ones are gone.
      where.push('p.user_id = ?', 'p.deleted_at IS NULL');
      params.push(req.user.id);
    } else {
      // Guests see no listings; "Other city" users have no marketplace yet (scope is college/city based).
      if (!req.user) return res.json({ products: [], total: 0, limit, offset, requiresCollege: true });
      if (!hasMarketplace(req.user)) return res.json({ products: [], total: 0, limit, offset, marketplaceUnavailable: true });
      where.push(liveSql('p'), scopeSql('p', scope));
      params.push(...scopeParams(req.user, scope));
    }
    if (category) { where.push('p.category = ?'); params.push(category); }
    if (minPrice !== undefined && minPrice !== '') { where.push('p.price >= ?'); params.push(parseInt(minPrice, 10)); }
    if (maxPrice !== undefined && maxPrice !== '') { where.push('p.price <= ?'); params.push(parseInt(maxPrice, 10)); }
    if (condition) {
      const list = csvIn(condition, CONDITIONS);
      if (list.length) { where.push('p.`condition` IN (?)'); params.push(list); }
    }
    if (category === listings.FLATS) {
      const types = csvIn(req.query.flatType, listings.FLAT_TYPES);
      if (types.length) { where.push('p.flat_type IN (?)'); params.push(types); }
      const furn = csvIn(req.query.furnishing, listings.FURNISHING);
      if (furn.length) { where.push('p.furnishing IN (?)'); params.push(furn); }
      if (req.query.bedrooms) { where.push('p.bedrooms >= ?'); params.push(parseInt(req.query.bedrooms, 10)); }
      if (req.query.locality && req.query.locality.trim()) { where.push('p.locality LIKE ?'); params.push(`%${req.query.locality.trim().replace(/[%_]/g, '')}%`); }
      if (req.query.availableBy) { where.push('(p.available_from IS NULL OR p.available_from <= ?)'); params.push(req.query.availableBy.slice(0, 10)); }
    }
    if (search && search.trim()) {
      const lowerSearch = search.trim().toLowerCase();
      const searchTerm = `%${search.trim().replace(/[%_]/g, '')}%`;
      const fuzzySearchTerm = `%${search.trim().replace(/\s+/g, '').replace(/[%_]/g, '')}%`;
      let clause = '(p.title LIKE ? OR p.description LIKE ? OR REPLACE(p.title, " ", "") LIKE ? OR p.locality LIKE ?';
      const sp = [searchTerm, searchTerm, fuzzySearchTerm, searchTerm];
      if (searchKeywordMappings[lowerSearch]) { clause += ' OR p.category = ?'; sp.push(searchKeywordMappings[lowerSearch]); }
      where.push(`${clause})`);
      params.push(...sp);
    }
    const orderBy = { 'price-low': 'p.price ASC, p.created_at DESC', 'price-high': 'p.price DESC, p.created_at DESC', popular: 'p.view_count DESC, p.created_at DESC' }[sort]
      || (mine ? '(p.sold_at IS NOT NULL), p.created_at DESC' : 'p.created_at DESC');
    const whereSql = where.join(' AND ');
    const [products] = await db.query(
      `SELECT ${PRODUCT_SELECT} FROM products p ${PRODUCT_JOINS} WHERE ${whereSql} ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );
    const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total FROM products p WHERE ${whereSql}`, params);
    res.json({ products: products.map((p) => serializeProduct(p, req.user)), total: Number(total), limit, offset });
  } catch (err) {
    console.error('Get products error:', err);
    res.status(500).json({ error: 'Failed to fetch products' });
  }
});

// GET /api/products/:id - Get single product (404 when out of scope or deleted)
router.get('/:id', optionalAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const [products] = await db.query(`SELECT ${PRODUCT_SELECT} FROM products p ${PRODUCT_JOINS} WHERE p.id = ?`, [id]);
    const product = products[0];
    if (!product || !canViewProduct(req.user, product)) return res.status(404).json({ error: 'Product not found' });

    if (!req.user || req.user.id !== product.user_id) {
      await db.query('UPDATE products SET view_count = view_count + 1 WHERE id = ?', [id]);
      await db.query(
        'INSERT INTO analytics_events (id, event_type, user_id, product_id, ip_address) VALUES (?, ?, ?, ?, ?)',
        [uuidv4(), 'product_view', req.user?.id || null, id, req.ip]
      );
    }
    res.json(serializeProduct(product, req.user));
  } catch (err) {
    console.error('Get product error:', err);
    res.status(500).json({ error: 'Failed to fetch product' });
  }
});

const IMAGE_URL_RE = /^\/uploads\/products\/[A-Za-z0-9._-]+$/;
const visibilityValidation = body('visibility').optional().isIn(['college', 'city']);
// Flats have no item condition; the column is NOT NULL, so they store 'good' and the UI never shows it.
const conditionFor = (category, condition) => (listings.isFlat(category) ? 'good' : condition);

function cleanImages(images) {
  if (!Array.isArray(images)) return [];
  return images.filter((u) => typeof u === 'string' && IMAGE_URL_RE.test(u)).slice(0, 5);
}

/** Visibility: college users choose (college|city; flats default to city); users without a college are city-only. */
function visibilityFor(user, requested, category, fallback = null) {
  if (!user.collegeId) return 'city';
  if (requested === 'city' || requested === 'college') return requested;
  if (fallback) return fallback;
  return listings.isFlat(category) ? 'city' : 'college';
}

const productBodyValidation = [
  body('title').trim().notEmpty().withMessage('Add a title').isLength({ max: 255 }),
  body('description').optional({ nullable: true }).isString().isLength({ max: 5000 }),
  body('price').isInt({ min: 0, max: 10000000 }).withMessage('Enter a price in whole rupees'),
  body('category').trim().notEmpty().withMessage('Choose a category').isLength({ max: 60 }),
  body('condition').custom((v, { req }) => listings.isFlat(req.body.category) || CONDITIONS.includes(v)).withMessage('Choose a condition'),
  body('negotiable').optional().isBoolean(),
];

// POST /api/products - Create product (scoped to the seller's college/city; visibility college|city)
router.post('/', authenticateToken, checkProductCreationEnabled, sanitizeBody, productBodyValidation, visibilityValidation, async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ error: errors.array()[0].msg });
    if (!req.user.cityId) {
      return res.status(403).json({ error: 'The marketplace is not available in your city yet', code: 'marketplace_unavailable' });
    }
    const { title, description, price, category, condition, negotiable, images } = req.body;
    const flat = listings.flatFields(req.body, category);
    if (flat.error) return res.status(400).json({ error: flat.error });
    const visibility = visibilityFor(req.user, req.body.visibility, category);
    const productId = uuidv4();
    const [[col]] = req.user.collegeId ? await db.query('SELECT name FROM colleges WHERE id = ?', [req.user.collegeId]) : [[null]];
    const f = flat.values;

    await db.query(`
      INSERT INTO products (id, user_id, title, description, price, category, \`condition\`, negotiable, images, college, college_id, city_id, visibility,
        flat_type, deposit, furnishing, bedrooms, bathrooms, locality, available_from, preferred_tenant, amenities)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      productId, req.user.id, title, description || null, price, category, conditionFor(category, condition), negotiable || false,
      JSON.stringify(cleanImages(images)), col ? col.name : null, req.user.collegeId || null, req.user.cityId, visibility,
      f.flat_type, f.deposit, f.furnishing, f.bedrooms, f.bathrooms, f.locality, f.available_from, f.preferred_tenant, f.amenities,
    ]);

    const [products] = await db.query(`SELECT ${PRODUCT_SELECT} FROM products p ${PRODUCT_JOINS} WHERE p.id = ?`, [productId]);
    res.status(201).json(serializeProduct(products[0], req.user));
  } catch (err) {
    console.error('Create product error:', err);
    res.status(500).json({ error: 'Failed to create product' });
  }
});

/** Loads a listing for an owner action: 404 if missing/deleted, 403 if it is someone else's. */
async function loadOwned(id, user) {
  const [[p]] = await db.query('SELECT * FROM products WHERE id = ?', [id]);
  if (!p || p.deleted_at) return { status: 404, error: 'Product not found' };
  if (p.user_id !== user.id) return { status: 403, error: 'Only the person who listed this can change it' };
  return { product: p };
}

// PUT /api/products/:id - Update product (owner only)
router.put('/:id', authenticateToken, checkProductEditingEnabled, sanitizeBody, productBodyValidation, visibilityValidation, async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ error: errors.array()[0].msg });
    const { id } = req.params;
    const owned = await loadOwned(id, req.user);
    if (owned.error) return res.status(owned.status).json({ error: owned.error });
    const existing = owned.product;
    const { title, description, price, category, condition, negotiable, images, is_active } = req.body;
    const flat = listings.flatFields(req.body, category);
    if (flat.error) return res.status(400).json({ error: flat.error });
    const f = flat.values;
    const visibility = visibilityFor(req.user, req.body.visibility, category, existing.visibility);
    await db.query(`
      UPDATE products SET title = ?, description = ?, price = ?, category = ?, \`condition\` = ?, negotiable = ?, images = ?,
        is_active = ?, visibility = ?, flat_type = ?, deposit = ?, furnishing = ?, bedrooms = ?, bathrooms = ?, locality = ?,
        available_from = ?, preferred_tenant = ?, amenities = ?
      WHERE id = ?
    `, [
      title, description || null, price, category, conditionFor(category, condition), negotiable || false, JSON.stringify(cleanImages(images)),
      is_active !== undefined ? is_active : true, visibility,
      f.flat_type, f.deposit, f.furnishing, f.bedrooms, f.bathrooms, f.locality, f.available_from, f.preferred_tenant, f.amenities, id,
    ]);
    // Images removed during the edit are queued for cleanup.
    const kept = new Set(cleanImages(images));
    for (const url of listings.parseImages(existing.images)) {
      const m = /^\/uploads\/(products\/[A-Za-z0-9._-]+)$/.exec(String(url));
      if (m && !kept.has(url)) await db.query(`INSERT INTO storage_cleanup_queue (provider, storage_key, reason) VALUES ('uploads', ?, 'listing_image_removed')`, [m[1]]);
    }
    const [products] = await db.query(`SELECT ${PRODUCT_SELECT} FROM products p ${PRODUCT_JOINS} WHERE p.id = ?`, [id]);
    res.json(serializeProduct(products[0], req.user));
  } catch (err) {
    console.error('Update product error:', err);
    res.status(500).json({ error: 'Failed to update product' });
  }
});

// PATCH /api/products/:id/toggle - Hide / show (owner only)
router.patch('/:id/toggle', authenticateToken, async (req, res) => {
  try {
    const owned = await loadOwned(req.params.id, req.user);
    if (owned.error) return res.status(owned.status).json({ error: owned.error });
    const newStatus = !owned.product.is_active;
    await db.query('UPDATE products SET is_active = ? WHERE id = ?', [newStatus, req.params.id]);
    res.json({ is_active: newStatus });
  } catch (err) {
    console.error('Toggle product error:', err);
    res.status(500).json({ error: 'Failed to toggle product status' });
  }
});

// POST /api/products/:id/sold { sold: true|false } - Mark as sold / rented (owner only). Sold listings leave public
// lists and search and stay in My listings under "Sold". Reversible by the owner.
router.post('/:id/sold', authenticateToken, [body('sold').optional().isBoolean()], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ error: errors.array()[0].msg });
    const owned = await loadOwned(req.params.id, req.user);
    if (owned.error) return res.status(owned.status).json({ error: owned.error });
    const sold = req.body.sold !== false && req.body.sold !== 'false';
    await db.query(`UPDATE products SET sold_at = ${sold ? 'COALESCE(sold_at, NOW())' : 'NULL'} WHERE id = ?`, [req.params.id]);
    if (sold) await db.query('DELETE FROM wishlist WHERE product_id = ?', [req.params.id]);
    res.json({ is_sold: sold });
  } catch (err) {
    console.error('Mark sold error:', err);
    res.status(500).json({ error: 'Could not update the listing' });
  }
});

// DELETE /api/products/:id - Soft delete (owner only; admins use /api/admin/products/:id). Idempotent.
router.delete('/:id', authenticateToken, async (req, res) => {
  try {
    const [[p]] = await db.query('SELECT user_id, deleted_at FROM products WHERE id = ?', [req.params.id]);
    if (!p) return res.status(404).json({ error: 'Product not found' });
    if (p.user_id !== req.user.id) return res.status(403).json({ error: 'Not authorized to delete this product' });
    const result = await listings.softDelete(req.params.id, 'owner');
    res.json({ message: 'Listing deleted', deleted: true, alreadyDeleted: result.alreadyDeleted });
  } catch (err) {
    console.error('Delete product error:', err);
    res.status(500).json({ error: 'Failed to delete product' });
  }
});

// POST /api/products/upload - Upload product images
router.post('/upload', authenticateToken, upload.array('images', 5), processUploadedImages, async (req, res) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ error: 'No files uploaded' });
    }
    // Use relative URLs for better portability across environments
    const urls = req.files.map(file => `/uploads/products/${file.filename}`);
    res.json({ urls });
  } catch (err) {
    console.error('Upload error:', err);
    res.status(500).json({ error: 'Failed to upload images' });
  }
});

module.exports = router;
module.exports.serializeProduct = serializeProduct;
