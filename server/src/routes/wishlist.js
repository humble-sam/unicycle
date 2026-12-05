const express = require('express');
const router = express.Router();
const { v4: uuidv4 } = require('uuid');
const db = require('../config/database');
const { authenticateToken } = require('../middleware/auth');
const { canViewProduct } = require('../modules/marketplace/scope');

// Round 2: the wishlist respects marketplace scope — listings that left the viewer's scope (or were deactivated)
// are hidden, and out-of-scope listings cannot be added. No seller ids or contact details are returned.
const SELECT = `
  SELECT w.id AS wishlist_id, w.created_at AS added_at, p.*, pr.full_name AS seller_name, co.name AS college_name
  FROM wishlist w
  JOIN products p ON w.product_id = p.id
  LEFT JOIN profiles pr ON p.user_id = pr.user_id
  LEFT JOIN colleges co ON co.id = p.college_id`;

const parseImages = (v) => (typeof v === 'string' ? JSON.parse(v || '[]') : v || []);

async function loadScopedProduct(productId, user) {
  const [rows] = await db.query('SELECT id, user_id, is_active, is_flagged, college_id, city_id, visibility, deleted_at, sold_at FROM products WHERE id = ?', [productId]);
  return rows[0] && canViewProduct(user, rows[0]) ? rows[0] : null;
}

// GET /api/wishlist - Get user's wishlist
router.get('/', authenticateToken, async (req, res) => {
  try {
    const [items] = await db.query(`${SELECT} WHERE w.user_id = ? ORDER BY w.created_at DESC`, [req.user.id]);
    res.json(items.filter((p) => canViewProduct(req.user, p) && p.is_active && !p.deleted_at).map((p) => ({
      id: p.id, wishlist_id: p.wishlist_id, added_at: p.added_at,
      title: p.title, price: p.price, category: p.category, condition: p.condition, negotiable: Boolean(p.negotiable),
      images: parseImages(p.images), is_active: Boolean(p.is_active), created_at: p.created_at,
      seller_name: p.seller_name || 'Student', seller_college: p.college_name || null, is_mine: p.user_id === req.user.id,
      is_sold: Boolean(p.sold_at), locality: p.locality || null, flat_type: p.flat_type || null,
    })));
  } catch (err) {
    console.error('Get wishlist error:', err);
    res.status(500).json({ error: 'Failed to fetch wishlist' });
  }
});

// GET /api/wishlist/check/:productId - Check if product is in wishlist
router.get('/check/:productId', authenticateToken, async (req, res) => {
  try {
    const [items] = await db.query('SELECT id FROM wishlist WHERE user_id = ? AND product_id = ?', [req.user.id, req.params.productId]);
    res.json({ inWishlist: items.length > 0 });
  } catch (err) {
    console.error('Check wishlist error:', err);
    res.status(500).json({ error: 'Failed to check wishlist' });
  }
});

// POST /api/wishlist/:productId - Add to wishlist
router.post('/:productId', authenticateToken, async (req, res) => {
  try {
    const { productId } = req.params;
    const product = await loadScopedProduct(productId, req.user);
    if (!product || !product.is_active || product.sold_at) return res.status(404).json({ error: 'Product not found' });
    const [existing] = await db.query('SELECT id FROM wishlist WHERE user_id = ? AND product_id = ?', [req.user.id, productId]);
    if (existing.length) return res.json({ message: 'Already in wishlist', inWishlist: true });
    await db.query('INSERT INTO wishlist (id, user_id, product_id) VALUES (?, ?, ?)', [uuidv4(), req.user.id, productId]);
    res.status(201).json({ message: 'Added to wishlist', inWishlist: true });
  } catch (err) {
    console.error('Add to wishlist error:', err);
    res.status(500).json({ error: 'Failed to add to wishlist' });
  }
});

// DELETE /api/wishlist/:productId - Remove from wishlist
router.delete('/:productId', authenticateToken, async (req, res) => {
  try {
    await db.query('DELETE FROM wishlist WHERE user_id = ? AND product_id = ?', [req.user.id, req.params.productId]);
    res.json({ message: 'Removed from wishlist', inWishlist: false });
  } catch (err) {
    console.error('Remove from wishlist error:', err);
    res.status(500).json({ error: 'Failed to remove from wishlist' });
  }
});

module.exports = router;
