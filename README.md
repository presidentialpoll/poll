# Kenya Presidential Opinion Vote

Paid public vote at KSh 10 per vote: Express + Supabase backend, Paystack M-Pesa STK Push, plain HTML/CSS/JS pages in `public/`. One Render web service runs both.

Use a **new** Supabase project, GitHub repo and Render service. Do not reuse the awards site's.

## Before going live: legal check

- The Publication of Electoral Opinion Polls Act (Cap. 7B) covers the 12 months before an election, so it applies now (election: August 2027).
- It requires published poll results to carry the sponsor, pollster, fieldwork dates, sample, methodology and more. Penalties: up to KSh 1,000,000, one year in jail, or both.
- The Media Council of Kenya said in November 2025 that unscientific online election polls breach the Act.
- The on-page disclaimer makes the site honest about what it is. It does **not** make it compliant. Ask a Kenyan lawyer before launch, and check that Paystack accepts political vote payments.
- Voting and public results switch off automatically from 5 August 2027 through election day (`config/election.js`).

## Setup

1. **Supabase**: new project, SQL editor, run `schema.sql` (creates the aspirants and parties).
2. **GitHub**: push the contents of this folder to a new repo (`.env` is ignored).
3. **Render**: New > Web Service, pick the repo. Root Directory blank, Build Command `npm install`, Start Command `npm start`. Add `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `PAYSTACK_SECRET_KEY` and `JWT_SECRET`. The service name becomes your address: `https://<name>.onrender.com` (admin at `/admin.html`).
4. **Admin login**: on your computer, `npm install`, copy `.env.example` to `.env`, fill it in, then `node create-admin.js <username> <password>`.
   **Paystack**: set the webhook to `https://<name>.onrender.com/api/votes/webhook`.
5. Make one KSh 10 test vote and confirm the count moves.

## Notes

- DCP has a text placeholder. Put the logo at `public/images/dcp.jpg` and change its photo URL in the admin panel.
- Counts start at zero and only paid votes change them.
- Check you have the right to use each photo and logo.
