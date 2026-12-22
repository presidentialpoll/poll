// The same Render service serves this page and the API.
const API_BASE = '/api';
const REFRESH_MS = 10000;

let selectedNominee = null;
let voteCost = 10;
let votingOpen = true;
let layoutKey = '';
let statusTimer = null;

const $ = id => document.getElementById(id);

async function getJson(path) {
  const res = await fetch(`${API_BASE}${path}`);
  if (!res.ok) throw new Error(`${path} returned ${res.status}`);
  return res.json();
}

async function refresh() {
  try {
    const [settings, categories] = await Promise.all([getJson('/settings'), getJson('/categories')]);
    voteCost = parseFloat(settings.vote_cost || '10');
    votingOpen = settings.voting_open !== 'false' && !settings.blackout;
    $('voteCostDisplay').textContent = voteCost;
    $('notice').textContent = settings.blackout
      ? 'Voting and results are hidden during the legal pre-election blackout.'
      : 'Voting is currently closed.';
    $('notice').classList.toggle('hidden', votingOpen);

    // Rebuild only when the list changes, so live updates don't flicker.
    const key = JSON.stringify(categories.map(c => [c.id, c.name, c.nominees.map(n => [n.id, n.full_name, n.photo_url])]));
    if (key !== layoutKey) {
      layoutKey = key;
      renderLayout(categories);
    }
    updateCounts(categories);
  } catch (err) {
    if (!layoutKey) {
      $('categories').innerHTML = '<p class="wrap empty-state">Unable to load results right now. Retrying…</p>';
    }
    console.error(err);
  }
}

function renderLayout(categories) {
  $('categories').innerHTML = categories.map(cat => `
    <section class="category-section">
      <div class="wrap">
        <div class="category-heading">
          <h2>${escapeHtml(cat.name)}</h2>
          ${cat.description ? `<p>${escapeHtml(cat.description)}</p>` : ''}
          <p class="category-total" id="total-${cat.id}"></p>
        </div>
        <div class="nominee-grid">
          ${cat.nominees.map(n => nomineeCard(n, cat)).join('') || '<p class="empty-state">No entries yet.</p>'}
        </div>
      </div>
    </section>
  `).join('');

  document.querySelectorAll('.btn-vote').forEach(btn => {
    btn.addEventListener('click', () => openModal(btn.dataset));
  });
  document.querySelectorAll('.nominee-photo').forEach(img => {
    img.addEventListener('error', () => { img.src = 'images/placeholder.svg'; }, { once: true });
  });
}

function nomineeCard(n, cat) {
  const isParty = /party/i.test(cat.name);
  return `
    <article class="nominee-card" id="card-${n.id}">
      <img class="nominee-photo${isParty ? ' party' : ''}" src="${escapeHtml(n.photo_url || 'images/placeholder.svg')}" alt="${escapeHtml(n.full_name)}">
      <h4>${escapeHtml(n.full_name)}</h4>
      <p class="nominee-percent">0%</p>
      <div class="bar" aria-hidden="true"><span></span></div>
      <p class="nominee-votes">0 votes</p>
      <button class="btn-vote"
        data-id="${n.id}"
        data-name="${escapeHtml(n.full_name)}"
        data-category="${escapeHtml(cat.name)}">
        Vote
      </button>
    </article>
  `;
}

function updateCounts(categories) {
  categories.forEach(cat => {
    const hidden = cat.nominees.some(n => n.vote_count === null);
    const total = cat.nominees.reduce((sum, n) => sum + (n.vote_count || 0), 0);
    const totalEl = $(`total-${cat.id}`);
    if (totalEl) totalEl.textContent = hidden ? '' : `${total.toLocaleString()} total votes`;

    // Leader first; ties keep the original order.
    const ranked = [...cat.nominees].sort((a, b) => (b.vote_count || 0) - (a.vote_count || 0));
    ranked.forEach((n, rank) => {
      const card = $(`card-${n.id}`);
      if (!card) return;
      const pct = total ? (n.vote_count / total) * 100 : 0;
      card.style.order = rank;
      card.querySelector('.nominee-percent').textContent = hidden ? '—' : `${pct.toFixed(1).replace(/\.0$/, '')}%`;
      card.querySelector('.bar span').style.width = `${hidden ? 0 : pct}%`;
      card.querySelector('.nominee-votes').textContent = hidden
        ? 'results hidden'
        : `${n.vote_count.toLocaleString()} ${n.vote_count === 1 ? 'vote' : 'votes'}`;
      card.querySelector('.btn-vote').disabled = !votingOpen;
    });
  });
}

function openModal({ id, name, category }) {
  clearInterval(statusTimer);
  selectedNominee = id;
  $('modalNomineeName').textContent = name;
  $('modalCategoryName').textContent = category;
  $('voteCount').value = 1;
  $('modalTotal').textContent = voteCost;
  $('voteStatus').className = 'vote-status hidden';
  $('voteForm').classList.remove('hidden');
  $('voteModal').classList.remove('hidden');
}

function closeModal() {
  clearInterval(statusTimer);
  $('voteModal').classList.add('hidden');
}

$('modalClose').addEventListener('click', closeModal);
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });

$('voteCount').addEventListener('input', e => {
  $('modalTotal').textContent = ((parseInt(e.target.value, 10) || 0) * voteCost).toLocaleString();
});

$('voteForm').addEventListener('submit', async e => {
  e.preventDefault();
  const submitBtn = $('submitVoteBtn');
  const statusEl = $('voteStatus');
  submitBtn.disabled = true;
  submitBtn.textContent = 'Sending...';

  try {
    const res = await fetch(`${API_BASE}/votes/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nominee_id: selectedNominee,
        phone_number: $('phoneNumber').value.trim(),
        vote_count: parseInt($('voteCount').value, 10)
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Payment failed to start');

    statusEl.className = 'vote-status';
    statusEl.textContent = data.display_text || 'Check your phone and enter your M-Pesa PIN.';
    $('voteForm').classList.add('hidden');
    pollStatus(data.reference, statusEl);
  } catch (err) {
    statusEl.className = 'vote-status error';
    statusEl.textContent = err.message;
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Send STK push';
  }
});

function pollStatus(reference, statusEl) {
  let attempts = 0;
  clearInterval(statusTimer);
  statusTimer = setInterval(async () => {
    attempts++;
    try {
      const data = await getJson(`/votes/status/${reference}`);
      if (data.status === 'success') {
        clearInterval(statusTimer);
        statusEl.textContent = `Payment confirmed. ${data.vote_count} vote(s) recorded.`;
        refresh();
        return;
      }
      if (data.status === 'failed') {
        clearInterval(statusTimer);
        statusEl.className = 'vote-status error';
        statusEl.textContent = 'Payment failed or was cancelled. Please try again.';
        return;
      }
    } catch (err) {
      // keep polling
    }
    if (attempts >= 20) {
      clearInterval(statusTimer);
      statusEl.textContent = 'Still waiting for confirmation. If you paid, your votes will appear in the live count.';
    }
  }, 4000);
}

function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, ch =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

refresh();
setInterval(() => { if (!document.hidden) refresh(); }, REFRESH_MS);
