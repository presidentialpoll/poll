const express = require('express');
const axios = require('axios');
const crypto = require('crypto');
const supabase = require('../config/supabase');
const { requireAdmin } = require('../middleware/auth');
const { inBlackout } = require('../config/election');

const router = express.Router();
const MAX_VOTES = 10000;

// amountInCents comes from Paystack; credit_vote adds the votes only once.
async function creditVote(reference, amountInCents) {
  const { error } = await supabase.rpc('credit_vote', {
    p_reference: reference,
    p_amount: amountInCents / 100
  });
  if (error) throw error;
}

const PAYSTACK_SECRET = process.env.PAYSTACK_SECRET_KEY;
const PAYSTACK_BASE = 'https://api.paystack.co';

// Paystack's M-Pesa charge requires the phone in +254XXXXXXXXX format.
// Accepts 07XXXXXXXX, 01XXXXXXXX, 7XXXXXXXX, 254XXXXXXXXX, or +254XXXXXXXXX.
function toPaystackPhone(raw) {
  const digits = String(raw).replace(/\D/g, ''); // strip spaces, +, dashes, etc.

  if (digits.startsWith('254') && digits.length === 12) {
    return `+${digits}`;
  }
  if ((digits.startsWith('07') || digits.startsWith('01')) && digits.length === 10) {
    return `+254${digits.slice(1)}`;
  }
  if ((digits.startsWith('7') || digits.startsWith('1')) && digits.length === 9) {
    return `+254${digits}`;
  }
  return null; // doesn't match any known Kenyan format
}

// Public: initiate a vote payment (M-Pesa STK push via Paystack)
router.post('/initiate', async (req, res) => {
  const { nominee_id, phone_number } = req.body;
  const vote_count = Number(req.body.vote_count);

  if (!nominee_id || !phone_number) {
    return res.status(400).json({ error: 'Missing required fields' });
  }
  if (!Number.isInteger(vote_count) || vote_count < 1 || vote_count > MAX_VOTES) {
    return res.status(400).json({ error: `Votes must be a whole number from 1 to ${MAX_VOTES}` });
  }
  if (inBlackout()) {
    return res.status(403).json({ error: 'Voting is closed for the legal pre-election blackout' });
  }

  const { data: nominee } = await supabase
    .from('nominees')
    .select('category_id')
    .eq('id', nominee_id)
    .single();
  if (!nominee) return res.status(404).json({ error: 'Candidate not found' });
  const category_id = nominee.category_id;

  const paystackPhone = toPaystackPhone(phone_number);
  if (!paystackPhone) {
    return res.status(400).json({ error: 'Invalid phone number format. Use a format like 07XXXXXXXX.' });
  }
  const emailDigits = paystackPhone.replace(/\D/g, ''); // e.g. 254723083524

  const { data: settingsRows } = await supabase
    .from('settings')
    .select('*')
    .in('key', ['vote_cost', 'voting_open']);
  const settings = Object.fromEntries((settingsRows || []).map(s => [s.key, s.value]));

  if (settings.voting_open === 'false') {
    return res.status(403).json({ error: 'Voting is currently closed' });
  }

  const voteCost = parseFloat(settings.vote_cost || '10');
  const amount = voteCost * vote_count;
  const reference = `kpv_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

  const { error: insertErr } = await supabase.from('votes').insert([{
    nominee_id,
    category_id,
    phone_number,
    vote_count,
    amount,
    paystack_reference: reference,
    status: 'pending'
  }]);
  if (insertErr) return res.status(500).json({ error: insertErr.message });

  try {
    const paystackRes = await axios.post(
      `${PAYSTACK_BASE}/charge`,
      {
        amount: Math.round(amount * 100), // kobo/cents equivalent
        email: `v${emailDigits}@gmail.com`,
        currency: 'KES',
        mobile_money: {
          phone: paystackPhone,
          provider: 'mpesa'
        },
        reference
      },
      {
        headers: {
          Authorization: `Bearer ${PAYSTACK_SECRET}`,
          'Content-Type': 'application/json'
        }
      }
    );

    res.json({
      reference,
      status: paystackRes.data.data.status,
      display_text: paystackRes.data.data.display_text || 'Check your phone to complete the M-Pesa payment'
    });
  } catch (err) {
    await supabase.from('votes').update({ status: 'failed' }).eq('paystack_reference', reference);
    res.status(500).json({ error: err.response?.data?.message || 'Payment initiation failed' });
  }
});

// Public: poll payment status. Also asks Paystack, in case the webhook is late or lost.
router.get('/status/:reference', async (req, res) => {
  const { reference } = req.params;
  const find = () => supabase
    .from('votes')
    .select('status, vote_count, nominee_id')
    .eq('paystack_reference', reference)
    .single();

  let { data, error } = await find();
  if (error) return res.status(404).json({ error: 'Reference not found' });

  if (data.status === 'pending') {
    try {
      const check = await axios.get(
        `${PAYSTACK_BASE}/transaction/verify/${encodeURIComponent(reference)}`,
        { headers: { Authorization: `Bearer ${PAYSTACK_SECRET}` } }
      );
      const tx = check.data.data;
      if (tx.status === 'success' && tx.currency === 'KES') {
        await creditVote(reference, tx.amount);
      } else if (tx.status === 'failed') {
        await supabase.from('votes').update({ status: 'failed' })
          .eq('paystack_reference', reference).eq('status', 'pending');
      }
      ({ data } = await find());
    } catch (err) {
      console.error('Verify failed:', err.message);
    }
  }
  res.json(data);
});

// Paystack webhook - confirms payment and credits the vote
router.post('/webhook', async (req, res) => {
  const signature = req.headers['x-paystack-signature'];
  const hash = crypto
    .createHmac('sha512', PAYSTACK_SECRET)
    .update(req.body)
    .digest('hex');

  if (hash !== signature) {
    return res.status(401).send('Invalid signature');
  }

  const event = JSON.parse(req.body.toString());

  if (event.event === 'charge.success' && event.data.currency === 'KES') {
    try {
      await creditVote(event.data.reference, event.data.amount);
    } catch (err) {
      console.error('Credit failed:', err.message);
      return res.sendStatus(500); // Paystack will retry
    }
  }

  res.sendStatus(200);
});

// Admin: revenue + payment history
router.get('/admin/history', requireAdmin, async (req, res) => {
  const { data, error } = await supabase
    .from('votes')
    .select('*, nominees(full_name), categories(name)')
    .order('created_at', { ascending: false });
  if (error) return res.status(500).json({ error: error.message });

  const totalRevenue = data
    .filter(v => v.status === 'success')
    .reduce((sum, v) => sum + parseFloat(v.amount), 0);

  res.json({ transactions: data, total_revenue: totalRevenue });
});

// Admin: export payment history as CSV
router.get('/admin/export', requireAdmin, async (req, res) => {
  const { data, error } = await supabase
    .from('votes')
    .select('*, nominees(full_name), categories(name)')
    .eq('status', 'success')
    .order('created_at', { ascending: false });
  if (error) return res.status(500).json({ error: error.message });

  const rows = [
    ['Date', 'Category', 'Nominee', 'Phone', 'Votes', 'Amount (KES)', 'Reference'].join(',')
  ];
  data.forEach(v => {
    rows.push([
      new Date(v.created_at).toISOString(),
      v.categories?.name || '',
      v.nominees?.full_name || '',
      v.phone_number,
      v.vote_count,
      v.amount,
      v.paystack_reference
    ].join(','));
  });

  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="vote-payments.csv"');
  res.send(rows.join('\n'));
});

module.exports = router;
