// GET /api/colleges — active colleges grouped by city (public; used by signup and onboarding)
const express = require('express');
const colleges = require('../modules/colleges/service');

const router = express.Router();
router.get('/', async (req, res) => {
  try {
    res.set('Cache-Control', 'public, max-age=300');
    // `otherCities`: cities offered with the "Other" college option (each has a city community), plus "Other city".
    res.json({ cities: await colleges.listGrouped(), otherCities: await colleges.listCities(), allowOther: true });
  } catch (err) {
    console.error('Colleges list error:', err);
    res.status(500).json({ error: 'Could not load colleges' });
  }
});
module.exports = router;
