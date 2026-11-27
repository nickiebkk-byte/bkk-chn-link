# BKK CHN LINK

Vendor catalog + request/offer web app (HomePro ⇄ Vendor), same theme as BKK-YIWU LINK.

- `index.html` – the whole app (JSZip + pdf.js inlined, no build). Hosted on GitHub Pages.
- `worker/` – optional backend: Cloudflare Worker + D1 (shared data) + Gemini (AI reading of PDF/PPT/images).

Without the backend the app still works (Excel reading, compare, export; data kept in each browser).

## Deploy the backend (browser only, no install)
1. Cloudflare dashboard → **Storage & Databases → D1 → Create** database `bkk-chin-link`. Open it → **Console** → paste `worker/schema.sql` → Run.
2. **Workers & Pages → Create → Worker** (name `bkk-chin-link`) → Deploy → **Edit code** → paste all of `worker/worker.js` → Deploy.
3. Worker → **Settings → Bindings → Add → D1 database**: variable name `DB`, choose `bkk-chin-link`.
4. Worker → **Settings → Variables and Secrets** add:
   - `TEAM_KEY` (secret) – any password; everyone on the team types the same one
   - `GEMINI_API_KEY` (secret) – from https://aistudio.google.com/apikey
   - `ALLOW_ORIGIN` (text, optional) – `https://nickiebkk-byte.github.io`
5. Open the web app → ⚙ → **Connect backend**: paste the Worker URL (`https://bkk-chin-link.<account>.workers.dev`) and the team key → Save & reload. Do this once per device.

Status 🟢 in ⚙ means shared data and AI reading are on.
