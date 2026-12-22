const express = require('express');
const supabase = require('../config/supabase');
const { requireAdmin } = require('../middleware/auth');
const { inBlackout } = require('../config/election');

const router = express.Router();

// Public: list categories with nominees + live vote counts
router.get('/categories', async (req, res) => {
  const { data: categories, error: catErr } = await supabase
    .from('categories')
    .select('*')
    .order('sort_order', { ascending: true });

  if (catErr) return res.status(500).json({ error: catErr.message });

  const { data: nominees, error: nomErr } = await supabase
    .from('nominees')
    .select('*')
    .order('sort_order', { ascending: true });

  if (nomErr) return res.status(500).json({ error: nomErr.message });

  const result = categories.map(cat => ({
    ...cat,
    nominees: nominees
      .filter(n => n.category_id === cat.id)
      .map(n => (inBlackout() ? { ...n, vote_count: null } : n))
  }));

  res.json(result);
});

// Public: current settings (vote cost, voting open/closed)
router.get('/settings', async (req, res) => {
  const { data, error } = await supabase.from('settings').select('*');
  if (error) return res.status(500).json({ error: error.message });
  const settings = Object.fromEntries(data.map(s => [s.key, s.value]));
  res.json({ ...settings, blackout: inBlackout() });
});

// Admin: create category
router.post('/categories', requireAdmin, async (req, res) => {
  const { name, description, sort_order } = req.body;
  const { data, error } = await supabase
    .from('categories')
    .insert([{ name, description, sort_order: sort_order || 0 }])
    .select();
  if (error) return res.status(500).json({ error: error.message });
  res.json(data[0]);
});

// Admin: update category
router.put('/categories/:id', requireAdmin, async (req, res) => {
  const { id } = req.params;
  const { name, description, sort_order } = req.body;
  const { data, error } = await supabase
    .from('categories')
    .update({ name, description, sort_order })
    .eq('id', id)
    .select();
  if (error) return res.status(500).json({ error: error.message });
  res.json(data[0]);
});

// Admin: delete category
router.delete('/categories/:id', requireAdmin, async (req, res) => {
  const { id } = req.params;
  const { error } = await supabase.from('categories').delete().eq('id', id);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ success: true });
});

// Admin: add nominee
router.post('/nominees', requireAdmin, async (req, res) => {
  const { category_id, full_name, bio, photo_url } = req.body;
  const { data, error } = await supabase
    .from('nominees')
    .insert([{ category_id, full_name, bio, photo_url }])
    .select();
  if (error) return res.status(500).json({ error: error.message });
  res.json(data[0]);
});

// Admin: update nominee
router.put('/nominees/:id', requireAdmin, async (req, res) => {
  const { id } = req.params;
  const { full_name, bio, photo_url, category_id } = req.body;
  const { data, error } = await supabase
    .from('nominees')
    .update({ full_name, bio, photo_url, category_id })
    .eq('id', id)
    .select();
  if (error) return res.status(500).json({ error: error.message });
  res.json(data[0]);
});

// Admin: delete nominee
router.delete('/nominees/:id', requireAdmin, async (req, res) => {
  const { id } = req.params;
  const { error } = await supabase.from('nominees').delete().eq('id', id);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ success: true });
});

// Admin: toggle voting open/closed, change vote cost
router.put('/settings', requireAdmin, async (req, res) => {
  const updates = req.body; // { vote_cost: '20', voting_open: 'true' }
  const entries = Object.entries(updates);
  for (const [key, value] of entries) {
    await supabase.from('settings').upsert({ key, value: String(value) });
  }
  res.json({ success: true });
});

module.exports = router;
